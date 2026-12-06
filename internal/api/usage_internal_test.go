package api

import (
	"strings"
	"testing"
	"time"

	"github.com/o-ga09/interview-gemini-live/internal/store"
)

func TestSessionSeconds(t *testing.T) {
	start := time.Date(2026, 12, 1, 10, 0, 0, 0, time.UTC)
	at := func(m int) *time.Time { v := start.Add(time.Duration(m) * time.Minute); return &v }
	tests := []struct {
		name string
		u    store.SessionUsage
		now  time.Time
		ttl  time.Duration
		want int64
	}{
		{"終了済みは開始〜終了", store.SessionUsage{StartedAt: start, EndedAt: at(12)}, start.Add(time.Hour), 30 * time.Minute, 720},
		{"終了前は現在まで", store.SessionUsage{StartedAt: start}, start.Add(5 * time.Minute), 30 * time.Minute, 300},
		{"終了前でもトークン有効期間で頭打ち", store.SessionUsage{StartedAt: start}, start.Add(3 * time.Hour), 30 * time.Minute, 1800},
		{"負の差は 0", store.SessionUsage{StartedAt: start, EndedAt: at(-1)}, start, time.Hour, 0},
	}
	for _, tc := range tests {
		t.Run(tc.name, func(t *testing.T) {
			if got := sessionSeconds(tc.u, tc.now, tc.ttl); got != tc.want {
				t.Errorf("got %d, want %d", got, tc.want)
			}
		})
	}
}

func TestUsageStatus(t *testing.T) {
	const limit = 100 * time.Minute
	tests := []struct {
		name  string
		total time.Duration
		limit time.Duration
		want  string
	}{
		{"上限未設定", 999 * time.Hour, 0, usageUnlimited},
		{"余裕あり", 79 * time.Minute, limit, usageOK},
		{"アラート比率ちょうどで警告", 80 * time.Minute, limit, usageWarning},
		{"上限ちょうどで超過", 100 * time.Minute, limit, usageExceeded},
		{"上限超過", 120 * time.Minute, limit, usageExceeded},
	}
	for _, tc := range tests {
		t.Run(tc.name, func(t *testing.T) {
			if got := usageStatus(tc.total, tc.limit, 0.8); got != tc.want {
				t.Errorf("got %s, want %s", got, tc.want)
			}
		})
	}
}

func TestMonthRange(t *testing.T) {
	t.Run("省略時は JST の今月(UTC では前月末でも JST の月)", func(t *testing.T) {
		// 2026-11-30 16:00 UTC は JST で 2026-12-01 01:00
		from, to, label := monthRange("", time.Date(2026, 11, 30, 16, 0, 0, 0, time.UTC))
		if label != "2026-12" || !from.Equal(time.Date(2026, 11, 30, 15, 0, 0, 0, time.UTC)) ||
			!to.Equal(time.Date(2026, 12, 31, 15, 0, 0, 0, time.UTC)) {
			t.Errorf("%s %v %v", label, from, to)
		}
	})
	t.Run("年またぎ", func(t *testing.T) {
		from, to, label := monthRange("2026-12", time.Now())
		if label != "2026-12" || to.Sub(from) != 31*24*time.Hour {
			t.Errorf("%s %v %v", label, from, to)
		}
	})
}

func TestConfigFromEnv(t *testing.T) {
	clear := func(t *testing.T) {
		for _, k := range []string{envSessionMaxMinutes, envMonthlyLimitMinutes, envMonthlyAlertRatio} {
			t.Setenv(k, "")
		}
	}
	t.Run("未設定は上限なし", func(t *testing.T) {
		clear(t)
		cfg, err := ConfigFromEnv()
		if err != nil || cfg.MaxSession != 0 || cfg.MonthlyLimit != 0 || cfg.AlertRatio != 0 {
			t.Errorf("%+v %v", cfg, err)
		}
		if cfg.LiveModel != defaultLiveModel || cfg.EvalModel != defaultEvalModel {
			t.Errorf("models: %+v", cfg)
		}
	})
	t.Run("設定できる", func(t *testing.T) {
		clear(t)
		t.Setenv(envSessionMaxMinutes, "20")
		t.Setenv(envMonthlyLimitMinutes, "300")
		t.Setenv(envMonthlyAlertRatio, "0.9")
		cfg, err := ConfigFromEnv()
		if err != nil || cfg.MaxSession != 20*time.Minute || cfg.MonthlyLimit != 300*time.Minute || cfg.AlertRatio != 0.9 {
			t.Errorf("%+v %v", cfg, err)
		}
	})
	for _, tc := range []struct{ key, val string }{
		{envSessionMaxMinutes, "abc"}, {envSessionMaxMinutes, "0"}, {envMonthlyLimitMinutes, "-5"},
		{envMonthlyAlertRatio, "0"}, {envMonthlyAlertRatio, "1.5"}, {envMonthlyAlertRatio, "x"},
	} {
		t.Run("不正: "+tc.key+"="+tc.val, func(t *testing.T) {
			clear(t)
			t.Setenv(tc.key, tc.val)
			_, err := ConfigFromEnv()
			if err == nil {
				t.Fatal("expected error")
			}
			if tc.val != "" && len(tc.val) > 2 && strings.Contains(err.Error(), tc.val) {
				t.Errorf("error must not echo the value: %v", err)
			}
		})
	}
}

func TestDefaultModels_AreVertexIDs(t *testing.T) {
	// 既定の Live モデルは Vertex AI の公式ドキュメント(2026-12-06)に載る ID で、使えるロケーションを伴う。
	// 存在しない ID(例: gemini-4-live)は Vertex が「モデルが見つからない」と 1008 で閉じる。
	if defaultLiveModel != "gemini-3.8-live" || defaultLiveLocation != "us-central1" {
		t.Errorf("live default: %q @ %q", defaultLiveModel, defaultLiveLocation)
	}
	t.Run("環境変数で上書きできる", func(t *testing.T) {
		for _, k := range []string{envSessionMaxMinutes, envMonthlyLimitMinutes, envMonthlyAlertRatio} {
			t.Setenv(k, "")
		}
		t.Setenv(envLiveModel, "gemini-live-2.5-flash-native-audio")
		cfg, err := ConfigFromEnv()
		if err != nil || cfg.LiveModel != "gemini-live-2.5-flash-native-audio" {
			t.Errorf("%+v %v", cfg, err)
		}
	})
}
