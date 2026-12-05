package r2

import (
	"net/url"
	"strings"
	"testing"
	"time"
)

// AWS 公式ドキュメント「Authenticating Requests: Using Query Parameters」の署名例(GET /test.txt)。
func TestSign_AWSDocumentedVector(t *testing.T) {
	got := sign(signInput{
		method: "GET", host: "examplebucket.s3.amazonaws.com", path: "/test.txt", region: "us-east-1",
		accessKeyID: "AKIAIOSFODNN7EXAMPLE", secret: "wJalrXUtnFEMI/K7MDENG/bPxRfiCYEXAMPLEKEY",
		now: time.Date(2013, 5, 24, 0, 0, 0, 0, time.UTC), expires: 86400,
	})
	want := "https://examplebucket.s3.amazonaws.com/test.txt?X-Amz-Algorithm=AWS4-HMAC-SHA256" +
		"&X-Amz-Credential=AKIAIOSFODNN7EXAMPLE%2F20130524%2Fus-east-1%2Fs3%2Faws4_request" +
		"&X-Amz-Date=20130524T000000Z&X-Amz-Expires=86400&X-Amz-SignedHeaders=host" +
		"&X-Amz-Signature=aeeed9bbccd4d02ee5c0109b86d86835f995330da4c265957d157751f604d404"
	if got != want {
		t.Errorf("got  %s\nwant %s", got, want)
	}
}

func testPresigner(t *testing.T) *Presigner {
	t.Helper()
	p, err := New(Config{AccountID: "acct", AccessKeyID: "AK", SecretAccessKey: "SK", Bucket: "rec"})
	if err != nil {
		t.Fatal(err)
	}
	p.now = func() time.Time { return time.Date(2099, 1, 2, 3, 4, 5, 0, time.UTC) }
	return p
}

func TestPresign(t *testing.T) {
	p := testPresigner(t)
	for _, tc := range []struct {
		name string
		fn   func(string, time.Duration) (string, error)
	}{{"PUT", p.PresignPut}, {"GET", p.PresignGet}, {"DELETE", p.PresignDelete}} {
		t.Run(tc.name, func(t *testing.T) {
			raw, err := tc.fn("recordings/abc/1.webm", 10*time.Minute)
			if err != nil {
				t.Fatal(err)
			}
			u, err := url.Parse(raw)
			if err != nil {
				t.Fatal(err)
			}
			if u.Scheme != "https" || u.Host != "acct.r2.cloudflarestorage.com" || u.Path != "/rec/recordings/abc/1.webm" {
				t.Errorf("url = %s", raw)
			}
			q := u.Query()
			if q.Get("X-Amz-Expires") != "600" || q.Get("X-Amz-Date") != "20990102T030405Z" ||
				q.Get("X-Amz-Credential") != "AK/20990102/auto/s3/aws4_request" || len(q.Get("X-Amz-Signature")) != 64 {
				t.Errorf("query = %v", q)
			}
			if strings.Contains(raw, "SK") {
				t.Error("secret leaked into URL")
			}
		})
	}

	t.Run("メソッドが違えば署名も違う", func(t *testing.T) {
		a, _ := p.PresignPut("k", time.Minute)
		b, _ := p.PresignGet("k", time.Minute)
		if a == b {
			t.Error("PUT and GET signatures are identical")
		}
	})
	t.Run("日本語キーはエンコードされる", func(t *testing.T) {
		raw, err := p.PresignGet("a/面接 1.webm", time.Minute)
		if err != nil {
			t.Fatal(err)
		}
		if !strings.Contains(raw, "/rec/a/%E9%9D%A2%E6%8E%A5%201.webm?") {
			t.Errorf("url = %s", raw)
		}
	})
}

func TestPresign_InvalidInput(t *testing.T) {
	p := testPresigner(t)
	for _, tc := range []struct {
		name   string
		key    string
		expiry time.Duration
	}{
		{"空キー", "", time.Minute},
		{"先頭スラッシュ", "/a", time.Minute},
		{"親ディレクトリ", "a/../b", time.Minute},
		{"空セグメント", "a//b", time.Minute},
		{"制御文字", "a\nb", time.Minute},
		{"期限ゼロ", "a", 0},
		{"期限が 7 日超", "a", MaxExpiry + time.Second},
	} {
		t.Run(tc.name, func(t *testing.T) {
			if _, err := p.PresignPut(tc.key, tc.expiry); err == nil {
				t.Error("expected error")
			}
		})
	}
}

func TestConfigFromEnv(t *testing.T) {
	all := map[string]string{
		envAccountID: "acct", envAccessKeyID: "AK", envSecretAccessKey: "SK", envBucket: "rec",
	}
	set := func(t *testing.T, m map[string]string) {
		for k := range all {
			t.Setenv(k, m[k])
		}
	}

	t.Run("全て未設定は ErrNotConfigured", func(t *testing.T) {
		set(t, nil)
		if _, err := ConfigFromEnv(); err != ErrNotConfigured {
			t.Errorf("err = %v", err)
		}
	})
	t.Run("一部だけならエラー(値は含まない)", func(t *testing.T) {
		set(t, map[string]string{envAccountID: "acct", envSecretAccessKey: "SK"})
		_, err := ConfigFromEnv()
		if err == nil || err == ErrNotConfigured {
			t.Fatalf("err = %v", err)
		}
		if !strings.Contains(err.Error(), envAccessKeyID) || !strings.Contains(err.Error(), envBucket) ||
			strings.Contains(err.Error(), "SK") {
			t.Errorf("err = %v", err)
		}
	})
	t.Run("全て設定", func(t *testing.T) {
		set(t, all)
		c, err := ConfigFromEnv()
		if err != nil || c.Bucket != "rec" {
			t.Errorf("c=%v err=%v", c, err)
		}
	})
}
