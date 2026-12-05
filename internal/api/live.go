package api

import (
	"encoding/json"
	"errors"
	"net/http"

	"github.com/labstack/echo/v5"

	"github.com/o-ga09/interview-gemini-live/internal/external/gemini"
	"github.com/o-ga09/interview-gemini-live/internal/liveticket"
	"github.com/o-ga09/interview-gemini-live/internal/skill"
)

// headerProxyToken は Live プロキシ(TypeScript の Route Handler)だけが知る共有トークンのヘッダー。
const headerProxyToken = "x-live-proxy-token"

const msgUnauthorized = "認証に失敗しました。"

// LiveSetupRequest は内部 API の入力。ticket は POST /api/sessions が返した接続チケット。
type LiveSetupRequest struct {
	Ticket string `json:"ticket" validate:"required"`
}

// LiveSetupResponse は Live プロキシが Vertex AI の Live API に接続するための情報。
// システムインストラクションと Google のアクセストークンを含むため、プロキシのサーバー内でだけ使い、
// ブラウザへ返さない。
type LiveSetupResponse struct {
	URL         string         `json:"url"`
	AccessToken string         `json:"accessToken"`
	Setup       map[string]any `json:"setup"`
}

// LiveSetup は Live プロキシ専用の内部 API(POST /api/internal/live-setup。OpenAPI の対象外)。
// 接続チケットを検証し、そのセッションの接続情報(URL・アクセストークン・setup)を返す。
//
// ブラウザは接続チケットを持つが、プロキシ共有トークンは持たない。このためブラウザが直接呼んでも
// システムインストラクションや Google のトークンは得られない。
func (s *Server) LiveSetup(c *echo.Context) error {
	if err := s.ticket.Ready(); err != nil {
		return err
	}
	r := c.Request()
	if !s.ticket.VerifyProxyToken(r.Header.Get(headerProxyToken)) {
		return errUnauthorized(msgUnauthorized)
	}
	var req LiveSetupRequest
	if err := bindBody(c, &req); err != nil {
		return err
	}
	sessionID, err := s.ticket.Verify(req.Ticket, s.now())
	if err != nil {
		if errors.Is(err, liveticket.ErrInvalid) {
			return errUnauthorized(msgUnauthorized)
		}
		return err
	}

	ctx := r.Context()
	sess, err := s.store.GetSession(ctx, sessionID)
	if err != nil {
		return fromStore(err, msgSessionNotFound, "")
	}
	// 終了したセッションには再接続させない(チケットの期限内でも)。
	if sess.Status != "active" {
		return errConflict(msgSessionEnded)
	}
	sk, err := s.store.GetSkill(ctx, sess.SkillID)
	if err != nil {
		return fromStore(err, msgSkillNotFound, "")
	}

	// 面接官に渡すプロフィールは、セッション作成時に選んだ項目のスナップショットだけ(ADR-0012)。
	var view profileView
	if len(sess.ProfileSnapshot) > 0 {
		if err := json.Unmarshal(sess.ProfileSnapshot, &view); err != nil {
			return err
		}
	}

	conn, err := s.gemini.PrepareLive(ctx, gemini.LiveInput{
		Model:             sess.Model,
		SystemInstruction: buildSystemInstruction(sk.Name, skill.ParseLenient(sk.Body), view),
	})
	if err != nil {
		return fromGemini(err, "Live API への接続準備に失敗しました。時間をおいて再試行してください。")
	}
	// 認証情報を含むため、中間のキャッシュに残さない。
	c.Response().Header().Set("Cache-Control", "no-store")
	return c.JSON(http.StatusOK, LiveSetupResponse{URL: conn.URL, AccessToken: conn.AccessToken, Setup: conn.Setup})
}
