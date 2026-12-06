// Package r2 は Cloudflare R2(S3 互換)の署名付き URL を発行する。
// 録音保存(F-12、Q7)を採用した場合の下地であり、現状は API から呼ばれていない。
// バケットは非公開のまま、ブラウザが署名付き URL で直接アップロード/取得する(サーバーは音声を経由しない)。
// 外部ライブラリは使わず、S3 の SigV4 クエリ署名(UNSIGNED-PAYLOAD)を標準ライブラリだけで実装している。
// 秘密情報(アクセスキー・署名付き URL)はログやエラーに出さない(NF-9)。
package r2

import (
	"crypto/hmac"
	"crypto/sha256"
	"encoding/hex"
	"errors"
	"fmt"
	"os"
	"sort"
	"strings"
	"time"
)

// 環境変数。Cloudflare の R2 > API トークンで作る「S3 互換の認証情報」を使う。
const (
	envAccountID       = "R2_ACCOUNT_ID"
	envAccessKeyID     = "R2_ACCESS_KEY_ID"
	envSecretAccessKey = "R2_SECRET_ACCESS_KEY"
	envBucket          = "R2_BUCKET"
)

const (
	// region は R2 の署名に使う固定値。
	region  = "auto"
	service = "s3"

	// MaxExpiry は署名付き URL の最長有効期間(SigV4 の上限は 7 日)。
	MaxExpiry = 7 * 24 * time.Hour
)

// ErrNotConfigured は R2 の環境変数が 1 つも設定されていないことを表す(録音を使わない構成では正常)。
var ErrNotConfigured = errors.New("r2 is not configured")

// ErrObjectNotFound は、オブジェクトが R2 に無いことを表す。
var ErrObjectNotFound = errors.New("r2: object not found")

// Config は R2 への接続設定。
type Config struct {
	AccountID       string
	AccessKeyID     string
	SecretAccessKey string
	Bucket          string
}

// ConfigFromEnv は環境変数から設定を作る。全て未設定なら ErrNotConfigured、一部だけなら不足を示すエラー。
// エラーには値を含めない。
func ConfigFromEnv() (Config, error) {
	c := Config{
		AccountID:       os.Getenv(envAccountID),
		AccessKeyID:     os.Getenv(envAccessKeyID),
		SecretAccessKey: os.Getenv(envSecretAccessKey),
		Bucket:          os.Getenv(envBucket),
	}
	if c == (Config{}) {
		return Config{}, ErrNotConfigured
	}
	if err := c.validate(); err != nil {
		return Config{}, err
	}
	return c, nil
}

func (c Config) validate() error {
	var missing []string
	for _, f := range []struct{ name, v string }{
		{envAccountID, c.AccountID}, {envAccessKeyID, c.AccessKeyID},
		{envSecretAccessKey, c.SecretAccessKey}, {envBucket, c.Bucket},
	} {
		if f.v == "" {
			missing = append(missing, f.name)
		}
	}
	if len(missing) > 0 {
		return fmt.Errorf("r2: missing %s", strings.Join(missing, ", "))
	}
	return nil
}

// Presigner は署名付き URL を発行する。
type Presigner struct {
	cfg Config
	// now は現在時刻(テスト用に差し替える)。
	now func() time.Time
}

// New は設定を検証して Presigner を作る。
func New(cfg Config) (*Presigner, error) {
	if err := cfg.validate(); err != nil {
		return nil, err
	}
	return &Presigner{cfg: cfg, now: time.Now}, nil
}

// PresignPut はオブジェクトをアップロードするための URL(HTTP PUT)を返す。
func (p *Presigner) PresignPut(key string, expiry time.Duration) (string, error) {
	return p.presign("PUT", key, expiry)
}

// PresignGet はオブジェクトを取得するための URL(HTTP GET)を返す。
func (p *Presigner) PresignGet(key string, expiry time.Duration) (string, error) {
	return p.presign("GET", key, expiry)
}

// PresignHead はオブジェクトの存在・大きさを確かめるための URL(HTTP HEAD)を返す。サーバー側から使う。
func (p *Presigner) PresignHead(key string, expiry time.Duration) (string, error) {
	return p.presign("HEAD", key, expiry)
}

// PresignDelete はオブジェクトを削除するための URL(HTTP DELETE)を返す。全データ削除などサーバー側から使う。
func (p *Presigner) PresignDelete(key string, expiry time.Duration) (string, error) {
	return p.presign("DELETE", key, expiry)
}

