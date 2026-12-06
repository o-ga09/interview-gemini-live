package api

import (
	"encoding/json"
	"net/http"
)

// routes は API のルート表(OpenAPI の paths と対応する)。キーは ServeMux のパターンで、
// パスパラメータ({id})はハンドラが r.PathValue で読む。
//
// Vercel の Hobby プラン(1 デプロイ 12 Functions まで)に収めるため、Go のルートは 1 つのキャッチオール
// (app/api/[[...path]]/route.go)にまとめ、振り分けはここで行う。静的なルート(app/api/live、app/api/auth)は
// Next.js の優先順位でキャッチオールより先に選ばれる。
var routes = map[string]Handler{
	"POST /api/sessions":                         (*Server).CreateSession,
	"GET /api/sessions":                          (*Server).ListSessions,
	"GET /api/sessions/{id}":                     (*Server).GetSession,
	"DELETE /api/sessions/{id}":                  (*Server).DeleteSession,
	"POST /api/sessions/{id}/transcript":         (*Server).SaveTranscript,
	"POST /api/sessions/{id}/evaluation":         (*Server).CreateEvaluation,
	"POST /api/sessions/{id}/recording":          (*Server).CreateRecording,
	"POST /api/sessions/{id}/recording/complete": (*Server).CompleteRecording,
	"GET /api/sessions/{id}/recording":           (*Server).GetRecording,
	"DELETE /api/sessions/{id}/recording":        (*Server).DeleteRecording,
	"GET /api/profile":                           (*Server).GetProfile,
	"PUT /api/profile":                           (*Server).PutProfile,
	"DELETE /api/profile":                        (*Server).DeleteProfile,
	"POST /api/profile/import":                   (*Server).ImportProfile,
	"GET /api/skills":                            (*Server).ListSkills,
	"POST /api/skills":                           (*Server).CreateSkill,
	"GET /api/skills/export":                     (*Server).ExportSkills,
	"POST /api/skills/import":                    (*Server).ImportSkills,
	"GET /api/skills/{id}":                       (*Server).GetSkill,
	"PUT /api/skills/{id}":                       (*Server).UpdateSkill,
	"DELETE /api/skills/{id}":                    (*Server).DeleteSkill,
	"DELETE /api/data":                           (*Server).DeleteAllData,
	"GET /api/usage":                             (*Server).GetUsage,
	// 保存期間を過ぎたセッションの定期削除(Vercel Cron。CRON_SECRET で認証)。
	"GET /api/internal/cleanup": (*Server).Cleanup,
	// Live プロキシ(app/api/live/route.ts)だけが呼ぶ内部 API。
	"POST /api/internal/live-setup": (*Server).LiveSetup,
}

// NewMux はルート表から http.Handler を組み立てる。serve は 1 リクエストをハンドラで処理する関数
// (本番は Serve、テストは (*Server).Serve)。DB や認証情報を要しない /api/health だけは serve を通さない。
func NewMux(serve func(http.ResponseWriter, *http.Request, Handler)) http.Handler {
	mux := http.NewServeMux()
	mux.HandleFunc("GET /api/health", health)
	for pattern, h := range routes {
		mux.HandleFunc(pattern, func(w http.ResponseWriter, r *http.Request) { serve(w, r, h) })
	}
	return mux
}

func health(w http.ResponseWriter, _ *http.Request) {
	w.Header().Set("Content-Type", "application/json")
	_ = json.NewEncoder(w).Encode(map[string]string{"status": "ok"})
}

var defaultMux = NewMux(Serve)

// ServeRoutes は環境変数から組み立てた Server でルート表を処理する。app/api/[[...path]]/route.go の各メソッドから呼ぶ。
func ServeRoutes(w http.ResponseWriter, r *http.Request) { defaultMux.ServeHTTP(w, r) }
