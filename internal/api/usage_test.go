package api_test

import (
	"bytes"
	"context"
	"errors"
	"net/http/httptest"
	"strings"
	"testing"
	"time"

	"github.com/o-ga09/interview-gemini-live/internal/api"
	"github.com/o-ga09/interview-gemini-live/internal/external/gemini"
	r2mock "github.com/o-ga09/interview-gemini-live/internal/external/r2/mock"
)

// realClock は実時刻を使う(セッションの started_at が DB の now() のため、月の判定を揃える)。
func realClock(cfg *api.Config) { cfg.Now = time.Now }

// plainSkill はプロフィールを要求しないスキルを作り、その ID を返す。
func plainSkill(t *testing.T, e *env) string {
	t.Helper()
	const body = `{"type":"一般","tone":"丁寧","topics":["志望動機"],"criteria":[{"name":"志望動機","weight":100}]}`
	sk, err := e.st.CreateSkillVersion(t.Context(), "plain", "standard", "一般面接", body)
	if err != nil {
		t.Fatal(err)
	}
	return sk.ID
}

// finish はセッションを作り、開始から d 後に終了したことにして文字起こしを保存する。
func finish(t *testing.T, e *env, d time.Duration, status string) string {
	t.Helper()
	s, b := e.do(t, "POST", "/api/sessions", map[string]any{"skillId": plainSkill(t, e), "profileScope": []string{}})
	if s != 201 {
		t.Fatalf("create: %d %v", s, b)
	}
	id := b["sessionId"].(string)
	_, detail := e.do(t, "GET", "/api/sessions/"+id, nil)
	started, err := time.Parse(time.RFC3339Nano, detail["startedAt"].(string))
	if err != nil {
		t.Fatal(err)
	}
	s, b = e.do(t, "POST", "/api/sessions/"+id+"/transcript", map[string]any{
		"status": status, "endedAt": started.Add(d).Format(time.RFC3339Nano), "turns": []any{},
	})
	if s != 200 {
		t.Fatalf("transcript: %d %v", s, b)
	}
	return id
}

func TestUsage(t *testing.T) {
	t.Run("上限未設定: 時間は集計され、状態は unlimited", func(t *testing.T) {
		e := setupWith(t, realClock, &bytes.Buffer{})
		a := finish(t, e, 10*time.Minute, "completed")
		b := finish(t, e, 5*time.Minute, "aborted")

		s, got := e.do(t, "GET", "/api/usage", nil)
		if s != 200 {
			t.Fatalf("%d %v", s, got)
		}
		if got["sessionCount"] != 2.0 || got["totalSeconds"] != 900.0 || got["status"] != "unlimited" || got["timezone"] != "Asia/Tokyo" {
			t.Errorf("%v", got)
		}
		limits := got["limits"].(map[string]any)
		if limits["maxSessionSeconds"] != nil || limits["monthlyLimitSeconds"] != nil || limits["alertRatio"] != 0.8 {
			t.Errorf("limits = %v", limits)
		}
		items := got["sessions"].([]any)
		if len(items) != 2 {
			t.Fatalf("sessions = %v", items)
		}
		dur := map[string]float64{}
		for _, it := range items {
			m := it.(map[string]any)
			dur[m["sessionId"].(string)] = m["durationSeconds"].(float64)
		}
		if dur[a] != 600 || dur[b] != 300 {
			t.Errorf("durations = %v", dur)
		}
	})

	t.Run("月の指定: 別の月は空、形式不正は 400", func(t *testing.T) {
		e := setupWith(t, realClock, &bytes.Buffer{})
		finish(t, e, time.Minute, "completed")
		s, got := e.do(t, "GET", "/api/usage?month=2000-01", nil)
		if s != 200 || got["sessionCount"] != 0.0 || got["month"] != "2000-01" {
			t.Errorf("%d %v", s, got)
		}
		if items := got["sessions"].([]any); len(items) != 0 {
			t.Errorf("sessions = %v", items)
		}
		for _, q := range []string{"month=2026-13", "month=2026", "month=abc", "month=2026-1"} {
			s, b := e.do(t, "GET", "/api/usage?"+q, nil)
			wantError(t, s, b, 400, "invalid_request")
		}
	})

	t.Run("終了前のセッションは現在までを数える", func(t *testing.T) {
		e := setupWith(t, realClock, &bytes.Buffer{})
		e.do(t, "POST", "/api/sessions", map[string]any{"skillId": plainSkill(t, e), "profileScope": []string{}})
		_, got := e.do(t, "GET", "/api/usage", nil)
		if got["sessionCount"] != 1.0 || got["totalSeconds"].(float64) > 60 {
			t.Errorf("%v", got)
		}
	})

	for _, tc := range []struct {
		name  string
		limit time.Duration
		want  string
	}{
		{"余裕あり", 60 * time.Minute, "ok"},
		{"アラート比率以上", 18 * time.Minute, "warning"}, // 15 分 ≥ 18 × 0.8
		{"上限以上", 15 * time.Minute, "exceeded"},
	} {
		t.Run("月間上限: "+tc.name, func(t *testing.T) {
			e := setupWith(t, func(c *api.Config) { realClock(c); c.MonthlyLimit = tc.limit }, &bytes.Buffer{})
			finish(t, e, 15*time.Minute, "completed")
			_, got := e.do(t, "GET", "/api/usage", nil)
			if got["status"] != tc.want || got["limits"].(map[string]any)["monthlyLimitSeconds"] != tc.limit.Seconds() {
				t.Errorf("%v", got)
			}
		})
	}
}

