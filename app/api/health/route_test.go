package route

import (
	"net/http"
	"net/http/httptest"
	"testing"
)

func TestGET(t *testing.T) {
	rec := httptest.NewRecorder()
	GET(rec, httptest.NewRequest(http.MethodGet, "/api/health", nil))
	if rec.Code != http.StatusOK {
		t.Fatalf("status = %d", rec.Code)
	}
	if got := rec.Body.String(); got != "{\"status\":\"ok\"}\n" {
		t.Fatalf("body = %q", got)
	}
}
