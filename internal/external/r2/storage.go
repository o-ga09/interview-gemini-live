package r2

import (
	"context"
	"fmt"
	"net/http"
	"time"
)

//go:generate moq -out mock/storage_mock.go -pkg mock . Storage

// Storage は API ハンドラが使うオブジェクトストレージの操作。録音を使わない構成では Disabled を渡す。
type Storage interface {
	// PresignPut は、ブラウザが直接アップロードする URL(HTTP PUT)を返す。
	PresignPut(key string, expiry time.Duration) (string, error)
	// PresignGet は、ブラウザが直接再生する URL(HTTP GET)を返す。
	PresignGet(key string, expiry time.Duration) (string, error)
	// Delete はオブジェクトを削除する(無くても成功)。
	Delete(ctx context.Context, key string) error
	// Head はオブジェクトの大きさ(バイト)を返す。無ければ ErrObjectNotFound。
	Head(ctx context.Context, key string) (size int64, err error)
}

// deleteExpiry は削除用の署名付き URL の有効期間(すぐ使うので短い)。
const deleteExpiry = time.Minute

// Client は R2 の Storage 実装(署名付き URL + 削除は署名付き DELETE を HTTP で呼ぶ)。
type Client struct {
	*Presigner
	hc *http.Client
}

// NewClient は設定から Client を作る。hc が nil ならタイムアウト付きの既定のクライアント。
func NewClient(cfg Config, hc *http.Client) (*Client, error) {
	p, err := New(cfg)
	if err != nil {
		return nil, err
	}
	if hc == nil {
		hc = &http.Client{Timeout: 10 * time.Second}
	}
	return &Client{Presigner: p, hc: hc}, nil
}

// Head はオブジェクトの大きさを返す(署名付き HEAD)。アップロードが済んだかの確認に使う。署名付き URL はログやエラーに出さない。
func (c *Client) Head(ctx context.Context, key string) (int64, error) {
	u, err := c.PresignHead(key, deleteExpiry)
	if err != nil {
		return 0, err
	}
	req, err := http.NewRequestWithContext(ctx, http.MethodHead, u, nil)
	if err != nil {
		return 0, fmt.Errorf("r2: build head request")
	}
	resp, err := c.hc.Do(req)
	if err != nil {
		return 0, fmt.Errorf("r2: head request failed")
	}
	defer resp.Body.Close()
	switch {
	case resp.StatusCode == http.StatusNotFound:
		return 0, ErrObjectNotFound
	case resp.StatusCode/100 != 2:
		return 0, fmt.Errorf("r2: head status %d", resp.StatusCode)
	}
	return resp.ContentLength, nil
}

// Delete はオブジェクトを削除する。署名付き URL はログやエラーに出さない。
func (c *Client) Delete(ctx context.Context, key string) error {
	u, err := c.PresignDelete(key, deleteExpiry)
	if err != nil {
		return err
	}
	req, err := http.NewRequestWithContext(ctx, http.MethodDelete, u, nil)
	if err != nil {
		return fmt.Errorf("r2: build delete request")
	}
	resp, err := c.hc.Do(req)
	if err != nil {
		return fmt.Errorf("r2: delete request failed")
	}
	defer resp.Body.Close()
	// S3 互換の DELETE は、無いオブジェクトでも 204。
	if resp.StatusCode/100 != 2 && resp.StatusCode != http.StatusNotFound {
		return fmt.Errorf("r2: delete status %d", resp.StatusCode)
	}
	return nil
}

// Disabled は R2 が未設定のときの Storage。全ての操作が ErrNotConfigured になる。
type Disabled struct{}

func (Disabled) PresignPut(string, time.Duration) (string, error) { return "", ErrNotConfigured }
func (Disabled) PresignGet(string, time.Duration) (string, error) { return "", ErrNotConfigured }
func (Disabled) Delete(context.Context, string) error             { return ErrNotConfigured }
func (Disabled) Head(context.Context, string) (int64, error)      { return 0, ErrNotConfigured }
