package api

import (
	"context"
	"errors"
	"net/http"
	"os"
	"sync"

	"github.com/o-ga09/interview-gemini-live/internal/db"
	"github.com/o-ga09/interview-gemini-live/internal/external/gcpauth"
	"github.com/o-ga09/interview-gemini-live/internal/external/gemini"
	"github.com/o-ga09/interview-gemini-live/internal/external/r2"
	"github.com/o-ga09/interview-gemini-live/internal/liveticket"
	"github.com/o-ga09/interview-gemini-live/internal/logging"
	"github.com/o-ga09/interview-gemini-live/internal/store"
)

// 環境変数と既定のモデル(ADR-0008。オーナー確認前の proposed)。
// Gemini は Vertex AI を OIDC(Workload Identity Federation)で呼ぶ。API キーは使わない。
// WIF の設定(GCP_PROJECT_NUMBER など)は gcpauth.ConfigFromEnv が読む。
const (
	envGCPProjectID    = "GCP_PROJECT_ID"
	envGCPLocation     = "GCP_LOCATION"
	envGCPLiveLocation = "GCP_LIVE_LOCATION"
	envLiveModel       = "GEMINI_LIVE_MODEL"
	envEvalModel       = "GEMINI_EVAL_MODEL"
	envTicketSecret    = "LIVE_TICKET_SECRET"

	// defaultLiveModel は Vertex AI の Gemini Live API の推奨モデル(GA)。2026-12-06 に Vertex の公式ドキュメントで確認。
	defaultLiveModel = "gemini-3.8-live"
	// defaultLiveLocation は defaultLiveModel が使えるロケーション。同モデルは us / eu / us-central1 / asia-south1 で、"global" は対象外。
	defaultLiveLocation = "us-central1"
	defaultEvalModel    = "gemini-4-neon"
)

// storageFromEnv は R2 の環境変数から保存先を作る。未設定なら r2.Disabled。
func storageFromEnv() (r2.Storage, error) {
	cfg, err := r2.ConfigFromEnv()
	if errors.Is(err, r2.ErrNotConfigured) {
		return r2.Disabled{}, nil
	}
	if err != nil {
		return nil, err
	}
	return r2.NewClient(cfg, nil)
}

// Serve は環境変数から組み立てた Server で、ハンドラ h(例: (*api.Server).CreateSession)に 1 リクエストを処理させる。
// app/api/**/route.go の各メソッド関数から呼ぶ。Go Route Handler は全ルートが 1 プロセスで動くため、
// DB 接続プールを持つ Server はプロセスで 1 つを共有し、最初のリクエストで遅延して作る(失敗時は次回に再試行)。
func Serve(w http.ResponseWriter, r *http.Request, h Handler) {
	s, err := defaultServer(r.Context())
	if err != nil {
		logging.FromEnv().Error("api init failed", "err", err)
		w.Header().Set("Content-Type", "application/json")
		w.WriteHeader(http.StatusInternalServerError)
		_, _ = w.Write([]byte(`{"code":"internal_error","message":"サーバーでエラーが発生しました。"}`))
		return
	}
	s.Serve(w, r, h)
}

var (
	defaultMu sync.Mutex
	defaultS  *Server
)

func defaultServer(ctx context.Context) (*Server, error) {
	defaultMu.Lock()
	defer defaultMu.Unlock()
	if defaultS != nil {
		return defaultS, nil
	}
	dbCfg, err := db.ConfigFromEnv()
	if err != nil {
		return nil, err
	}
	cfg, err := ConfigFromEnv()
	if err != nil {
		return nil, err
	}
	// 個人情報列の暗号化(ADR-0012 の A2)。鍵が未設定なら暗号化しない。鍵の値が不正なら起動時に失敗させる。
	cipher, err := store.CipherFromEnv()
	if err != nil {
		return nil, err
	}
	g, err := db.Open(ctx, dbCfg)
	if err != nil {
		return nil, err
	}
	// 録音(F-12)の保存先。R2 が未設定なら録音は使えない(それ以外の機能は動く)。一部だけ設定されていたら起動に失敗させる。
	storage, err := storageFromEnv()
	if err != nil {
		_ = db.Close(g)
		return nil, err
	}
	// 認証情報が未設定でもサーバーは起動する。Gemini を使う API(セッション作成・評価生成)だけが失敗する。
	vertex := gemini.VertexConfig{
		ProjectID:    os.Getenv(envGCPProjectID),
		Location:     envOr(envGCPLocation, "global"),
		LiveLocation: envOr(envGCPLiveLocation, defaultLiveLocation),
	}
	client := gemini.NewVertex(vertex, gcpauth.New(gcpauth.ConfigFromEnv(), nil), "", nil)
	s := NewServer(store.New(g, store.WithCipher(cipher)), client, liveticket.NewSigner(os.Getenv(envTicketSecret)), cfg, logging.FromEnv(), WithStorage(storage))
	// 標準スキルを DB に反映する(失敗したら次のリクエストで再試行)。
	if err := s.SyncStandardSkills(ctx); err != nil {
		_ = db.Close(g)
		return nil, err
	}
	defaultS = s
	return defaultS, nil
}

func envOr(key, def string) string {
	if v := os.Getenv(key); v != "" {
		return v
	}
	return def
}
