package api

import (
	"context"
	"encoding/base64"
	"encoding/json"
	"errors"
	"net/http"
	"slices"
	"strings"
	"time"
	"unicode/utf8"

	"github.com/labstack/echo/v5"

	"github.com/o-ga09/interview-gemini-live/internal/external/gemini"
	"github.com/o-ga09/interview-gemini-live/internal/skill"
	"github.com/o-ga09/interview-gemini-live/internal/store"
)

const (
	defaultListLimit = 20
	maxScore         = 5.0 // 評価の満点(各基準)
	evalMethod       = "post-session-text-model"
	// 評価に渡す文字起こしの上限(文字数)。想定の最長(3 時間)の約 4 倍で、費用の暴走を防ぐ。
	maxEvaluationChars = 200_000

	// 新規接続の期限は公式の既定(1 分)のまま。トークンが漏れても悪用できる時間を短くする。
	liveTokenNewSessionTTL = time.Minute
	// トークンの有効期限(メッセージ送信可能な時間)は、想定時間 + 余裕。公式の既定は 30 分で、
	// 超えるとセッションが閉じられるため、長いスキルでは延ばす。
	liveTokenMinTTL    = 30 * time.Minute
	liveTokenTTLMargin = 15 * time.Minute

	liveLanguageCode = "ja-JP" // 面接は日本語のみ(NF-11)
)

const (
	msgSessionNotFound = "指定されたセッションが見つかりません。"
	msgSessionEnded    = "すでに終了したセッションです。"
)

type SessionResponse struct {
	ID        string     `json:"id"`
	SkillID   string     `json:"skillId"`
	Model     string     `json:"model"`
	Status    string     `json:"status"`
	StartedAt time.Time  `json:"startedAt"`
	EndedAt   *time.Time `json:"endedAt"`
}

func toSessionResponse(x store.Session) SessionResponse {
	r := SessionResponse{ID: x.ID, SkillID: x.SkillID, Model: x.Model, Status: x.Status, StartedAt: x.StartedAt.UTC()}
	if x.EndedAt != nil {
		t := x.EndedAt.UTC()
		r.EndedAt = &t
	}
	return r
}

type TurnResponse struct {
	Seq      int       `json:"seq"`
	Speaker  string    `json:"speaker"`
	Text     string    `json:"text"`
	SpokenAt time.Time `json:"spokenAt"`
}

type EvaluationScore struct {
	Criterion string  `json:"criterion"`
	Score     float64 `json:"score"`
	MaxScore  float64 `json:"maxScore"`
	Comment   string  `json:"comment"`
}

type EvaluationResponse struct {
	ID        string            `json:"id"`
	SessionID string            `json:"sessionId"`
	Scores    []EvaluationScore `json:"scores"`
	Summary   string            `json:"summary"`
	Method    string            `json:"method"`
	CreatedAt time.Time         `json:"createdAt"`
}

func toEvaluationResponse(e store.Evaluation) (EvaluationResponse, error) {
	r := EvaluationResponse{ID: e.ID, SessionID: e.SessionID, Summary: e.Summary, Method: e.Method, CreatedAt: e.CreatedAt.UTC()}
	if err := json.Unmarshal(e.Scores, &r.Scores); err != nil {
		return r, err
	}
	if r.Scores == nil {
		r.Scores = []EvaluationScore{}
	}
	return r, nil
}

// sessionByID はパスの id からセッションを引く。UUID でなければ存在しない扱い。
func (s *Server) sessionByID(c *echo.Context) (store.Session, error) {
	id := pathID(c)
	if !isUUID(id) {
		return store.Session{}, errNotFound(msgSessionNotFound)
	}
	x, err := s.store.GetSession(c.Request().Context(), id)
	if err != nil {
		return store.Session{}, fromStore(err, msgSessionNotFound, "")
	}
	return x, nil
}

// liveTokenTTL はスキルの想定時間に余裕を足したトークンの有効期間(最低 30 分)。
func liveTokenTTL(def skill.Definition) time.Duration {
	ttl := time.Duration(def.Phases.Total()*float64(time.Minute)) + liveTokenTTLMargin
	return max(ttl, liveTokenMinTTL)
}

