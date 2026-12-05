package route

import (
	"net/http"

	"github.com/o-ga09/interview-gemini-live/internal/api"
)

// POST /api/internal/live-setup
// Live プロキシ(app/api/live/route.ts)専用。プロキシ共有トークンが無いリクエストは 401(OpenAPI の対象外)。
func POST(w http.ResponseWriter, r *http.Request) { api.Serve(w, r, (*api.Server).LiveSetup) }