// セッションの最大時間(SESSION_MAX_MINUTES)は、Live プロキシの接続チケットの有効期間に効く。
func TestCreateSession_MaxSessionCapsTicket(t *testing.T) {
	for _, tc := range []struct {
		name string
		max  time.Duration
		want time.Duration
	}{
		{"未設定は既定(30 分)", 0, 30 * time.Minute},
		{"最大時間が短ければそれに合わせる", 10 * time.Minute, 10 * time.Minute},
		{"既定より長い設定は既定のまま", 90 * time.Minute, 30 * time.Minute},
	} {
		t.Run(tc.name, func(t *testing.T) {
			e := setupWith(t, func(c *api.Config) { c.MaxSession = tc.max }, &bytes.Buffer{})
			s, b := e.do(t, "POST", "/api/sessions", map[string]any{"skillId": plainSkill(t, e), "profileScope": []string{}})
			if s != 201 {
				t.Fatalf("%d %v", s, b)
			}
			ticket, _ := b["token"].(string)
			// 期限の 1 秒前までは有効、期限ちょうどから無効(= 有効期間は tc.want)。
			if _, err := e.ticket.Verify(ticket, fixedNow.Add(tc.want-time.Second)); err != nil {
				t.Errorf("ticket must be valid just before %v: %v", tc.want, err)
			}
			if _, err := e.ticket.Verify(ticket, fixedNow.Add(tc.want)); err == nil {
				t.Errorf("ticket must expire after %v", tc.want)
			}
			if want := fixedNow.Add(tc.want).Format(time.RFC3339); b["expiresAt"] != want {
				t.Errorf("expiresAt = %v, want %s", b["expiresAt"], want)
			}
		})
	}
}

func TestCreateSession_LogsMonthlyUsageAlert(t *testing.T) {
	var logs bytes.Buffer
	e := setupWith(t, func(c *api.Config) { realClock(c); c.MonthlyLimit = 5 * time.Minute }, &logs)
	finish(t, e, 10*time.Minute, "completed")
	logs.Reset()

	e.do(t, "POST", "/api/sessions", map[string]any{"skillId": plainSkill(t, e), "profileScope": []string{}})
	out := logs.String()
	if !strings.Contains(out, `"msg":"monthly usage alert"`) || !strings.Contains(out, `"status":"exceeded"`) ||
		!strings.Contains(out, `"limit_seconds":300`) {
		t.Errorf("alert log missing: %s", out)
	}
}

