// Command reencrypt は個人情報列(プロフィール・文字起こし本文・スナップショット)を、現在の鍵
// (DATA_ENCRYPTION_KEY)で暗号化し直す。既存の平文データの移行と、鍵の更新に使う。何度実行してもよい。
// 接続先は DATABASE_URL_UNPOOLED(無ければ DATABASE_URL)。手順は docs/deploy.md を参照。
package main

import (
	"context"
	"fmt"
	"os"

	"github.com/o-ga09/interview-gemini-live/internal/db"
	"github.com/o-ga09/interview-gemini-live/internal/store"
)

func main() {
	if err := run(context.Background()); err != nil {
		fmt.Fprintln(os.Stderr, "reencrypt:", err)
		os.Exit(1)
	}
}

func run(ctx context.Context) error {
	url := os.Getenv("DATABASE_URL_UNPOOLED")
	if url == "" {
		url = os.Getenv("DATABASE_URL")
	}
	if url == "" {
		return fmt.Errorf("DATABASE_URL_UNPOOLED (or DATABASE_URL) is not set")
	}
	c, err := store.CipherFromEnv()
	if err != nil {
		return err
	}
	if c == nil {
		return fmt.Errorf("%s is not set", store.EnvDataEncryptionKey)
	}
	g, err := db.Open(ctx, db.Config{URL: url, MaxConns: 2})
	if err != nil {
		return err
	}
	defer func() { _ = db.Close(g) }()
	res, err := store.New(g, store.WithCipher(c)).ReencryptAll(ctx)
	if err != nil {
		return err
	}
	fmt.Printf("re-encrypted: profiles=%d sessions=%d transcript_turns=%d\n", res.Profiles, res.Sessions, res.Turns)
	return nil
}
