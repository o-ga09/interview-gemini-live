package store_test

import (
	"context"
	"encoding/json"
	"errors"
	"testing"
	"time"

	"github.com/o-ga09/interview-gemini-live/internal/db"
	"github.com/o-ga09/interview-gemini-live/internal/store"
	"github.com/o-ga09/interview-gemini-live/internal/testdb"
)

func setup(t *testing.T) (context.Context, *store.Store) {
	t.Helper()
	url := testdb.New(t)
	ctx := context.Background()
	if err := db.Migrate(ctx, url); err != nil {
		t.Fatal(err)
	}
	g, err := db.Open(ctx, db.Config{URL: url, MaxConns: 2})
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { _ = db.Close(g) })
	return ctx, store.New(g)
}

func TestProfileCRUD(t *testing.T) {
	ctx, s := setup(t)
	p, err := s.CreateProfile(ctx, store.Profile{
		WorkHistory: json.RawMessage(`[{"company":"A社","role":"開発"}]`), SelfPR: "強みは…",
	})
	if err != nil {
		t.Fatal(err)
	}
	if string(p.Skills) != "[]" || string(p.Target) != "{}" {
		t.Errorf("defaults: %s %s", p.Skills, p.Target)
	}
	p.SelfPR = "更新"
	p.Target = json.RawMessage(`{"company":"B社"}`)
	u, err := s.UpdateProfile(ctx, p)
	if err != nil || u.SelfPR != "更新" || !u.UpdatedAt.After(p.UpdatedAt) {
		t.Fatalf("update: %+v %v", u, err)
	}
	if _, err := s.GetProfile(ctx, "00000000-0000-0000-0000-000000000000"); !errors.Is(err, store.ErrNotFound) {
		t.Errorf("want ErrNotFound, got %v", err)
	}
	if err := s.DeleteProfile(ctx, p.ID); err != nil {
		t.Fatal(err)
	}
	if err := s.DeleteProfile(ctx, p.ID); !errors.Is(err, store.ErrNotFound) {
		t.Errorf("second delete: %v", err)
	}
}

func TestSkillVersions(t *testing.T) {
	ctx, s := setup(t)
	a1, err := s.CreateSkillVersion(ctx, "standard-hr", "standard", "人事面接", "v1")
	if err != nil || a1.Version != 1 {
		t.Fatalf("%+v %v", a1, err)
	}
	a2, _ := s.CreateSkillVersion(ctx, "standard-hr", "standard", "人事面接", "v2")
	if a2.Version != 2 {
		t.Fatalf("version = %d", a2.Version)
	}
	if _, err := s.CreateSkillVersion(ctx, "x", "bogus", "n", "b"); err == nil {
		t.Error("kind CHECK should reject bogus")
	}
	if _, err := s.CreateSkillVersion(ctx, "tech", "custom", "技術面接", "b"); err != nil {
		t.Fatal(err)
	}
	latest, _ := s.GetLatestSkill(ctx, "standard-hr")
	if latest.ID != a2.ID {
		t.Error("latest should be v2")
	}
	list, err := s.ListLatestSkills(ctx)
	if err != nil || len(list) != 2 || list[0].Slug != "standard-hr" || list[0].Version != 2 {
		t.Fatalf("%+v %v", list, err)
	}
	// 旧バージョンは参照可能なまま(Session が参照するため)。
	if old, err := s.GetSkill(ctx, a1.ID); err != nil || old.Body != "v1" {
		t.Fatalf("old: %+v %v", old, err)
	}
}

