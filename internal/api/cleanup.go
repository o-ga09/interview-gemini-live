package api

import (
	"crypto/subtle"
	"net/http"
	"strings"
	"time"

	"github.com/labstack/echo/v5"
)

const (
	headerAuthorization = "Authorization"
	bearerPrefix        = "Bearer "
)

// CleanupResponse は期限切れデータの削除結果(個人情報は含めない)。
type CleanupResponse struct {
	RetentionDays   int    `json:"retentionDays"`
	Cutoff          string `json:"cutoff"`
	DeletedSessions int    `json:"deletedSessions"`
}

// Cleanup は保存期間(RETENTION_DAYS)を過ぎたセッションを削除する(ADR-0012 の C2)。
// Vercel Cron が日次で GET を呼ぶ。ログイン済みの利用者ではなく、CRON_SECRET(Authorization: Bearer)で認証する。
// CRON_SECRET が未設定なら、誰も認証できないように 500 にする(削除は行わない)。
func (s *Server) Cleanup(c *echo.Context) error {
	if s.cfg.CronSecret == "" {
		s.log.Error("cleanup refused: CRON_SECRET is not set")
		return errInternal()
	}
	// "Bearer " 接頭辞は必須(接頭辞の無い値は、鍵そのものでも通さない)。
	got, ok := strings.CutPrefix(c.Request().Header.Get(headerAuthorization), bearerPrefix)
	if !ok || got == "" || subtle.ConstantTimeCompare([]byte(got), []byte(s.cfg.CronSecret)) != 1 {
		return errUnauthorized(msgUnauthorized)
	}
	cutoff := s.now().AddDate(0, 0, -s.cfg.RetentionDays)
	deleted, keys, err := s.store.DeleteSessionsBefore(c.Request().Context(), cutoff)
	if err != nil {
		return err
	}
	if len(keys) > 0 {
		// 録音オブジェクト(R2)の削除は未実装(録音機能 #17)。DB の行は消えたため件数だけ残す。
		s.log.Warn("recording objects remain in object storage", "count", len(keys))
	}
	s.log.Info("expired sessions deleted", "count", deleted, "retentionDays", s.cfg.RetentionDays)
	return c.JSON(http.StatusOK, CleanupResponse{
		RetentionDays: s.cfg.RetentionDays, Cutoff: cutoff.Format(time.RFC3339), DeletedSessions: deleted,
	})
}
