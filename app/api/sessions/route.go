package route

import (
	"net/http"

	"github.com/o-ga09/interview-gemini-live/internal/api"
)

func GET(w http.ResponseWriter, r *http.Request)  { api.Serve(w, r, (*api.Server).ListSessions) }
func POST(w http.ResponseWriter, r *http.Request) { api.Serve(w, r, (*api.Server).CreateSession) }