func TestSessionLifecycleAndCascade(t *testing.T) {
	ctx, s := setup(t)
	sk, _ := s.CreateSkillVersion(ctx, "hr", "standard", "人事", "b")
	pr, _ := s.CreateProfile(ctx, store.Profile{SelfPR: "pr"})
	snap := json.RawMessage(`{"selfPr":"pr"}`)
	se, err := s.CreateSession(ctx, sk.ID, &pr.ID, snap, "gemini-live-model")
	if err != nil || se.Status != "active" || se.EndedAt != nil {
		t.Fatalf("%+v %v", se, err)
	}
	// seq 順に返り、重複は ErrConflict。
	if _, err := s.AppendTurn(ctx, se.ID, 1, "candidate", "はい"); err != nil {
		t.Fatal(err)
	}
	if _, err := s.AppendTurn(ctx, se.ID, 0, "interviewer", "自己紹介を"); err != nil {
		t.Fatal(err)
	}
	if _, err := s.AppendTurn(ctx, se.ID, 1, "candidate", "dup"); !errors.Is(err, store.ErrConflict) {
		t.Errorf("dup: %v", err)
	}
	if _, err := s.AppendTurn(ctx, se.ID, 2, "nobody", "x"); err == nil {
		t.Error("speaker CHECK should reject")
	}
	turns, _ := s.ListTurns(ctx, se.ID)
	if len(turns) != 2 || turns[0].Seq != 0 || turns[1].Text != "はい" {
		t.Fatalf("%+v", turns)
	}
	ev, err := s.CreateEvaluation(ctx, store.Evaluation{SessionID: se.ID, Summary: "良い", Method: "separate_call",
		Scores: json.RawMessage(`[{"criterion":"論理性","score":4}]`)})
	if err != nil {
		t.Fatal(err)
	}
	if got, _ := s.LatestEvaluation(ctx, se.ID); got.ID != ev.ID {
		t.Error("latest evaluation mismatch")
	}
	rec, err := s.CreateRecording(ctx, se.ID, "rec/1.webm", time.Now().Add(-time.Hour))
	if err != nil {
		t.Fatal(err)
	}
	if ex, _ := s.ListExpiredRecordings(ctx, time.Now()); len(ex) != 1 || ex[0].ID != rec.ID {
		t.Errorf("expired: %+v", ex)
	}

	done, err := s.FinishSession(ctx, se.ID, "completed")
	if err != nil || done.Status != "completed" || done.EndedAt == nil {
		t.Fatalf("%+v %v", done, err)
	}
	if _, err := s.FinishSession(ctx, se.ID, "aborted"); !errors.Is(err, store.ErrNotFound) {
		t.Errorf("finish twice: %v", err)
	}

	// プロフィール削除: 参照は NULL、スナップショットは残る。
	if err := s.DeleteProfile(ctx, pr.ID); err != nil {
		t.Fatal(err)
	}
	got, _ := s.GetSession(ctx, se.ID)
	if got.ProfileID != nil || string(got.ProfileSnapshot) != `{"selfPr": "pr"}` {
		t.Errorf("after profile delete: %+v %s", got.ProfileID, got.ProfileSnapshot)
	}
	if list, _ := s.ListSessions(ctx, 10); len(list) != 1 {
		t.Errorf("list: %d", len(list))
	}

	// セッション削除で子テーブルも消える。
	if err := s.DeleteSession(ctx, se.ID); err != nil {
		t.Fatal(err)
	}
	if turns, _ := s.ListTurns(ctx, se.ID); len(turns) != 0 {
		t.Error("turns should be cascaded")
	}
	if _, err := s.LatestEvaluation(ctx, se.ID); !errors.Is(err, store.ErrNotFound) {
		t.Error("evaluation should be cascaded")
	}
	if ex, _ := s.ListExpiredRecordings(ctx, time.Now()); len(ex) != 0 {
		t.Error("recording should be cascaded")
	}
}

func TestSessionWithoutSnapshot(t *testing.T) {
	ctx, s := setup(t)
	sk, _ := s.CreateSkillVersion(ctx, "hr", "standard", "人事", "b")
	se, err := s.CreateSession(ctx, sk.ID, nil, nil, "m")
	if err != nil || se.ProfileSnapshot != nil || se.ProfileID != nil {
		t.Fatalf("%+v %v", se, err)
	}
}

func TestDeleteAll(t *testing.T) {
	ctx, s := setup(t)
	std, _ := s.CreateSkillVersion(ctx, "hr", "standard", "人事", "b")
	custom, _ := s.CreateSkillVersion(ctx, "mine", "custom", "自作", "b")
	pr, _ := s.CreateProfile(ctx, store.Profile{SelfPR: "pr"})
	// プロフィールのスナップショット・文字起こし・評価・録音を持つセッション(プロフィールは参照とスナップショットの両方)。
	se, _ := s.CreateSession(ctx, custom.ID, &pr.ID, json.RawMessage(`{"selfPr":"pr"}`), "m")
	if _, err := s.AppendTurn(ctx, se.ID, 0, "candidate", "発話"); err != nil {
		t.Fatal(err)
	}
	if _, err := s.CreateEvaluation(ctx, store.Evaluation{SessionID: se.ID, Summary: "良い", Method: "x"}); err != nil {
		t.Fatal(err)
	}
	if _, err := s.CreateRecording(ctx, se.ID, "rec/1.webm", time.Now().Add(time.Hour)); err != nil {
		t.Fatal(err)
	}
	se2, _ := s.CreateSession(ctx, custom.ID, nil, nil, "m")
	if _, err := s.CreateRecording(ctx, se2.ID, "rec/2.webm", time.Now().Add(time.Hour)); err != nil {
		t.Fatal(err)
	}

	keys, err := s.DeleteAll(ctx)
	if err != nil {
		t.Fatal(err)
	}

	t.Run("削除した録音のオブジェクトキーを返す(R2 の削除用)", func(t *testing.T) {
		if len(keys) != 2 {
			t.Errorf("keys = %v", keys)
		}
	})
	t.Run("個人データは全て消える", func(t *testing.T) {
		if _, err := s.GetProfile(ctx, pr.ID); !errors.Is(err, store.ErrNotFound) {
			t.Errorf("profile: %v", err)
		}
		if _, err := s.GetSession(ctx, se.ID); !errors.Is(err, store.ErrNotFound) {
			t.Errorf("session (profile_snapshot を含む): %v", err)
		}
		if turns, _ := s.ListTurns(ctx, se.ID); len(turns) != 0 {
			t.Errorf("turns: %v", turns)
		}
		if _, err := s.LatestEvaluation(ctx, se.ID); !errors.Is(err, store.ErrNotFound) {
			t.Errorf("evaluation: %v", err)
		}
		if ex, _ := s.ListExpiredRecordings(ctx, time.Now().Add(24*time.Hour)); len(ex) != 0 {
			t.Errorf("recordings: %v", ex)
		}
		if list, _ := s.ListSessions(ctx, 10); len(list) != 0 {
			t.Errorf("sessions: %v", list)
		}
	})
	t.Run("標準スキルだけが残る", func(t *testing.T) {
		skills, err := s.ListLatestSkills(ctx)
		if err != nil || len(skills) != 1 || skills[0].ID != std.ID {
			t.Errorf("skills = %+v, err = %v", skills, err)
		}
	})
	t.Run("再実行しても成功する(空のとき)", func(t *testing.T) {
		keys, err := s.DeleteAll(ctx)
		if err != nil || len(keys) != 0 {
			t.Errorf("keys = %v, err = %v", keys, err)
		}
	})
}

