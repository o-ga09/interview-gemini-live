// Package api は docs/api/openapi.yaml の HTTP/JSON API 実装。
// ルーティングとレスポンス出力にだけ Echo v5 を使い、app/api/**/route.go(Next.js の Go Route Handler)は
// この Echo を http.Handler として呼ぶだけの薄い入口にする。
// 個人情報(プロフィール・文字起こし本文)をログに出さない(NF-9)。
package api

import (
	"errors"
	"log/slog"
	"net/http"
	"time"

	"github.com/labstack/echo/v5"

	"github.com/o-ga09/interview-gemini-live/internal/external/gemini"
	"github.com/o-ga09/interview-gemini-live/internal/store"
)

// Config は API の設定。
type Config struct {
	// LiveModel は Live API(音声対話)のモデル。EvalModel は評価生成のテキストモデル(ADR-0008)。
	LiveModel string
	EvalModel string
	// Now は現在時刻(テスト用に差し替える)。nil なら time.Now。
	Now func() time.Time
}

// Server は API の依存をまとめる。依存はコンストラクタで受け取り、メソッド内で nil チェックしない。
type Server struct {
	store  *store.Store
	gemini gemini.Client
	cfg    Config
	log    *slog.Logger
}

// New は Echo のルーターを組み立てて http.Handler として返す。
func New(st *store.Store, g gemini.Client, cfg Config, log *slog.Logger) http.Handler {
	if cfg.Now == nil {
		cfg.Now = time.Now
	}
	s := &Server{store: st, gemini: g, cfg: cfg, log: log}
	e := echo.New()
	e.HTTPErrorHandler = s.handleError

	e.POST("/api/sessions", s.createSession)
	e.GET("/api/sessions", s.listSessions)
	e.GET("/api/sessions/:id", s.getSession)
	e.DELETE("/api/sessions/:id", s.deleteSession)
	e.POST("/api/sessions/:id/transcript", s.saveTranscript)
	e.POST("/api/sessions/:id/evaluation", s.createEvaluation)

	e.GET("/api/profile", s.getProfile)
	e.PUT("/api/profile", s.putProfile)
	e.DELETE("/api/profile", s.deleteProfile)

	e.GET("/api/skills", s.listSkills)
	e.POST("/api/skills", s.createSkill)
	e.GET("/api/skills/:id", s.getSkill)
	e.PUT("/api/skills/:id", s.updateSkill)
	e.DELETE("/api/skills/:id", s.deleteSkill)

	e.DELETE("/api/data", s.deleteAllData)
	return e
}

func (s *Server) now() time.Time { return s.cfg.Now().UTC() }

// handleError はハンドラが返したエラーを共通のエラー形式(code / message)で出力する。
func (s *Server) handleError(c *echo.Context, err error) {
	var ae *apiError
	if !errors.As(err, &ae) {
		var sc interface{ StatusCode() int }
		switch {
		case errors.As(err, &sc) && sc.StatusCode() == http.StatusNotFound:
			ae = errNotFound("指定されたリソースが見つかりません。")
		case errors.As(err, &sc) && sc.StatusCode() == http.StatusMethodNotAllowed:
			ae = &apiError{status: http.StatusMethodNotAllowed, code: codeInvalidRequest, message: "このメソッドは使用できません。"}
		default:
			// err は DB エラーなどで、値は含まない(store / gemini の方針)。本文は出さない。
			s.log.Error("internal error", "method", c.Request().Method, "path", c.Path(), "err", err)
			ae = errInternal()
		}
	}
	_ = c.JSON(ae.status, errorBody{Code: ae.code, Message: ae.message})
}
