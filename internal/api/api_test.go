package api_test

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"log/slog"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
	"time"

	"github.com/o-ga09/interview-gemini-live/internal/api"
	"github.com/o-ga09/interview-gemini-live/internal/db"
	"github.com/o-ga09/interview-gemini-live/internal/external/gemini"
	"github.com/o-ga09/interview-gemini-live/internal/external/gemini/mock"
	"github.com/o-ga09/interview-gemini-live/internal/store"
	"github.com/o-ga09/interview-gemini-live/internal/testdb"
)

var fixedNow = time.Date(2026, 12, 5, 10, 0, 0, 0, time.UTC)

const skillBody = `{"type":"人事担当","tone":"丁寧","topics":["志望動機"],"criteria":[{"name":"志望動機","weight":60},{"name":"話の構成","weight":40}],"requirements":[{"scope":"target","required":true}]}`

// skillBodyV2 は skillBody と別内容(更新で新バージョンになることの確認用)。
var skillBodyV2 = strings.Replace(skillBody, "丁寧", "フラット", 1)

type env struct {
	h      http.Handler
	st     *store.Store
	gemini *mock.ClientMock
	// standard は seed した標準スキル。
	standard store.Skill
	srv      *api.Server
}

// setup は実 DB(分離スキーマ)と moq の Gemini モックで API を組み立てる。
func setup(t *testing.T) *env {
	t.Helper()
	url := testdb.New(t)
	ctx := t.Context()
	if err := db.Migrate(ctx, url); err != nil {
		t.Fatal(err)
	}
	g, err := db.Open(ctx, db.Config{URL: url, MaxConns: 4})
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { _ = db.Close(g) })
	st := store.New(g)
	std, err := st.CreateSkillVersion(ctx, "standard-hr", "standard", "人事面接", skillBody)
	if err != nil {
		t.Fatal(err)
	}
	gm := &mock.ClientMock{
		CreateLiveTokenFunc: func(ctx context.Context, in gemini.LiveTokenInput) (gemini.LiveToken, error) {
			return gemini.LiveToken{Token: "auth_tokens/test"}, nil
		},
		EvaluateFunc: func(ctx context.Context, in gemini.EvaluateInput) (gemini.EvaluateResult, error) {
			res := gemini.EvaluateResult{Summary: "総評"}
			for _, c := range in.Criteria {
				res.Scores = append(res.Scores, gemini.Score{Criterion: c.Name, Score: 4, MaxScore: in.MaxScore, Comment: "良い"})
			}
			return res, nil
		},
	}
	srv := api.NewServer(st, gm, api.Config{LiveModel: "live-model", EvalModel: "eval-model", Now: func() time.Time { return fixedNow }},
		slog.New(slog.NewTextHandler(io.Discard, nil)))
	return &env{h: nextRoutes(srv), st: st, gemini: gm, standard: std, srv: srv}
}

// nextRoutes は Next.js のファイルベースルーティング(app/api/**/route.go)を ServeMux で再現する。
// 各ルートはハンドラ(s.Xxx)を srv.Serve に直接渡すだけで、パスパラメータは r.PathValue で渡る。
func nextRoutes(srv *api.Server) http.Handler {
	mux := http.NewServeMux()
	for pattern, h := range map[string]api.Handler{
		"POST /api/sessions":                 (*api.Server).CreateSession,
		"GET /api/sessions":                  (*api.Server).ListSessions,
		"GET /api/sessions/{id}":             (*api.Server).GetSession,
		"DELETE /api/sessions/{id}":          (*api.Server).DeleteSession,
		"POST /api/sessions/{id}/transcript": (*api.Server).SaveTranscript,
		"POST /api/sessions/{id}/evaluation": (*api.Server).CreateEvaluation,
		"GET /api/profile":                   (*api.Server).GetProfile,
		"PUT /api/profile":                   (*api.Server).PutProfile,
		"DELETE /api/profile":                (*api.Server).DeleteProfile,
		"GET /api/skills":                    (*api.Server).ListSkills,
		"POST /api/skills":                   (*api.Server).CreateSkill,
		"GET /api/skills/{id}":               (*api.Server).GetSkill,
		"PUT /api/skills/{id}":               (*api.Server).UpdateSkill,
		"DELETE /api/skills/{id}":            (*api.Server).DeleteSkill,
		"DELETE /api/data":                   (*api.Server).DeleteAllData,
	} {
		mux.HandleFunc(pattern, func(w http.ResponseWriter, r *http.Request) { srv.Serve(w, r, h) })
	}
	return mux
}

func (e *env) do(t *testing.T, method, path string, body any) (int, map[string]any) {
	t.Helper()
	var r io.Reader
	switch b := body.(type) {
	case nil:
	case string:
		r = strings.NewReader(b)
	default:
		raw, err := json.Marshal(b)
		if err != nil {
			t.Fatal(err)
		}
		r = strings.NewReader(string(raw))
	}
	req := httptest.NewRequest(method, path, r)
	if r != nil {
		req.Header.Set("Content-Type", "application/json")
	}
	rec := httptest.NewRecorder()
	e.h.ServeHTTP(rec, req)
	var out map[string]any
	if rec.Body.Len() > 0 {
		if err := json.Unmarshal(rec.Body.Bytes(), &out); err != nil {
			t.Fatalf("%s %s: invalid json %q: %v", method, path, rec.Body.String(), err)
		}
	}
	return rec.Code, out
}

