package gemini_test

import (
	"encoding/base64"
	"encoding/json"
	"errors"
	"io"
	"net/http"
	"net/http/httptest"
	"strings"
	"sync/atomic"
	"testing"

	"github.com/o-ga09/interview-gemini-live/internal/external/gemini"
)

const draftJSON = `{"workHistory":[{"company":"A社","role":"開発","from":"2019-04","to":null,"achievements":["改善"]}],"skills":["Go"],"education":[],"target":{},"selfPr":"自己 PR"}`

func TestVertex_ExtractProfile(t *testing.T) {
	var gotBody map[string]any
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		b, _ := io.ReadAll(r.Body)
		_ = json.Unmarshal(b, &gotBody)
		if !strings.HasSuffix(r.URL.Path, "/models/eval-model:generateContent") || r.Header.Get("Authorization") != "Bearer tok" {
			t.Errorf("path = %q, auth = %q", r.URL.Path, r.Header.Get("Authorization"))
		}
		_, _ = w.Write([]byte(candidates(draftJSON)))
	}))
	defer srv.Close()

	data := []byte("%PDF-1.7 職務経歴書")
	d, err := newVertex(srv.URL, fixedToken("tok")).ExtractProfile(t.Context(), gemini.ExtractProfileInput{
		Model: "eval-model", MimeType: "application/pdf", Data: data,
	})
	if err != nil {
		t.Fatal(err)
	}
	if len(d.WorkHistory) != 1 || d.WorkHistory[0].Company != "A社" || d.WorkHistory[0].To != nil || d.SelfPR != "自己 PR" {
		t.Errorf("draft = %+v", d)
	}

	t.Run("ファイルは inlineData(base64)で送り、構造化出力を指定する", func(t *testing.T) {
		parts := gotBody["contents"].([]any)[0].(map[string]any)["parts"].([]any)
		inline := parts[1].(map[string]any)["inlineData"].(map[string]any)
		if inline["mimeType"] != "application/pdf" || inline["data"] != base64.StdEncoding.EncodeToString(data) {
			t.Errorf("inlineData = %v", inline)
		}
		cfg := gotBody["generationConfig"].(map[string]any)
		if cfg["responseMimeType"] != "application/json" || cfg["responseJsonSchema"] == nil {
			t.Errorf("generationConfig = %v", cfg)
		}
		if !strings.Contains(gotBody["systemInstruction"].(map[string]any)["parts"].([]any)[0].(map[string]any)["text"].(string), "氏名・連絡先・住所") {
			t.Error("system prompt must exclude identifying info")
		}
	})
}

func TestVertex_ExtractProfile_Errors(t *testing.T) {
	in := gemini.ExtractProfileInput{Model: "m", MimeType: "text/plain", Data: []byte("本文")}

	t.Run("壊れた出力は再試行し、直らなければ ErrUpstream(本文を含めない)", func(t *testing.T) {
		var calls atomic.Int32
		srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, _ *http.Request) {
			calls.Add(1)
			_, _ = w.Write([]byte(candidates("not json")))
		}))
		defer srv.Close()
		v := gemini.NewVertex(gemini.VertexConfig{ProjectID: "proj"}, fixedToken("tok"), srv.URL, nil).WithRetryDelays(0)
		_, err := v.ExtractProfile(t.Context(), in)
		if !errors.Is(err, gemini.ErrUpstream) || calls.Load() != 2 {
			t.Errorf("err = %v, calls = %d", err, calls.Load())
		}
		if strings.Contains(err.Error(), "本文") {
			t.Errorf("error contains the document: %v", err)
		}
	})
	t.Run("4xx は再試行しない", func(t *testing.T) {
		var calls atomic.Int32
		srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, _ *http.Request) {
			calls.Add(1)
			w.WriteHeader(http.StatusBadRequest)
		}))
		defer srv.Close()
		v := gemini.NewVertex(gemini.VertexConfig{ProjectID: "proj"}, fixedToken("tok"), srv.URL, nil).WithRetryDelays(0)
		if _, err := v.ExtractProfile(t.Context(), in); !errors.Is(err, gemini.ErrUpstream) || calls.Load() != 1 {
			t.Errorf("err = %v, calls = %d", err, calls.Load())
		}
	})
}
