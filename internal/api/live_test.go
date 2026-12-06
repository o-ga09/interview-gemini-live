package api_test

import (
	"bytes"
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
	"time"

	"github.com/o-ga09/interview-gemini-live/internal/external/gemini"
)

func (e *env) prepareLiveMock() {
	e.gemini.PrepareLiveFunc = func(ctx context.Context, in gemini.LiveInput) (gemini.LiveConnection, error) {
		return gemini.LiveConnection{
			URL:         "wss://example.test/ws",
			AccessToken: "sa-token",
			Setup:       map[string]any{"setup": map[string]any{"model": "projects/p/models/" + in.Model}},
		}, nil
	}
}

// liveSetup は内部 API を呼ぶ。proxyToken が空ならヘッダーを付けない。
func (e *env) liveSetup(t *testing.T, proxyToken string, body any) (int, map[string]any, http.Header) {
	t.Helper()
	raw, err := json.Marshal(body)
	if err != nil {
		t.Fatal(err)
	}
	req := httptest.NewRequest("POST", "/api/internal/live-setup", strings.NewReader(string(raw)))
	req.Header.Set("X-Vercel-Id", "hnd1::req-test")
	req.Header.Set("Content-Type", "application/json")
	if proxyToken != "" {
		req.Header.Set("x-live-proxy-token", proxyToken)
	}
	rec := httptest.NewRecorder()
	e.h.ServeHTTP(rec, req)
	var out map[string]any
	if rec.Body.Len() > 0 {
		if err := json.Unmarshal(rec.Body.Bytes(), &out); err != nil {
			t.Fatalf("invalid json %q: %v", rec.Body.String(), err)
		}
	}
	return rec.Code, out, rec.Header()
}

func TestLiveSetup(t *testing.T) {
	e := setup(t)
	e.prepareLiveMock()
	e.do(t, "PUT", "/api/profile", profileBody)
	proxyToken, err := e.ticket.ProxyToken()
	if err != nil {
		t.Fatal(err)
	}

	s, b := e.do(t, "POST", "/api/sessions", map[string]any{"skillId": e.standard.ID, "profileScope": []string{"target", "skills"}})
	if s != 201 {
		t.Fatalf("create: %d %v", s, b)
	}
	sessionID, ticket := b["sessionId"].(string), b["token"].(string)

	t.Run("チケットとプロキシトークンで接続情報を返す", func(t *testing.T) {
		status, out, h := e.liveSetup(t, proxyToken, map[string]any{"ticket": ticket})
		if status != 200 {
			t.Fatalf("status %d %v", status, out)
		}
		if out["url"] != "wss://example.test/ws" || out["accessToken"] != "sa-token" || out["setup"] == nil {
			t.Errorf("response = %v", out)
		}
		if h.Get("Cache-Control") != "no-store" {
			t.Errorf("Cache-Control = %q, want no-store", h.Get("Cache-Control"))
		}
		calls := e.gemini.PrepareLiveCalls()
		if len(calls) != 1 || calls[0].In.Model != "live-model" {
			t.Fatalf("calls = %+v", calls)
		}
		// 選んだ項目(志望先・スキル)だけがインストラクションに入る。
		si := calls[0].In.SystemInstruction
		if !strings.Contains(si, "B社") || !strings.Contains(si, "Go") || strings.Contains(si, "自己 PR") {
			t.Errorf("instruction = %q", si)
		}
	})

	t.Run("同じチケットで何度でも再接続できる", func(t *testing.T) {
		for range 3 {
			if status, out, _ := e.liveSetup(t, proxyToken, map[string]any{"ticket": ticket}); status != 200 {
				t.Fatalf("status %d %v", status, out)
			}
		}
	})

	t.Run("終了したセッションには再接続できない(409)", func(t *testing.T) {
		turn := map[string]any{"seq": 0, "speaker": "interviewer", "text": "こんにちは", "spokenAt": "2099-12-05T10:00:05Z"}
		if s, b := e.do(t, "POST", "/api/sessions/"+sessionID+"/transcript",
			map[string]any{"status": "completed", "endedAt": "2099-12-05T10:10:00Z", "turns": []any{turn}}); s != 200 {
			t.Fatalf("transcript: %d %v", s, b)
		}
		status, out, _ := e.liveSetup(t, proxyToken, map[string]any{"ticket": ticket})
		wantError(t, status, out, 409, "conflict")
	})
}