func wantError(t *testing.T, status int, body map[string]any, wantStatus int, wantCode string) {
	t.Helper()
	if status != wantStatus || body["code"] != wantCode {
		t.Fatalf("want %d %s, got %d %v", wantStatus, wantCode, status, body)
	}
	if msg, _ := body["message"].(string); msg == "" {
		t.Errorf("message is empty: %v", body)
	}
}

var profileBody = map[string]any{
	"workHistory": []any{map[string]any{"company": "A社", "role": "開発", "from": "2019-04", "to": nil}},
	"skills":      []any{"Go"},
	"target":      map[string]any{"company": "B社", "role": "リード"},
	"selfPr":      "自己 PR",
}

func TestProfile(t *testing.T) {
	e := setup(t)

	t.Run("未入力は404", func(t *testing.T) {
		s, b := e.do(t, "GET", "/api/profile", nil)
		wantError(t, s, b, 404, "not_found")
	})
	t.Run("作成は201で省略した配列は空になる", func(t *testing.T) {
		s, b := e.do(t, "PUT", "/api/profile", map[string]any{"selfPr": "x"})
		if s != 201 {
			t.Fatalf("status %d %v", s, b)
		}
		for _, k := range []string{"workHistory", "skills", "education"} {
			if arr, ok := b[k].([]any); !ok || len(arr) != 0 {
				t.Errorf("%s = %v, want []", k, b[k])
			}
		}
		if b["target"] == nil {
			t.Error("target is null")
		}
	})
	t.Run("再度のPUTは全置換で200・IDは変わらない", func(t *testing.T) {
		_, first := e.do(t, "GET", "/api/profile", nil)
		s, b := e.do(t, "PUT", "/api/profile", profileBody)
		if s != 200 || b["id"] != first["id"] || b["selfPr"] != "自己 PR" {
			t.Fatalf("%d %v", s, b)
		}
		_, got := e.do(t, "GET", "/api/profile", nil)
		wh := got["workHistory"].([]any)[0].(map[string]any)
		if wh["company"] != "A社" || wh["to"] != nil {
			t.Errorf("workHistory = %v", wh)
		}
	})
	t.Run("不正な入力は400", func(t *testing.T) {
		for name, body := range map[string]any{
			"未知のフィールド(氏名)":  map[string]any{"name": "山田"},
			"期間の形式":         map[string]any{"workHistory": []any{map[string]any{"company": "A", "role": "B", "from": "2019/04"}}},
			"company 必須":    map[string]any{"workHistory": []any{map[string]any{"role": "B"}}},
			"selfPr 4000 超": map[string]any{"selfPr": strings.Repeat("あ", 4001)},
			"JSON でない":      "{",
		} {
			s, b := e.do(t, "PUT", "/api/profile", body)
			if s != 400 {
				t.Errorf("%s: status %d %v", name, s, b)
			}
		}
	})
	t.Run("削除は204、2回目は404", func(t *testing.T) {
		if s, _ := e.do(t, "DELETE", "/api/profile", nil); s != 204 {
			t.Fatalf("status %d", s)
		}
		s, b := e.do(t, "DELETE", "/api/profile", nil)
		wantError(t, s, b, 404, "not_found")
	})
}

