// Package gcpauth は Vercel の OIDC トークンを Google Cloud のアクセストークンに交換する。
// Workload Identity Federation(STS)で連携トークンを得て、サービスアカウントを impersonate する。
// 長期の鍵(API キー・サービスアカウントキー)を持たない。
//
// Go Route Handler のビルドは依存を新規にダウンロードできないため、標準ライブラリだけで実装する。
// OIDC トークン・アクセストークンはログやエラーに出さない。
package gcpauth

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"net/http"
	"net/url"
	"os"
	"regexp"
	"slices"
	"strings"
	"sync"
	"time"
)

const (
	// OIDCHeader は Vercel が各リクエストに付ける OIDC トークンのヘッダー。
	OIDCHeader = "x-vercel-oidc-token"

	envOIDCToken     = "VERCEL_OIDC_TOKEN"
	envOIDCTokenFile = "VERCEL_OIDC_TOKEN_FILE"

	defaultSTSURL = "https://sts.googleapis.com/v1/token"
	defaultIAMURL = "https://iamcredentials.googleapis.com/v1"

	cloudPlatformScope = "https://www.googleapis.com/auth/cloud-platform"
	// 期限のこの時間前に再取得する。
	refreshMargin = 5 * time.Minute
	maxBodyBytes  = 1 << 20
)

// ErrAuth は認証情報の取得失敗(OIDC トークンなし・STS / IAM の失敗・解釈できない応答)を表す。
var ErrAuth = errors.New("gcp auth error")

// Config は Workload Identity Federation の設定。Vercel のドキュメントの環境変数名に合わせる。
type Config struct {
	// ProjectNumber はプール/プロバイダを持つ GCP プロジェクトの番号(ID ではない)。
	ProjectNumber string
	PoolID        string
	ProviderID    string
	// ServiceAccountEmail は impersonate するサービスアカウント(roles/aiplatform.user など)。
	ServiceAccountEmail string
}

// Validate は不足している設定を名指しで返す。
func (c Config) Validate() error {
	var missing []string
	for name, v := range map[string]string{
		"GCP_PROJECT_NUMBER":                     c.ProjectNumber,
		"GCP_WORKLOAD_IDENTITY_POOL_ID":          c.PoolID,
		"GCP_WORKLOAD_IDENTITY_POOL_PROVIDER_ID": c.ProviderID,
		"GCP_SERVICE_ACCOUNT_EMAIL":              c.ServiceAccountEmail,
	} {
		if v == "" {
			missing = append(missing, name)
		}
	}
	if len(missing) > 0 {
		slices.Sort(missing) // map の走査順に依らず出力を安定させる
		return fmt.Errorf("%w: not set: %s", ErrAuth, strings.Join(missing, ", "))
	}
	return nil
}

// ConfigFromEnv は環境変数から Config を読む。
func ConfigFromEnv() Config {
	return Config{
		ProjectNumber:       os.Getenv("GCP_PROJECT_NUMBER"),
		PoolID:              os.Getenv("GCP_WORKLOAD_IDENTITY_POOL_ID"),
		ProviderID:          os.Getenv("GCP_WORKLOAD_IDENTITY_POOL_PROVIDER_ID"),
		ServiceAccountEmail: os.Getenv("GCP_SERVICE_ACCOUNT_EMAIL"),
	}
}

type oidcKey struct{}

// WithOIDCToken はリクエストの OIDC トークンを ctx に載せる。Vercel ではリクエストごとにヘッダーで届く。
func WithOIDCToken(ctx context.Context, token string) context.Context {
	if token == "" {
		return ctx
	}
	return context.WithValue(ctx, oidcKey{}, token)
}

// oidcToken は ctx(リクエストのヘッダー)→ ファイル → 環境変数の順で OIDC トークンを探す(ローカル開発用)。
func oidcToken(ctx context.Context) (string, error) {
	if t, ok := ctx.Value(oidcKey{}).(string); ok && t != "" {
		return t, nil
	}
	if path := os.Getenv(envOIDCTokenFile); path != "" {
		b, err := os.ReadFile(path)
		if err != nil {
			return "", fmt.Errorf("%w: read %s", ErrAuth, envOIDCTokenFile)
		}
		if t := strings.TrimSpace(string(b)); t != "" {
			return t, nil
		}
	}
	if t := os.Getenv(envOIDCToken); t != "" {
		return t, nil
	}
	return "", fmt.Errorf("%w: OIDC token not found (header %s / %s)", ErrAuth, OIDCHeader, envOIDCToken)
}

