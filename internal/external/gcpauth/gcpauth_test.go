package gcpauth_test

import (
	"encoding/json"
	"errors"
	"net/http"
	"net/http/httptest"
	"net/url"
	"os"
	"path/filepath"
	"strings"
	"sync/atomic"
	"testing"
	"time"

	"github.com/o-ga09/interview-gemini-live/internal/external/gcpauth"
)

var testCfg = gcpauth.Config{
	ProjectNumber: "123456", PoolID: "vercel", ProviderID: "vercel-oidc", ServiceAccountEmail: "sa@proj.iam.gserviceaccount.com",
}

// fakeGoogle は STS と IAM Credentials を 1 つのサーバーで再現する。
type fakeGoogle struct {
	srv       *httptest.Server
	stsCalls  atomic.Int32
	iamCalls  atomic.Int32
	gotForm   url.Values
	gotIAMURL string
	gotBearer string
	expire    time.Time
	stsStatus int
}

func newFakeGoogle(t *testing.T, expire time.Time) *fakeGoogle {
	t.Helper()
	f := &fakeGoogle{expire: expire, stsStatus: http.StatusOK}
	mux := http.NewServeMux()
	mux.HandleFunc("POST /sts", func(w http.ResponseWriter, r *http.Request) {
		f.stsCalls.Add(1)
		_ = r.ParseForm()
		f.gotForm = r.PostForm
		if f.stsStatus != http.StatusOK {
			w.WriteHeader(f.stsStatus)
			_, _ = w.Write([]byte("secret-body"))
			return
		}
		_, _ = w.Write([]byte(`{"access_token":"federated-token"}`))
	})
	mux.HandleFunc("POST /iam/", func(w http.ResponseWriter, r *http.Request) {
		f.iamCalls.Add(1)
		f.gotIAMURL = r.URL.EscapedPath()
		f.gotBearer = r.Header.Get("Authorization")
		_ = json.NewEncoder(w).Encode(map[string]any{"accessToken": "sa-access-token", "expireTime": f.expire.Format(time.RFC3339)})
	})
	f.srv = httptest.NewServer(mux)
	t.Cleanup(f.srv.Close)
	return f
}

func (f *fakeGoogle) source(now time.Time) *gcpauth.Source {
	return gcpauth.New(testCfg, nil).WithEndpoints(f.srv.URL+"/sts", f.srv.URL+"/iam").WithClock(func() time.Time { return now })
}

func TestSource_AccessToken_ExchangesOIDCToken(t *testing.T) {
	now := time.Date(2026, 12, 5, 10, 0, 0, 0, time.UTC)
	f := newFakeGoogle(t, now.Add(time.Hour))
	ctx := gcpauth.WithOIDCToken(t.Context(), "vercel-oidc-jwt")

	got, err := f.source(now).AccessToken(ctx)
	if err != nil || got != "sa-access-token" {
		t.Fatalf("got %q, %v", got, err)
	}
	if f.gotForm.Get("subject_token") != "vercel-oidc-jwt" || f.gotForm.Get("subject_token_type") != "urn:ietf:params:oauth:token-type:jwt" {
		t.Errorf("sts form = %v", f.gotForm)
	}
	wantAud := "//iam.googleapis.com/projects/123456/locations/global/workloadIdentityPools/vercel/providers/vercel-oidc"
	if f.gotForm.Get("audience") != wantAud {
		t.Errorf("audience = %q, want %q", f.gotForm.Get("audience"), wantAud)
	}
	if f.gotBearer != "Bearer federated-token" {
		t.Errorf("iam bearer = %q", f.gotBearer)
	}
	if !strings.HasSuffix(f.gotIAMURL, "/projects/-/serviceAccounts/sa@proj.iam.gserviceaccount.com:generateAccessToken") {
		t.Errorf("iam path = %q", f.gotIAMURL)
	}
}

func TestSource_AccessToken_Cache(t *testing.T) {
	now := time.Date(2026, 12, 5, 10, 0, 0, 0, time.UTC)
	f := newFakeGoogle(t, now.Add(time.Hour))
	clock := now
	src := gcpauth.New(testCfg, nil).WithEndpoints(f.srv.URL+"/sts", f.srv.URL+"/iam").WithClock(func() time.Time { return clock })
	ctx := gcpauth.WithOIDCToken(t.Context(), "jwt")

	tests := []struct {
		name      string
		advance   time.Duration
		wantCalls int32
	}{
		{"初回は交換する", 0, 1},
		{"期限前はキャッシュを返す", 40 * time.Minute, 1},
		{"期限の 5 分前を過ぎたら取り直す", 20 * time.Minute, 2},
	}
	for _, tc := range tests {
		t.Run(tc.name, func(t *testing.T) {
			clock = clock.Add(tc.advance)
			// 取り直すとき、新しいトークンの期限は clock から 1 時間先にする。
			f.expire = clock.Add(time.Hour)
			if _, err := src.AccessToken(ctx); err != nil {
				t.Fatal(err)
			}
			if got := f.iamCalls.Load(); got != tc.wantCalls {
				t.Errorf("iam calls = %d, want %d", got, tc.wantCalls)
			}
		})
	}
}

