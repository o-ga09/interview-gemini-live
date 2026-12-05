package api

import (
	"context"
	"log/slog"
	"net/http"
	"os"
	"sync"

	"github.com/o-ga09/interview-gemini-live/internal/db"
	"github.com/o-ga09/interview-gemini-live/internal/external/gemini"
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

// Serve は環境変数から組み立てた API で 1 リクエストを処理する。
// app/api/**/route.go の各メソッド関数から呼ぶ。Go Route Handler は全ルートが 1 プロセスで動くため、
// DB 接続プールとルーターはプロセスで 1 つを共有し、最初のリクエストで遅延して作る(失敗時は次回に再試行)。
func Serve(w http.ResponseWriter, r *http.Request) {
	h, err := defaultHandler(r.Context())
	if err != nil {
		slog.Error("api init failed", "err", err)
		w.Header().Set("Content-Type", "application/json")
		w.WriteHeader(http.StatusInternalServerError)
		_, _ = w.Write([]byte(`{"code":"internal_error","message":"サーバーでエラーが発生しました。"}`))
		return
	}
	h.ServeHTTP(w, r)
}

var (
	defaultMu sync.Mutex
	defaultH  http.Handler
)

func defaultHandler(ctx context.Context) (http.Handler, error) {
	defaultMu.Lock()
	defer defaultMu.Unlock()
	if defaultH != nil {
		return defaultH, nil
	}
	dbCfg, err := db.ConfigFromEnv()
	if err != nil {
		return nil, err
	}
	g, err := db.Open(ctx, dbCfg)
	if err != nil {
		return nil, err
	}
	cfg := Config{LiveModel: envOr(envLiveModel, defaultLiveModel), EvalModel: envOr(envEvalModel, defaultEvalModel)}
	client := gemini.NewREST(os.Getenv(envGeminiAPIKey), "", nil)
	defaultH = New(store.New(g), client, cfg, slog.Default())
	return defaultH, nil
}

func envOr(key, def string) string {
	if v := os.Getenv(key); v != "" {
		return v
	}
	return def
}
