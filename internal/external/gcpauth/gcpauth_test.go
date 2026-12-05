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