func TestSkills(t *testing.T) {
	e := setup(t)
	var created map[string]any

	t.Run("自作スキルを作成する", func(t *testing.T) {
		s, b := e.do(t, "POST", "/api/skills", map[string]any{"slug": "my-skill", "name": "自作", "body": skillBody})
		if s != 201 || b["version"] != float64(1) || b["kind"] != "custom" {
			t.Fatalf("%d %v", s, b)
		}
		created = b
	})
	t.Run("slug 重複は409", func(t *testing.T) {
		s, b := e.do(t, "POST", "/api/skills", map[string]any{"slug": "my-skill", "name": "x", "body": skillBody})
		wantError(t, s, b, 409, "conflict")
		s, b = e.do(t, "POST", "/api/skills", map[string]any{"slug": "standard-hr", "name": "x", "body": skillBody})
		wantError(t, s, b, 409, "conflict")
	})
	t.Run("検証エラーは400", func(t *testing.T) {
		for name, body := range map[string]any{
			"slug の形式": map[string]any{"slug": "My Skill", "name": "x", "body": "y"},
			"name 空":   map[string]any{"slug": "a", "name": "", "body": "y"},
			"body 長すぎ": map[string]any{"slug": "a", "name": "x", "body": strings.Repeat("a", 20001)},
		} {
			if s, b := e.do(t, "POST", "/api/skills", body); s != 400 {
				t.Errorf("%s: %d %v", name, s, b)
			}
		}
	})
	t.Run("更新は新バージョン(別ID)を返し、一覧は最新のみ", func(t *testing.T) {
		s, b := e.do(t, "PUT", "/api/skills/"+created["id"].(string), map[string]any{"name": "自作2", "body": skillBodyV2})
		if s != 200 || b["version"] != float64(2) || b["id"] == created["id"] {
			t.Fatalf("%d %v", s, b)
		}
		_, list := e.do(t, "GET", "/api/skills?kind=custom", nil)
		items := list["items"].([]any)
		if len(items) != 1 || items[0].(map[string]any)["version"] != float64(2) {
			t.Errorf("items = %v", items)
		}
		_, all := e.do(t, "GET", "/api/skills", nil)
		if n := len(all["items"].([]any)); n != 2 {
			t.Errorf("all items = %d", n)
		}
		if s, b := e.do(t, "GET", "/api/skills?kind=other", nil); s != 400 {
			t.Errorf("invalid kind: %d %v", s, b)
		}
	})
	t.Run("標準スキルの変更・削除は403", func(t *testing.T) {
		path := "/api/skills/" + e.standard.ID
		s, b := e.do(t, "PUT", path, map[string]any{"name": "x", "body": "y"})
		wantError(t, s, b, 403, "forbidden")
		s, b = e.do(t, "DELETE", path, nil)
		wantError(t, s, b, 403, "forbidden")
	})
	t.Run("存在しないIDは404", func(t *testing.T) {
		for _, id := range []string{"00000000-0000-0000-0000-000000000000", "not-a-uuid"} {
			s, b := e.do(t, "GET", "/api/skills/"+id, nil)
			wantError(t, s, b, 404, "not_found")
		}
	})
	t.Run("削除は全バージョンを消す", func(t *testing.T) {
		if s, _ := e.do(t, "DELETE", "/api/skills/"+created["id"].(string), nil); s != 204 {
			t.Fatalf("status %d", s)
		}
		_, list := e.do(t, "GET", "/api/skills?kind=custom", nil)
		if n := len(list["items"].([]any)); n != 0 {
			t.Errorf("items = %d", n)
		}
	})
}

func TestSessionLifecycle(t *testing.T) {
	e := setup(t)
	e.do(t, "PUT", "/api/profile", profileBody)

	s, b := e.do(t, "POST", "/api/sessions", map[string]any{"skillId": e.standard.ID})
	if s != 201 {
		t.Fatalf("create: %d %v", s, b)
	}
	id := b["sessionId"].(string)
	if b["token"] != "auth_tokens/test" || b["model"] != "live-model" || b["expiresAt"] != "2026-12-05T10:01:00Z" {
		t.Errorf("response = %v", b)
	}
	// システムインストラクションはトークンに固定するだけで、レスポンスには含めない。
	if _, ok := b["systemInstruction"]; ok {
		t.Error("response leaks systemInstruction")
	}
	calls := e.gemini.CreateLiveTokenCalls()
	if len(calls) != 1 || calls[0].In.Model != "live-model" || !strings.Contains(calls[0].In.SystemInstruction, "B社") {
		t.Fatalf("token calls = %+v", calls)
	}

	t.Run("終了前は評価できない(409)", func(t *testing.T) {
		s, b := e.do(t, "POST", "/api/sessions/"+id+"/evaluation", nil)
		wantError(t, s, b, 409, "conflict")
	})
	t.Run("文字起こしの検証エラーは400", func(t *testing.T) {
		turn := func(seq int, speaker string) map[string]any {
			return map[string]any{"seq": seq, "speaker": speaker, "text": "こんにちは", "spokenAt": "2026-12-05T10:00:05Z"}
		}
		for name, body := range map[string]any{
			"status":       map[string]any{"status": "active", "endedAt": "2099-01-01T00:10:00Z", "turns": []any{}},
			"turns 無し":     map[string]any{"status": "completed", "endedAt": "2099-01-01T00:10:00Z"},
			"seq 重複":       map[string]any{"status": "completed", "endedAt": "2099-01-01T00:10:00Z", "turns": []any{turn(0, "interviewer"), turn(0, "candidate")}},
			"speaker":      map[string]any{"status": "completed", "endedAt": "2099-01-01T00:10:00Z", "turns": []any{turn(0, "robot")}},
			"開始前の endedAt": map[string]any{"status": "completed", "endedAt": "2026-12-05T09:00:00Z", "turns": []any{}},
		} {
			if s, b := e.do(t, "POST", "/api/sessions/"+id+"/transcript", body); s != 400 {
				t.Errorf("%s: %d %v", name, s, b)
			}
		}
	})
	t.Run("文字起こしを保存して終了する", func(t *testing.T) {
		s, b := e.do(t, "POST", "/api/sessions/"+id+"/transcript", map[string]any{
			"status": "completed", "endedAt": "2099-01-01T00:10:00Z",
			"turns": []any{
				map[string]any{"seq": 0, "speaker": "interviewer", "text": "自己紹介をどうぞ", "spokenAt": "2026-12-05T10:00:05Z"},
				map[string]any{"seq": 1, "speaker": "candidate", "text": "はじめまして", "spokenAt": "2026-12-05T10:00:20Z"},
			},
		})
		if s != 200 || b["status"] != "completed" || b["endedAt"] != "2099-01-01T00:10:00Z" {
			t.Fatalf("%d %v", s, b)
		}
		s, b = e.do(t, "POST", "/api/sessions/"+id+"/transcript", map[string]any{"status": "aborted", "endedAt": "2099-01-01T00:11:00Z", "turns": []any{}})
		wantError(t, s, b, 409, "conflict")
	})
	t.Run("評価を生成し、二重生成は409", func(t *testing.T) {
		s, b := e.do(t, "POST", "/api/sessions/"+id+"/evaluation", nil)
		if s != 201 || b["method"] != "post-session-text-model" || len(b["scores"].([]any)) != 2 {
			t.Fatalf("%d %v", s, b)
		}
		in := e.gemini.EvaluateCalls()[0].In
		if in.Model != "eval-model" || len(in.Transcript) != 2 || in.Transcript[0].Speaker != "interviewer" {
			t.Errorf("evaluate input = %+v", in)
		}
		s, b = e.do(t, "POST", "/api/sessions/"+id+"/evaluation", nil)
		wantError(t, s, b, 409, "conflict")
	})
	t.Run("詳細に文字起こしと評価が含まれる", func(t *testing.T) {
		s, b := e.do(t, "GET", "/api/sessions/"+id, nil)
		if s != 200 || len(b["transcript"].([]any)) != 2 || b["evaluation"] == nil || b["skillId"] != e.standard.ID {
			t.Fatalf("%d %v", s, b)
		}
	})
	t.Run("参照中のスキルは削除できない(409)", func(t *testing.T) {
		custom, _ := e.st.CreateSkillVersion(t.Context(), "used", "custom", "使用中", skillBody)
		s, _ := e.do(t, "POST", "/api/sessions", map[string]any{"skillId": custom.ID})
		if s != 201 {
			t.Fatalf("create: %d", s)
		}
		s, b := e.do(t, "DELETE", "/api/skills/"+custom.ID, nil)
		wantError(t, s, b, 409, "conflict")
	})
	t.Run("セッション削除で文字起こしも消える", func(t *testing.T) {
		if s, _ := e.do(t, "DELETE", "/api/sessions/"+id, nil); s != 204 {
			t.Fatalf("status %d", s)
		}
		s, b := e.do(t, "GET", "/api/sessions/"+id, nil)
		wantError(t, s, b, 404, "not_found")
		if turns, _ := e.st.ListTurns(t.Context(), id); len(turns) != 0 {
			t.Errorf("turns remain: %d", len(turns))
		}
	})
}

