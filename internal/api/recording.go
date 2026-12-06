package api

import (
	"context"
	"crypto/rand"
	"encoding/hex"
	"errors"
	"net/http"
	"time"

	"github.com/labstack/echo/v5"

	"github.com/o-ga09/interview-gemini-live/internal/external/r2"
	"github.com/o-ga09/interview-gemini-live/internal/store"
)

// 練習音声の録音(F-12、仕様 §9 Q7)。保存先は Cloudflare R2(非公開バケット)。
// 音声はサーバーを経由せず、ブラウザが署名付き URL で R2 へ直接アップロード・再生する。
// 流れ: 面接終了後に POST(アップロード URL を受け取る)→ ブラウザが PUT → POST …/complete → 以後 GET で再生 URL。
// 保存期間は文字起こしと同じ(RETENTION_DAYS)。超えたものは定期削除(GET /api/internal/cleanup)が R2 からも消す。
const (
	// uploadURLExpiry はアップロード URL の有効期間。録音の長さ(最大 30 分程度)を送るのに十分な余裕を持たせる。
	uploadURLExpiry = 30 * time.Minute
	// playbackURLExpiry は再生 URL の有効期間。
	playbackURLExpiry = time.Hour

	defaultRecordingType = "audio/webm"
	msgUploadIncomplete  = "録音のアップロードが完了していません。もう一度お試しください。"
	msgRecordingMissing  = "録音が見つかりません。"
	msgRecordingDisabled = "録音の保存先が設定されていません。"
)

// recordingExt は contentType に対応する拡張子(オブジェクトキーに使う)。
var recordingExt = map[string]string{"audio/webm": "webm", "audio/mp4": "m4a", "audio/ogg": "ogg"}

type CreateRecordingResponse struct {
	ID          string    `json:"id"`
	UploadURL   string    `json:"uploadUrl"`
	ContentType string    `json:"contentType"`
	ExpiresAt   time.Time `json:"expiresAt"`
}

type RecordingResponse struct {
	// URL は再生用の署名付き URL(短時間だけ有効)。
	URL         string    `json:"url"`
	ContentType string    `json:"contentType"`
	ExpiresAt   time.Time `json:"expiresAt"`
}

// CreateRecording は録音のメタデータを作り、アップロード用の署名付き URL を返す。
// アップロード済みの録音があれば 409。アップロードが終わっていない録音(失敗した試行)は作り直す。
func (s *Server) CreateRecording(c *echo.Context) error {
	sess, err := s.sessionByID(c)
	if err != nil {
		return err
	}
	var req CreateRecordingRequest
	if c.Request().ContentLength != 0 {
		if err := bind(c, &req); err != nil {
			return err
		}
	}
	if req.ContentType == "" {
		req.ContentType = defaultRecordingType
	}
	if sess.Status == "active" {
		return errConflict("セッションが終了していないため録音を保存できません。")
	}
	ctx := c.Request().Context()

	switch cur, err := s.store.GetRecordingBySession(ctx, sess.ID); {
	case err == nil && cur.UploadedAt != nil:
		return errConflict("録音は保存済みです。")
	case err == nil:
		// 前回のアップロードが完了しなかった。残っているかもしれないオブジェクトごと作り直す。
		if err := s.removeRecording(ctx, cur); err != nil {
			return err
		}
	case !errors.Is(err, store.ErrNotFound):
		return err
	}

	id, err := randomHex(16)
	if err != nil {
		return err
	}
	// キーにはセッション ID と乱数だけを使う(個人情報を含めない)。
	key := "recordings/" + sess.ID + "/" + id + "." + recordingExt[req.ContentType]
	url, err := s.storage.PresignPut(key, uploadURLExpiry)
	if err != nil {
		return s.storageError(err)
	}
	expires := s.now().AddDate(0, 0, s.cfg.RetentionDays)
	rec, err := s.store.CreateRecordingWithType(ctx, sess.ID, key, req.ContentType, expires)
	if err != nil {
		return fromStore(err, msgSessionNotFound, "録音は保存済みです。")
	}
	return c.JSON(http.StatusCreated, CreateRecordingResponse{
		ID: rec.ID, UploadURL: url, ContentType: rec.ContentType, ExpiresAt: rec.ExpiresAt.UTC(),
	})
}