func TestSource_AccessToken_OIDCTokenLookup(t *testing.T) {
	now := time.Date(2026, 12, 5, 10, 0, 0, 0, time.UTC)
	dir := t.TempDir()
	file := filepath.Join(dir, "oidc")
	if err := os.WriteFile(file, []byte("file-jwt\n"), 0o600); err != nil {
		t.Fatal(err)
	}

	tests := []struct {
		name        string
		withHeader  string
		envFile     string
		envToken    string
		wantSubject string
		wantErr     bool
	}{
		{"ヘッダーが最優先", "header-jwt", file, "env-jwt", "header-jwt", false},
		{"ヘッダーが無ければファイル", "", file, "env-jwt", "file-jwt", false},
		{"ファイルも無ければ環境変数", "", "", "env-jwt", "env-jwt", false},
		{"どれも無ければエラー", "", "", "", "", true},
	}
	for _, tc := range tests {
		t.Run(tc.name, func(t *testing.T) {
			t.Setenv("VERCEL_OIDC_TOKEN_FILE", tc.envFile)
			t.Setenv("VERCEL_OIDC_TOKEN", tc.envToken)
			f := newFakeGoogle(t, now.Add(time.Hour))
			_, err := f.source(now).AccessToken(gcpauth.WithOIDCToken(t.Context(), tc.withHeader))
			if tc.wantErr {
				if !errors.Is(err, gcpauth.ErrAuth) {
					t.Fatalf("want ErrAuth, got %v", err)
				}
				return
			}
			if err != nil {
				t.Fatal(err)
			}
			if got := f.gotForm.Get("subject_token"); got != tc.wantSubject {
				t.Errorf("subject_token = %q, want %q", got, tc.wantSubject)
			}
		})
	}
}

func TestSource_AccessToken_Errors(t *testing.T) {
	now := time.Date(2026, 12, 5, 10, 0, 0, 0, time.UTC)
	t.Run("STS が失敗しても本文は含めない", func(t *testing.T) {
		f := newFakeGoogle(t, now.Add(time.Hour))
		f.stsStatus = http.StatusForbidden
		_, err := f.source(now).AccessToken(gcpauth.WithOIDCToken(t.Context(), "jwt"))
		if !errors.Is(err, gcpauth.ErrAuth) {
			t.Fatalf("want ErrAuth, got %v", err)
		}
		if strings.Contains(err.Error(), "secret-body") || strings.Contains(err.Error(), "jwt") {
			t.Errorf("leaked: %v", err)
		}
	})
	t.Run("設定が不足していれば名指しする", func(t *testing.T) {
		f := newFakeGoogle(t, now.Add(time.Hour))
		src := gcpauth.New(gcpauth.Config{PoolID: "p"}, nil).WithEndpoints(f.srv.URL+"/sts", f.srv.URL+"/iam")
		_, err := src.AccessToken(gcpauth.WithOIDCToken(t.Context(), "jwt"))
		if !errors.Is(err, gcpauth.ErrAuth) || !strings.Contains(err.Error(), "GCP_PROJECT_NUMBER, GCP_SERVICE_ACCOUNT_EMAIL, GCP_WORKLOAD_IDENTITY_POOL_PROVIDER_ID") {
			t.Fatalf("got %v", err)
		}
		if f.stsCalls.Load() != 0 {
			t.Error("設定不足なら STS を呼ばない")
		}
	})
}

