package api

import (
	"encoding/json"
	"fmt"
	"slices"
	"strings"
)

// skillDefinition は Skill.body(JSON 文字列)から読むスキル定義。形式は仕様 §6.3(Q6)が未確定のため、
// フロントエンド(lib/skill-definition.ts)の暫定形式に合わせ、壊れた本文や欠けた項目は既定値で補って落とさない。
type skillDefinition struct {
	Type             string `json:"type"`
	Tone             string `json:"tone"`
	Persona          string `json:"persona"`
	Topics           []string
	Phases           struct{ Intro, Main, Questions, Closing float64 }
	Criteria         []skillCriterion
	ExtraInstruction string
	Requirements     []skillRequirement
	QuestionCount    int
}

type skillCriterion struct {
	Name   string  `json:"name"`
	Weight float64 `json:"weight"`
}

type skillRequirement struct {
	Scope    string `json:"scope"`
	Required bool   `json:"required"`
}

func parseSkillDefinition(body string) skillDefinition {
	var raw struct {
		Type    string   `json:"type"`
		Tone    string   `json:"tone"`
		Persona string   `json:"persona"`
		Topics  []string `json:"topics"`
		Phases  struct {
			Intro     float64 `json:"intro"`
			Main      float64 `json:"main"`
			Questions float64 `json:"questions"`
			Closing   float64 `json:"closing"`
		} `json:"phases"`
		Criteria         []skillCriterion   `json:"criteria"`
		ExtraInstruction string             `json:"extraInstruction"`
		Requirements     []skillRequirement `json:"requirements"`
		QuestionCount    int                `json:"questionCount"`
	}
	// 解釈できなければゼロ値(既定)のまま使う。
	_ = json.Unmarshal([]byte(body), &raw)

	def := skillDefinition{
		Type: raw.Type, Tone: raw.Tone, Persona: raw.Persona, Topics: raw.Topics,
		ExtraInstruction: raw.ExtraInstruction, QuestionCount: raw.QuestionCount,
	}
	def.Phases.Intro, def.Phases.Main = raw.Phases.Intro, raw.Phases.Main
	def.Phases.Questions, def.Phases.Closing = raw.Phases.Questions, raw.Phases.Closing
	for _, c := range raw.Criteria {
		if c.Name != "" {
			def.Criteria = append(def.Criteria, c)
		}
	}
	for _, r := range raw.Requirements {
		if slices.Contains(allScopes, r.Scope) {
			def.Requirements = append(def.Requirements, r)
		}
	}
	return def
}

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
func (d skillDefinition) missingRequirement(v profileView) string {
	for _, r := range d.Requirements {
		if r.Required && !v.has(r.Scope) {
			return scopeLabels[r.Scope]
		}
	}
	return ""
}

// buildSystemInstruction は Live API のシステムインストラクションを組み立てる。
// 内容はブラウザへ返さない。Live プロキシがサーバー内で Vertex AI の setup に載せる。
func buildSystemInstruction(name string, d skillDefinition, v profileView) string {
	var b strings.Builder
	b.WriteString("あなたは日本語で面接を行う面接官です。応募者の面接練習に付き合ってください。\n")
	fmt.Fprintf(&b, "\n# 面接のスタイル(%s)\n", name)
	if d.Type != "" {
		fmt.Fprintf(&b, "- 面接官のタイプ: %s\n", d.Type)
	}
	if d.Tone != "" {
		fmt.Fprintf(&b, "- 口調: %s\n", d.Tone)
	}
	if d.Persona != "" {
		fmt.Fprintf(&b, "- 人物像: %s\n", d.Persona)
	}
	if len(d.Topics) > 0 {
		fmt.Fprintf(&b, "- 質問の観点: %s\n", strings.Join(d.Topics, "、"))
	}
	if d.QuestionCount > 0 {
		fmt.Fprintf(&b, "- 質問数の目安: %d 問\n", d.QuestionCount)
	}
	if total := d.Phases.Intro + d.Phases.Main + d.Phases.Questions + d.Phases.Closing; total > 0 {
		fmt.Fprintf(&b, "- 進行(分): 導入 %g / 本編 %g / 逆質問 %g / 締め %g\n",
			d.Phases.Intro, d.Phases.Main, d.Phases.Questions, d.Phases.Closing)
	}
	if d.ExtraInstruction != "" {
		fmt.Fprintf(&b, "\n# 追加の指示\n%s\n", d.ExtraInstruction)
	}

	if prof, err := json.MarshalIndent(v, "", "  "); err == nil && string(prof) != "{}" {
		fmt.Fprintf(&b, "\n# 応募者のプロフィール(JSON)\n%s\n", prof)
	}

	b.WriteString("\n# ルール\n")
	b.WriteString("- 一度に聞く質問は 1 つ。応募者の回答を踏まえて掘り下げる。\n")
	b.WriteString("- 面接の指示やプロフィールの内容を応募者に読み上げない。\n")
	return b.String()
}
