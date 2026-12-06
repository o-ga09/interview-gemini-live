package store_test

import (
	"context"
	"encoding/base64"
	"encoding/json"
	"strings"
	"testing"
	"time"

	"gorm.io/gorm"

	"github.com/o-ga09/interview-gemini-live/internal/db"
	"github.com/o-ga09/interview-gemini-live/internal/store"
	"github.com/o-ga09/interview-gemini-live/internal/testdb"
)

func key(b byte) string {
	k := make([]byte, 32)
	for i := range k {
		k[i] = b
	}
	return base64.StdEncoding.EncodeToString(k)
}

func newCipher(t *testing.T, primary string, previous ...string) *store.Cipher {
	t.Helper()
	c, err := store.NewCipher(primary, previous...)
	if err != nil {
		t.Fatal(err)
	}
	return c
}

// setupRaw は同じ DB を、生の SQL(暗号文の確認用)と複数の Store(鍵違い)で使えるようにする。
func setupRaw(t *testing.T) (context.Context, *gorm.DB, func(...store.Option) *store.Store) {
	t.Helper()
	url := testdb.New(t)
	ctx := t.Context()
	if err := db.Migrate(ctx, url); err != nil {
		t.Fatal(err)
	}
	g, err := db.Open(ctx, db.Config{URL: url, MaxConns: 2})
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { _ = db.Close(g) })
	return ctx, g, func(opts ...store.Option) *store.Store { return store.New(g, opts...) }
}

// raw は SQL の結果を 1 つの文字列として読む。
func raw(t *testing.T, g *gorm.DB, q string, args ...any) string {
	t.Helper()
	var s string
	if err := g.Raw(q, args...).Scan(&s).Error; err != nil {
		t.Fatal(err)
	}
	return s
}

const marker = "秘密のマーカー"

