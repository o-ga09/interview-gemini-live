package liveticket_test

import (
	"errors"
	"strconv"
	"strings"
	"testing"
	"time"

	"github.com/o-ga09/interview-gemini-live/internal/liveticket"
)

const (
	secret    = "0123456789abcdef0123456789abcdef"
	sessionID = "c1d2e3f4-0000-4000-8000-000000000001"
)

var now = time.Date(2026, 12, 5, 10, 0, 0, 0, time.UTC)

func TestSigner_Ready(t *testing.T) {
	tests := []struct {
		name    string
		secret  string
		wantErr error
	}{
		{"十分な長さ", secret, nil},
		{"空", "", liveticket.ErrNotConfigured},
		{"短い", "short", liveticket.ErrNotConfigured},
	}
	for _, tc := range tests {
		t.Run(tc.name, func(t *testing.T) {
			if err := liveticket.NewSigner(tc.secret).Ready(); !errors.Is(err, tc.wantErr) {
				t.Errorf("got %v, want %v", err, tc.wantErr)
			}
		})
	}
}

func TestSigner_SignAndVerify(t *testing.T) {
	s := liveticket.NewSigner(secret)
	ticket, err := s.Sign(sessionID, now.Add(time.Hour))
	if err != nil {
		t.Fatal(err)
	}

	tests := []struct {
		name    string
		ticket  string
		at      time.Time
		signer  *liveticket.Signer
		wantErr bool
	}{
		{"期限内は何度でも検証できる(再接続)", ticket, now.Add(59 * time.Minute), s, false},
		{"期限ちょうどは無効", ticket, now.Add(time.Hour), s, true},
		{"期限切れ", ticket, now.Add(2 * time.Hour), s, true},
		{"別の鍵で署名されたもの", ticket, now, liveticket.NewSigner("ffffffffffffffffffffffffffffffff"), true},
		{"セッション ID の差し替え", strings.Replace(ticket, sessionID, "c1d2e3f4-0000-4000-8000-000000000002", 1), now, s, true},
		{"期限の延長", strings.Replace(ticket, "."+itoa(now.Add(time.Hour).Unix())+".", "."+itoa(now.Add(24*time.Hour).Unix())+".", 1), now, s, true},
		{"空", "", now, s, true},
		{"区切りが足りない", "v1.abc", now, s, true},
		{"版が違う", strings.Replace(ticket, "v1.", "v2.", 1), now, s, true},
		{"署名が base64 でない", ticket[:strings.LastIndex(ticket, ".")+1] + "***", now, s, true},
	}
	for _, tc := range tests {
		t.Run(tc.name, func(t *testing.T) {
			got, err := tc.signer.Verify(tc.ticket, tc.at)
			if tc.wantErr {
				if !errors.Is(err, liveticket.ErrInvalid) {
					t.Fatalf("want ErrInvalid, got %v", err)
				}
				return
			}
			if err != nil || got != sessionID {
				t.Fatalf("got %q, %v", got, err)
			}
		})
	}
}

func TestSigner_Sign_Errors(t *testing.T) {
	tests := []struct {
		name      string
		signer    *liveticket.Signer
		sessionID string
	}{
		{"鍵が未設定", liveticket.NewSigner(""), sessionID},
		{"セッション ID が空", liveticket.NewSigner(secret), ""},
		{"セッション ID に区切りを含む", liveticket.NewSigner(secret), "a.b"},
	}
	for _, tc := range tests {
		t.Run(tc.name, func(t *testing.T) {
			if _, err := tc.signer.Sign(tc.sessionID, now.Add(time.Hour)); err == nil {
				t.Fatal("want error")
			}
		})
	}
}

func TestSigner_ProxyToken(t *testing.T) {
	s := liveticket.NewSigner(secret)
	tok, err := s.ProxyToken()
	if err != nil || tok == "" {
		t.Fatalf("got %q, %v", tok, err)
	}

	tests := []struct {
		name   string
		signer *liveticket.Signer
		got    string
		want   bool
	}{
		{"同じ鍵から派生したトークンは通る", liveticket.NewSigner(secret), tok, true},
		{"別の鍵のトークンは通らない", liveticket.NewSigner("ffffffffffffffffffffffffffffffff"), tok, false},
		{"空は通らない", s, "", false},
		{"でたらめは通らない", s, "x", false},
		{"鍵が未設定なら空同士でも通らない", liveticket.NewSigner(""), "", false},
	}
	for _, tc := range tests {
		t.Run(tc.name, func(t *testing.T) {
			if got := tc.signer.VerifyProxyToken(tc.got); got != tc.want {
				t.Errorf("got %v, want %v", got, tc.want)
			}
		})
	}

	t.Run("TypeScript の Live プロキシ(lib/live/proxy.ts)と同じ値になる", func(t *testing.T) {
		// openssl dgst -sha256 -hmac <secret> に "live-proxy" を与えた値。lib/live/proxy.test.ts と同じ期待値。
		const want = "3f990e3ece96ff86d2ecbeac7fb9f24bc4a0ca3e7f984e99833d2dcfaed2c3a6"
		if tok != want {
			t.Errorf("ProxyToken = %q, want %q", tok, want)
		}
	})
	t.Run("接続チケットとは別物", func(t *testing.T) {
		ticket, _ := s.Sign(sessionID, now.Add(time.Hour))
		if s.VerifyProxyToken(ticket) {
			t.Error("チケットをプロキシトークンとして使えてはならない")
		}
	})
	t.Run("鍵が未設定ならエラー", func(t *testing.T) {
		if _, err := liveticket.NewSigner("").ProxyToken(); !errors.Is(err, liveticket.ErrNotConfigured) {
			t.Errorf("got %v", err)
		}
	})
}

func itoa(n int64) string { return strconv.FormatInt(n, 10) }
