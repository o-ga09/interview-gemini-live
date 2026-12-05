package route

import (
	"net/http"

	"github.com/o-ga09/interview-gemini-live/internal/api"
)

// /api/** の Go のルートを 1 つの Function にまとめる(Vercel Hobby の 12 Functions 制限のため)。
// 振り分けは internal/api/routes.go のルート表。メソッドを足すときはここにも追加する。
func GET(w http.ResponseWriter, r *http.Request)    { api.ServeRoutes(w, r) }
func POST(w http.ResponseWriter, r *http.Request)   { api.ServeRoutes(w, r) }
func PUT(w http.ResponseWriter, r *http.Request)    { api.ServeRoutes(w, r) }
func DELETE(w http.ResponseWriter, r *http.Request) { api.ServeRoutes(w, r) }
