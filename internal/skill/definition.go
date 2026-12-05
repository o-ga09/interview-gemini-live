// Package skill はスキル(面接官 AI の振る舞いを定義する宣言的データ)の定義形式・検証・
// システムインストラクション合成・標準スキルの同梱を扱う(仕様 §6、ADR-0014)。
// 定義は UI・API から独立したデータで、Skill.body に JSON として保存する。
package skill

import (
	"bytes"
	"encoding/json"
	"errors"
	"fmt"
	"math"
	"slices"
	"unicode/utf8"
)

// 面接官のタイプ・口調・声(フロントエンドの lib/skill-definition.ts と同じ値)。
var (
	Types  = []string{"人事担当", "現場マネージャー", "技術面接官", "圧迫気味"}
	Tones  = []string{"丁寧", "フラット", "厳しめ"}
	Voices = []string{"A", "B"}
	// Scopes は OpenAPI の ProfileScope。
	Scopes = []string{"workHistory", "skills", "education", "target", "selfPr"}
)

// 検証の上限。保存・プロンプトのサイズを抑え、極端な入力を弾く。
const (
	maxDescription   = 200
	maxPersona       = 200
	maxTopics        = 20
	maxTopicLen      = 60
	maxCriteria      = 10
	maxCriterionName = 50
	maxExtra         = 2000
	maxPhaseMinutes  = 120
	maxTotalMinutes  = 180
	maxQuestions     = 30
	weightTotal      = 100.0

	defaultVoice         = "A"
	defaultQuestionCount = 8
)

// DefaultPhases は phases 省略時の進行(分)。
var DefaultPhases = Phases{Intro: 2, Main: 14, Questions: 3, Closing: 1}

type Phases struct {
	Intro     float64 `json:"intro"`
	Main      float64 `json:"main"`
	Questions float64 `json:"questions"`
	Closing   float64 `json:"closing"`
}

// Total は想定時間(分)。
func (p Phases) Total() float64 { return p.Intro + p.Main + p.Questions + p.Closing }

type Criterion struct {
	ID     string  `json:"id,omitempty"`
	Name   string  `json:"name"`
	Weight float64 `json:"weight"`
}

type Requirement struct {
	Scope    string `json:"scope"`
	Required bool   `json:"required"`
}

// Definition はスキルの定義。JSON のキーはフロントエンドの SkillDefinition と同じ。
type Definition struct {
	Type             string        `json:"type"`
	Tone             string        `json:"tone"`
	Voice            string        `json:"voice"`
	Description      string        `json:"description"`
	Persona          string        `json:"persona"`
	Topics           []string      `json:"topics"`
	Phases           Phases        `json:"phases"`
	Criteria         []Criterion   `json:"criteria"`
	ExtraInstruction string        `json:"extraInstruction"`
	Requirements     []Requirement `json:"requirements"`
	QuestionCount    int           `json:"questionCount"`
}

// ValidationError は定義の検証エラー。メッセージは利用者に見せる日本語で、入力値は含めない。
type ValidationError struct{ Message string }

func (e *ValidationError) Error() string { return e.Message }

func invalid(format string, a ...any) error {
	return &ValidationError{Message: fmt.Sprintf(format, a...)}
}

// IsValidation は err が検証エラーかを返す。
func IsValidation(err error) bool {
	var v *ValidationError
	return errors.As(err, &v)
}

// raw は省略(nil)と 0 を区別して読むための入力型。
type raw struct {
	Type             string        `json:"type"`
	Tone             string        `json:"tone"`
	Voice            string        `json:"voice"`
	Description      string        `json:"description"`
	Persona          string        `json:"persona"`
	Topics           []string      `json:"topics"`
	Phases           *Phases       `json:"phases"`
	Criteria         []Criterion   `json:"criteria"`
	ExtraInstruction string        `json:"extraInstruction"`
	Requirements     []Requirement `json:"requirements"`
	QuestionCount    *int          `json:"questionCount"`
}

func decode(body string) (raw, error) {
	var r raw
	dec := json.NewDecoder(bytes.NewReader([]byte(body)))
	if err := dec.Decode(&r); err != nil {
		return raw{}, invalid("スキル本文は JSON オブジェクトで指定してください。")
	}
	// 末尾に余計な値があれば不正とする。
	if dec.More() {
		return raw{}, invalid("スキル本文は JSON オブジェクトで指定してください。")
	}
	return r, nil
}

// Parse は作成・更新時の厳格な検証つきでスキル本文を読む。省略可能な項目は既定値で補う。
// 未知のキーは前方互換のため無視する。
func Parse(body string) (Definition, error) {
	r, err := decode(body)
	if err != nil {
		return Definition{}, err
	}
	d := Definition{
		Type: r.Type, Tone: r.Tone, Voice: r.Voice, Description: r.Description, Persona: r.Persona,
		Topics: r.Topics, Criteria: r.Criteria, ExtraInstruction: r.ExtraInstruction, Requirements: r.Requirements,
		Phases: DefaultPhases, QuestionCount: defaultQuestionCount,
	}
	if r.Phases != nil {
		d.Phases = *r.Phases
	}
	if r.QuestionCount != nil {
		d.QuestionCount = *r.QuestionCount
	}
	if d.Voice == "" {
		d.Voice = defaultVoice
	}
	if d.Topics == nil {
		d.Topics = []string{}
	}
	if d.Requirements == nil {
		d.Requirements = []Requirement{}
	}
	if err := d.Validate(); err != nil {
		return Definition{}, err
	}
	return d, nil
}

