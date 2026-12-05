package logging_test

import (
	"bytes"
	"errors"
	"log/slog"
	"strings"
	"testing"

	"github.com/o-ga09/interview-gemini-live/internal/logging"
)

func TestScrub(t *testing.T) {
	tests := []struct {
		name  string
		in    string
		leak  string // 出力に残ってはならない文字列
		keeps string // 出力に残るべき文字列(空なら検査しない)
	}{
		{"メールアドレス", "contact taro.yamada+x@example.co.jp now", "taro.yamada", "contact"},
		{"電話番号", "tel 090-1234-5678 です", "1234-5678", "tel"},
		{"Google API キー", "key=AIzaSyA1234567890abcdefghijklmnopqrstu end", "AIzaSyA1234567890", "end"},
		{"エフェメラルトークン", "token auth_tokens/abc123xyz/def", "abc123xyz", ""},
		{"Bearer", "Authorization: Bearer abc.def-ghi_jkl", "abc.def-ghi_jkl", "Bearer"},
		{"DB 接続文字列", "dial postgres://user:p%40ss@ep-x.neon.tech/db?sslmode=require failed", "p%40ss", "ep-x.neon.tech"},
		{"署名付き URL", "PUT https://a.r2.cloudflarestorage.com/b/k?X-Amz-Credential=AK%2Fx&X-Amz-Signature=deadbeef01&X-Amz-Date=1", "deadbeef01", "X-Amz-Date=1"},
	}
	for _, tc := range tests {
		t.Run(tc.name, func(t *testing.T) {
			got := logging.Scrub(tc.in)
			if strings.Contains(got, tc.leak) {
				t.Errorf("leaked %q in %q", tc.leak, got)
			}
			if tc.keeps != "" && !strings.Contains(got, tc.keeps) {
				t.Errorf("lost %q in %q", tc.keeps, got)
			}
		})
	}
	t.Run("個人情報を含まない文は変えない", func(t *testing.T) {
		const in = "internal error: connection reset"
		if got := logging.Scrub(in); got != in {
			t.Errorf("got %q", got)
		}
	})
}

func logTo(t *testing.T, fn func(*slog.Logger)) string {
	t.Helper()
	var buf bytes.Buffer
	fn(logging.New(&buf, slog.LevelDebug))
	return buf.String()
}

func TestLogger_RedactsSensitiveKeys(t *testing.T) {
	const canary = "秘密の志望動機カナリア"
	out := logTo(t, func(l *slog.Logger) {
		l.Info("saved",
			slog.String("text", canary),
			slog.String("self_pr", canary),
			slog.String("Transcript", canary),
			slog.String("api-key", canary),
			slog.Group("profile", slog.String("company", canary)),
			slog.Group("req", slog.String("systemInstruction", canary), slog.String("path", "/api/sessions")),
			slog.Int("turns", 12),
			slog.Int("status", 200),
		)
	})
	if strings.Contains(out, canary) {
		t.Errorf("canary leaked: %s", out)
	}
	for _, want := range []string{`"path":"/api/sessions"`, `"status":200`, `"msg":"saved"`} {
		if !strings.Contains(out, want) {
			t.Errorf("missing %s in %s", want, out)
		}
	}
	if strings.Count(out, logging.Redacted) < 6 {
		t.Errorf("expected redactions: %s", out)
	}
}

func TestLogger_ScrubsValues(t *testing.T) {
	out := logTo(t, func(l *slog.Logger) {
		l.Error("failed for taro@example.com",
			slog.Any("err", errors.New("dial postgres://u:secretpw@host/db: refused")),
			slog.String("detail", "call 03-1234-5678"),
			slog.Any("payload", map[string]string{"x": "taro@example.com"}),
		)
	})
	for _, leak := range []string{"taro@example.com", "secretpw", "1234-5678"} {
		if strings.Contains(out, leak) {
			t.Errorf("leaked %q: %s", leak, out)
		}
	}
	if !strings.Contains(out, "map[string]string") {
		t.Errorf("unknown types should be logged by type only: %s", out)
	}
}
