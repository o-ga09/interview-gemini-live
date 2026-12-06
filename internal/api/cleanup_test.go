package api_test

import (
	"bytes"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
	"time"

	"github.com/o-ga09/interview-gemini-live/internal/api"
)

const cronSecret = "test-cron-secret-0123456789abcdef"

// cleanup は GET /api/internal/cleanup を Authorization 付きで呼ぶ(auth が空なら付けない)。
func cleanup(t *testing.T, e *env, auth string) (int, string) {
	t.Helper()
	req := httptest.NewRequest(http.MethodGet, "/api/internal/cleanup", nil)
	if auth != "" {
		req.Header.Set("Authorization", auth)
	}
	rec := httptest.NewRecorder()
	e.h.ServeHTTP(rec, req)
	return rec.Code, rec.Body.String()
}

func TestCleanup_Auth(t *testing.T) {
	tests := []struct {
		name       string
		secret     string
		auth       string
		wantStatus int
	}{
		{"鍵が合えば実行できる", cronSecret, "Bearer " + cronSecret, 200},
		{"Authorization が無いと 401", cronSecret, "", 401},
		{"鍵が違うと 401", cronSecret, "Bearer wrong", 401},
		{"Bearer が無いと 401", cronSecret, cronSecret + "x", 401},
		{"鍵そのもの(接頭辞なし)でも 401", cronSecret, cronSecret, 401},
		{"CRON_SECRET 未設定なら、空の鍵でも通さず 500", "", "Bearer ", 500},
	}
	for _, tc := range tests {
		t.Run(tc.name, func(t *testing.T) {
			e := setupWith(t, func(c *api.Config) { c.CronSecret = tc.secret }, &bytes.Buffer{})
			if status, body := cleanup(t, e, tc.auth); status != tc.wantStatus {
				t.Fatalf("status = %d, want %d: %s", status, tc.wantStatus, body)
			}
		})
	}
}

func TestCleanup_DeletesOnlyExpiredSessions(t *testing.T) {
	// セッションの started_at は DB の now()(実時刻)なので、API の時計を進めて期限を跨がせる。
	clock := time.Now()
	var logs bytes.Buffer
	e := setupWith(t, func(c *api.Config) {
		c.CronSecret = cronSecret
		c.RetentionDays = 180
		c.Now = func() time.Time { return clock }
	}, &logs)
	id := finish(t, e, 10*time.Minute, "completed")

	t.Run("保存期間内なら削除しない", func(t *testing.T) {
		clock = time.Now().AddDate(0, 0, 179)
		status, body := cleanup(t, e, "Bearer "+cronSecret)
		if status != 200 || !strings.Contains(body, `"deletedSessions":0`) || !strings.Contains(body, `"retentionDays":180`) {
			t.Fatalf("%d %s", status, body)
		}
		if s, _ := e.do(t, "GET", "/api/sessions/"+id, nil); s != 200 {
			t.Fatalf("session should remain: %d", s)
		}
	})
	t.Run("保存期間を過ぎたら、文字起こしごと削除する", func(t *testing.T) {
		clock = time.Now().AddDate(0, 0, 181)
		status, body := cleanup(t, e, "Bearer "+cronSecret)
		if status != 200 || !strings.Contains(body, `"deletedSessions":1`) {
			t.Fatalf("%d %s", status, body)
		}
		if s, _ := e.do(t, "GET", "/api/sessions/"+id, nil); s != 404 {
			t.Fatalf("session should be deleted: %d", s)
		}
	})
	t.Run("削除のログは件数だけで、セッション ID を含めない", func(t *testing.T) {
		for _, line := range strings.Split(logs.String(), "\n") {
			if strings.Contains(line, "expired sessions deleted") && strings.Contains(line, id) {
				t.Errorf("log contains session id: %s", line)
			}
		}
	})
}

func TestConfigFromEnv_Retention(t *testing.T) {
	tests := []struct {
		name    string
		env     string
		want    int
		wantErr bool
	}{
		{"未設定は 180 日", "", 180, false},
		{"指定した日数", "90", 90, false},
		{"0 は不正", "0", 0, true},
		{"負数は不正", "-1", 0, true},
		{"数字以外は不正", "abc", 0, true},
	}
	for _, tc := range tests {
		t.Run(tc.name, func(t *testing.T) {
			t.Setenv("RETENTION_DAYS", tc.env)
			cfg, err := api.ConfigFromEnv()
			if (err != nil) != tc.wantErr {
				t.Fatalf("err = %v, wantErr %v", err, tc.wantErr)
			}
			if err == nil && cfg.RetentionDays != tc.want {
				t.Errorf("RetentionDays = %d, want %d", cfg.RetentionDays, tc.want)
			}
		})
	}
}
