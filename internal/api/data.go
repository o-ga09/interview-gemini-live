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
	keys, err := s.store.DeleteAll(c.Request().Context())
	if err != nil {
		return err
	}
	if len(keys) > 0 {
		// 録音オブジェクト(R2)の削除は未実装(録音機能 #17 の採用時に実装)。DB の行は消えたため件数だけ残す。
		s.log.Warn("recording objects remain in object storage", "count", len(keys))
	}
	return c.NoContent(http.StatusNoContent)
}
