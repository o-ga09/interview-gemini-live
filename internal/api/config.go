package api

import (
	"errors"
	"fmt"
	"os"
	"strconv"
	"time"
)

// 利用量の上限・アラートの環境変数。値は Vercel の環境変数で設定する(推奨: 30 分 / 300 分 / 0.8。docs/deploy.md、ADR-0015)。未設定なら上限なし。
const (
	envSessionMaxMinutes   = "SESSION_MAX_MINUTES"
	envMonthlyLimitMinutes = "MONTHLY_LIMIT_MINUTES"
	envMonthlyAlertRatio   = "MONTHLY_ALERT_RATIO"
)

// ConfigFromEnv は環境変数から Config を作る。不正な値はエラーにする(変数名だけを示し、値は含めない)。
func ConfigFromEnv() (Config, error) {
	cfg := Config{LiveModel: envOr(envLiveModel, defaultLiveModel), EvalModel: envOr(envEvalModel, defaultEvalModel)}
	var err error
	if cfg.MaxSession, err = minutesFromEnv(envSessionMaxMinutes); err != nil {
		return Config{}, err
	}
	if cfg.MonthlyLimit, err = minutesFromEnv(envMonthlyLimitMinutes); err != nil {
		return Config{}, err
	}
	if s := os.Getenv(envMonthlyAlertRatio); s != "" {
		r, err := strconv.ParseFloat(s, 64)
		if err != nil || r <= 0 || r > 1 {
			return Config{}, fmt.Errorf("%s must be a number in (0, 1]", envMonthlyAlertRatio)
		}
		cfg.AlertRatio = r
	}
	return cfg, nil
}

// minutesFromEnv は分(正の整数)の環境変数を Duration にする。未設定なら 0。
func minutesFromEnv(key string) (time.Duration, error) {
	s := os.Getenv(key)
	if s == "" {
		return 0, nil
	}
	n, err := strconv.ParseInt(s, 10, 32)
	if err != nil || n < 1 {
		return 0, errors.New(key + " must be a positive integer (minutes)")
	}
	return time.Duration(n) * time.Minute, nil
}