func TestListSessionUsage(t *testing.T) {
	ctx, s := setup(t)
	sk, _ := s.CreateSkillVersion(ctx, "hr", "standard", "人事", "b")
	se, _ := s.CreateSession(ctx, sk.ID, nil, nil, "m")
	if _, err := s.FinishSession(ctx, se.ID, "completed"); err != nil {
		t.Fatal(err)
	}
	now := time.Now()

	got, err := s.ListSessionUsage(ctx, now.Add(-time.Hour), now.Add(time.Hour), 10)
	if err != nil || len(got) != 1 || got[0].ID != se.ID || got[0].EndedAt == nil || got[0].Status != "completed" {
		t.Fatalf("%+v %v", got, err)
	}
	// 範囲は [from, to)。範囲外は含まれない。
	if got, _ := s.ListSessionUsage(ctx, now.Add(time.Hour), now.Add(2*time.Hour), 10); len(got) != 0 {
		t.Errorf("out of range: %+v", got)
	}
}

func TestDeleteSessionsBefore(t *testing.T) {
	ctx, s := setup(t)
	sk, _ := s.CreateSkillVersion(ctx, "hr", "standard", "人事", "b")
	pr, _ := s.CreateProfile(ctx, store.Profile{SelfPR: "pr"})
	old, _ := s.CreateSession(ctx, sk.ID, &pr.ID, json.RawMessage(`{"selfPr":"pr"}`), "m")
	if _, err := s.AppendTurn(ctx, old.ID, 0, "candidate", "発話"); err != nil {
		t.Fatal(err)
	}
	if _, err := s.CreateEvaluation(ctx, store.Evaluation{SessionID: old.ID, Summary: "良い", Method: "x"}); err != nil {
		t.Fatal(err)
	}
	if _, err := s.CreateRecording(ctx, old.ID, "rec/old.webm", time.Now().Add(time.Hour)); err != nil {
		t.Fatal(err)
	}
	// 基準時刻(recent の開始)より前の old だけが対象。基準と同時刻以降に開始したセッションは残る。
	recent, _ := s.CreateSession(ctx, sk.ID, nil, nil, "m")
	cutoff := recent.StartedAt
	if _, err := s.CreateRecording(ctx, recent.ID, "rec/recent.webm", time.Now().Add(time.Hour)); err != nil {
		t.Fatal(err)
	}

	t.Run("基準より前のセッションを、本文・評価・スナップショットごと削除する", func(t *testing.T) {
		n, keys, err := s.DeleteSessionsBefore(ctx, cutoff)
		if err != nil {
			t.Fatal(err)
		}
		if n != 1 || len(keys) != 1 || keys[0] != "rec/old.webm" {
			t.Fatalf("n = %d, keys = %v", n, keys)
		}
		if _, err := s.GetSession(ctx, old.ID); !errors.Is(err, store.ErrNotFound) {
			t.Errorf("old session: %v", err)
		}
		if turns, _ := s.ListTurns(ctx, old.ID); len(turns) != 0 {
			t.Errorf("turns: %v", turns)
		}
		if _, err := s.LatestEvaluation(ctx, old.ID); !errors.Is(err, store.ErrNotFound) {
			t.Errorf("evaluation: %v", err)
		}
		if _, err := s.GetSession(ctx, recent.ID); err != nil {
			t.Errorf("recent session should remain: %v", err)
		}
		// プロフィール本体はセッションの保存期間では消えない(手動削除のみ)。
		if _, err := s.GetProfile(ctx, pr.ID); err != nil {
			t.Errorf("profile should remain: %v", err)
		}
	})
	t.Run("対象が無くても成功する", func(t *testing.T) {
		n, keys, err := s.DeleteSessionsBefore(ctx, cutoff)
		if err != nil || n != 0 || len(keys) != 0 {
			t.Errorf("n = %d, keys = %v, err = %v", n, keys, err)
		}
	})
}
