package api

import (
	"errors"
	"net/http"

	"github.com/o-ga09/interview-gemini-live/internal/external/gemini"
	"github.com/o-ga09/interview-gemini-live/internal/store"
)

// エラーコード(openapi の Error.code)。
const (
	codeInvalidRequest = "invalid_request"
	codeUnauthorized   = "unauthorized" // 内部 API(Live プロキシ専用)の認証失敗。公開 API の仕様には出ない
	codeForbidden      = "forbidden"
	codeNotFound       = "not_found"
	codeConflict       = "conflict"
	codeUnprocessable  = "unprocessable"
	codeUpstream       = "upstream_error"
	codeInternal       = "internal_error"
)

type errorBody struct {
	Code    string `json:"code"`
	Message string `json:"message"`
}

// apiError は利用者に返せるエラー。message は日本語で、個人情報や内部詳細を含めない。
type apiError struct {
	status  int
	code    string
	message string
}

func (e *apiError) Error() string { return e.code + ": " + e.message }

func errBadRequest(msg string) *apiError {
	return &apiError{http.StatusBadRequest, codeInvalidRequest, msg}
}
func errUnauthorized(msg string) *apiError {
	return &apiError{http.StatusUnauthorized, codeUnauthorized, msg}
}
func errForbidden(msg string) *apiError { return &apiError{http.StatusForbidden, codeForbidden, msg} }
func errNotFound(msg string) *apiError  { return &apiError{http.StatusNotFound, codeNotFound, msg} }
func errConflict(msg string) *apiError  { return &apiError{http.StatusConflict, codeConflict, msg} }
func errUnprocessable(msg string) *apiError {
	return &apiError{http.StatusUnprocessableEntity, codeUnprocessable, msg}
}
func errInternal() *apiError {
	return &apiError{http.StatusInternalServerError, codeInternal, "サーバーでエラーが発生しました。"}
}

// fromStore は store のエラーを API エラーにする。対応する種別が無ければそのまま返す(500 になる)。
func fromStore(err error, notFound, conflict string) error {
	switch {
	case errors.Is(err, store.ErrNotFound):
		return errNotFound(notFound)
	case errors.Is(err, store.ErrConflict):
		return errConflict(conflict)
	}
	return err
}

// fromGemini は Gemini 呼び出しの失敗を 502 にする。
func fromGemini(err error, msg string) error {
	if errors.Is(err, gemini.ErrUpstream) {
		return &apiError{http.StatusBadGateway, codeUpstream, msg}
	}
	return err
}