func TestSource_AccessToken_GoogleErrorDetail(t *testing.T) {
	now := time.Date(2026, 12, 5, 10, 0, 0, 0, time.UTC)
	tests := []struct {
		name      string
		stage     string // sts | iam
		body      string
		want      []string
		wantNot   []string
		maxLength int
	}{
		{"IAM の status・message・reason だけを出す", "iam",
			`{"error":{"code":403,"message":"Permission 'iam.serviceAccounts.getAccessToken' denied on resource","status":"PERMISSION_DENIED","details":[{"@type":"x","reason":"IAM_PERMISSION_DENIED","metadata":{"k":"secret-metadata"}}]}}`,
			[]string{"iam status 403", "PERMISSION_DENIED", "getAccessToken", "reason=IAM_PERMISSION_DENIED"},
			[]string{"secret-metadata", `"code"`}, 0},
		{"STS の error・error_description だけを出す", "sts",
			`{"error":"invalid_target","error_description":"The target service indicated by the \"audience\" parameters is invalid.","extra":"secret-extra"}`,
			[]string{"sts status 400", "invalid_target", "audience"}, []string{"secret-extra"}, 0},
		{"トークンらしき値は伏せる", "iam",
			`{"error":{"status":"UNAUTHENTICATED","message":"bad Bearer ya29.abc-def and eyJhbGciOi.eyJzdWIi.sig token"}}`,
			[]string{"UNAUTHENTICATED", "[redacted]"}, []string{"ya29.abc", "eyJhbGciOi", "Bearer ya29"}, 0},
		{"長い message は切り詰める", "iam",
			`{"error":{"status":"INTERNAL","message":"` + strings.Repeat("あ", 5000) + `"}}`,
			[]string{"INTERNAL"}, nil, 400},
		{"JSON でない本文は出さない", "iam", `<html>secret-body</html>`, []string{"iam status 403"}, []string{"secret-body"}, 0},
	}
	for _, tc := range tests {
		t.Run(tc.name, func(t *testing.T) {
			mux := http.NewServeMux()
			mux.HandleFunc("POST /sts", func(w http.ResponseWriter, r *http.Request) {
				if tc.stage == "sts" {
					w.WriteHeader(http.StatusBadRequest)
					_, _ = w.Write([]byte(tc.body))
					return
				}
				_, _ = w.Write([]byte(`{"access_token":"federated-token"}`))
			})
			mux.HandleFunc("POST /iam/", func(w http.ResponseWriter, r *http.Request) {
				w.WriteHeader(http.StatusForbidden)
				_, _ = w.Write([]byte(tc.body))
			})
			srv := httptest.NewServer(mux)
			t.Cleanup(srv.Close)
			src := gcpauth.New(testCfg, nil).WithEndpoints(srv.URL+"/sts", srv.URL+"/iam").WithClock(func() time.Time { return now })
			_, err := src.AccessToken(gcpauth.WithOIDCToken(t.Context(), "jwt-subject"))
			if !errors.Is(err, gcpauth.ErrAuth) {
				t.Fatalf("want ErrAuth, got %v", err)
			}
			msg := err.Error()
			for _, w := range tc.want {
				if !strings.Contains(msg, w) {
					t.Errorf("missing %q in %q", w, msg)
				}
			}
			for _, w := range tc.wantNot {
				if strings.Contains(msg, w) {
					t.Errorf("leaked %q in %q", w, msg)
				}
			}
			if tc.maxLength > 0 && len([]rune(msg)) > tc.maxLength {
				t.Errorf("too long: %d runes", len([]rune(msg)))
			}
		})
	}
}

// 失敗の種類によらず、エラー文字列にトークン・OIDC・接続先 URL を含めない。
func TestSource_AccessToken_ErrorsNeverContainSecrets(t *testing.T) {
	now := time.Date(2026, 12, 5, 10, 0, 0, 0, time.UTC)
	for _, tc := range []struct {
		name         string
		sts, iam     func(w http.ResponseWriter)
		closedServer bool
	}{
		{"STS 非 2xx", func(w http.ResponseWriter) { w.WriteHeader(500); _, _ = w.Write([]byte("federated-token jwt-subject")) }, nil, false},
		{"IAM 非 2xx", nil, func(w http.ResponseWriter) { w.WriteHeader(403); _, _ = w.Write([]byte("sa-access-token")) }, false},
		{"IAM が壊れた JSON", nil, func(w http.ResponseWriter) { _, _ = w.Write([]byte(`{"accessToken":"sa-access-token"`)) }, false},
		{"IAM がトークン無し", nil, func(w http.ResponseWriter) { _, _ = w.Write([]byte(`{}`)) }, false},
		{"通信失敗", nil, nil, true},
	} {
		t.Run(tc.name, func(t *testing.T) {
			mux := http.NewServeMux()
			mux.HandleFunc("POST /sts", func(w http.ResponseWriter, r *http.Request) {
				if tc.sts != nil {
					tc.sts(w)
					return
				}
				_, _ = w.Write([]byte(`{"access_token":"federated-token"}`))
			})
			mux.HandleFunc("POST /iam/", func(w http.ResponseWriter, r *http.Request) {
				if tc.iam != nil {
					tc.iam(w)
				}
			})
			srv := httptest.NewServer(mux)
			base := srv.URL
			if tc.closedServer {
				srv.Close()
			} else {
				t.Cleanup(srv.Close)
			}
			src := gcpauth.New(testCfg, nil).WithEndpoints(base+"/sts", base+"/iam").WithClock(func() time.Time { return now })
			_, err := src.AccessToken(gcpauth.WithOIDCToken(t.Context(), "jwt-subject"))
			if err == nil {
				t.Fatal("want error")
			}
			for _, s := range []string{"jwt-subject", "federated-token", "sa-access-token", base, "127.0.0.1", testCfg.ServiceAccountEmail} {
				if strings.Contains(err.Error(), s) {
					t.Errorf("leaked %q in %q", s, err)
				}
			}
		})
	}
}