// CreateSession はスキルとプロフィールからシステムインストラクションを組み立て、
// エフェメラルトークンを発行してセッションを作る。
func (s *Server) CreateSession(c *echo.Context) error {
	var req CreateSessionRequest
	if err := bindBody(c, &req); err != nil {
		return err
	}
	ctx := c.Request().Context()

	sk, err := s.store.GetSkill(ctx, req.SkillID)
	if err != nil {
		return fromStore(err, msgSkillNotFound, "")
	}
	def := skill.ParseLenient(sk.Body)

	var (
		profile   *ProfileInput
		profileID *string
	)
	if scopes := req.Scopes(); len(scopes) > 0 {
		row, err := s.store.FirstProfile(ctx)
		if errors.Is(err, store.ErrNotFound) {
			return errUnprocessable("プロフィールが未入力です。")
		}
		if err != nil {
			return err
		}
		p, err := fromStoreProfile(row)
		if err != nil {
			return err
		}
		profile, profileID = &p.ProfileInput, &row.ID
	}
	view := newProfileView(profile, req.Scopes())
	if missing := missingRequirement(def, view); missing != "" {
		return errUnprocessable("このスキルには" + missing + "の入力が必要です。")
	}

	now := s.now()
	newSessionExpires := now.Add(liveTokenNewSessionTTL)
	token, err := s.gemini.CreateLiveToken(ctx, gemini.LiveTokenInput{
		Model:                s.cfg.LiveModel,
		SystemInstruction:    buildSystemInstruction(sk.Name, def, view),
		NewSessionExpireTime: newSessionExpires,
		ExpireTime:           now.Add(liveTokenTTL(def)),
		VoiceName:            skill.VoiceName(def.Voice),
		LanguageCode:         liveLanguageCode,
	})
	if err != nil {
		return fromGemini(err, "トークンの発行に失敗しました。時間をおいて再試行してください。")
	}

	var snapshot json.RawMessage
	if profile != nil {
		if snapshot, err = json.Marshal(view); err != nil {
			return err
		}
	}
	sess, err := s.store.CreateSession(ctx, sk.ID, profileID, snapshot, s.cfg.LiveModel)
	if err != nil {
		return err
	}
	return c.JSON(http.StatusCreated, map[string]any{
		"sessionId": sess.ID,
		"token":     token.Token,
		"model":     sess.Model,
		"expiresAt": newSessionExpires,
	})
}

func (s *Server) ListSessions(c *echo.Context) error {
	var q ListSessionsQuery
	if err := bind(c, &q); err != nil {
		return err
	}
	limit := defaultListLimit
	if q.Limit != nil {
		limit = *q.Limit
	}
	cur, err := decodeCursor(q.Cursor)
	if err != nil {
		return err
	}
	// 次ページの有無を知るため 1 件多く取る。
	rows, err := s.store.ListSessionsPage(c.Request().Context(), limit+1, cur)
	if err != nil {
		return err
	}
	var next *string
	if len(rows) > limit {
		rows = rows[:limit]
		last := rows[limit-1]
		enc := encodeCursor(store.SessionCursor{StartedAt: last.StartedAt, ID: last.ID})
		next = &enc
	}
	items := make([]SessionResponse, len(rows))
	for i, x := range rows {
		items[i] = toSessionResponse(x)
	}
	return c.JSON(http.StatusOK, map[string]any{"items": items, "nextCursor": next})
}

func encodeCursor(c store.SessionCursor) string {
	return base64.RawURLEncoding.EncodeToString([]byte(c.StartedAt.UTC().Format(time.RFC3339Nano) + "|" + c.ID))
}

func decodeCursor(s string) (*store.SessionCursor, error) {
	if s == "" {
		return nil, nil
	}
	bad := errBadRequest("cursor が不正です。")
	raw, err := base64.RawURLEncoding.DecodeString(s)
	if err != nil {
		return nil, bad
	}
	at, id, ok := strings.Cut(string(raw), "|")
	if !ok || !isUUID(id) {
		return nil, bad
	}
	t, err := time.Parse(time.RFC3339Nano, at)
	if err != nil {
		return nil, bad
	}
	return &store.SessionCursor{StartedAt: t, ID: id}, nil
}

func (s *Server) GetSession(c *echo.Context) error {
	sess, err := s.sessionByID(c)
	if err != nil {
		return err
	}
	ctx := c.Request().Context()
	turns, err := s.store.ListTurns(ctx, sess.ID)
	if err != nil {
		return err
	}
	res := struct {
		SessionResponse
		Transcript []TurnResponse      `json:"transcript"`
		Evaluation *EvaluationResponse `json:"evaluation"`
	}{SessionResponse: toSessionResponse(sess), Transcript: make([]TurnResponse, len(turns))}
	for i, t := range turns {
		res.Transcript[i] = TurnResponse{Seq: t.Seq, Speaker: t.Speaker, Text: t.Text, SpokenAt: t.SpokenAt.UTC()}
	}
	ev, err := s.store.LatestEvaluation(ctx, sess.ID)
	switch {
	case err == nil:
		r, err := toEvaluationResponse(ev)
		if err != nil {
			return err
		}
		res.Evaluation = &r
	case !errors.Is(err, store.ErrNotFound):
		return err
	}
	return c.JSON(http.StatusOK, res)
}

func (s *Server) DeleteSession(c *echo.Context) error {
	sess, err := s.sessionByID(c)
	if err != nil {
		return err
	}
	if err := s.store.DeleteSession(c.Request().Context(), sess.ID); err != nil {
		return fromStore(err, msgSessionNotFound, "")
	}
	return c.NoContent(http.StatusNoContent)
}

