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
	"github.com/o-ga09/interview-gemini-live/internal/external/r2"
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
	// MaxSession は 1 セッションの最大時間。0 なら未設定(未決定。Live API トークンの既定の有効期間に従う)。
	// 設定すると、トークンの有効期間をこの時間までに制限する(ADR-0015)。
	MaxSession time.Duration
	// MonthlyLimit は月間の利用時間の上限。0 なら未設定(上限なし)。超過は強制せず、アラート(警告ログ・GET /api/usage の status)にだけ使う。
	MonthlyLimit time.Duration
	// AlertRatio は MonthlyLimit に対するアラート比率(0〜1)。0 なら既定値。
	AlertRatio float64
	// RetentionDays はセッション(文字起こし・評価・プロフィールのスナップショット)の保存日数。0 なら既定(180 日)。
	// 開始からこの日数を過ぎたセッションを、定期ジョブ(GET /api/internal/cleanup)が削除する。
	RetentionDays int
	// CronSecret は定期ジョブの認証に使う共有鍵(Vercel Cron が Authorization: Bearer で送る)。空なら定期ジョブは動かない。
	CronSecret string
	// Now は現在時刻(テスト用に差し替える)。nil なら time.Now。
	Now func() time.Time
}

// Server は API の依存をまとめる。依存はコンストラクタで受け取り、メソッド内で nil チェックしない。
type Server struct {
	store  *store.Store
	gemini gemini.Client
	// ticket は Live API プロキシへの接続チケットの署名器。
	ticket *liveticket.Signer
	// storage は録音(F-12)のオブジェクトストレージ。R2 が未設定なら r2.Disabled(録音の API は 503)。
	storage r2.Storage
	cfg     Config
	log     *slog.Logger
	// echo は Binder / Validator / JSON シリアライザの設定の入れ物(ルーターとしては使わない)。
	echo *echo.Echo
}

// Handler は Server のハンドラ。route.go から (*api.Server).CreateSession のように渡す。
type Handler func(*Server, *echo.Context) error

// Option は Server の任意の依存。
type Option func(*Server)

// WithStorage は録音の保存先(R2)を設定する。省略時は未設定(r2.Disabled)。
func WithStorage(st r2.Storage) Option { return func(s *Server) { s.storage = st } }

func NewServer(st *store.Store, g gemini.Client, ticket *liveticket.Signer, cfg Config, log *slog.Logger, opts ...Option) *Server {
	if cfg.Now == nil {
		cfg.Now = time.Now
	}
	if cfg.RetentionDays == 0 {
		cfg.RetentionDays = defaultRetentionDays
	}
	if cfg.AlertRatio == 0 {
		cfg.AlertRatio = defaultAlertRatio
	}
	e := echo.New()
	e.Validator = newRequestValidator()
	e.JSONSerializer = strictJSON{}
	s := &Server{store: st, gemini: g, ticket: ticket, cfg: cfg, log: log, echo: e, storage: r2.Disabled{}}
	for _, o := range opts {
		o(s)
	}
	return s
}

func (s *Server) now() time.Time { return s.cfg.Now().UTC() }

// Serve は 1 リクエストを h で処理し、エラーなら共通のエラー形式で応答する。
// パスパラメータは Next.js が設定する r.PathValue から読む。
func (s *Server) Serve(w http.ResponseWriter, r *http.Request, h Handler) {
	start := time.Now()
	// 個人情報・利用量を返すため、ブラウザや中間キャッシュに残さない。
	w.Header().Set("Cache-Control", "no-store")
	rec := &statusRecorder{ResponseWriter: w, status: http.StatusOK}
	r.Body = http.MaxBytesReader(rec, r.Body, maxBodyBytes)
	// Vercel が付ける OIDC トークンを ctx に載せる。Gemini(Vertex AI)の認証に使う(gcpauth)。
	r = r.WithContext(gcpauth.WithOIDCToken(r.Context(), r.Header.Get(gcpauth.OIDCHeader)))
	c := echo.NewContext(r, rec, s.echo)
	if err := h(s, c); err != nil {
		s.handleError(c, err)
	}
	s.logRequest(r, rec.status, time.Since(start))
}

// statusRecorder は応答のステータスコードを控える(アクセスログ用)。
type statusRecorder struct {
	http.ResponseWriter
	status int
}

func (r *statusRecorder) WriteHeader(code int) {
	r.status = code
	r.ResponseWriter.WriteHeader(code)
}

func (r *statusRecorder) Unwrap() http.ResponseWriter { return r.ResponseWriter }

// logRequest は 1 リクエスト 1 行の構造化ログを出す(エラー・遅延の把握用。NF-9)。
// 出すのはメソッド・パス・ステータス・所要時間・リクエスト ID だけ。クエリ文字列・ヘッダー・本文は出さない。
func (s *Server) logRequest(r *http.Request, status int, d time.Duration) {
	level := slog.LevelInfo
	if status >= 500 {
		level = slog.LevelError
	}
	s.log.Log(r.Context(), level, "request",
		"method", r.Method, "path", r.URL.Path, "status", status,
		"duration_ms", d.Milliseconds(), "request_id", r.Header.Get("X-Vercel-Id"))
}

// handleError はハンドラが返したエラーを共通のエラー形式(code / message)で出力する。
func (s *Server) handleError(c *echo.Context, err error) {
	var ae *apiError
	if !errors.As(err, &ae) {
		// err は DB エラーなどで、値は含まない(store / gemini の方針)。本文は出さない。
		s.log.Error("internal error", "method", c.Request().Method, "path", c.Request().URL.Path, "request_id", c.Request().Header.Get("X-Vercel-Id"), "err", err)
		ae = errInternal()
	}
	// 502 などで原因を保持している場合は、応答には出さずログにだけ残す(原因は秘匿情報を含まない)。
	var ce *causedError
	if errors.As(err, &ce) {
		s.log.Error("upstream error", "method", c.Request().Method, "path", c.Request().URL.Path,
			"status", ae.status, "request_id", c.Request().Header.Get("X-Vercel-Id"), "err", ce.cause)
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
