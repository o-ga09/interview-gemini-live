package gemini_test

import (
	"context"
	"encoding/json"
	"errors"
	"net/http"
	"net/http/httptest"
	"runtime"
	"strings"
	"sync/atomic"
	"testing"
	"time"

	"github.com/o-ga09/interview-gemini-live/internal/external/gemini"
	"github.com/o-ga09/interview-gemini-live/internal/external/gemini/mock"
)

// fixedToken / failingToken は moq 生成のモックで gcpauth.Source の代わりをする。
func fixedToken(tok string) gemini.TokenSource {
	return &mock.TokenSourceMock{AccessTokenFunc: func(context.Context) (string, error) { return tok, nil }}
}

func failingToken(err error) gemini.TokenSource {
	return &mock.TokenSourceMock{AccessTokenFunc: func(context.Context) (string, error) { return "", err }}
}

func evalInput() gemini.EvaluateInput {
	return gemini.EvaluateInput{
		Model: "eval-model", SkillName: "人事面接", MaxScore: 5,
		Criteria:   []gemini.Criterion{{Name: "志望動機", Weight: 60}, {Name: "話の構成", Weight: 40}},
		Transcript: []gemini.Turn{{Speaker: "candidate", Text: "回答です"}},
	}
}

func candidates(text string) string {
	b, _ := json.Marshal(map[string]any{"candidates": []any{map[string]any{"content": map[string]any{"parts": []any{map[string]any{"text": text}}}}}})
	return string(b)
}

func newVertex(srvURL string, tokens gemini.TokenSource) *gemini.Vertex {
	return gemini.NewVertex(gemini.VertexConfig{ProjectID: "proj", Location: "us-central1"}, tokens, srvURL, nil).WithRetryDelays()
}

func TestVertexBaseURL(t *testing.T) {
	tests := []struct{ location, want string }{
		{"", "https://aiplatform.googleapis.com"},
		{"global", "https://aiplatform.googleapis.com"},
		{"us-central1", "https://us-central1-aiplatform.googleapis.com"},
	}
	for _, tc := range tests {
		t.Run(tc.location, func(t *testing.T) {
			if got := gemini.VertexBaseURL(tc.location); got != tc.want {
				t.Errorf("got %q, want %q", got, tc.want)
			}
		})
	}
}

func TestVertex_Evaluate_UsesBearerTokenNotAPIKey(t *testing.T) {
	var gotPath, gotAuth, gotKey string
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		gotPath, gotAuth, gotKey = r.URL.Path, r.Header.Get("Authorization"), r.Header.Get("x-goog-api-key")
		_, _ = w.Write([]byte(candidates(`{"scores":[{"criterion":"志望動機","score":4,"comment":"良い"},{"criterion":"話の構成","score":3.5,"comment":"普通"}],"summary":"総評"}`)))
	}))
	defer srv.Close()

	res, err := newVertex(srv.URL, fixedToken("sa-token")).Evaluate(t.Context(), evalInput())
	if err != nil {
		t.Fatal(err)
	}
	if want := "/v1/projects/proj/locations/us-central1/publishers/google/models/eval-model:generateContent"; gotPath != want {
		t.Errorf("path = %q, want %q", gotPath, want)
	}
	if gotAuth != "Bearer sa-token" || gotKey != "" {
		t.Errorf("auth = %q, api key = %q", gotAuth, gotKey)
	}
	if len(res.Scores) != 2 || res.Scores[1].Score != 3.5 || res.Scores[1].MaxScore != 5 || res.Summary != "総評" {
		t.Errorf("result = %+v", res)
	}
}

func TestVertex_Evaluate_Errors(t *testing.T) {
	tests := []struct {
		name    string
		cfg     gemini.VertexConfig
		tokens  gemini.TokenSource
		handler http.HandlerFunc
	}{
		{"プロジェクト未設定", gemini.VertexConfig{}, fixedToken("t"),
			func(w http.ResponseWriter, r *http.Request) { _, _ = w.Write([]byte(candidates("{}"))) }},
		{"トークン取得に失敗", gemini.VertexConfig{ProjectID: "p"}, failingToken(errors.New("sts status 403")),
			func(w http.ResponseWriter, r *http.Request) { _, _ = w.Write([]byte(candidates("{}"))) }},
		{"非 2xx(本文は返さない)", gemini.VertexConfig{ProjectID: "p"}, fixedToken("t"), func(w http.ResponseWriter, r *http.Request) {
			w.WriteHeader(http.StatusTooManyRequests)
			_, _ = w.Write([]byte("secret body"))
		}},
		{"JSON でない応答", gemini.VertexConfig{ProjectID: "p"}, fixedToken("t"),
			func(w http.ResponseWriter, r *http.Request) { _, _ = w.Write([]byte("<html>")) }},
		{"候補なし", gemini.VertexConfig{ProjectID: "p"}, fixedToken("t"),
			func(w http.ResponseWriter, r *http.Request) { _, _ = w.Write([]byte(`{"candidates":[]}`)) }},
	}
	for _, tc := range tests {
		t.Run(tc.name, func(t *testing.T) {
			srv := httptest.NewServer(tc.handler)
			defer srv.Close()
			_, err := gemini.NewVertex(tc.cfg, tc.tokens, srv.URL, nil).WithRetryDelays().Evaluate(t.Context(), evalInput())
			if !errors.Is(err, gemini.ErrUpstream) {
				t.Fatalf("want ErrUpstream, got %v", err)
			}
			if strings.Contains(err.Error(), "secret body") {
				t.Errorf("response body leaked: %v", err)
			}
		})
	}
}