func (p *Presigner) presign(method, key string, expiry time.Duration) (string, error) {
	if err := validateKey(key); err != nil {
		return "", err
	}
	if expiry < time.Second || expiry > MaxExpiry {
		return "", fmt.Errorf("r2: expiry must be between 1s and %s", MaxExpiry)
	}
	host := p.cfg.AccountID + ".r2.cloudflarestorage.com"
	// R2 はパススタイル(https://<account>.r2.cloudflarestorage.com/<bucket>/<key>)。
	path := "/" + p.cfg.Bucket + "/" + key
	return sign(signInput{
		method: method, host: host, path: path, region: region,
		accessKeyID: p.cfg.AccessKeyID, secret: p.cfg.SecretAccessKey,
		now: p.now(), expires: int64(expiry / time.Second),
	}), nil
}

// validateKey はオブジェクトキーを検証する。キーに個人情報を含めないこと(セッション ID など不透明な値にする)。
func validateKey(key string) error {
	switch {
	case key == "":
		return errors.New("r2: empty object key")
	case strings.HasPrefix(key, "/"):
		return errors.New("r2: object key must not start with '/'")
	case len(key) > 1024:
		return errors.New("r2: object key too long")
	}
	for _, seg := range strings.Split(key, "/") {
		if seg == "" || seg == "." || seg == ".." {
			return errors.New("r2: invalid object key segment")
		}
	}
	for _, r := range key {
		if r < 0x20 || r == 0x7f {
			return errors.New("r2: object key contains control characters")
		}
	}
	return nil
}

type signInput struct {
	method, host, path, region string
	accessKeyID, secret        string
	now                        time.Time
	expires                    int64
}

// sign は SigV4 のクエリ文字列認証(署名付き URL)を組み立てる。ペイロードは署名しない(UNSIGNED-PAYLOAD)。
func sign(in signInput) string {
	t := in.now.UTC()
	date := t.Format("20060102")
	stamp := t.Format("20060102T150405Z")
	scope := date + "/" + in.region + "/" + service + "/aws4_request"

	q := map[string]string{
		"X-Amz-Algorithm":     "AWS4-HMAC-SHA256",
		"X-Amz-Credential":    in.accessKeyID + "/" + scope,
		"X-Amz-Date":          stamp,
		"X-Amz-Expires":       fmt.Sprint(in.expires),
		"X-Amz-SignedHeaders": "host",
	}
	keys := make([]string, 0, len(q))
	for k := range q {
		keys = append(keys, k)
	}
	sort.Strings(keys)
	pairs := make([]string, len(keys))
	for i, k := range keys {
		pairs[i] = uriEncode(k, true) + "=" + uriEncode(q[k], true)
	}
	canonicalQuery := strings.Join(pairs, "&")
	canonicalPath := uriEncode(in.path, false)

	canonicalRequest := strings.Join([]string{
		in.method, canonicalPath, canonicalQuery, "host:" + in.host + "\n", "host", "UNSIGNED-PAYLOAD",
	}, "\n")
	stringToSign := strings.Join([]string{
		"AWS4-HMAC-SHA256", stamp, scope, hexSHA256(canonicalRequest),
	}, "\n")

	k := hmacSHA256([]byte("AWS4"+in.secret), date)
	k = hmacSHA256(k, in.region)
	k = hmacSHA256(k, service)
	k = hmacSHA256(k, "aws4_request")
	signature := hex.EncodeToString(hmacSHA256(k, stringToSign))

	return "https://" + in.host + canonicalPath + "?" + canonicalQuery + "&X-Amz-Signature=" + signature
}

// uriEncode は SigV4 の URI エンコード(RFC 3986 の非予約文字以外を %XX)。encodeSlash が false なら '/' は残す。
func uriEncode(s string, encodeSlash bool) string {
	var b strings.Builder
	for i := 0; i < len(s); i++ {
		c := s[i]
		switch {
		case c >= 'A' && c <= 'Z', c >= 'a' && c <= 'z', c >= '0' && c <= '9', c == '-', c == '_', c == '.', c == '~':
			b.WriteByte(c)
		case c == '/' && !encodeSlash:
			b.WriteByte(c)
		default:
			fmt.Fprintf(&b, "%%%02X", c)
		}
	}
	return b.String()
}

func hmacSHA256(key []byte, data string) []byte {
	h := hmac.New(sha256.New, key)
	h.Write([]byte(data))
	return h.Sum(nil)
}

func hexSHA256(s string) string {
	sum := sha256.Sum256([]byte(s))
	return hex.EncodeToString(sum[:])
}