func (s *Server) SaveTranscript(c *echo.Context) error {
	sess, err := s.sessionByID(c)
	if err != nil {
		return err
	}
	var req SaveTranscriptRequest
	if err := bindBody(c, &req); err != nil {
		return err
	}
	if sess.Status != "active" {
		return errConflict(msgSessionEnded)
	}
	if req.EndedAt.Before(sess.StartedAt) {
		return errBadRequest("endedAt は開始時刻より後にしてください。")
	}
	turns := make([]store.TranscriptTurn, len(req.Turns))
	for i, t := range req.Turns {
		turns[i] = store.TranscriptTurn{Seq: t.Seq, Speaker: t.Speaker, Text: t.Text, SpokenAt: t.SpokenAt}
	}
	out, err := s.store.SaveTranscript(c.Request().Context(), sess.ID, req.Status, req.EndedAt, turns)
	if err != nil {
		return fromStore(err, msgSessionNotFound, msgSessionEnded)
	}
	return c.JSON(http.StatusOK, toSessionResponse(out))
}

// evaluationTranscript は評価に使う文字起こしを返す。保存済みがあればそれを使い、無ければリクエストの turns を使う
// (保存しない設定のセッション用。turns は保存せず、評価の生成にだけ使う)。
func (s *Server) evaluationTranscript(ctx context.Context, sessionID string, req CreateEvaluationRequest) ([]gemini.Turn, error) {
	saved, err := s.store.ListTurns(ctx, sessionID)
	if err != nil {
		return nil, err
	}
	var out []gemini.Turn
	chars := 0
	add := func(speaker, text string) {
		out = append(out, gemini.Turn{Speaker: speaker, Text: text})
		chars += utf8.RuneCountInString(text)
	}
	if len(saved) > 0 {
		for _, t := range saved {
			add(t.Speaker, t.Text)
		}
	} else {
		inline := slices.Clone(req.Turns)
		slices.SortFunc(inline, func(a, b TranscriptTurnInput) int { return a.Seq - b.Seq })
		for _, t := range inline {
			add(t.Speaker, t.Text)
		}
	}
	if len(out) == 0 {
		return nil, errUnprocessable("文字起こしが無いため評価を生成できません。")
	}
	if chars > maxEvaluationChars {
		return nil, errUnprocessable("文字起こしが長すぎて評価を生成できません。")
	}
	return out, nil
}

// CreateEvaluation は保存済みの文字起こしをスキルの評価基準で採点して保存する(案 B)。
func (s *Server) CreateEvaluation(c *echo.Context) error {
	sess, err := s.sessionByID(c)
	if err != nil {
		return err
	}
	var req CreateEvaluationRequest
	// 本文は任意(文字起こしを保存していないセッションの評価で、メモリ上の文字起こしを渡す)
	if c.Request().ContentLength != 0 {
		if err := bind(c, &req); err != nil {
			return err
		}
	}
	ctx := c.Request().Context()
	if sess.Status == "active" {
		return errConflict("セッションが終了していないため評価を生成できません。")
	}
	if _, err := s.store.LatestEvaluation(ctx, sess.ID); err == nil {
		return errConflict("評価は生成済みです。")
	} else if !errors.Is(err, store.ErrNotFound) {
		return err
	}
	transcript, err := s.evaluationTranscript(ctx, sess.ID, req)
	if err != nil {
		return err
	}
	sk, err := s.store.GetSkill(ctx, sess.SkillID)
	if err != nil {
		return err
	}
	def := skill.ParseLenient(sk.Body)
	if len(def.Criteria) == 0 {
		return errUnprocessable("スキルに評価基準が無いため評価を生成できません。")
	}

	in := gemini.EvaluateInput{Model: s.cfg.EvalModel, SkillName: sk.Name, MaxScore: maxScore}
	for _, k := range def.Criteria {
		in.Criteria = append(in.Criteria, gemini.Criterion{Name: k.Name, Weight: k.Weight})
	}
	in.Transcript = transcript
	result, err := s.gemini.Evaluate(ctx, in)
	if err != nil {
		return fromGemini(err, "評価の生成に失敗しました。時間をおいて再試行してください。")
	}

	scores := make([]EvaluationScore, len(result.Scores))
	for i, sc := range result.Scores {
		scores[i] = EvaluationScore{Criterion: sc.Criterion, Score: sc.Score, MaxScore: sc.MaxScore, Comment: sc.Comment}
	}
	raw, err := json.Marshal(scores)
	if err != nil {
		return err
	}
	ev, err := s.store.CreateEvaluation(ctx, store.Evaluation{
		SessionID: sess.ID, Scores: raw, Summary: result.Summary, Method: evalMethod,
	})
	if err != nil {
		return err
	}
	res, err := toEvaluationResponse(ev)
	if err != nil {
		return err
	}
	return c.JSON(http.StatusCreated, res)
}