// Validate は定義がスキーマ(ADR-0014)を満たすか検証する。
func (d Definition) Validate() error {
	if !slices.Contains(Types, d.Type) {
		return invalid("type は %s のいずれかを指定してください。", join(Types))
	}
	if !slices.Contains(Tones, d.Tone) {
		return invalid("tone は %s のいずれかを指定してください。", join(Tones))
	}
	if !slices.Contains(Voices, d.Voice) {
		return invalid("voice は %s のいずれかを指定してください。", join(Voices))
	}
	if utf8.RuneCountInString(d.Description) > maxDescription {
		return invalid("description は %d 文字以内で指定してください。", maxDescription)
	}
	if utf8.RuneCountInString(d.Persona) > maxPersona {
		return invalid("persona は %d 文字以内で指定してください。", maxPersona)
	}
	if len(d.Topics) > maxTopics {
		return invalid("質問の観点(topics)は %d 個以内で指定してください。", maxTopics)
	}
	for _, t := range d.Topics {
		if n := utf8.RuneCountInString(t); n < 1 || n > maxTopicLen {
			return invalid("質問の観点(topics)は 1〜%d 文字で指定してください。", maxTopicLen)
		}
	}
	if err := d.Phases.validate(); err != nil {
		return err
	}
	if err := validateCriteria(d.Criteria); err != nil {
		return err
	}
	if utf8.RuneCountInString(d.ExtraInstruction) > maxExtra {
		return invalid("extraInstruction は %d 文字以内で指定してください。", maxExtra)
	}
	seen := map[string]bool{}
	for _, r := range d.Requirements {
		if !slices.Contains(Scopes, r.Scope) {
			return invalid("requirements の scope は %s のいずれかを指定してください。", join(Scopes))
		}
		if seen[r.Scope] {
			return invalid("requirements の scope が重複しています。")
		}
		seen[r.Scope] = true
	}
	if d.QuestionCount < 1 || d.QuestionCount > maxQuestions {
		return invalid("questionCount は 1〜%d で指定してください。", maxQuestions)
	}
	return nil
}

func (p Phases) validate() error {
	for _, v := range []float64{p.Intro, p.Main, p.Questions, p.Closing} {
		if math.IsNaN(v) || v < 0 || v > maxPhaseMinutes {
			return invalid("phases の各時間は 0〜%d 分で指定してください。", maxPhaseMinutes)
		}
	}
	if t := p.Total(); t <= 0 || t > maxTotalMinutes {
		return invalid("phases の合計(想定時間)は 1〜%d 分にしてください。", maxTotalMinutes)
	}
	return nil
}

func validateCriteria(cs []Criterion) error {
	if len(cs) == 0 || len(cs) > maxCriteria {
		return invalid("評価基準(criteria)は 1〜%d 個で指定してください。", maxCriteria)
	}
	var total float64
	seen := map[string]bool{}
	for _, c := range cs {
		if n := utf8.RuneCountInString(c.Name); n < 1 || n > maxCriterionName {
			return invalid("評価基準の名前は 1〜%d 文字で指定してください。", maxCriterionName)
		}
		if seen[c.Name] {
			return invalid("評価基準の名前が重複しています。")
		}
		seen[c.Name] = true
		if math.IsNaN(c.Weight) || c.Weight < 0 || c.Weight > weightTotal {
			return invalid("評価基準の重みは 0〜%g で指定してください。", weightTotal)
		}
		total += c.Weight
	}
	if math.Abs(total-weightTotal) > 1e-9 {
		return invalid("評価基準の重みの合計は %g にしてください(現在 %g)。", weightTotal, total)
	}
	return nil
}

// ParseLenient は保存済みの本文を落とさず読む。壊れた本文・旧形式でも使えるよう、
// 解釈できない項目は既定(ゼロ値)のままにする。検証はしない(Parse を使う)。
func ParseLenient(body string) Definition {
	var d Definition
	_ = json.Unmarshal([]byte(body), &d)
	var crit []Criterion
	for _, c := range d.Criteria {
		if c.Name != "" {
			crit = append(crit, c)
		}
	}
	d.Criteria = crit
	var reqs []Requirement
	for _, r := range d.Requirements {
		if slices.Contains(Scopes, r.Scope) {
			reqs = append(reqs, r)
		}
	}
	d.Requirements = reqs
	return d
}

// Marshal は定義を正規化した JSON 本文にする(標準スキルの同期で差分判定に使う)。
func (d Definition) Marshal() string {
	b, err := json.Marshal(d)
	if err != nil { // 数値と文字列だけの型なので起きない
		panic(err)
	}
	return string(b)
}

func join(xs []string) string {
	var b bytes.Buffer
	for i, x := range xs {
		if i > 0 {
			b.WriteString(" / ")
		}
		b.WriteString(x)
	}
	return b.String()
}

// liveVoiceNames は voice(A/B)と Live API の prebuilt voice 名の対応。
// A は落ち着いた声、B は明るい声(S-4 の表示)に近い声を選んでいる。実際の聞こえ方は未検証。
var liveVoiceNames = map[string]string{"A": "Charon", "B": "Zephyr"}

// VoiceName は voice(A/B)に対応する Live API の prebuilt voice 名を返す。未知の値は空(API の既定)。
func VoiceName(id string) string { return liveVoiceNames[id] }
