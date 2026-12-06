package api_test

import (
	"context"
	"encoding/base64"
	"errors"
	"strings"
	"testing"

	"github.com/o-ga09/interview-gemini-live/internal/external/gemini"
)

func importReq(mime string, data []byte) map[string]any {
	return map[string]any{"mimeType": mime, "data": base64.StdEncoding.EncodeToString(data)}
}

func TestImportProfile(t *testing.T) {
	e := setup(t)
	var got gemini.ExtractProfileInput
	e.gemini.ExtractProfileFunc = func(_ context.Context, in gemini.ExtractProfileInput) (gemini.ProfileDraft, error) {
		got = in
		to := "2022-13" // 不正な日付
		return gemini.ProfileDraft{
			WorkHistory: []gemini.DraftWork{
				{Company: " A社 ", Role: "開発", From: "2019-04", To: &to, Achievements: []string{" 改善 ", ""}},
				{Company: "", Role: "会社が空の行は捨てる"},
				{Company: "B社", Role: "リード", From: "2022年4月"},
			},
			Skills:    []string{"Go", " ", "SQL"},
			Education: []gemini.DraftEducation{{School: "C大学", GraduatedOn: "2019-03"}, {School: ""}},
			Target:    gemini.DraftTarget{Company: "D社"},
			SelfPR:    strings.Repeat("あ", 5000),
		}, nil
	}

	s, b := e.do(t, "POST", "/api/profile/import", importReq("application/pdf", []byte("%PDF-1.7")))
	if s != 200 {
		t.Fatalf("%d %v", s, b)
	}
	t.Run("書類をそのまま Gemini に渡し、評価用のモデルを使う", func(t *testing.T) {
		if got.MimeType != "application/pdf" || string(got.Data) != "%PDF-1.7" || got.Model != "eval-model" {
			t.Errorf("input = %+v", got)
		}
	})
	t.Run("結果は保存できる形に整える(不正な行・日付は捨てる、長さを制限する)", func(t *testing.T) {
		work := b["workHistory"].([]any)
		if len(work) != 2 {
			t.Fatalf("workHistory = %v", work)
		}
		a := work[0].(map[string]any)
		if a["company"] != "A社" || a["from"] != "2019-04" || a["to"] != nil || len(a["achievements"].([]any)) != 1 {
			t.Errorf("work[0] = %v", a)
		}
		if _, hasFrom := work[1].(map[string]any)["from"]; hasFrom {
			t.Errorf("invalid date must be dropped: %v", work[1])
		}
		if skills := b["skills"].([]any); len(skills) != 2 {
			t.Errorf("skills = %v", skills)
		}
		if edu := b["education"].([]any); len(edu) != 1 {
			t.Errorf("education = %v", edu)
		}
		if n := len([]rune(b["selfPr"].(string))); n != 4000 {
			t.Errorf("selfPr length = %d", n)
		}
	})
	t.Run("そのまま PUT /api/profile で保存できる", func(t *testing.T) {
		if st, body := e.do(t, "PUT", "/api/profile", b); st != 201 {
			t.Errorf("PUT: %d %v", st, body)
		}
	})
	t.Run("取り込みだけでは保存されない", func(t *testing.T) {
		e2 := setup(t)
		e2.gemini.ExtractProfileFunc = e.gemini.ExtractProfileFunc
		e2.do(t, "POST", "/api/profile/import", importReq("text/plain", []byte("職務経歴")))
		if st, _ := e2.do(t, "GET", "/api/profile", nil); st != 404 {
			t.Errorf("profile must not be saved: %d", st)
		}
	})
}

func TestImportProfile_Errors(t *testing.T) {
	e := setup(t)
	called := false
	e.gemini.ExtractProfileFunc = func(context.Context, gemini.ExtractProfileInput) (gemini.ProfileDraft, error) {
		called = true
		return gemini.ProfileDraft{}, nil
	}
	big := make([]byte, 5<<19+1)
	tests := []struct {
		name       string
		body       map[string]any
		wantStatus int
	}{
		{"対応しない形式", importReq("image/png", []byte("x")), 400},
		{"base64 でない", map[string]any{"mimeType": "text/plain", "data": "!!!"}, 400},
		{"空のファイル", map[string]any{"mimeType": "text/plain", "data": " "}, 400},
		{"大きすぎる", importReq("application/pdf", big), 400},
		{"UTF-8 でないテキスト", importReq("text/plain", []byte{0xff, 0xfe, 0x00}), 400},
	}
	for _, tc := range tests {
		t.Run(tc.name, func(t *testing.T) {
			if s, b := e.do(t, "POST", "/api/profile/import", tc.body); s != tc.wantStatus {
				t.Errorf("%d %v", s, b)
			}
		})
	}
	if called {
		t.Error("Gemini must not be called for invalid input")
	}

	t.Run("Gemini の失敗は 502(本文を含めない)", func(t *testing.T) {
		e.gemini.ExtractProfileFunc = func(context.Context, gemini.ExtractProfileInput) (gemini.ProfileDraft, error) {
			return gemini.ProfileDraft{}, errors.Join(gemini.ErrUpstream, errors.New("boom"))
		}
		s, b := e.do(t, "POST", "/api/profile/import", importReq("text/plain", []byte("秘密の職務経歴")))
		wantError(t, s, b, 502, "upstream_error")
		if strings.Contains(b["message"].(string), "秘密") {
			t.Errorf("message = %v", b["message"])
		}
	})
}