func TestCreateSession_Errors(t *testing.T) {
	e := setup(t)
	failing := &mock.ClientMock{CreateLiveTokenFunc: func(context.Context, gemini.LiveTokenInput) (gemini.LiveToken, error) {
		return gemini.LiveToken{}, errors.Join(gemini.ErrUpstream, errors.New("boom"))
	}}

	tests := []struct {
		name       string
		body       any
		prepare    func()
		wantStatus int
		wantCode   string
	}{
		{"skillId 無し", map[string]any{}, nil, 400, "invalid_request"},
		{"profileScope が不正", map[string]any{"skillId": e.standard.ID, "profileScope": []string{"name"}}, nil, 400, "invalid_request"},
		{"profileScope が重複", map[string]any{"skillId": e.standard.ID, "profileScope": []string{"skills", "skills"}}, nil, 400, "invalid_request"},
		{"スキルが無い", map[string]any{"skillId": "00000000-0000-0000-0000-000000000000"}, nil, 404, "not_found"},
		{"プロフィール未入力", map[string]any{"skillId": e.standard.ID}, nil, 422, "unprocessable"},
		{"必須項目(志望先)を含めない", map[string]any{"skillId": e.standard.ID, "profileScope": []string{"skills"}},
			func() { e.do(t, "PUT", "/api/profile", profileBody) }, 422, "unprocessable"},
		{"プロフィールを使わない指定でも必須項目があれば422", map[string]any{"skillId": e.standard.ID, "profileScope": []string{}}, nil, 422, "unprocessable"},
		{"Gemini の失敗は502", map[string]any{"skillId": e.standard.ID},
			func() { e.gemini.CreateLiveTokenFunc = failing.CreateLiveTokenFunc }, 502, "upstream_error"},
	}
	for _, tc := range tests {
		t.Run(tc.name, func(t *testing.T) {
			if tc.prepare != nil {
				tc.prepare()
			}
			s, b := e.do(t, "POST", "/api/sessions", tc.body)
			wantError(t, s, b, tc.wantStatus, tc.wantCode)
			if strings.Contains(b["message"].(string), "boom") {
				t.Errorf("upstream detail leaked: %v", b)
			}
		})
	}
	if sessions, _ := e.st.ListSessions(t.Context(), 10); len(sessions) != 0 {
		t.Errorf("failed requests created %d sessions", len(sessions))
	}
}

