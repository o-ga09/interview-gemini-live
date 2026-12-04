package db_test

import (
	"context"
	"strings"
	"testing"

	"github.com/jackc/pgx/v5/pgxpool"
	"github.com/jackc/pgx/v5/stdlib"

	"github.com/o-ga09/interview-gemini-live/internal/db"
	"github.com/o-ga09/interview-gemini-live/internal/testdb"
)

func TestConfigFromEnv(t *testing.T) {
	t.Setenv("DATABASE_URL", "")
	if _, err := db.ConfigFromEnv(); err == nil {
		t.Fatal("want error when DATABASE_URL is unset")
	}
	t.Setenv("DATABASE_URL", "postgres://u:p@localhost/db")
	t.Setenv("DATABASE_MAX_CONNS", "0")
	if _, err := db.ConfigFromEnv(); err == nil {
		t.Fatal("want error for MAX_CONNS=0")
	}
	t.Setenv("DATABASE_MAX_CONNS", "")
	cfg, err := db.ConfigFromEnv()
	if err != nil || cfg.MaxConns != db.DefaultMaxConns {
		t.Fatalf("got %+v, %v", cfg, err)
	}
}

func TestOpenRequiresTLSForRemoteHosts(t *testing.T) {
	ctx := context.Background()
	for _, u := range []string{
		"postgres://u:secret@ep-x-pooler.example.neon.tech/db",
		"postgres://u:secret@ep-x-pooler.example.neon.tech/db?sslmode=disable",
	} {
		_, err := db.Open(ctx, db.Config{URL: u, MaxConns: 1})
		if err == nil || !strings.Contains(err.Error(), "TLS") {
			t.Errorf("%s: want TLS error, got %v", u, err)
		}
		if err != nil && strings.Contains(err.Error(), "secret") {
			t.Errorf("error leaks password: %v", err)
		}
	}
	// TLS 指定があればプール作成は成功する(接続は遅延)。
	p, err := db.Open(ctx, db.Config{URL: "postgres://u:p@ep-x.example.neon.tech/db?sslmode=require", MaxConns: 1})
	if err != nil {
		t.Fatalf("sslmode=require: %v", err)
	}
	p.Close()
}

func TestInvalidURLDoesNotLeakSecret(t *testing.T) {
	_, err := db.Open(context.Background(), db.Config{URL: "postgres://u:secret@host:notaport/db"})
	if err == nil || strings.Contains(err.Error(), "secret") {
		t.Fatalf("got %v", err)
	}
}

func TestMigrateUpDownUp(t *testing.T) {
	url := testdb.New(t)
	ctx := context.Background()
	if err := db.Migrate(ctx, url); err != nil {
		t.Fatalf("up: %v", err)
	}
	if err := db.Migrate(ctx, url); err != nil { // 冪等
		t.Fatalf("up again: %v", err)
	}
	pool, err := db.Open(ctx, db.Config{URL: url, MaxConns: 1})
	if err != nil {
		t.Fatal(err)
	}
	defer pool.Close()
	assertTables(t, pool, 6)

	sqlDB := stdlib.OpenDBFromPool(pool)
	if err := db.MigrateDown(ctx, sqlDB); err != nil {
		t.Fatalf("down: %v", err)
	}
	assertTables(t, pool, 0)
	if err := db.MigrateDB(ctx, sqlDB); err != nil {
		t.Fatalf("up after down: %v", err)
	}
	assertTables(t, pool, 6)
}

func assertTables(t *testing.T, pool *pgxpool.Pool, want int) {
	t.Helper()
	var n int
	err := pool.QueryRow(context.Background(),
		`SELECT count(*) FROM information_schema.tables
		 WHERE table_schema = current_schema()
		   AND table_name IN ('profiles','skills','sessions','transcript_turns','evaluations','recordings')`).Scan(&n)
	if err != nil || n != want {
		t.Fatalf("tables = %d (err %v), want %d", n, err, want)
	}
}