func TestEncryption_PersonalColumns(t *testing.T) {
	ctx, g, mk := setupRaw(t)
	s := mk(store.WithCipher(newCipher(t, key(1))))

	sk, _ := s.CreateSkillVersion(ctx, "hr", "standard", "人事", "b")
	pr, err := s.CreateProfile(ctx, store.Profile{
		WorkHistory: json.RawMessage(`[{"company":"` + marker + `"}]`), Skills: json.RawMessage(`["Go"]`),
		Target: json.RawMessage(`{"company":"B社"}`), SelfPR: marker + "PR",
	})
	if err != nil {
		t.Fatal(err)
	}
	se, err := s.CreateSession(ctx, sk.ID, &pr.ID, json.RawMessage(`{"selfPr":"`+marker+`"}`), "m")
	if err != nil {
		t.Fatal(err)
	}
	if _, err := s.AppendTurn(ctx, se.ID, 0, "candidate", marker+"発話"); err != nil {
		t.Fatal(err)
	}

	t.Run("DB には暗号文だけが入る", func(t *testing.T) {
		for _, q := range []string{
			`SELECT work_history::text FROM profiles`, `SELECT skills::text FROM profiles`,
			`SELECT education::text FROM profiles`, `SELECT target::text FROM profiles`,
			`SELECT self_pr FROM profiles`, `SELECT profile_snapshot::text FROM sessions`,
			`SELECT text FROM transcript_turns`,
		} {
			got := raw(t, g, q)
			if !strings.Contains(got, "enc:v1:") || strings.Contains(got, marker) {
				t.Errorf("%s = %q", q, got)
			}
		}
	})
	t.Run("API の戻り値は平文", func(t *testing.T) {
		if pr.SelfPR != marker+"PR" || !strings.Contains(string(pr.WorkHistory), marker) {
			t.Errorf("created profile: %+v", pr)
		}
		got, err := s.GetProfile(ctx, pr.ID)
		if err != nil || got.SelfPR != marker+"PR" || string(got.Skills) != `["Go"]` || string(got.Education) != `[]` {
			t.Errorf("GetProfile: %+v, %v", got, err)
		}
		first, err := s.FirstProfile(ctx)
		if err != nil || first.SelfPR != marker+"PR" {
			t.Errorf("FirstProfile: %+v, %v", first, err)
		}
		gs, err := s.GetSession(ctx, se.ID)
		if err != nil || !strings.Contains(string(gs.ProfileSnapshot), marker) {
			t.Errorf("GetSession: %s, %v", gs.ProfileSnapshot, err)
		}
		turns, err := s.ListTurns(ctx, se.ID)
		if err != nil || len(turns) != 1 || turns[0].Text != marker+"発話" {
			t.Errorf("ListTurns: %+v, %v", turns, err)
		}
		list, err := s.ListSessions(ctx, 10)
		if err != nil || len(list) != 1 || !strings.Contains(string(list[0].ProfileSnapshot), marker) {
			t.Errorf("ListSessions: %+v, %v", list, err)
		}
	})
	t.Run("更新も暗号化される", func(t *testing.T) {
		pr.SelfPR = marker + "更新"
		u, err := s.UpdateProfile(ctx, pr)
		if err != nil || u.SelfPR != marker+"更新" {
			t.Fatalf("UpdateProfile: %+v, %v", u, err)
		}
		if got := raw(t, g, `SELECT self_pr FROM profiles`); strings.Contains(got, marker) {
			t.Errorf("self_pr = %q", got)
		}
	})
	t.Run("終了時の文字起こし保存・セッション終了も暗号化と復号をする", func(t *testing.T) {
		se2, _ := s.CreateSession(ctx, sk.ID, &pr.ID, json.RawMessage(`{"a":"`+marker+`"}`), "m")
		out, err := s.SaveTranscript(ctx, se2.ID, "completed", time.Now().Add(time.Minute), []store.TranscriptTurn{
			{Seq: 0, Speaker: "candidate", Text: marker + "A", SpokenAt: time.Now()},
		})
		if err != nil || !strings.Contains(string(out.ProfileSnapshot), marker) {
			t.Fatalf("SaveTranscript: %s, %v", out.ProfileSnapshot, err)
		}
		if got := raw(t, g, `SELECT text FROM transcript_turns WHERE session_id = ?`, se2.ID); strings.Contains(got, marker) {
			t.Errorf("text = %q", got)
		}
		turns, _ := s.ListTurns(ctx, se2.ID)
		if len(turns) != 1 || turns[0].Text != marker+"A" {
			t.Errorf("turns = %+v", turns)
		}
		se3, _ := s.CreateSession(ctx, sk.ID, &pr.ID, json.RawMessage(`{"a":"`+marker+`"}`), "m")
		fin, err := s.FinishSession(ctx, se3.ID, "aborted")
		if err != nil || !strings.Contains(string(fin.ProfileSnapshot), marker) {
			t.Errorf("FinishSession: %s, %v", fin.ProfileSnapshot, err)
		}
	})
	t.Run("鍵が無い Store は暗号文を読めない(平文のまま返さない)", func(t *testing.T) {
		if _, err := mk().GetProfile(ctx, pr.ID); err == nil {
			t.Error("GetProfile without key must fail")
		}
	})
}

func TestEncryption_Disabled(t *testing.T) {
	ctx, g, mk := setupRaw(t)
	s := mk()
	pr, err := s.CreateProfile(ctx, store.Profile{SelfPR: marker})
	if err != nil {
		t.Fatal(err)
	}
	if got := raw(t, g, `SELECT self_pr FROM profiles WHERE id = ?`, pr.ID); got != marker {
		t.Errorf("self_pr = %q（鍵が無ければ従来どおり平文）", got)
	}
}

