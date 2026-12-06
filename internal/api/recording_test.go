package api_test

import (
	"bytes"
	"context"
	"errors"
	"strings"
	"testing"
	"time"

	"github.com/o-ga09/interview-gemini-live/internal/api"
	"github.com/o-ga09/interview-gemini-live/internal/external/r2"
	r2mock "github.com/o-ga09/interview-gemini-live/internal/external/r2/mock"
)

func newStorage() *r2mock.StorageMock {
	return &r2mock.StorageMock{
		PresignPutFunc: func(key string, _ time.Duration) (string, error) {
			return "https://r2.example/put/" + key + "?sig=1", nil
		},
		PresignGetFunc: func(key string, _ time.Duration) (string, error) {
			return "https://r2.example/get/" + key + "?sig=2", nil
		},
		DeleteFunc: func(context.Context, string) error { return nil },
		HeadFunc:   func(context.Context, string) (int64, error) { return 1234, nil },
	}
}

func TestRecording_Lifecycle(t *testing.T) {
	storage := newStorage()
	e := setupWith(t, realClock, &bytes.Buffer{}, api.WithStorage(storage))
	id := finish(t, e, 10*time.Minute, "completed")

	t.Run("アップロード前は再生できない(404)", func(t *testing.T) {
		s, b := e.do(t, "GET", "/api/sessions/"+id+"/recording", nil)
		wantError(t, s, b, 404, "not_found")
	})

	var recID string
	t.Run("開始すると、アップロード URL(PUT)と保存期限を返す", func(t *testing.T) {
		s, b := e.do(t, "POST", "/api/sessions/"+id+"/recording", map[string]any{"contentType": "audio/mp4"})
		if s != 201 {
			t.Fatalf("%d %v", s, b)
		}
		recID = b["id"].(string)
		url := b["uploadUrl"].(string)
		// キーはセッション ID と乱数だけ(個人情報を含まない)で、形式に合う拡張子。
		if !strings.Contains(url, "/recordings/"+id+"/") || !strings.Contains(url, ".m4a?") || b["contentType"] != "audio/mp4" {
			t.Errorf("response = %v", b)
		}
		exp, _ := time.Parse(time.RFC3339, b["expiresAt"].(string))
		if d := time.Until(exp); d < 179*24*time.Hour || d > 181*24*time.Hour {
			t.Errorf("expiresAt = %s (保存期間 180 日)", exp)
		}
	})
	t.Run("完了を知らせる前はまだ再生できない", func(t *testing.T) {
		s, _ := e.do(t, "GET", "/api/sessions/"+id+"/recording", nil)
		if s != 404 {
			t.Errorf("status = %d", s)
		}
	})
	t.Run("やり直しは可能(未完了の録音を作り直す)", func(t *testing.T) {
		s, b := e.do(t, "POST", "/api/sessions/"+id+"/recording", nil)
		if s != 201 || b["id"] == recID || b["contentType"] != "audio/webm" {
			t.Fatalf("%d %v", s, b)
		}
		recID = b["id"].(string)
		if len(storage.DeleteCalls()) != 1 {
			t.Errorf("old object must be deleted: %+v", storage.DeleteCalls())
		}
	})
	t.Run("完了後は再生 URL(GET)を返す", func(t *testing.T) {
		if s, b := e.do(t, "POST", "/api/sessions/"+id+"/recording/complete", nil); s != 204 {
			t.Fatalf("%d %v", s, b)
		}
		s, b := e.do(t, "GET", "/api/sessions/"+id+"/recording", nil)
		if s != 200 || !strings.Contains(b["url"].(string), "/get/recordings/"+id+"/") || b["contentType"] != "audio/webm" {
			t.Fatalf("%d %v", s, b)
		}
	})
	t.Run("保存済みなら、もう一度は作れない(409)", func(t *testing.T) {
		s, b := e.do(t, "POST", "/api/sessions/"+id+"/recording", nil)
		wantError(t, s, b, 409, "conflict")
	})
	t.Run("削除すると R2 と DB から消える", func(t *testing.T) {
		before := len(storage.DeleteCalls())
		if s, b := e.do(t, "DELETE", "/api/sessions/"+id+"/recording", nil); s != 204 {
			t.Fatalf("%d %v", s, b)
		}
		if len(storage.DeleteCalls()) != before+1 {
			t.Error("object was not deleted")
		}
		s, b := e.do(t, "GET", "/api/sessions/"+id+"/recording", nil)
		wantError(t, s, b, 404, "not_found")
		s, b = e.do(t, "DELETE", "/api/sessions/"+id+"/recording", nil)
		wantError(t, s, b, 404, "not_found")
	})
}

