package store

import (
	"crypto/aes"
	"crypto/cipher"
	"crypto/rand"
	"crypto/sha256"
	"encoding/base64"
	"encoding/hex"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"os"
	"strings"
)

// 個人情報列のアプリ側暗号化(ADR-0012 の A2)。AES-256-GCM で、鍵は環境変数から読む。
//
// 暗号文は `enc:v1:<鍵 ID>:<base64(nonce || 暗号文)>` の文字列。text 列にはそのまま、jsonb 列には JSON 文字列として
// 入れるため、スキーマは変えない。接頭辞の無い値は暗号化前のデータ(平文)として読める(既存データの移行中も動く)。
// 鍵が無い(未設定)ときは暗号化せず、従来どおり平文で保存する。
//
// 暗号化すると、その列は検索・集計できない(現状、本文検索の機能は無い)。鍵を失うとデータは読めなくなる。
const (
	// EnvDataEncryptionKey は暗号化に使う鍵(base64 の 32 バイト)。`openssl rand -base64 32` で作る。
	EnvDataEncryptionKey = "DATA_ENCRYPTION_KEY"
	// EnvDataEncryptionKeyPrevious は鍵の更新中だけ設定する、復号専用の旧鍵(カンマ区切りで複数可)。
	EnvDataEncryptionKeyPrevious = "DATA_ENCRYPTION_KEY_PREVIOUS"

	encPrefix  = "enc:v1:"
	keyBytes   = 32
	kidHexLen  = 8
	encPartsN  = 2 // 鍵 ID と本体
	nonceBytes = 12
)

var (
	// ErrNoKey は、暗号化された値を読むための鍵が設定されていないことを示す。
	ErrNoKey = errors.New("store: encrypted value but no matching data encryption key")
	// ErrDecrypt は復号に失敗したことを示す(値が壊れている、または列が違う)。値は含めない。
	ErrDecrypt = errors.New("store: decrypt failed")
)

// Cipher は個人情報列の暗号化・復号。nil の *Cipher は「暗号化しない」(平文のまま保存し、暗号文は読めない)。
type Cipher struct {
	primary string // 暗号化に使う鍵の ID
	aead    map[string]cipher.AEAD
}

// NewCipher は primary(暗号化と復号)と previous(復号のみ)の鍵(base64 の 32 バイト)から Cipher を作る。
// エラーに鍵の値は含めない。
func NewCipher(primary string, previous ...string) (*Cipher, error) {
	c := &Cipher{aead: map[string]cipher.AEAD{}}
	for i, k := range append([]string{primary}, previous...) {
		kid, aead, err := parseKey(k)
		if err != nil {
			if i == 0 {
				return nil, fmt.Errorf("%s: %w", EnvDataEncryptionKey, err)
			}
			return nil, fmt.Errorf("%s: %w", EnvDataEncryptionKeyPrevious, err)
		}
		if i == 0 {
			c.primary = kid
		}
		c.aead[kid] = aead
	}
	return c, nil
}

// CipherFromEnv は環境変数から Cipher を作る。DATA_ENCRYPTION_KEY が未設定なら nil(暗号化しない)。
func CipherFromEnv() (*Cipher, error) {
	primary := strings.TrimSpace(os.Getenv(EnvDataEncryptionKey))
	if primary == "" {
		return nil, nil
	}
	var previous []string
	for _, k := range strings.Split(os.Getenv(EnvDataEncryptionKeyPrevious), ",") {
		if k = strings.TrimSpace(k); k != "" {
			previous = append(previous, k)
		}
	}
	return NewCipher(primary, previous...)
}

func parseKey(b64 string) (string, cipher.AEAD, error) {
	raw, err := base64.StdEncoding.DecodeString(strings.TrimSpace(b64))
	if err != nil || len(raw) != keyBytes {
		return "", nil, errors.New("must be a base64-encoded 32-byte key")
	}
	block, err := aes.NewCipher(raw)
	if err != nil {
		return "", nil, errors.New("invalid key")
	}
	aead, err := cipher.NewGCM(block)
	if err != nil {
		return "", nil, errors.New("invalid key")
	}
	sum := sha256.Sum256(raw)
	return hex.EncodeToString(sum[:])[:kidHexLen], aead, nil
}

// encrypted は値が暗号文の形式か。
func encrypted(s string) bool { return strings.HasPrefix(s, encPrefix) }

// currentKey は s が現在の(暗号化に使う)鍵で暗号化済みか。再暗号化が必要かの判定に使う。
func (c *Cipher) currentKey(s string) bool {
	return c != nil && strings.HasPrefix(s, encPrefix+c.primary+":")
}

// seal は plain を暗号化する。aad は列の識別子で、別の列に暗号文を差し替えても復号できないようにする。
func (c *Cipher) seal(plain, aad string) (string, error) {
	if c == nil {
		return plain, nil
	}
	aead := c.aead[c.primary]
	nonce := make([]byte, nonceBytes)
	if _, err := io.ReadFull(rand.Reader, nonce); err != nil {
		return "", err
	}
	out := aead.Seal(nonce, nonce, []byte(plain), []byte(aad))
	return encPrefix + c.primary + ":" + base64.RawStdEncoding.EncodeToString(out), nil
}

// open は seal の逆。接頭辞が無い値は平文として、そのまま返す。
func (c *Cipher) open(s, aad string) (string, error) {
	if !encrypted(s) {
		return s, nil
	}
	if c == nil {
		return "", ErrNoKey
	}
	parts := strings.SplitN(strings.TrimPrefix(s, encPrefix), ":", encPartsN)
	if len(parts) != encPartsN {
		return "", ErrDecrypt
	}
	aead, ok := c.aead[parts[0]]
	if !ok {
		return "", ErrNoKey
	}
	raw, err := base64.RawStdEncoding.DecodeString(parts[1])
	if err != nil || len(raw) < nonceBytes {
		return "", ErrDecrypt
	}
	plain, err := aead.Open(nil, raw[:nonceBytes], raw[nonceBytes:], []byte(aad))
	if err != nil {
		return "", ErrDecrypt
	}
	return string(plain), nil
}

// sealJSON は jsonb 列の値を暗号化する(暗号文は JSON 文字列として入る)。空(NULL)はそのまま。
func (c *Cipher) sealJSON(raw json.RawMessage, aad string) (json.RawMessage, error) {
	if c == nil || len(raw) == 0 {
		return raw, nil
	}
	s, err := c.seal(string(raw), aad)
	if err != nil {
		return nil, err
	}
	return json.Marshal(s)
}

// openJSON は sealJSON の逆。JSON 文字列でない値・接頭辞の無い値は平文として、そのまま返す。
func (c *Cipher) openJSON(raw json.RawMessage, aad string) (json.RawMessage, error) {
	if len(raw) == 0 || raw[0] != '"' {
		return raw, nil
	}
	var s string
	if err := json.Unmarshal(raw, &s); err != nil || !encrypted(s) {
		return raw, nil
	}
	plain, err := c.open(s, aad)
	return json.RawMessage(plain), err
}

// 暗号化する列(AAD を兼ねる)。
const (
	aadProfilesWorkHistory = "profiles.work_history"
	aadProfilesSkills      = "profiles.skills"
	aadProfilesEducation   = "profiles.education"
	aadProfilesTarget      = "profiles.target"
	aadProfilesSelfPR      = "profiles.self_pr"
	aadSessionsSnapshot    = "sessions.profile_snapshot"
	aadTurnsText           = "transcript_turns.text"
)