func TestLiveSetup_Errors(t *testing.T) {
	e := setup(t)
	e.prepareLiveMock()
	e.do(t, "PUT", "/api/profile", profileBody)
	proxyToken, _ := e.ticket.ProxyToken()
	_, b := e.do(t, "POST", "/api/sessions", map[string]any{"skillId": e.standard.ID})
	ticket := b["token"].(string)

	expired, _ := e.ticket.Sign(b["sessionId"].(string), fixedNow.Add(-time.Minute))
	unknown, _ := e.ticket.Sign("00000000-0000-4000-8000-000000000000", fixedNow.Add(time.Hour))

	tests := []struct {
		name       string
		proxyToken string
		body       any
		prepare    func()
		wantStatus int
		wantCode   string
	}{
		{"プロキシトークン無し(ブラウザが直接呼んだ場合)", "", map[string]any{"ticket": ticket}, nil, 401, "unauthorized"},
		{"プロキシトークンが違う", "wrong", map[string]any{"ticket": ticket}, nil, 401, "unauthorized"},
		{"接続チケットをプロキシトークンとして使えない", ticket, map[string]any{"ticket": ticket}, nil, 401, "unauthorized"},
		{"チケットが無い", proxyToken, map[string]any{}, nil, 400, "invalid_request"},
		{"チケットが不正", proxyToken, map[string]any{"ticket": "v1.x.y.z"}, nil, 401, "unauthorized"},
		{"チケットが期限切れ", proxyToken, map[string]any{"ticket": expired}, nil, 401, "unauthorized"},
		{"存在しないセッション", proxyToken, map[string]any{"ticket": unknown}, nil, 404, "not_found"},
		{"Vertex AI の失敗は 502 で詳細を返さない", proxyToken, map[string]any{"ticket": ticket},
			func() {
				e.gemini.PrepareLiveFunc = func(context.Context, gemini.LiveInput) (gemini.LiveConnection, error) {
					return gemini.LiveConnection{}, errors.Join(gemini.ErrUpstream, errors.New("boom sa-token"))
				}
			}, 502, "upstream_error"},
	}
	for _, tc := range tests {
		t.Run(tc.name, func(t *testing.T) {
			if tc.prepare != nil {
				tc.prepare()
			}
			status, out, _ := e.liveSetup(t, tc.proxyToken, tc.body)
			wantError(t, status, out, tc.wantStatus, tc.wantCode)
			if msg, _ := out["message"].(string); strings.Contains(msg, "boom") || strings.Contains(msg, "sa-token") {
				t.Errorf("detail leaked: %v", out)
			}
			if _, ok := out["accessToken"]; ok {
				t.Errorf("error response contains accessToken: %v", out)
			}
		})
	}
}

func TestLiveSetup_LogsUpstreamCause(t *testing.T) {
	var logs bytes.Buffer
	e := setupWith(t, nil, &logs)
	e.prepareLiveMock()
	e.do(t, "PUT", "/api/profile", profileBody)
	proxyToken, _ := e.ticket.ProxyToken()
	_, b := e.do(t, "POST", "/api/sessions", map[string]any{"skillId": e.standard.ID})
	e.gemini.PrepareLiveFunc = func(context.Context, gemini.LiveInput) (gemini.LiveConnection, error) {
		return gemini.LiveConnection{}, errors.Join(gemini.ErrUpstream, errors.New("gcp auth error: iam status 403: PERMISSION_DENIED: denied"))
	}

	t.Run("502 の原因がログに出て応答には出ない", func(t *testing.T) {
		status, out, _ := e.liveSetup(t, proxyToken, map[string]any{"ticket": b["token"]})
		wantError(t, status, out, 502, "upstream_error")
		for _, w := range []string{"iam status 403", "PERMISSION_DENIED", "hnd1::req-test"} {
			if !strings.Contains(logs.String(), w) {
				t.Errorf("%q not logged: %s", w, logs.String())
			}
		}
		for _, w := range []string{b["token"].(string), "PERMISSION_DENIED", "iam status"} {
			if strings.Contains(fmt.Sprint(out), w) {
				t.Errorf("leaked %q in response: %v", w, out)
			}
		}
		if strings.Contains(logs.String(), b["token"].(string)) {
			t.Error("ticket leaked in log")
		}
	})
}