// ログに個人情報・文字起こし本文・秘密を出さない(NF-9)。
func TestLogs_DoNotContainPersonalData(t *testing.T) {
	const (
		canaryPR    = "カナリア自己PR文字列"
		canaryTurn  = "カナリア発話文字列"
		canaryEmail = "canary.user@example.com"
	)
	var logs bytes.Buffer
	e := setupWith(t, realClock, &logs)
	// 評価生成が、本文やメールアドレスを含むエラーで失敗する(500 のログ経路)。
	e.gemini.EvaluateFunc = func(ctx context.Context, in gemini.EvaluateInput) (gemini.EvaluateResult, error) {
		return gemini.EvaluateResult{}, errors.New("upstream said: " + canaryEmail)
	}

	body := map[string]any{}
	for k, v := range profileBody {
		body[k] = v
	}
	body["selfPr"] = canaryPR
	e.do(t, "PUT", "/api/profile", body)
	s, b := e.do(t, "POST", "/api/sessions", map[string]any{"skillId": e.standard.ID})
	if s != 201 {
		t.Fatalf("%d %v", s, b)
	}
	id := b["sessionId"].(string)
	now := time.Now().UTC()
	s, b = e.do(t, "POST", "/api/sessions/"+id+"/transcript", map[string]any{
		"status": "completed", "endedAt": now.Add(time.Minute).Format(time.RFC3339Nano),
		"turns": []any{map[string]any{"seq": 0, "speaker": "candidate", "text": canaryTurn, "spokenAt": now.Format(time.RFC3339Nano)}},
	})
	if s != 200 {
		t.Fatalf("%d %v", s, b)
	}
	if s, b = e.do(t, "POST", "/api/sessions/"+id+"/evaluation", nil); s != 500 {
		t.Fatalf("%d %v", s, b)
	}

	out := logs.String()
	for _, leak := range []string{canaryPR, canaryTurn, canaryEmail, "auth_tokens/test"} {
		if strings.Contains(out, leak) {
			t.Errorf("log contains %q:\n%s", leak, out)
		}
	}
	// 構造化ログとして、リクエストと内部エラーは出ている。
	for _, want := range []string{`"msg":"request"`, `"status":500`, `"duration_ms":`, `"msg":"internal error"`} {
		if !strings.Contains(out, want) {
			t.Errorf("log missing %s:\n%s", want, out)
		}
	}
}

// 全データ削除(S-8)で、文字起こし・評価・プロフィールのスナップショットを含むセッションが API から見えなくなる。
// 録音の行が消える場合は、R2 のオブジェクトも削除する(キーはログに出さない)。
func TestDeleteAllData_RemovesSessionDataAndRecordingObjects(t *testing.T) {
	var logs bytes.Buffer
	storage := &r2mock.StorageMock{DeleteFunc: func(context.Context, string) error { return nil }}
	e := setupWith(t, realClock, &logs, api.WithStorage(storage))
	e.do(t, "PUT", "/api/profile", profileBody)
	s, b := e.do(t, "POST", "/api/sessions", map[string]any{"skillId": e.standard.ID})
	if s != 201 {
		t.Fatalf("%d %v", s, b)
	}
	id := b["sessionId"].(string)
	now := time.Now().UTC()
	e.do(t, "POST", "/api/sessions/"+id+"/transcript", map[string]any{
		"status": "completed", "endedAt": now.Add(time.Minute).Format(time.RFC3339Nano),
		"turns": []any{map[string]any{"seq": 0, "speaker": "candidate", "text": "発話", "spokenAt": now.Format(time.RFC3339Nano)}},
	})
	if s, b := e.do(t, "POST", "/api/sessions/"+id+"/evaluation", nil); s != 201 {
		t.Fatalf("%d %v", s, b)
	}
	if _, err := e.st.CreateRecording(t.Context(), id, "recordings/secret-key.webm", now.Add(time.Hour)); err != nil {
		t.Fatal(err)
	}

	if s, _ := e.do(t, "DELETE", "/api/data?confirm=delete-all", nil); s != 204 {
		t.Fatalf("status %d", s)
	}
	if s, b := e.do(t, "GET", "/api/sessions/"+id, nil); s != 404 {
		t.Errorf("session remains: %d %v", s, b)
	}
	if s, b := e.do(t, "GET", "/api/usage", nil); s != 200 || b["sessionCount"] != 0.0 {
		t.Errorf("usage remains: %d %v", s, b)
	}
	if calls := storage.DeleteCalls(); len(calls) != 1 || calls[0].Key != "recordings/secret-key.webm" {
		t.Errorf("deleted objects = %+v", calls)
	}
	out := logs.String()
	if strings.Contains(out, "secret-key") {
		t.Errorf("object key leaked: %s", out)
	}
}

func TestResponses_AreNotCacheable(t *testing.T) {
	e := setup(t)
	for _, path := range []string{"/api/profile", "/api/usage", "/api/sessions"} {
		req := httptest.NewRequest("GET", path, nil)
		rec := httptest.NewRecorder()
		e.h.ServeHTTP(rec, req)
		if got := rec.Header().Get("Cache-Control"); got != "no-store" {
			t.Errorf("%s: Cache-Control = %q", path, got)
		}
	}
}
