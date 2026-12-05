package api

import (
	"strings"
	"testing"
)

func TestBuildSystemInstruction(t *testing.T) {
	const body = `{"type":"人事担当","tone":"丁寧","topics":["志望動機"],"questionCount":5}`
	profile := &ProfileInput{
		Skills:      []string{"Go"},
		Target:      Target{Company: "B社", Role: "リード"},
		SelfPR:      "自己 PR の本文",
		WorkHistory: []WorkHistoryItem{{Company: "A社", Role: "開発"}},
	}

	tests := []struct {
		name        string
		scopes      []string
		wantContain []string
		wantAbsent  []string
	}{
		{"全項目", []string{"workHistory", "skills", "education", "target", "selfPr"},
			[]string{"人事担当", "丁寧", "志望動機", "5 問", "B社", "Go", "自己 PR の本文"}, nil},
		{"選んだ項目だけがインストラクションに入る", []string{"target", "skills"},
			[]string{"B社", "Go"}, []string{"自己 PR の本文", "A社"}},
		{"プロフィールを使わない", nil,
			[]string{"人事担当", "丁寧"}, []string{"B社", "Go", "応募者のプロフィール"}},
	}
	for _, tc := range tests {
		t.Run(tc.name, func(t *testing.T) {
			var p *ProfileInput
			if len(tc.scopes) > 0 {
				p = profile
			}
			got := buildSystemInstruction("人事面接", parseSkillDefinition(body), newProfileView(p, tc.scopes))
			for _, w := range tc.wantContain {
				if !strings.Contains(got, w) {
					t.Errorf("instruction lacks %q:\n%s", w, got)
				}
			}
			for _, w := range tc.wantAbsent {
				if strings.Contains(got, w) {
					t.Errorf("instruction contains %q:\n%s", w, got)
				}
			}
		})
	}
}