// CompleteRecording はブラウザのアップロード完了を記録する(以後、再生できる)。
func (s *Server) CompleteRecording(c *echo.Context) error {
	sess, err := s.sessionByID(c)
	if err != nil {
		return err
	}
	ctx := c.Request().Context()
	rec, err := s.store.GetRecordingBySession(ctx, sess.ID)
	if err != nil {
		return fromStore(err, msgRecordingMissing, "")
	}
	// ブラウザの申告だけを信じず、オブジェクトが R2 に実在し空でないことを確かめてから完了にする。
	size, err := s.storage.Head(ctx, rec.ObjectKey)
	switch {
	case errors.Is(err, r2.ErrObjectNotFound) || (err == nil && size == 0):
		return errConflict(msgUploadIncomplete)
	case err != nil:
		return s.storageError(err)
	}
	if _, err := s.store.MarkRecordingUploaded(ctx, rec.ID, s.now()); err != nil {
		return fromStore(err, msgRecordingMissing, "")
	}
	return c.NoContent(http.StatusNoContent)
}

// GetRecording は再生用の署名付き URL を返す。録音が無い・アップロードが終わっていなければ 404。
func (s *Server) GetRecording(c *echo.Context) error {
	sess, err := s.sessionByID(c)
	if err != nil {
		return err
	}
	rec, err := s.store.GetRecordingBySession(c.Request().Context(), sess.ID)
	if err != nil {
		return fromStore(err, msgRecordingMissing, "")
	}
	if rec.UploadedAt == nil {
		return errNotFound(msgRecordingMissing)
	}
	url, err := s.storage.PresignGet(rec.ObjectKey, playbackURLExpiry)
	if err != nil {
		return s.storageError(err)
	}
	return c.JSON(http.StatusOK, RecordingResponse{URL: url, ContentType: rec.ContentType, ExpiresAt: rec.ExpiresAt.UTC()})
}

// DeleteRecording は録音を R2 と DB から削除する。
func (s *Server) DeleteRecording(c *echo.Context) error {
	sess, err := s.sessionByID(c)
	if err != nil {
		return err
	}
	ctx := c.Request().Context()
	rec, err := s.store.GetRecordingBySession(ctx, sess.ID)
	if err != nil {
		return fromStore(err, msgRecordingMissing, "")
	}
	if err := s.removeRecording(ctx, rec); err != nil {
		return err
	}
	return c.NoContent(http.StatusNoContent)
}

// removeRecording はオブジェクトを先に消してから、DB の行を消す(オブジェクトの削除に失敗したら行を残し、再試行できる)。
func (s *Server) removeRecording(ctx context.Context, rec store.Recording) error {
	if err := s.storage.Delete(ctx, rec.ObjectKey); err != nil {
		return s.storageError(err)
	}
	if err := s.store.DeleteRecording(ctx, rec.ID); err != nil && !errors.Is(err, store.ErrNotFound) {
		return err
	}
	return nil
}

// deleteObjects は録音のオブジェクトを R2 から消す(セッション・全データの削除、期限切れの削除で使う)。
// DB の行は既に消えているため、失敗しても処理は続け、件数だけを警告ログに残す(キーは出さない)。
func (s *Server) deleteObjects(ctx context.Context, keys []string) {
	failed := 0
	for _, k := range keys {
		if err := s.storage.Delete(ctx, k); err != nil {
			failed++
		}
	}
	if failed > 0 {
		s.log.Warn("recording objects could not be deleted from object storage", "count", failed, "total", len(keys))
	}
}

func (s *Server) storageError(err error) error {
	if errors.Is(err, r2.ErrNotConfigured) {
		return errUnavailable(msgRecordingDisabled)
	}
	return err
}

func randomHex(n int) (string, error) {
	b := make([]byte, n)
	if _, err := rand.Read(b); err != nil {
		return "", err
	}
	return hex.EncodeToString(b), nil
}

// deleteExpiredRecordings は保存期限を過ぎた録音を R2 と DB から削除し、消した件数を返す。
// 1 件の失敗で止めず(行を残して翌日に再試行する)、失敗の件数は警告ログに残す。
func (s *Server) deleteExpiredRecordings(ctx context.Context) (int, error) {
	list, err := s.store.ListExpiredRecordings(ctx, s.now())
	if err != nil {
		return 0, err
	}
	deleted, failed := 0, 0
	for _, rec := range list {
		if err := s.removeRecording(ctx, rec); err != nil {
			failed++
			continue
		}
		deleted++
	}
	if failed > 0 {
		s.log.Warn("expired recordings could not be deleted", "count", failed)
	}
	return deleted, nil
}