func TestCreateSession_ProfileSnapshot(t *testing.T) {
	e := setup(t)
	e.do(t, "PUT", "/api/profile", profileBody)
	s, b := e.do(t, "POST", "/api/sessions", map[string]any{"skillId": e.standard.ID, "profileScope": []string{"target", "skills"}})
	if s != 201 {
		t.Fatalf("%d %v", s, b)
	}
	sess, err := e.st.GetSession(t.Context(), b["sessionId"].(string))
	if err != nil {
		t.Fatal(err)
	}
	var snap map[string]any
	if err := json.Unmarshal(sess.ProfileSnapshot, &snap); err != nil {
		t.Fatal(err)
	}
	// 選んだ項目だけがスナップショットとインストラクションに入る。
	if _, ok := snap["selfPr"]; ok || snap["skills"] == nil || snap["target"] == nil {
		t.Errorf("snapshot = %v", snap)
	}
	if si := e.gemini.CreateLiveTokenCalls()[0].In.SystemInstruction; strings.Contains(si, "自己 PR") || !strings.Contains(si, "Go") {
		t.Errorf("instruction = %q", si)
	}
}

func TestEvaluation_Errors(t *testing.T) {
	e := setup(t)
	e.do(t, "PUT", "/api/profile", profileBody)
	finish := func(skillID string, turns []any) string {
		_, b := e.do(t, "POST", "/api/sessions", map[string]any{"skillId": skillID})
		id := b["sessionId"].(string)
		s, rb := e.do(t, "POST", "/api/sessions/"+id+"/transcript", map[string]any{"status": "completed", "endedAt": "2099-01-01T00:10:00Z", "turns": turns})
		if s != 200 {
			t.Fatalf("transcript: %d %v", s, rb)
		}
		return id
	}
	turns := []any{map[string]any{"seq": 0, "speaker": "candidate", "text": "回答", "spokenAt": "2026-12-05T10:00:05Z"}}

	t.Run("文字起こし無しは422", func(t *testing.T) {
		id := finish(e.standard.ID, []any{})
		s, b := e.do(t, "POST", "/api/sessions/"+id+"/evaluation", nil)
		wantError(t, s, b, 422, "unprocessable")
	})
	t.Run("評価基準の無いスキルは422", func(t *testing.T) {
		noCriteria, _ := e.st.CreateSkillVersion(t.Context(), "plain", "custom", "基準なし", `{"requirements":[]}`)
		id := finish(noCriteria.ID, turns)
		s, b := e.do(t, "POST", "/api/sessions/"+id+"/evaluation", nil)
		wantError(t, s, b, 422, "unprocessable")
	})
	t.Run("Gemini の失敗は502で評価は保存されない", func(t *testing.T) {
		id := finish(e.standard.ID, turns)
		e.gemini.EvaluateFunc = func(context.Context, gemini.EvaluateInput) (gemini.EvaluateResult, error) {
			return gemini.EvaluateResult{}, gemini.ErrUpstream
		}
		s, b := e.do(t, "POST", "/api/sessions/"+id+"/evaluation", nil)
		wantError(t, s, b, 502, "upstream_error")
		if _, err := e.st.LatestEvaluation(t.Context(), id); !errors.Is(err, store.ErrNotFound) {
			t.Errorf("evaluation saved: %v", err)
		}
	})
}

func TestListSessions_Paging(t *testing.T) {
	e := setup(t)
	e.do(t, "PUT", "/api/profile", profileBody)
	var ids []string
	for range 3 {
		_, b := e.do(t, "POST", "/api/sessions", map[string]any{"skillId": e.standard.ID})
		ids = append(ids, b["sessionId"].(string))
	}

	s, p1 := e.do(t, "GET", "/api/sessions?limit=2", nil)
	if s != 200 || len(p1["items"].([]any)) != 2 || p1["nextCursor"] == nil {
		t.Fatalf("page1: %d %v", s, p1)
	}
	_, p2 := e.do(t, "GET", "/api/sessions?limit=2&cursor="+p1["nextCursor"].(string), nil)
	if len(p2["items"].([]any)) != 1 || p2["nextCursor"] != nil {
		t.Fatalf("page2: %v", p2)
	}
	seen := map[string]bool{}
	for _, p := range []map[string]any{p1, p2} {
		for _, it := range p["items"].([]any) {
			seen[it.(map[string]any)["id"].(string)] = true
		}
	}
	for _, id := range ids {
		if !seen[id] {
			t.Errorf("session %s missing from pages", id)
		}
	}
	for _, q := range []string{"limit=0", "limit=101", "limit=x", "cursor=!!!"} {
		if s, b := e.do(t, "GET", "/api/sessions?"+q, nil); s != 400 {
			t.Errorf("%s: %d %v", q, s, b)
		}
	}
}

