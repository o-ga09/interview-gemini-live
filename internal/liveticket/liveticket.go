// Package liveticket は Live API プロキシへの接続チケットを署名・検証する。
// POST /api/sessions が発行し、ブラウザがプロキシへ提示する。チケットはセッション ID と期限だけを持ち、
// システムインストラクションや Google のトークンは含まない(それらはサーバー側に留める)。
// 再接続(約 10 分ごとの切断や GoAway)のたびに検証できるよう、期限内は何度でも使える。
package liveticket

import (
	"crypto/hmac"
	"crypto/sha256"
	"crypto/subtle"
	"encoding/base64"
	"encoding/hex"
	"errors"
	"fmt"
	"strconv"
	"strings"
	"time"
)

const (
	version = "v1"
	// MinSecretBytes は署名鍵の最小の長さ。
	MinSecretBytes = 32
)

var (
	// ErrNotConfigured は署名鍵(LIVE_TICKET_SECRET)が未設定または短すぎることを表す。
	ErrNotConfigured = errors.New("liveticket: LIVE_TICKET_SECRET is not set or shorter than 32 bytes")
	// ErrInvalid はチケットの形式不正・署名不一致・期限切れを表す。理由は区別しない(推測の手掛かりを与えない)。
	ErrInvalid = errors.New("liveticket: invalid ticket")
)

// Signer はチケットの署名と検証を行う。署名鍵が無くても作れ、使う前に Ready で確認する。
type Signer struct {
	secret []byte
}

func NewSigner(secret string) *Signer { return &Signer{secret: []byte(secret)} }

// Ready は署名鍵が使えるかを返す。セッションを作る前に呼び、作成後に失敗して孤児が残るのを防ぐ。
func (s *Signer) Ready() error {
	if len(s.secret) < MinSecretBytes {
		return ErrNotConfigured
	}
	return nil
}

// Sign は sessionID に対するチケットを expires まで有効にして発行する。
func (s *Signer) Sign(sessionID string, expires time.Time) (string, error) {
	if err := s.Ready(); err != nil {
		return "", err
	}
	if sessionID == "" || strings.Contains(sessionID, ".") {
		return "", fmt.Errorf("liveticket: bad session id")
	}
	payload := version + "." + sessionID + "." + strconv.FormatInt(expires.Unix(), 10)
	return payload + "." + s.mac(payload), nil
}

// Verify はチケットを検証し、セッション ID を返す。
func (s *Signer) Verify(ticket string, now time.Time) (string, error) {
	if err := s.Ready(); err != nil {
		return "", err
	}
	parts := strings.Split(ticket, ".")
	if len(parts) != 4 || parts[0] != version {
		return "", ErrInvalid
	}
	payload := strings.Join(parts[:3], ".")
	got, err := base64.RawURLEncoding.DecodeString(parts[3])
	if err != nil {
		return "", ErrInvalid
	}
	want, _ := base64.RawURLEncoding.DecodeString(s.mac(payload))
	if !hmac.Equal(got, want) {
		return "", ErrInvalid
	}
	exp, err := strconv.ParseInt(parts[2], 10, 64)
	if err != nil || !now.Before(time.Unix(exp, 0)) {
		return "", ErrInvalid
	}
	return parts[1], nil
}

// ProxyToken は Live プロキシ(TypeScript)が内部 API を呼ぶための共有トークン。署名鍵から派生させるので、
// 設定する環境変数は増えない。ブラウザが持つチケットとは別物で、ブラウザには渡さない。
// 内部 API(システムインストラクションや Google のトークンを返す)をチケットだけで呼べないようにする。
func (s *Signer) ProxyToken() (string, error) {
	if err := s.Ready(); err != nil {
		return "", err
	}
	h := hmac.New(sha256.New, s.secret)
	h.Write([]byte("live-proxy"))
	return hex.EncodeToString(h.Sum(nil)), nil
}

// VerifyProxyToken は got が ProxyToken と一致するかを、タイミングに依らない比較で返す。未設定なら false。
func (s *Signer) VerifyProxyToken(got string) bool {
	want, err := s.ProxyToken()
	if err != nil {
		return false
	}
	return subtle.ConstantTimeCompare([]byte(got), []byte(want)) == 1
}

func (s *Signer) mac(payload string) string {
	h := hmac.New(sha256.New, s.secret)
	h.Write([]byte(payload))
	return base64.RawURLEncoding.EncodeToString(h.Sum(nil))
}
