package api_test

import (
	"strings"
	"testing"
)

func TestSkillExportImport(t *testing.T) {
	e := setup(t)
	mine := func(slug, name, body string) {
		t.Helper()
		if s, b := e.do(t, "POST", "/api/skills", map[string]any{"slug": slug, "name": name, "body": body}); s != 201 {
			t.Fatalf("create %s: %d %v", slug, s, b)
		}
	}
	mine("mine-a", "自作 A", skillBody)
	mine("mine-b", "自作 B", skillBodyV2)

	t.Run("エクスポートは自作スキルだけ(標準は含めない)", func(t *testing.T) {
		s, b := e.do(t, "GET", "/api/skills/export", nil)
		if s != 200 || b["format"] != "interview-skills" || b["version"] != float64(1) {
			t.Fatalf("%d %v", s, b)
		}
		items := b["skills"].([]any)
		if len(items) != 2 {
			t.Fatalf("items = %v", items)
		}
		for _, it := range items {
			if slug := it.(map[string]any)["slug"]; slug == "standard-hr" {
				t.Errorf("standard skill exported: %v", slug)
			}
		}
	})

	t.Run("エクスポートしたものを、別の環境にそのまま取り込める", func(t *testing.T) {
		_, exported := e.do(t, "GET", "/api/skills/export", nil)
		other := setup(t)
		s, b := other.do(t, "POST", "/api/skills/import", exported)
		if s != 200 || b["created"] != float64(2) || b["updated"] != float64(0) {
			t.Fatalf("%d %v", s, b)
		}
		_, list := other.do(t, "GET", "/api/skills?kind=custom", nil)
		if got := len(list["items"].([]any)); got != 2 {
			t.Errorf("custom skills = %d", got)
		}
	})

	t.Run("同じ内容は変更なし、違う内容は新バージョン、標準と同じ slug はスキップ", func(t *testing.T) {
		req := map[string]any{"format": "interview-skills", "version": 1, "skills": []any{
			map[string]any{"slug": "mine-a", "name": "自作 A", "body": skillBody},
			map[string]any{"slug": "mine-b", "name": "自作 B(改)", "body": skillBodyV2},
			map[string]any{"slug": "standard-hr", "name": "乗っ取り", "body": skillBody},
			map[string]any{"slug": "mine-c", "name": "自作 C", "body": skillBody},
		}}
		s, b := e.do(t, "POST", "/api/skills/import", req)
		if s != 200 || b["created"] != float64(1) || b["updated"] != float64(1) || b["unchanged"] != float64(1) {
			t.Fatalf("%d %v", s, b)
		}
		if sk := b["skipped"].([]any); len(sk) != 1 || sk[0] != "standard-hr" {
			t.Errorf("skipped = %v", sk)
		}
		// 標準スキルは変わらない。
		_, list := e.do(t, "GET", "/api/skills?kind=standard", nil)
		if n := list["items"].([]any)[0].(map[string]any)["name"]; n != "人事面接" {
			t.Errorf("standard skill was modified: %v", n)
		}
	})

	t.Run("1 件でも不正なら、何も取り込まない", func(t *testing.T) {
		before := len(mustItems(t, e))
		req := map[string]any{"format": "interview-skills", "version": 1, "skills": []any{
			map[string]any{"slug": "mine-ok", "name": "OK", "body": skillBody},
			map[string]any{"slug": "mine-bad", "name": "NG", "body": "{"},
		}}
		s, b := e.do(t, "POST", "/api/skills/import", req)
		wantError(t, s, b, 400, "invalid_request")
		if !strings.Contains(b["message"].(string), "skills[1]") {
			t.Errorf("message = %v", b["message"])
		}
		if after := len(mustItems(t, e)); after != before {
			t.Errorf("skills changed: %d -> %d", before, after)
		}
	})

	t.Run("形式違い・重複・不正な slug は 400", func(t *testing.T) {
		item := map[string]any{"slug": "dup", "name": "n", "body": skillBody}
		for name, req := range map[string]map[string]any{
			"形式違い":     {"format": "other", "version": 1, "skills": []any{}},
			"バージョン違い":  {"format": "interview-skills", "version": 2, "skills": []any{}},
			"slug 重複":  {"format": "interview-skills", "version": 1, "skills": []any{item, item}},
			"不正な slug": {"format": "interview-skills", "version": 1, "skills": []any{map[string]any{"slug": "Bad Slug", "name": "n", "body": skillBody}}},
		} {
			s, b := e.do(t, "POST", "/api/skills/import", req)
			if s != 400 {
				t.Errorf("%s: %d %v", name, s, b)
			}
		}
	})

	t.Run("空のファイルは何も作らず成功する", func(t *testing.T) {
		s, b := e.do(t, "POST", "/api/skills/import", map[string]any{"format": "interview-skills", "version": 1, "skills": []any{}})
		if s != 200 || b["created"] != float64(0) {
			t.Errorf("%d %v", s, b)
		}
	})
}

func mustItems(t *testing.T, e *env) []any {
	t.Helper()
	_, b := e.do(t, "GET", "/api/skills", nil)
	return b["items"].([]any)
}