func TestVertex_Evaluate_ValidatesScores(t *testing.T) {
	tests := []struct {
		name    string
		reply   string
		wantErr bool
	}{
		{"正常", `{"scores":[{"criterion":"志望動機","score":4,"comment":"良い"},{"criterion":"話の構成","score":3.5,"comment":"普通"}],"summary":"総評"}`, false},
		{"基準の数が合わない", `{"scores":[{"criterion":"志望動機","score":4,"comment":"x"}],"summary":"s"}`, true},
		{"基準名が違う", `{"scores":[{"criterion":"志望動機","score":4,"comment":"x"},{"criterion":"別","score":3,"comment":"x"}],"summary":"s"}`, true},
		{"満点超え", `{"scores":[{"criterion":"志望動機","score":6,"comment":"x"},{"criterion":"話の構成","score":3,"comment":"x"}],"summary":"s"}`, true},
		{"負の点数", `{"scores":[{"criterion":"志望動機","score":-1,"comment":"x"},{"criterion":"話の構成","score":3,"comment":"x"}],"summary":"s"}`, true},
		{"JSON でない", `評価です`, true},
	}
	for _, tc := range tests {
		t.Run(tc.name, func(t *testing.T) {
			srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
				_, _ = w.Write([]byte(candidates(tc.reply)))
			}))
			defer srv.Close()
			_, err := newVertex(srv.URL, fixedToken("t")).Evaluate(t.Context(), evalInput())
			if tc.wantErr {
				if !errors.Is(err, gemini.ErrUpstream) {
					t.Fatalf("want ErrUpstream, got %v", err)
				}
				return
			}
			if err != nil {
				t.Fatal(err)
			}
		})
	}
}

const goodEvaluation = `{"scores":[{"criterion":"志望動機","score":4,"comment":"良い"},{"criterion":"話の構成","score":3,"comment":"普通"}],"summary":"総評"}`

func TestVertex_Evaluate_Request(t *testing.T) {
	var body map[string]any
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		_ = json.NewDecoder(r.Body).Decode(&body)
		_, _ = w.Write([]byte(candidates(goodEvaluation)))
	}))
	defer srv.Close()
	if _, err := newVertex(srv.URL, fixedToken("t")).Evaluate(t.Context(), evalInput()); err != nil {
		t.Fatal(err)
	}
	gen := body["generationConfig"].(map[string]any)
	if gen["responseMimeType"] != "application/json" {
		t.Errorf("generationConfig = %v", gen)
	}
	schema := gen["responseJsonSchema"].(map[string]any)
	scores := schema["properties"].(map[string]any)["scores"].(map[string]any)
	if scores["minItems"] != float64(2) || scores["maxItems"] != float64(2) {
		t.Errorf("scores schema = %v", scores)
	}
	crit := scores["items"].(map[string]any)["properties"].(map[string]any)["criterion"].(map[string]any)
	if enum := crit["enum"].([]any); len(enum) != 2 || enum[0] != "志望動機" || enum[1] != "話の構成" {
		t.Errorf("criterion enum = %v", enum)
	}
}

