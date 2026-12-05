package api

import (
	"net/http"

	"github.com/labstack/echo/v5"
)

// DeleteAllData は全データを削除する(S-8)。取り消せないため confirm=delete-all を必須とする。
func (s *Server) DeleteAllData(c *echo.Context) error {
	var q DeleteAllDataQuery
	if err := bind(c, &q); err != nil {
		return err
	}
	if err := s.store.DeleteAll(c.Request().Context()); err != nil {
		return err
	}
	return c.NoContent(http.StatusNoContent)
}
