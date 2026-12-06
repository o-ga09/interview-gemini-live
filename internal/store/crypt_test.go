package store

import (
	"encoding/base64"
	"encoding/json"
	"errors"
	"strings"
	"testing"
)

func testKey(b byte) string {
	k := make([]byte, keyBytes)
	for i := range k {
		k[i] = b
	}
	return base64.StdEncoding.EncodeToString(k)
}

func mustCipher(t *testing.T, primary string, previous ...string) *Cipher {
	t.Helper()
	c, err := NewCipher(primary, previous...)
	if err != nil {
		t.Fatal(err)
	}
	return c
}

func TestCipher_SealOpen(t *testing.T) {
	c := mustCipher(t, testKey(1))

	t.Run("暗号化して復号すると元に戻り、暗号文に平文を含まない", func(t *testing.T) {
		sealed, err := c.seal("志望動機は〜", "col")
		if err != nil {
			t.Fatal(err)
		}
		if !strings.HasPrefix(sealed, encPrefix) || strings.Contains(sealed, "志望動機") {
			t.Fatalf("sealed = %q", sealed)
		}
		got, err := c.open(sealed, "col")
		if err != nil || got != "志望動機は〜" {
			t.Fatalf("got = %q, err = %v", got, err)
		}
	})
	t.Run("同じ平文でも毎回違う暗号文になる(nonce)", func(t *testing.T) {
		a, _ := c.seal("x", "col")
		b, _ := c.seal("x", "col")
		if a == b {
			t.Error("ciphertexts are equal")
		}
	})
	t.Run("別の列の識別子(AAD)では復号できない", func(t *testing.T) {
		sealed, _ := c.seal("x", "profiles.self_pr")
		if _, err := c.open(sealed, "transcript_turns.text"); !errors.Is(err, ErrDecrypt) {
			t.Errorf("err = %v", err)
		}
	})
	t.Run("改ざんされた暗号文は復号できない", func(t *testing.T) {
		sealed, _ := c.seal("x", "col")
		tampered := sealed[:len(sealed)-2] + "AA"
		if _, err := c.open(tampered, "col"); err == nil {
			t.Error("tampered ciphertext was accepted")
		}
	})
	t.Run("接頭辞の無い値は平文として読める(移行前のデータ)", func(t *testing.T) {
		got, err := c.open("平文", "col")
		if err != nil || got != "平文" {
			t.Errorf("got = %q, err = %v", got, err)
		}
	})
	t.Run("鍵が無い(nil)と、暗号文は読めず、書くときは平文のまま", func(t *testing.T) {
		sealed, _ := c.seal("x", "col")
		var none *Cipher
		if _, err := none.open(sealed, "col"); !errors.Is(err, ErrNoKey) {
			t.Errorf("err = %v", err)
		}
		if got, err := none.seal("x", "col"); err != nil || got != "x" {
			t.Errorf("got = %q, err = %v", got, err)
		}
	})
	t.Run("別の鍵では復号できない", func(t *testing.T) {
		sealed, _ := c.seal("x", "col")
		other := mustCipher(t, testKey(2))
		if _, err := other.open(sealed, "col"); !errors.Is(err, ErrNoKey) {
			t.Errorf("err = %v", err)
		}
	})
}

func TestCipher_PreviousKey(t *testing.T) {
	oldC := mustCipher(t, testKey(1))
	sealed, _ := oldC.seal("secret", "col")

	rotated := mustCipher(t, testKey(2), testKey(1))
	got, err := rotated.open(sealed, "col")
	if err != nil || got != "secret" {
		t.Fatalf("got = %q, err = %v", got, err)
	}
	if rotated.currentKey(sealed) {
		t.Error("old-key ciphertext must not count as current")
	}
	if fresh, _ := rotated.seal("secret", "col"); !rotated.currentKey(fresh) {
		t.Error("new ciphertext must use the primary key")
	}
}

func TestCipher_JSON(t *testing.T) {
	c := mustCipher(t, testKey(1))
	raw := json.RawMessage(`{"company":"A社","skills":["Go"]}`)

	sealed, err := c.sealJSON(raw, "col")
	if err != nil {
		t.Fatal(err)
	}
	if !json.Valid(sealed) || sealed[0] != '"' || strings.Contains(string(sealed), "A社") {
		t.Fatalf("sealed = %s", sealed)
	}
	got, err := c.openJSON(sealed, "col")
	if err != nil || string(got) != string(raw) {
		t.Fatalf("got = %s, err = %v", got, err)
	}
	t.Run("平文の JSON・通常の文字列・NULL はそのまま", func(t *testing.T) {
		for _, v := range []string{`{"a":1}`, `[]`, `"plain"`, ``} {
			got, err := c.openJSON(json.RawMessage(v), "col")
			if err != nil || string(got) != v {
				t.Errorf("%q: got = %s, err = %v", v, got, err)
			}
		}
		if got, _ := c.sealJSON(nil, "col"); got != nil {
			t.Errorf("NULL must stay NULL: %s", got)
		}
	})
}

func TestNewCipher_Errors(t *testing.T) {
	tests := []struct {
		name string
		key  string
	}{
		{"base64 でない", "%%%"},
		{"長さが違う", base64.StdEncoding.EncodeToString([]byte("short"))},
		{"空", ""},
	}
	for _, tc := range tests {
		t.Run(tc.name, func(t *testing.T) {
			_, err := NewCipher(tc.key)
			if err == nil {
				t.Fatal("want error")
			}
			if tc.key != "" && strings.Contains(err.Error(), tc.key) {
				t.Errorf("error contains the key: %v", err)
			}
		})
	}
}

func TestCipherFromEnv(t *testing.T) {
	t.Run("未設定なら nil(暗号化しない)", func(t *testing.T) {
		t.Setenv(EnvDataEncryptionKey, "")
		c, err := CipherFromEnv()
		if c != nil || err != nil {
			t.Errorf("c = %v, err = %v", c, err)
		}
	})
	t.Run("旧鍵はカンマ区切りで複数", func(t *testing.T) {
		t.Setenv(EnvDataEncryptionKey, testKey(3))
		t.Setenv(EnvDataEncryptionKeyPrevious, testKey(1)+" , "+testKey(2))
		c, err := CipherFromEnv()
		if err != nil || len(c.aead) != 3 {
			t.Errorf("c = %+v, err = %v", c, err)
		}
	})
	t.Run("不正な鍵はエラー", func(t *testing.T) {
		t.Setenv(EnvDataEncryptionKey, "bad")
		if _, err := CipherFromEnv(); err == nil {
			t.Error("want error")
		}
	})
}
