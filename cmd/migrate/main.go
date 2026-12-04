// Command migrate は DB マイグレーションを最新まで適用する。
// 接続先は DATABASE_URL_UNPOOLED(Neon の direct 接続)。無ければ DATABASE_URL。
package main

import (
	"context"
	"fmt"
	"os"

	"github.com/o-ga09/interview-gemini-live/internal/db"
)

func main() {
	url := os.Getenv("DATABASE_URL_UNPOOLED")
	if url == "" {
		url = os.Getenv("DATABASE_URL")
	}
	if url == "" {
		fmt.Fprintln(os.Stderr, "DATABASE_URL_UNPOOLED (or DATABASE_URL) is not set")
		os.Exit(1)
	}
	if err := db.Migrate(context.Background(), url); err != nil {
		fmt.Fprintln(os.Stderr, "migrate:", err)
		os.Exit(1)
	}
	fmt.Println("migrations applied")
}
