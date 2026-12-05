package api

import (
	"net/http"

	"github.com/labstack/echo/v5"
)

// deleteAllData は全データを削除する(S-8)。取り消せないため confirm=delete-all を必須とする。
func (s *Server) deleteAllData(c *echo.Context) error {
	if c.QueryParam("confirm") != "delete-all" {
		return errBadRequest("confirm=delete-all を指定してください。")
	}
	if err := s.store.DeleteAll(c.Request().Context()); err != nil {
		return err
	}
	return c.NoContent(http.StatusNoContent)
}