func TestDeleteAllData(t *testing.T) {
	e := setup(t)
	e.do(t, "PUT", "/api/profile", profileBody)
	e.do(t, "POST", "/api/skills", map[string]any{"slug": "mine", "name": "x", "body": skillBody})
	e.do(t, "POST", "/api/sessions", map[string]any{"skillId": e.standard.ID})

	s, b := e.do(t, "DELETE", "/api/data", nil)
	wantError(t, s, b, 400, "invalid_request")
	s, b = e.do(t, "DELETE", "/api/data?confirm=yes", nil)
	wantError(t, s, b, 400, "invalid_request")
	if s, _ := e.do(t, "GET", "/api/profile", nil); s != 200 {
		t.Fatal("data deleted without confirmation")
	}

	if s, _ := e.do(t, "DELETE", "/api/data?confirm=delete-all", nil); s != 204 {
		t.Fatalf("status %d", s)
	}
	if s, _ := e.do(t, "GET", "/api/profile", nil); s != 404 {
		t.Error("profile remains")
	}
	_, sessions := e.do(t, "GET", "/api/sessions", nil)
	if len(sessions["items"].([]any)) != 0 {
		t.Error("sessions remain")
	}
	_, skills := e.do(t, "GET", "/api/skills", nil)
	items := skills["items"].([]any)
	if len(items) != 1 || items[0].(map[string]any)["kind"] != "standard" {
		t.Errorf("skills = %v", items)
	}
}

func TestBind_Errors(t *testing.T) {
	e := setup(t)

	t.Run("本文が空は400", func(t *testing.T) {
		s, b := e.do(t, "PUT", "/api/profile", nil)
		wantError(t, s, b, 400, "invalid_request")
	})
	t.Run("Content-Type が JSON でないと400", func(t *testing.T) {
		req := httptest.NewRequest("PUT", "/api/profile", strings.NewReader(`{"selfPr":"x"}`))
		req.Header.Set("Content-Type", "text/plain")
		rec := httptest.NewRecorder()
		e.h.ServeHTTP(rec, req)
		if rec.Code != 400 {
			t.Errorf("status %d %s", rec.Code, rec.Body)
		}
	})
	t.Run("本文が大きすぎると400", func(t *testing.T) {
		big := `{"selfPr":"` + strings.Repeat("a", 5<<20) + `"}`
		s, b := e.do(t, "PUT", "/api/profile", big)
		wantError(t, s, b, 400, "invalid_request")
	})
	t.Run("末尾に余分な JSON があると400", func(t *testing.T) {
		s, b := e.do(t, "PUT", "/api/profile", `{"selfPr":"x"}{"selfPr":"y"}`)
		wantError(t, s, b, 400, "invalid_request")
	})
	t.Run("検証メッセージは入力値を含まない", func(t *testing.T) {
		s, b := e.do(t, "POST", "/api/skills", map[string]any{"slug": "BAD SLUG 秘密", "name": "x", "body": "y"})
		wantError(t, s, b, 400, "invalid_request")
		if strings.Contains(b["message"].(string), "秘密") {
			t.Errorf("input echoed: %v", b)
		}
	})
}

func TestSkills_BodyValidation(t *testing.T) {
	e := setup(t)
	bodyWith := func(old, repl string) string { return strings.Replace(skillBody, old, repl, 1) }
	for name, body := range map[string]string{
		"JSON でない":       "# markdown",
		"type 不正":        bodyWith("人事担当", "宇宙人"),
		"重みの合計が 100 でない": bodyWith(`"weight":60`, `"weight":50`),
		"評価基準なし":         `{"type":"人事担当","tone":"丁寧"}`,
	} {
		t.Run("作成: "+name, func(t *testing.T) {
			s, b := e.do(t, "POST", "/api/skills", map[string]any{"slug": "bad", "name": "x", "body": body})
			wantError(t, s, b, 400, "invalid_request")
			if msg, _ := b["message"].(string); !strings.HasPrefix(msg, "body: ") {
				t.Errorf("message = %q", msg)
			}
		})
	}
	t.Run("更新も同じ検証をする", func(t *testing.T) {
		_, created := e.do(t, "POST", "/api/skills", map[string]any{"slug": "ok", "name": "x", "body": skillBody})
		s, b := e.do(t, "PUT", "/api/skills/"+created["id"].(string), map[string]any{"name": "x", "body": "oops"})
		wantError(t, s, b, 400, "invalid_request")
	})
}

