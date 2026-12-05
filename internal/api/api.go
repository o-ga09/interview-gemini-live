// Package api は docs/api/openapi.yaml の HTTP/JSON API 実装。
// ルーティングは Next.js(app/api/**/route.go)が担うため、Echo はルーターとしては使わない。
// route.go の各メソッド関数が Server のハンドラ(s.CreateSession など)を直接渡し、
// Echo はリクエストの Bind・Validate とレスポンス出力にだけ使う。
// 個人情報(プロフィール・文字起こし本文)をログに出さない(NF-9)。
package api

import (
	"errors"
	"log/slog"
	"net/http"
	"time"

	"github.com/labstack/echo/v5"

	"github.com/o-ga09/interview-gemini-live/internal/external/gcpauth"
	"github.com/o-ga09/interview-gemini-live/internal/external/gemini"
	"github.com/o-ga09/interview-gemini-live/internal/liveticket"
	"github.com/o-ga09/interview-gemini-live/internal/store"
)

// maxBodyBytes はリクエスト本文の上限。Vercel Functions の本文上限(4.5 MB)より小さくする。
const maxBodyBytes = 4 << 20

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
	// ticket は Live API プロキシへの接続チケットの署名器。
	ticket *liveticket.Signer
	cfg    Config
	log    *slog.Logger
	// echo は Binder / Validator / JSON シリアライザの設定の入れ物(ルーターとしては使わない)。
	echo *echo.Echo
}

// Handler は Server のハンドラ。route.go から (*api.Server).CreateSession のように渡す。
type Handler func(*Server, *echo.Context) error

func NewServer(st *store.Store, g gemini.Client, ticket *liveticket.Signer, cfg Config, log *slog.Logger) *Server {
	if cfg.Now == nil {
		cfg.Now = time.Now
	}
	e := echo.New()
	e.Validator = newRequestValidator()
	e.JSONSerializer = strictJSON{}
	return &Server{store: st, gemini: g, ticket: ticket, cfg: cfg, log: log, echo: e}
}

func (s *Server) now() time.Time { return s.cfg.Now().UTC() }

// Serve は 1 リクエストを h で処理し、エラーなら共通のエラー形式で応答する。
// パスパラメータは Next.js が設定する r.PathValue から読む。
func (s *Server) Serve(w http.ResponseWriter, r *http.Request, h Handler) {
	r.Body = http.MaxBytesReader(w, r.Body, maxBodyBytes)
	// Vercel が付ける OIDC トークンを ctx に載せる。Gemini(Vertex AI)の認証に使う(gcpauth)。
	r = r.WithContext(gcpauth.WithOIDCToken(r.Context(), r.Header.Get(gcpauth.OIDCHeader)))
	c := echo.NewContext(r, w, s.echo)
	if err := h(s, c); err != nil {
		s.handleError(c, err)
	}
}

// handleError はハンドラが返したエラーを共通のエラー形式(code / message)で出力する。
func (s *Server) handleError(c *echo.Context, err error) {
	var ae *apiError
	if !errors.As(err, &ae) {
		// err は DB エラーなどで、値は含まない(store / gemini の方針)。本文は出さない。
		s.log.Error("internal error", "method", c.Request().Method, "path", c.Request().URL.Path, "err", err)
		ae = errInternal()
	}
	_ = c.JSON(ae.status, errorBody{Code: ae.code, Message: ae.message})
}

// bind はリクエストのパス・クエリ・本文を v に読み、検証する(echo の Binder と Validator)。
func bind(c *echo.Context, v any) error {
	if err := c.Bind(v); err != nil {
		var tooLarge *http.MaxBytesError
		switch {
		case errors.As(err, &tooLarge):
			return errBadRequest("リクエストが大きすぎます。")
		case echo.StatusCode(err) == http.StatusUnsupportedMediaType:
			return errBadRequest("Content-Type は application/json を指定してください。")
		}
		return errBadRequest("リクエストの形式が不正です。")
	}
	return c.Validate(v)
}

// bindBody は bind に加え、本文が空のリクエストを 400 にする(本文を受け取るエンドポイント用)。
func bindBody(c *echo.Context, v any) error {
	if c.Request().ContentLength == 0 {
		return errBadRequest("リクエスト本文が必要です。")
	}
	return bind(c, v)
}

// pathID はパスの {id}(Next.js の動的セグメント)を返す。
func pathID(c *echo.Context) string { return c.Request().PathValue("id") }
