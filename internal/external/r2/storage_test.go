package r2

import (
	"net/http"
	"strings"
	"testing"
)

type roundTrip func(*http.Request) (*http.Response, error)

func (f roundTrip) RoundTrip(r *http.Request) (*http.Response, error) { return f(r) }

func TestClient_Delete(t *testing.T) {
	cfg := Config{AccountID: "acct", AccessKeyID: "AKID", SecretAccessKey: "secret", Bucket: "bkt"}
	do := func(status int) (*http.Request, error) {
		var got *http.Request
		hc := &http.Client{Transport: roundTrip(func(r *http.Request) (*http.Response, error) {
			got = r
			return &http.Response{StatusCode: status, Body: http.NoBody, Header: http.Header{}}, nil
		})}
		c, err := NewClient(cfg, hc)
		if err != nil {
			t.Fatal(err)
		}
		return got, c.Delete(t.Context(), "recordings/s/r.webm")
	}

	t.Run("署名付き DELETE を R2 に送る", func(t *testing.T) {
		_, err := do(http.StatusNoContent)
		if err != nil {
			t.Fatal(err)
		}
		var got *http.Request
		hc := &http.Client{Transport: roundTrip(func(r *http.Request) (*http.Response, error) {
			got = r
			return &http.Response{StatusCode: 204, Body: http.NoBody}, nil
		})}
		c, _ := NewClient(cfg, hc)
		_ = c.Delete(t.Context(), "recordings/s/r.webm")
		if got.Method != http.MethodDelete || got.URL.Host != "acct.r2.cloudflarestorage.com" || got.URL.Path != "/bkt/recordings/s/r.webm" {
			t.Errorf("request = %s %s", got.Method, got.URL)
		}
		if !strings.Contains(got.URL.RawQuery, "X-Amz-Signature=") {
			t.Error("URL must be presigned")
		}
	})
	t.Run("既に無い(404)も成功", func(t *testing.T) {
		if _, err := do(http.StatusNotFound); err != nil {
			t.Errorf("err = %v", err)
		}
	})
	t.Run("失敗(5xx)はエラー。署名付き URL を含めない", func(t *testing.T) {
		_, err := do(http.StatusInternalServerError)
		if err == nil || strings.Contains(err.Error(), "X-Amz") || strings.Contains(err.Error(), "secret") {
			t.Errorf("err = %v", err)
		}
	})
	t.Run("不正なキーは送らずにエラー", func(t *testing.T) {
		c, _ := NewClient(cfg, &http.Client{Transport: roundTrip(func(*http.Request) (*http.Response, error) {
			t.Error("request must not be sent")
			return nil, nil
		})})
		if err := c.Delete(t.Context(), "../x"); err == nil {
			t.Error("want error")
		}
	})
}

func TestDisabled(t *testing.T) {
	var s Storage = Disabled{}
	if _, err := s.PresignPut("k", 1); err != ErrNotConfigured {
		t.Errorf("err = %v", err)
	}
	if err := s.Delete(t.Context(), "k"); err != ErrNotConfigured {
		t.Errorf("err = %v", err)
	}
}