// Source は Vertex AI を呼ぶためのアクセストークンを供給する。取得したトークンは期限までキャッシュする。
type Source struct {
	cfg    Config
	hc     *http.Client
	stsURL string
	iamURL string
	now    func() time.Time

	mu      sync.Mutex
	cached  string
	expires time.Time
}

// New は Source を作る。hc が nil ならタイムアウト付きの既定クライアント。
func New(cfg Config, hc *http.Client) *Source {
	if hc == nil {
		hc = &http.Client{Timeout: 15 * time.Second}
	}
	return &Source{cfg: cfg, hc: hc, stsURL: defaultSTSURL, iamURL: defaultIAMURL, now: time.Now}
}

// WithEndpoints はテスト用に STS / IAM Credentials のエンドポイントを差し替える。
func (s *Source) WithEndpoints(stsURL, iamURL string) *Source {
	s.stsURL, s.iamURL = stsURL, strings.TrimRight(iamURL, "/")
	return s
}

// WithClock はテスト用に現在時刻を差し替える。
func (s *Source) WithClock(now func() time.Time) *Source {
	s.now = now
	return s
}

// AccessToken は有効なアクセストークンを返す。期限が近ければ OIDC から取り直す。
func (s *Source) AccessToken(ctx context.Context) (string, error) {
	s.mu.Lock()
	defer s.mu.Unlock()
	if s.cached != "" && s.now().Add(refreshMargin).Before(s.expires) {
		return s.cached, nil
	}
	if err := s.cfg.Validate(); err != nil {
		return "", err
	}
	subject, err := oidcToken(ctx)
	if err != nil {
		return "", err
	}
	federated, err := s.exchange(ctx, subject)
	if err != nil {
		return "", err
	}
	token, expires, err := s.impersonate(ctx, federated)
	if err != nil {
		return "", err
	}
	s.cached, s.expires = token, expires
	return token, nil
}

// exchange は OIDC トークンを STS で連携トークンに交換する(RFC 8693)。
func (s *Source) exchange(ctx context.Context, subject string) (string, error) {
	form := url.Values{
		"grant_type": {"urn:ietf:params:oauth:grant-type:token-exchange"},
		"audience": {fmt.Sprintf("//iam.googleapis.com/projects/%s/locations/global/workloadIdentityPools/%s/providers/%s",
			s.cfg.ProjectNumber, s.cfg.PoolID, s.cfg.ProviderID)},
		"scope":                {cloudPlatformScope},
		"requested_token_type": {"urn:ietf:params:oauth:token-type:access_token"},
		"subject_token_type":   {"urn:ietf:params:oauth:token-type:jwt"},
		"subject_token":        {subject},
	}
	req, err := http.NewRequestWithContext(ctx, http.MethodPost, s.stsURL, strings.NewReader(form.Encode()))
	if err != nil {
		return "", fmt.Errorf("%w: build sts request", ErrAuth)
	}
	req.Header.Set("Content-Type", "application/x-www-form-urlencoded")
	var res struct {
		AccessToken string `json:"access_token"`
	}
	if err := s.do(req, "sts", &res); err != nil {
		return "", err
	}
	if res.AccessToken == "" {
		return "", fmt.Errorf("%w: sts returned no token", ErrAuth)
	}
	return res.AccessToken, nil
}

