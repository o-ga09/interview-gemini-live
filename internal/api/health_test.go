package api_test

import (
	"net/http"
	"net/http/httptest"
	"testing"

	"github.com/o-ga09/interview-gemini-live/internal/api"
)

func TestHealth(t *testing.T) {
	// serve は呼ばれない(DB・認証情報なしで応答する)
	mux := api.NewMux(func(http.ResponseWriter, *http.Request, api.Handler) { t.Error("serve must not be called") })
	rec := httptest.NewRecorder()
	mux.ServeHTTP(rec, httptest.NewRequest(http.MethodGet, "/api/health", nil))
	if rec.Code != http.StatusOK {
		t.Fatalf("status = %d", rec.Code)
	}
	if got := rec.Body.String(); got != "{\"status\":\"ok\"}\n" {
		t.Fatalf("body = %q", got)
	}
}

func TestRoutes_UnknownPathAndMethod(t *testing.T) {
	mux := api.NewMux(func(http.ResponseWriter, *http.Request, api.Handler) { t.Error("serve must not be called") })
	for _, tc := range []struct {
		name, method, path string
		want               int
	}{
		{"存在しないパス", http.MethodGet, "/api/unknown", http.StatusNotFound},
		{"許可されないメソッド", http.MethodPost, "/api/usage", http.StatusMethodNotAllowed},
	} {
		t.Run(tc.name, func(t *testing.T) {
			rec := httptest.NewRecorder()
			mux.ServeHTTP(rec, httptest.NewRequest(tc.method, tc.path, nil))
			if rec.Code != tc.want {
				t.Errorf("status = %d, want %d", rec.Code, tc.want)
			}
		})
	}
}
