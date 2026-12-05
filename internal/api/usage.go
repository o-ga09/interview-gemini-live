package api

import (
	"context"
	"net/http"
	"time"

	"github.com/labstack/echo/v5"

	"github.com/o-ga09/interview-gemini-live/internal/store"
)

// 利用量の状態(openapi の Usage.status)。
const (
	usageUnlimited = "unlimited" // 月間上限が未設定
	usageOK        = "ok"
	usageWarning   = "warning" // 上限 × アラート比率 以上
	usageExceeded  = "exceeded"
)

const (
	// usageListLimit は 1 か月に数える最大セッション数(個人利用の想定を十分に超える)。
	usageListLimit = 1000
	// defaultAlertRatio は月間上限に対するアラート比率の既定。仮置き(未決定。ADR-0015)。
	defaultAlertRatio = 0.8
	usageMonthLayout  = "2006-01"
)

// usageZone は「月」の区切りに使うタイムゾーン。利用者は日本のため JST(夏時間なし)固定とする。
var usageZone = time.FixedZone("Asia/Tokyo", 9*60*60)

type SessionUsageItem struct {
	SessionID       string    `json:"sessionId"`
	StartedAt       time.Time `json:"startedAt"`
	Status          string    `json:"status"`
	DurationSeconds int64     `json:"durationSeconds"`
}

type UsageLimits struct {
	// MaxSessionSeconds / MonthlyLimitSeconds は未設定(未決定)なら null。
	MaxSessionSeconds   *int64  `json:"maxSessionSeconds"`
	MonthlyLimitSeconds *int64  `json:"monthlyLimitSeconds"`
	AlertRatio          float64 `json:"alertRatio"`
}

type UsageResponse struct {
	Month        string             `json:"month"`
	Timezone     string             `json:"timezone"`
	SessionCount int                `json:"sessionCount"`
	TotalSeconds int64              `json:"totalSeconds"`
	Sessions     []SessionUsageItem `json:"sessions"`
	Limits       UsageLimits        `json:"limits"`
	Status       string             `json:"status"`
}

// GetUsage は月ごとのセッション利用量(時間)と、上限に対する状態を返す。
// 利用量は面接の長さ(開始〜終了)から算出し、文字起こし・プロフィールなどの本文は読まない。
func (s *Server) GetUsage(c *echo.Context) error {
	var q UsageQuery
	if err := bind(c, &q); err != nil {
		return err
	}
	now := s.now()
	from, to, month := monthRange(q.Month, now)
	res, err := s.usage(c.Request().Context(), from, to, month, now)
	if err != nil {
		return err
	}
	return c.JSON(http.StatusOK, res)
}

func (s *Server) usage(ctx context.Context, from, to time.Time, month string, now time.Time) (UsageResponse, error) {
	rows, err := s.store.ListSessionUsage(ctx, from, to, usageListLimit)
	if err != nil {
		return UsageResponse{}, err
	}
	res := UsageResponse{
		Month: month, Timezone: usageZone.String(), SessionCount: len(rows),
		Sessions: make([]SessionUsageItem, len(rows)),
		Limits:   UsageLimits{AlertRatio: s.cfg.AlertRatio},
	}
	if s.cfg.MaxSession > 0 {
		v := int64(s.cfg.MaxSession / time.Second)
		res.Limits.MaxSessionSeconds = &v
	}
	if s.cfg.MonthlyLimit > 0 {
		v := int64(s.cfg.MonthlyLimit / time.Second)
		res.Limits.MonthlyLimitSeconds = &v
	}
	for i, r := range rows {
		d := sessionSeconds(r, now, s.liveTokenTTL())
		res.TotalSeconds += d
		res.Sessions[i] = SessionUsageItem{SessionID: r.ID, StartedAt: r.StartedAt.UTC(), Status: r.Status, DurationSeconds: d}
	}
	res.Status = usageStatus(time.Duration(res.TotalSeconds)*time.Second, s.cfg.MonthlyLimit, s.cfg.AlertRatio)
	return res, nil
}

// liveTokenTTL は Live プロキシ接続チケットの有効期間(= 1 セッションが使える最長時間)。最大時間の設定があれば短くする。
func (s *Server) liveTokenTTL() time.Duration {
	if s.cfg.MaxSession > 0 && s.cfg.MaxSession < liveTokenTTL {
		return s.cfg.MaxSession
	}
	return liveTokenTTL
}

// sessionSeconds はセッションの利用秒数。終了時刻があればその差、無ければ(終了前・異常終了)現在までを
// トークンの有効期間で頭打ちにする(それ以降は Live API に接続し続けられないため)。
func sessionSeconds(u store.SessionUsage, now time.Time, ttl time.Duration) int64 {
	var d time.Duration
	if u.EndedAt != nil {
		d = u.EndedAt.Sub(u.StartedAt)
	} else {
		d = min(now.Sub(u.StartedAt), ttl)
	}
	return int64(max(d, 0) / time.Second)
}

// usageStatus は月間の利用時間を上限と比べた状態。上限が未設定(0)なら unlimited。
func usageStatus(total, limit time.Duration, ratio float64) string {
	switch {
	case limit <= 0:
		return usageUnlimited
	case total >= limit:
		return usageExceeded
	case float64(total) >= float64(limit)*ratio:
		return usageWarning
	}
	return usageOK
}

// monthRange は "YYYY-MM"(空なら now の月)の [開始, 翌月開始) を JST で返す。形式は検証済みの前提。
func monthRange(month string, now time.Time) (from, to time.Time, label string) {
	if month == "" {
		month = now.In(usageZone).Format(usageMonthLayout)
	}
	from, _ = time.ParseInLocation(usageMonthLayout, month, usageZone)
	return from.UTC(), from.AddDate(0, 1, 0).UTC(), month
}

// warnMonthlyUsage は月間の利用時間がアラート比率を超えていたら警告ログを出す(アラートの下地)。
// ログには時間と状態だけを出す。失敗してもセッション作成は止めない。
func (s *Server) warnMonthlyUsage(ctx context.Context) {
	if s.cfg.MonthlyLimit <= 0 {
		return
	}
	now := s.now()
	from, to, month := monthRange("", now)
	res, err := s.usage(ctx, from, to, month, now)
	if err != nil {
		s.log.Warn("usage check failed", "err", err)
		return
	}
	if res.Status == usageWarning || res.Status == usageExceeded {
		s.log.Warn("monthly usage alert", "month", month, "status", res.Status,
			"total_seconds", res.TotalSeconds, "limit_seconds", *res.Limits.MonthlyLimitSeconds)
	}
}