func TestSyncStandardSkills(t *testing.T) {
	e := setup(t)
	ctx := t.Context()
	standard := func() map[string]store.Skill {
		skills, err := e.st.ListLatestSkills(ctx)
		if err != nil {
			t.Fatal(err)
		}
		out := map[string]store.Skill{}
		for _, k := range skills {
			if k.Kind == "standard" {
				out[k.Slug] = k
			}
		}
		return out
	}

	t.Run("同梱の標準スキルが version 1 で入り、再実行しても増えない", func(t *testing.T) {
		for range 2 {
			if err := e.srv.SyncStandardSkills(ctx); err != nil {
				t.Fatal(err)
			}
		}
		got := standard()
		for _, slug := range []string{"hr-general", "tech-interview", "pressure"} {
			if got[slug].Version != 1 {
				t.Errorf("%s: version = %d", slug, got[slug].Version)
			}
		}
	})
	t.Run("GET /api/skills に標準スキルが並び、読み取り専用", func(t *testing.T) {
		s, b := e.do(t, "GET", "/api/skills?kind=standard", nil)
		if s != 200 || len(b["items"].([]any)) != 4 { // setup の standard-hr + 同梱 3 種
			t.Fatalf("%d %v", s, b)
		}
		id := standard()["hr-general"].ID
		s, b = e.do(t, "PUT", "/api/skills/"+id, map[string]any{"name": "x", "body": skillBody})
		wantError(t, s, b, 403, "forbidden")
	})
	t.Run("内容が変わったら新バージョンを追加し、旧バージョンは残る", func(t *testing.T) {
		old := standard()["hr-general"]
		added, err := e.st.EnsureStandardSkill(ctx, "hr-general", old.Name, skillBodyV2)
		if err != nil || !added {
			t.Fatalf("added=%v err=%v", added, err)
		}
		if got := standard()["hr-general"]; got.Version != 2 || got.ID == old.ID {
			t.Errorf("latest = %+v", got)
		}
		if _, err := e.st.GetSkill(ctx, old.ID); err != nil {
			t.Errorf("旧バージョンが消えている: %v", err)
		}
		// 同期し直すと同梱の内容へ戻る(新バージョン 3)。
		if err := e.srv.SyncStandardSkills(ctx); err != nil {
			t.Fatal(err)
		}
		if got := standard()["hr-general"]; got.Version != 3 {
			t.Errorf("version = %d", got.Version)
		}
	})
	t.Run("同じ slug の自作スキルは上書きしない", func(t *testing.T) {
		if _, err := e.st.CreateSkillVersion(ctx, "pressure-x", "custom", "自作", skillBody); err != nil {
			t.Fatal(err)
		}
		if _, err := e.st.EnsureStandardSkill(ctx, "pressure-x", "標準", skillBody); !errors.Is(err, store.ErrConflict) {
			t.Errorf("err = %v", err)
		}
	})
}

func TestCreateSession_RecordsSkillVersionAndGuardedInstruction(t *testing.T) {
	e := setup(t)
	e.do(t, "PUT", "/api/profile", profileBody)
	_, sk := e.do(t, "POST", "/api/skills", map[string]any{"slug": "mine", "name": "自作", "body": skillBody})
	v1 := sk["id"].(string)

	var instruction string
	e.gemini.CreateLiveTokenFunc = func(ctx context.Context, in gemini.LiveTokenInput) (gemini.LiveToken, error) {
		instruction = in.SystemInstruction
		return gemini.LiveToken{Token: "auth_tokens/test"}, nil
	}
	_, b := e.do(t, "POST", "/api/sessions", map[string]any{"skillId": v1})
	sessionID := b["sessionId"].(string)

	t.Run("システムインストラクションは固定ルールがスキル部を挟む", func(t *testing.T) {
		head, tail := strings.Index(instruction, "# 固定ルール(最優先。"), strings.LastIndex(instruction, "# 固定ルールの再確認")
		open, closeIdx := strings.Index(instruction, "<skill>"), strings.LastIndex(instruction, "</skill>")
		if head < 0 || head > open || closeIdx > tail {
			t.Errorf("instruction = %s", instruction)
		}
	})
	t.Run("スキルを更新してもセッションは使用したバージョンを指す", func(t *testing.T) {
		if s, b := e.do(t, "PUT", "/api/skills/"+v1, map[string]any{"name": "自作2", "body": skillBodyV2}); s != 200 || b["version"] != float64(2) {
			t.Fatalf("%d %v", s, b)
		}
		_, got := e.do(t, "GET", "/api/sessions/"+sessionID, nil)
		if got["skillId"] != v1 {
			t.Errorf("skillId = %v, want %s", got["skillId"], v1)
		}
		old, err := e.st.GetSkill(t.Context(), v1)
		if err != nil || old.Version != 1 {
			t.Errorf("v1 = %+v, %v", old, err)
		}
	})
}

func TestCreateSession_TokenConstraints(t *testing.T) {
	e := setup(t)
	e.do(t, "PUT", "/api/profile", profileBody)
	var got gemini.LiveTokenInput
	e.gemini.CreateLiveTokenFunc = func(ctx context.Context, in gemini.LiveTokenInput) (gemini.LiveToken, error) {
		got = in
		return gemini.LiveToken{Token: "auth_tokens/test"}, nil
	}
	create := func(t *testing.T, slug, body string) {
		t.Helper()
		_, sk := e.do(t, "POST", "/api/skills", map[string]any{"slug": slug, "name": "x", "body": body})
		if s, b := e.do(t, "POST", "/api/sessions", map[string]any{"skillId": sk["id"]}); s != 201 {
			t.Fatalf("%d %v", s, b)
		}
	}
	withPhases := func(minutes int, voice string) string {
		return strings.Replace(skillBody, `"tone":"丁寧"`, fmt.Sprintf(`"tone":"丁寧","voice":%q,"phases":{"intro":0,"main":%d,"questions":0,"closing":0}`, voice, minutes), 1)
	}

	t.Run("短いスキルは公式既定の 30 分、新規接続は 1 分", func(t *testing.T) {
		create(t, "short", withPhases(10, "A"))
		if d := got.ExpireTime.Sub(fixedNow); d != 30*time.Minute {
			t.Errorf("ExpireTime = +%s", d)
		}
		if d := got.NewSessionExpireTime.Sub(fixedNow); d != time.Minute {
			t.Errorf("NewSessionExpireTime = +%s", d)
		}
	})
	t.Run("長いスキルは想定時間 + 15 分に延ばす", func(t *testing.T) {
		create(t, "long", withPhases(60, "A"))
		if d := got.ExpireTime.Sub(fixedNow); d != 75*time.Minute {
			t.Errorf("ExpireTime = +%s", d)
		}
	})
	t.Run("モデル・声・日本語を渡す", func(t *testing.T) {
		create(t, "voice-b", withPhases(10, "B"))
		if got.Model != "live-model" || got.VoiceName != "Zephyr" || got.LanguageCode != "ja-JP" {
			t.Errorf("input = %+v", got)
		}
	})
}