// impersonate は連携トークンでサービスアカウントの短命アクセストークンを発行する。
func (s *Source) impersonate(ctx context.Context, federated string) (string, time.Time, error) {
	endpoint := fmt.Sprintf("%s/projects/-/serviceAccounts/%s:generateAccessToken", s.iamURL, url.PathEscape(s.cfg.ServiceAccountEmail))
	body, err := json.Marshal(map[string]any{"scope": []string{cloudPlatformScope}, "lifetime": "3600s"})
	if err != nil {
		return "", time.Time{}, fmt.Errorf("%w: encode iam request", ErrAuth)
	}
	req, err := http.NewRequestWithContext(ctx, http.MethodPost, endpoint, strings.NewReader(string(body)))
	if err != nil {
		return "", time.Time{}, fmt.Errorf("%w: build iam request", ErrAuth)
	}
	req.Header.Set("Content-Type", "application/json")
	req.Header.Set("Authorization", "Bearer "+federated)
	var res struct {
		AccessToken string    `json:"accessToken"`
		ExpireTime  time.Time `json:"expireTime"`
	}
	if err := s.do(req, "iam", &res); err != nil {
		return "", time.Time{}, err
	}
	if res.AccessToken == "" || res.ExpireTime.IsZero() {
		return "", time.Time{}, fmt.Errorf("%w: iam returned no token", ErrAuth)
	}
	return res.AccessToken, res.ExpireTime, nil
}

// do はリクエストを送り、2xx の JSON を out に読む。エラーには応答本文を含めない(トークンの混入を避ける)。
func (s *Source) do(req *http.Request, what string, out any) error {
	resp, err := s.hc.Do(req)
	if err != nil {
		return fmt.Errorf("%w: %s request failed", ErrAuth, what)
	}
	defer resp.Body.Close()
	data, err := io.ReadAll(io.LimitReader(resp.Body, maxBodyBytes))
	if err != nil {
		return fmt.Errorf("%w: %s read response", ErrAuth, what)
	}
	if resp.StatusCode/100 != 2 {
		if d := googleErrorDetail(data); d != "" {
			return fmt.Errorf("%w: %s status %d: %s", ErrAuth, what, resp.StatusCode, d)
		}
		return fmt.Errorf("%w: %s status %d", ErrAuth, what, resp.StatusCode)
	}
	if err := json.Unmarshal(data, out); err != nil {
		return fmt.Errorf("%w: %s decode response", ErrAuth, what)
	}
	return nil
}

// maxErrorDetail はログに出す Google のエラー詳細の最大文字数(rune)。
const maxErrorDetail = 300

// secretLike はエラー詳細に万一混ざっても出さない値(JWT・Google のアクセストークン・Bearer)。
var secretLike = regexp.MustCompile(`eyJ[\w-]+\.[\w-]+\.[\w-]*|ya29\.[\w.-]+|(?i:bearer)\s+\S+`)

// googleErrorDetail は Google の非 2xx 応答の本文から、原因の調査に要る項目だけを取り出す。
//   - IAM Credentials など(Google API): error.status / error.message / error.details[].reason
//   - STS(RFC 6749): error / error_description
//
// 本文全体は返さない。解釈できなければ空文字。結果は長さを制限し、トークンらしき値を伏せる。
func googleErrorDetail(body []byte) string {
	var res struct {
		Error json.RawMessage `json:"error"`
		Desc  string          `json:"error_description"`
	}
	if json.Unmarshal(body, &res) != nil || len(res.Error) == 0 {
		return ""
	}
	var parts []string
	var code string
	if json.Unmarshal(res.Error, &code) == nil { // STS: "error": "invalid_target"
		parts = append(parts, code, res.Desc)
	} else {
		var e struct {
			Status  string `json:"status"`
			Message string `json:"message"`
			Details []struct {
				Reason string `json:"reason"`
			} `json:"details"`
		}
		if json.Unmarshal(res.Error, &e) != nil {
			return ""
		}
		parts = append(parts, e.Status, e.Message)
		for _, d := range e.Details {
			if d.Reason != "" {
				parts = append(parts, "reason="+d.Reason)
				break
			}
		}
	}
	parts = slices.DeleteFunc(parts, func(s string) bool { return strings.TrimSpace(s) == "" })
	out := strings.Join(strings.Fields(strings.Join(parts, ": ")), " ")
	out = secretLike.ReplaceAllString(out, "[redacted]")
	if r := []rune(out); len(r) > maxErrorDetail {
		out = string(r[:maxErrorDetail]) + "…"
	}
	return out
}