func TestRecording_Errors(t *testing.T) {
	e := setupWith(t, realClock, &bytes.Buffer{}, api.WithStorage(newStorage()))

	t.Run("終了していないセッションには録音できない(409)", func(t *testing.T) {
		s, b := e.do(t, "POST", "/api/sessions", map[string]any{"skillId": plainSkill(t, e), "profileScope": []string{}})
		if s != 201 {
			t.Fatalf("%d %v", s, b)
		}
		s, b = e.do(t, "POST", "/api/sessions/"+b["sessionId"].(string)+"/recording", nil)
		wantError(t, s, b, 409, "conflict")
	})
	t.Run("存在しないセッション・不正な形式", func(t *testing.T) {
		s, b := e.do(t, "POST", "/api/sessions/00000000-0000-0000-0000-000000000000/recording", nil)
		wantError(t, s, b, 404, "not_found")
		id := finish(t, e, time.Minute, "completed")
		s, b = e.do(t, "POST", "/api/sessions/"+id+"/recording", map[string]any{"contentType": "audio/wav"})
		wantError(t, s, b, 400, "invalid_request")
	})
	t.Run("complete は録音の開始前だと 404", func(t *testing.T) {
		id := finish(t, e, time.Minute, "completed")
		s, b := e.do(t, "POST", "/api/sessions/"+id+"/recording/complete", nil)
		wantError(t, s, b, 404, "not_found")
	})
}

func TestRecording_StorageNotConfigured(t *testing.T) {
	e := setupWith(t, realClock, &bytes.Buffer{}) // 既定は r2.Disabled
	id := finish(t, e, time.Minute, "completed")
	s, b := e.do(t, "POST", "/api/sessions/"+id+"/recording", nil)
	wantError(t, s, b, 503, "unavailable")
	// 録音を使わない構成でも、他の機能(セッション削除など)は動く。
	if s, b := e.do(t, "DELETE", "/api/sessions/"+id, nil); s != 204 {
		t.Errorf("delete session: %d %v", s, b)
	}
}

func TestRecording_DeleteFailureKeepsRow(t *testing.T) {
	storage := newStorage()
	e := setupWith(t, realClock, &bytes.Buffer{}, api.WithStorage(storage))
	id := finish(t, e, time.Minute, "completed")
	e.do(t, "POST", "/api/sessions/"+id+"/recording", nil)
	e.do(t, "POST", "/api/sessions/"+id+"/recording/complete", nil)

	storage.DeleteFunc = func(context.Context, string) error { return errors.New("r2 down") }
	if s, _ := e.do(t, "DELETE", "/api/sessions/"+id+"/recording", nil); s != 500 {
		t.Fatalf("status = %d", s)
	}
	// オブジェクトを消せなかったときは行を残し、再試行できる。
	if s, _ := e.do(t, "GET", "/api/sessions/"+id+"/recording", nil); s != 200 {
		t.Errorf("recording must remain: %d", s)
	}
}

func TestRecording_RemovedWithSession(t *testing.T) {
	storage := newStorage()
	e := setupWith(t, realClock, &bytes.Buffer{}, api.WithStorage(storage))
	id := finish(t, e, time.Minute, "completed")
	e.do(t, "POST", "/api/sessions/"+id+"/recording", nil)
	e.do(t, "POST", "/api/sessions/"+id+"/recording/complete", nil)

	if s, b := e.do(t, "DELETE", "/api/sessions/"+id, nil); s != 204 {
		t.Fatalf("%d %v", s, b)
	}
	calls := storage.DeleteCalls()
	if len(calls) != 1 || !strings.HasPrefix(calls[0].Key, "recordings/"+id+"/") {
		t.Errorf("deleted objects = %+v", calls)
	}
}

