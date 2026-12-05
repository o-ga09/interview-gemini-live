package api

import (
	"context"
	"net/http"
	"os"
	"sync"

	"github.com/o-ga09/interview-gemini-live/internal/db"
	"github.com/o-ga09/interview-gemini-live/internal/external/gemini"
	"github.com/o-ga09/interview-gemini-live/internal/logging"
	"github.com/o-ga09/interview-gemini-live/internal/store"
)

// 環境変数と既定のモデル(ADR-0008。オーナー確認前の proposed)。
const (
	envGeminiAPIKey = "GEMINI_API_KEY"
	envLiveModel    = "GEMINI_LIVE_MODEL"
	envEvalModel    = "GEMINI_EVAL_MODEL"

	defaultLiveModel = "gemini-4-live"
	defaultEvalModel = "gemini-4-neon"
)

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
	g, err := db.Open(ctx, dbCfg)
	if err != nil {
		return nil, err
	}
	client := gemini.NewREST(os.Getenv(envGeminiAPIKey), "", nil)
	s := NewServer(store.New(g), client, cfg, logging.FromEnv())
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