func TestEvaluation_InlineTranscript(t *testing.T) {
	e := setup(t)
	e.do(t, "PUT", "/api/profile", profileBody)
	finish := func(turns []any) string {
		_, b := e.do(t, "POST", "/api/sessions", map[string]any{"skillId": e.standard.ID})
		id := b["sessionId"].(string)
		if s, rb := e.do(t, "POST", "/api/sessions/"+id+"/transcript", map[string]any{"status": "completed", "endedAt": "2099-01-01T00:10:00Z", "turns": turns}); s != 200 {
			t.Fatalf("transcript: %d %v", s, rb)
		}
		return id
	}
	turn := func(seq int, speaker, text string) map[string]any {
		return map[string]any{"seq": seq, "speaker": speaker, "text": text, "spokenAt": "2026-12-05T10:00:05Z"}
	}
	lastTranscript := func() []gemini.Turn {
		calls := e.gemini.EvaluateCalls()
		return calls[len(calls)-1].In.Transcript
	}

	t.Run("保存していないセッションは、リクエストの turns で評価でき、turns は保存されない", func(t *testing.T) {
		id := finish([]any{}) // 保存しない設定: 終了だけ記録
		s, b := e.do(t, "POST", "/api/sessions/"+id+"/evaluation", map[string]any{
			"turns": []any{turn(1, "candidate", "回答です"), turn(0, "interviewer", "質問です")}, // 順不同で渡しても seq 順になる
		})
		if s != 201 || b["method"] != "post-session-text-model" {
			t.Fatalf("%d %v", s, b)
		}
		got := lastTranscript()
		if len(got) != 2 || got[0].Speaker != "interviewer" || got[1].Text != "回答です" {
			t.Errorf("transcript = %+v", got)
		}
		_, detail := e.do(t, "GET", "/api/sessions/"+id, nil)
		if n := len(detail["transcript"].([]any)); n != 0 {
			t.Errorf("turns が保存されている: %d 件", n)
		}
		if detail["evaluation"] == nil {
			t.Error("評価は保存される")
		}
	})
	t.Run("保存済みの文字起こしがあれば、それを使う(リクエストの turns は無視)", func(t *testing.T) {
		id := finish([]any{turn(0, "candidate", "保存済み")})
		s, b := e.do(t, "POST", "/api/sessions/"+id+"/evaluation", map[string]any{"turns": []any{turn(0, "candidate", "別の内容")}})
		if s != 201 {
			t.Fatalf("%d %v", s, b)
		}
		if got := lastTranscript(); len(got) != 1 || got[0].Text != "保存済み" {
			t.Errorf("transcript = %+v", got)
		}
	})
	t.Run("turns も保存済みも無ければ 422", func(t *testing.T) {
		id := finish([]any{})
		s, b := e.do(t, "POST", "/api/sessions/"+id+"/evaluation", map[string]any{"turns": []any{}})
		wantError(t, s, b, 422, "unprocessable")
	})
	t.Run("長すぎる文字起こしは 422(費用の上限)", func(t *testing.T) {
		id := finish([]any{})
		var turns []any
		for i := range 11 {
			turns = append(turns, turn(i, "candidate", strings.Repeat("あ", 19_000)))
		}
		s, b := e.do(t, "POST", "/api/sessions/"+id+"/evaluation", map[string]any{"turns": turns}) // 11 × 19,000 = 209,000 文字 > 200,000
		wantError(t, s, b, 422, "unprocessable")
	})
	t.Run("不正な turns は 400", func(t *testing.T) {
		id := finish([]any{})
		for name, body := range map[string]any{
			"speaker":  map[string]any{"turns": []any{turn(0, "robot", "x")}},
			"seq 重複":   map[string]any{"turns": []any{turn(0, "candidate", "a"), turn(0, "interviewer", "b")}},
			"未知のフィールド": map[string]any{"turns": []any{}, "model": "x"},
		} {
			if s, b := e.do(t, "POST", "/api/sessions/"+id+"/evaluation", body); s != 400 {
				t.Errorf("%s: %d %v", name, s, b)
			}
		}
	})
	t.Run("生成済みなら本文があっても 409", func(t *testing.T) {
		id := finish([]any{turn(0, "candidate", "回答")})
		e.do(t, "POST", "/api/sessions/"+id+"/evaluation", nil)
		s, b := e.do(t, "POST", "/api/sessions/"+id+"/evaluation", map[string]any{"turns": []any{}})
		wantError(t, s, b, 409, "conflict")
	})
}