func TestCleanup_DeletesRecordingObjects(t *testing.T) {
	storage := newStorage()
	clock := time.Now()
	e := setupWith(t, func(c *api.Config) {
		c.CronSecret = cronSecret
		c.RetentionDays = 180
		c.Now = func() time.Time { return clock }
	}, &bytes.Buffer{}, api.WithStorage(storage))
	id := finish(t, e, time.Minute, "completed")
	e.do(t, "POST", "/api/sessions/"+id+"/recording", nil)
	e.do(t, "POST", "/api/sessions/"+id+"/recording/complete", nil)

	clock = time.Now().AddDate(0, 0, 181)
	status, body := cleanup(t, e, "Bearer "+cronSecret)
	if status != 200 || !strings.Contains(body, `"deletedSessions":1`) {
		t.Fatalf("%d %s", status, body)
	}
	if calls := storage.DeleteCalls(); len(calls) != 1 || !strings.HasPrefix(calls[0].Key, "recordings/"+id+"/") {
		t.Errorf("deleted objects = %+v", calls)
	}
}

func TestCleanup_DeletesExpiredRecordingsOfLiveSessions(t *testing.T) {
	storage := newStorage()
	e := setupWith(t, func(c *api.Config) { realClock(c); c.CronSecret = cronSecret }, &bytes.Buffer{}, api.WithStorage(storage))
	id := finish(t, e, time.Minute, "completed")
	// 録音の期限(expires_at)だけが過ぎていて、セッションはまだ残っている場合。
	_, err := e.st.CreateRecording(t.Context(), id, "recordings/"+id+"/old.webm", time.Now().Add(-time.Hour))
	if err != nil {
		t.Fatal(err)
	}
	status, body := cleanup(t, e, "Bearer "+cronSecret)
	if status != 200 || !strings.Contains(body, `"deletedRecordings":1`) || !strings.Contains(body, `"deletedSessions":0`) {
		t.Fatalf("%d %s", status, body)
	}
	if calls := storage.DeleteCalls(); len(calls) != 1 {
		t.Errorf("deleted objects = %+v", calls)
	}
	if s, _ := e.do(t, "GET", "/api/sessions/"+id, nil); s != 200 {
		t.Errorf("session must remain: %d", s)
	}
}

func TestRecording_CompleteVerifiesUpload(t *testing.T) {
	tests := []struct {
		name       string
		head       func(context.Context, string) (int64, error)
		wantStatus int
		wantPlay   int // 完了後の再生(GET)の状態
	}{
		{"オブジェクトがあれば完了にできる", func(context.Context, string) (int64, error) { return 10, nil }, 204, 200},
		{"オブジェクトが無ければ 409(完了にしない)", func(context.Context, string) (int64, error) { return 0, r2.ErrObjectNotFound }, 409, 404},
		{"空のオブジェクトは 409", func(context.Context, string) (int64, error) { return 0, nil }, 409, 404},
		{"R2 の確認に失敗したら 500(完了にしない)", func(context.Context, string) (int64, error) { return 0, errors.New("r2 down") }, 500, 404},
	}
	for _, tc := range tests {
		t.Run(tc.name, func(t *testing.T) {
			storage := newStorage()
			e := setupWith(t, realClock, &bytes.Buffer{}, api.WithStorage(storage))
			id := finish(t, e, time.Minute, "completed")
			e.do(t, "POST", "/api/sessions/"+id+"/recording", nil)
			storage.HeadFunc = tc.head

			if s, b := e.do(t, "POST", "/api/sessions/"+id+"/recording/complete", nil); s != tc.wantStatus {
				t.Fatalf("complete: %d %v", s, b)
			}
			if s, _ := e.do(t, "GET", "/api/sessions/"+id+"/recording", nil); s != tc.wantPlay {
				t.Errorf("play status = %d, want %d", s, tc.wantPlay)
			}
		})
	}

	t.Run("確認は、その録音のオブジェクトキーで行う", func(t *testing.T) {
		storage := newStorage()
		e := setupWith(t, realClock, &bytes.Buffer{}, api.WithStorage(storage))
		id := finish(t, e, time.Minute, "completed")
		e.do(t, "POST", "/api/sessions/"+id+"/recording", nil)
		e.do(t, "POST", "/api/sessions/"+id+"/recording/complete", nil)
		calls := storage.HeadCalls()
		if len(calls) != 1 || !strings.HasPrefix(calls[0].Key, "recordings/"+id+"/") {
			t.Errorf("head calls = %+v", calls)
		}
	})
}
