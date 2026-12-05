package api

import (
	"encoding/json"

	"github.com/o-ga09/interview-gemini-live/internal/skill"
)

var scopeLabels = map[string]string{
	scopeWorkHistory: "職歴", scopeSkills: "スキル", scopeEducation: "学歴",
	scopeTarget: "志望先", scopeSelfPR: "自己 PR",
}

// profileView は面接官 AI に渡すプロフィール(選ばれた項目だけ)。セッションのスナップショットにもなる。
type profileView struct {
	WorkHistory []WorkHistoryItem `json:"workHistory,omitempty"`
	Skills      []string          `json:"skills,omitempty"`
	Education   []EducationItem   `json:"education,omitempty"`
	Target      *Target           `json:"target,omitempty"`
	SelfPR      string            `json:"selfPr,omitempty"`
}

// newProfileView は scopes に含まれる項目だけを取り出す。p が nil(プロフィール未使用)なら空。
func newProfileView(p *ProfileInput, scopes []string) profileView {
	var v profileView
	if p == nil {
		return v
	}
	for _, s := range scopes {
		switch s {
		case scopeWorkHistory:
			v.WorkHistory = p.WorkHistory
		case scopeSkills:
			v.Skills = p.Skills
		case scopeEducation:
			v.Education = p.Education
		case scopeTarget:
			if p.Target != (Target{}) {
				t := p.Target
				v.Target = &t
			}
		case scopeSelfPR:
			v.SelfPR = p.SelfPR
		}
	}
	return v
}

func (v profileView) has(scope string) bool {
	switch scope {
	case scopeWorkHistory:
		return len(v.WorkHistory) > 0
	case scopeSkills:
		return len(v.Skills) > 0
	case scopeEducation:
		return len(v.Education) > 0
	case scopeTarget:
		return v.Target != nil
	case scopeSelfPR:
		return v.SelfPR != ""
	}
	return false
}

// missingRequirement はスキルが必須とする項目のうち、プロフィールに無いものの表示名を返す(無ければ "")。
func missingRequirement(d skill.Definition, v profileView) string {
	for _, r := range d.Requirements {
		if r.Required && !v.has(r.Scope) {
			return scopeLabels[r.Scope]
		}
	}
	return ""
}

// buildSystemInstruction は Live API のシステムインストラクションを組み立てる(合成は skill.Compose)。
// 内容はブラウザへ返さない。Live プロキシがサーバー内で Vertex AI の setup に載せる。
func buildSystemInstruction(name string, d skill.Definition, v profileView) string {
	in := skill.ComposeInput{Name: name, Def: d}
	if prof, err := json.MarshalIndent(v, "", "  "); err == nil && string(prof) != "{}" {
		in.ProfileJSON = string(prof)
	}
	return skill.Compose(in)
}