func TestVertex_Evaluate_Retry(t *testing.T) {
	tests := []struct {
		name      string
		replies   []func(w http.ResponseWriter) // 呼び出しごとの応答。尽きたら最後を繰り返す
		wantCalls int
		wantErr   bool
	}{
		{"503 のあと成功", []func(http.ResponseWriter){
			func(w http.ResponseWriter) { w.WriteHeader(503) },
			func(w http.ResponseWriter) { _, _ = w.Write([]byte(candidates(goodEvaluation))) },
		}, 2, false},
		{"429 を 2 回のあと成功", []func(http.ResponseWriter){
			func(w http.ResponseWriter) { w.WriteHeader(429) },
			func(w http.ResponseWriter) { w.WriteHeader(429) },
			func(w http.ResponseWriter) { _, _ = w.Write([]byte(candidates(goodEvaluation))) },
		}, 3, false},
		{"壊れた出力のあと成功", []func(http.ResponseWriter){
			func(w http.ResponseWriter) { _, _ = w.Write([]byte(candidates("評価です"))) },
			func(w http.ResponseWriter) { _, _ = w.Write([]byte(candidates(goodEvaluation))) },
		}, 2, false},
		{"失敗が続けば再試行を使い切って失敗", []func(http.ResponseWriter){
			func(w http.ResponseWriter) { w.WriteHeader(500) },
		}, 3, true},
		{"400 は再試行しない", []func(http.ResponseWriter){
			func(w http.ResponseWriter) { w.WriteHeader(400) },
		}, 1, true},
		{"401(認証エラー)は再試行しない", []func(http.ResponseWriter){
			func(w http.ResponseWriter) { w.WriteHeader(401) },
		}, 1, true},
	}
	for _, tc := range tests {
		t.Run(tc.name, func(t *testing.T) {
			calls := 0
			srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
				reply := tc.replies[min(calls, len(tc.replies)-1)]
				calls++
				reply(w)
			}))
			defer srv.Close()
			c := newVertex(srv.URL, fixedToken("t")).WithRetryDelays(time.Millisecond, time.Millisecond)
			res, err := c.Evaluate(t.Context(), evalInput())
			if calls != tc.wantCalls {
				t.Errorf("calls = %d, want %d", calls, tc.wantCalls)
			}
			if (err != nil) != tc.wantErr {
				t.Fatalf("err = %v, wantErr %v", err, tc.wantErr)
			}
			if err != nil && !errors.Is(err, gemini.ErrUpstream) {
				t.Errorf("want ErrUpstream, got %v", err)
			}
			if err == nil && res.Summary != "総評" {
				t.Errorf("res = %+v", res)
			}
		})
	}
}

func TestVertex_Evaluate_RetryStopsOnCancel(t *testing.T) {
	var calls atomic.Int32
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		calls.Add(1)
		w.WriteHeader(503)
	}))
	defer srv.Close()
	ctx, cancel := context.WithCancel(t.Context())
	c := newVertex(srv.URL, fixedToken("t")).WithRetryDelays(time.Hour)
	done := make(chan error, 1)
	go func() {
		_, err := c.Evaluate(ctx, evalInput())
		done <- err
	}()
	for calls.Load() == 0 {
		runtime.Gosched()
	}
	cancel()
	if err := <-done; !errors.Is(err, gemini.ErrUpstream) {
		t.Fatalf("want ErrUpstream, got %v", err)
	}
	if n := calls.Load(); n != 1 {
		t.Errorf("calls = %d, want 1", n)
	}
}

// 失敗時のエラー文字列にアクセストークン・接続先 URL・応答本文を含めない(ログにそのまま出るため)。
func TestVertex_Errors_NeverContainSecretsOrURL(t *testing.T) {
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		w.WriteHeader(http.StatusInternalServerError)
		_, _ = w.Write([]byte("secret body access-token-xyz"))
	}))
	closed := httptest.NewServer(http.HandlerFunc(func(http.ResponseWriter, *http.Request) {}))
	closedURL := closed.URL
	closed.Close()
	t.Cleanup(srv.Close)

	for _, tc := range []struct {
		name string
		url  string
		run  func(c *gemini.Vertex) error
	}{
		{"Evaluate 5xx", srv.URL, func(c *gemini.Vertex) error { _, err := c.Evaluate(t.Context(), evalInput()); return err }},
		{"Evaluate 通信失敗", closedURL, func(c *gemini.Vertex) error { _, err := c.Evaluate(t.Context(), evalInput()); return err }},
		{"PrepareLive トークン取得失敗", srv.URL, func(c *gemini.Vertex) error {
			_, err := gemini.NewVertex(gemini.VertexConfig{ProjectID: "p"}, failingToken(errors.New("gcp auth error: iam status 403")), srv.URL, nil).PrepareLive(t.Context(), gemini.LiveInput{Model: "m"})
			return err
		}},
	} {
		t.Run(tc.name, func(t *testing.T) {
			c := gemini.NewVertex(gemini.VertexConfig{ProjectID: "p"}, fixedToken("access-token-xyz"), tc.url, nil).WithRetryDelays()
			err := tc.run(c)
			if !errors.Is(err, gemini.ErrUpstream) {
				t.Fatalf("want ErrUpstream, got %v", err)
			}
			for _, s := range []string{"access-token-xyz", "secret body", "127.0.0.1", "http://", "https://"} {
				if strings.Contains(err.Error(), s) {
					t.Errorf("leaked %q in %q", s, err)
				}
			}
		})
	}
}