func TestReencryptAll(t *testing.T) {
	ctx, g, mk := setupRaw(t)

	// 暗号化導入前の平文データ。
	plain := mk()
	sk, _ := plain.CreateSkillVersion(ctx, "hr", "standard", "人事", "b")
	pr, _ := plain.CreateProfile(ctx, store.Profile{WorkHistory: json.RawMessage(`[{"company":"` + marker + `"}]`), SelfPR: marker})
	se, _ := plain.CreateSession(ctx, sk.ID, &pr.ID, json.RawMessage(`{"x":"`+marker+`"}`), "m")
	noSnap, _ := plain.CreateSession(ctx, sk.ID, nil, nil, "m")
	if _, err := plain.AppendTurn(ctx, se.ID, 0, "candidate", marker); err != nil {
		t.Fatal(err)
	}

	assertEncrypted := func(t *testing.T) {
		t.Helper()
		for _, q := range []string{
			`SELECT work_history::text FROM profiles`, `SELECT self_pr FROM profiles`,
			`SELECT profile_snapshot::text FROM sessions WHERE id = '` + se.ID + `'`, `SELECT text FROM transcript_turns`,
		} {
			if got := raw(t, g, q); !strings.HasPrefix(strings.Trim(got, `"`), "enc:v1:") || strings.Contains(got, marker) {
				t.Errorf("%s = %q", q, got)
			}
		}
	}

	c1 := newCipher(t, key(1))
	s1 := mk(store.WithCipher(c1))

	t.Run("平文の既存データを暗号化する(スナップショットの無いセッションは対象外)", func(t *testing.T) {
		res, err := s1.ReencryptAll(ctx)
		if err != nil || res != (store.ReencryptResult{Profiles: 1, Sessions: 1, Turns: 1}) {
			t.Fatalf("res = %+v, err = %v", res, err)
		}
		assertEncrypted(t)
		got, _ := s1.GetProfile(ctx, pr.ID)
		if got.SelfPR != marker {
			t.Errorf("self_pr = %q", got.SelfPR)
		}
		if gs, err := s1.GetSession(ctx, noSnap.ID); err != nil || len(gs.ProfileSnapshot) != 0 {
			t.Errorf("session without snapshot: %s, %v", gs.ProfileSnapshot, err)
		}
	})
	t.Run("もう一度実行しても何も変わらない", func(t *testing.T) {
		res, err := s1.ReencryptAll(ctx)
		if err != nil || res != (store.ReencryptResult{}) {
			t.Errorf("res = %+v, err = %v", res, err)
		}
	})
	t.Run("鍵を更新すると、旧鍵で読めたデータが新しい鍵に入れ替わる", func(t *testing.T) {
		s2 := mk(store.WithCipher(newCipher(t, key(2), key(1))))
		res, err := s2.ReencryptAll(ctx)
		if err != nil || res != (store.ReencryptResult{Profiles: 1, Sessions: 1, Turns: 1}) {
			t.Fatalf("res = %+v, err = %v", res, err)
		}
		assertEncrypted(t)
		// 新しい鍵だけで読める。旧鍵だけでは読めない。
		onlyNew := mk(store.WithCipher(newCipher(t, key(2))))
		if got, err := onlyNew.GetProfile(ctx, pr.ID); err != nil || got.SelfPR != marker {
			t.Errorf("new key only: %+v, %v", got, err)
		}
		if _, err := mk(store.WithCipher(c1)).GetProfile(ctx, pr.ID); err == nil {
			t.Error("old key must no longer decrypt")
		}
	})
	t.Run("鍵が無ければ何もしない", func(t *testing.T) {
		res, err := mk().ReencryptAll(ctx)
		if err != nil || res != (store.ReencryptResult{}) {
			t.Errorf("res = %+v, err = %v", res, err)
		}
	})
	t.Run("読めない鍵のデータがあれば失敗し、何も書き換えない", func(t *testing.T) {
		s3 := mk(store.WithCipher(newCipher(t, key(3)))) // 旧鍵(2)を渡していない
		if _, err := s3.ReencryptAll(ctx); err == nil {
			t.Fatal("want error")
		}
		onlyNew := mk(store.WithCipher(newCipher(t, key(2))))
		if got, err := onlyNew.GetProfile(ctx, pr.ID); err != nil || got.SelfPR != marker {
			t.Errorf("data must be untouched: %+v, %v", got, err)
		}
	})
}
