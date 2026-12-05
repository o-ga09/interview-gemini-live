// Package logging は個人情報・秘密を出さない構造化ログ(slog の JSON)を作る(NF-9)。
//
// 方針は二重にしてある。
//   - 属性名による遮断: 文字起こし・プロフィール・プロンプト・トークンなどを表す属性名(text、profile、token など)は、
//     値に関わらず [REDACTED] にする。グループ名が該当する場合も、配下をすべて遮断する。
//   - 値の走査: 文字列・エラーの値から、メールアドレス・電話番号・API キー・エフェメラルトークン・
//     認証情報入り URL・署名付き URL の署名を取り除く。
//
// これは最後の砦であり、呼び出し側は本文や個人情報をそもそもログに渡さないこと。
// 値の走査は網羅的ではない(自由文に含まれる氏名などは検出できない)。
package logging

import (
	"fmt"
	"io"
	"log/slog"
	"os"
	"regexp"
	"strings"
)

// Redacted は遮断した値の代わりに出す文字列。
const Redacted = "[REDACTED]"

// envLogLevel は DEBUG / INFO / WARN / ERROR(省略時 INFO)。
const envLogLevel = "LOG_LEVEL"

// sensitiveKeys は値を出さない属性名(小文字化し、`_` と `-` を除いた形で比較する)。
var sensitiveKeys = map[string]bool{
	// 文字起こし・音声・プロンプト
	"text": true, "transcript": true, "turns": true, "audio": true, "prompt": true,
	"instruction": true, "systeminstruction": true, "body": true, "content": true,
	// プロフィール
	"profile": true, "profilesnapshot": true, "snapshot": true, "selfpr": true,
	"workhistory": true, "education": true, "target": true, "email": true,
	// 認証・秘密
	"token": true, "accesstoken": true, "apikey": true, "authorization": true, "cookie": true,
	"password": true, "secret": true, "signature": true, "databaseurl": true, "dsn": true,
	"url": true, "presignedurl": true,
}

var scrubbers = []struct {
	re   *regexp.Regexp
	repl string
}{
	// 認証情報入り URL(postgres://user:pass@host)。email より先に処理する。
	{regexp.MustCompile(`([a-zA-Z][a-zA-Z0-9+.\-]*://)[^\s/@]+@`), "${1}" + Redacted + "@"},
	// 署名付き URL の署名・認証情報
	{regexp.MustCompile(`(?i)(X-Amz-(?:Signature|Credential|Security-Token))=[^&\s"']+`), "${1}=" + Redacted},
	// Google API キー
	{regexp.MustCompile(`AIza[0-9A-Za-z_\-]{20,}`), Redacted},
	// Gemini のエフェメラルトークン
	{regexp.MustCompile(`auth_tokens/[^\s"']+`), Redacted},
	{regexp.MustCompile(`(?i)\bbearer\s+[A-Za-z0-9._~+/\-]+=*`), "Bearer " + Redacted},
	{regexp.MustCompile(`[A-Za-z0-9._%+\-]+@[A-Za-z0-9.\-]+\.[A-Za-z]{2,}`), Redacted},
	// 日本の電話番号(ハイフン区切り)
	{regexp.MustCompile(`\b0\d{1,4}-\d{1,4}-\d{3,4}\b`), Redacted},
}

// Scrub は文字列から個人情報・秘密のパターンを取り除く。
func Scrub(s string) string {
	for _, sc := range scrubbers {
		s = sc.re.ReplaceAllString(s, sc.repl)
	}
	return s
}

func sensitive(key string) bool {
	return sensitiveKeys[strings.NewReplacer("_", "", "-", "").Replace(strings.ToLower(key))]
}

// replaceAttr は slog.HandlerOptions.ReplaceAttr。
func replaceAttr(groups []string, a slog.Attr) slog.Attr {
	if sensitive(a.Key) {
		return slog.String(a.Key, Redacted)
	}
	for _, g := range groups {
		if sensitive(g) {
			return slog.String(a.Key, Redacted)
		}
	}
	switch a.Value.Kind() {
	case slog.KindString:
		return slog.String(a.Key, Scrub(a.Value.String()))
	case slog.KindAny:
		switch v := a.Value.Any().(type) {
		case error:
			return slog.String(a.Key, Scrub(v.Error()))
		case fmt.Stringer:
			return slog.String(a.Key, Scrub(v.String()))
		default:
			// 型が分からない値(構造体・マップなど)は中身を保証できないため、型名だけにする。
			return slog.String(a.Key, fmt.Sprintf("%T", v))
		}
	}
	return a
}

// New は w に JSON で出すロガーを作る。
func New(w io.Writer, level slog.Leveler) *slog.Logger {
	return slog.New(slog.NewJSONHandler(w, &slog.HandlerOptions{Level: level, ReplaceAttr: replaceAttr}))
}

// FromEnv は標準エラー出力(Vercel のログ)に出すロガーを作る。レベルは LOG_LEVEL。
func FromEnv() *slog.Logger {
	var level slog.Level
	if err := level.UnmarshalText([]byte(os.Getenv(envLogLevel))); err != nil {
		level = slog.LevelInfo
	}
	return New(os.Stderr, level)
}
