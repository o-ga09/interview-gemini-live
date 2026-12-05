package route

import (
	"net/http"

	"github.com/o-ga09/interview-gemini-live/internal/api"
)

func GET(w http.ResponseWriter, r *http.Request)    { api.Serve(w, r, (*api.Server).GetProfile) }
func PUT(w http.ResponseWriter, r *http.Request)    { api.Serve(w, r, (*api.Server).PutProfile) }
func DELETE(w http.ResponseWriter, r *http.Request) { api.Serve(w, r, (*api.Server).DeleteProfile) }
