// Package db は Neon(Postgres)への接続とマイグレーション適用を提供する。
// 方針は docs/adr/0011-neon-connection-and-migrations.md。
package db

import (
	"context"
	"database/sql"
	"embed"
	"errors"
	"fmt"
	"io/fs"
	"net"
	"os"
	"strconv"
	"time"

	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgxpool"
	"github.com/jackc/pgx/v5/stdlib"
	"github.com/pressly/goose/v3"
)

//go:embed migrations/*.sql
var migrationsFS embed.FS

// DefaultMaxConns は 1 インスタンスあたりのプールサイズ。
// Neon の公式 docs は serverless で 1〜2 を推奨している(接続数 = 同時インスタンス数 × プールサイズ)。
const DefaultMaxConns = 2

// Config は接続設定。
type Config struct {
	// URL は接続文字列。アプリ実行時は Neon の pooled(-pooler)接続を使う。
	URL      string
	MaxConns int32
}

// ConfigFromEnv は DATABASE_URL から設定を作る。
func ConfigFromEnv() (Config, error) {
	url := os.Getenv("DATABASE_URL")
	if url == "" {
		return Config{}, errors.New("DATABASE_URL is not set")
	}
	cfg := Config{URL: url, MaxConns: DefaultMaxConns}
	if s := os.Getenv("DATABASE_MAX_CONNS"); s != "" {
		n, err := strconv.ParseInt(s, 10, 32)
		if err != nil || n < 1 {
			return Config{}, fmt.Errorf("DATABASE_MAX_CONNS must be a positive integer: %q", s)
		}
		cfg.MaxConns = int32(n)
	}
	return cfg, nil
}

// connConfig は接続文字列を解釈し、TLS が必須であることを検証する。
func connConfig(url string) (*pgx.ConnConfig, error) {
	cc, err := pgx.ParseConfig(url)
	if err != nil {
		// 接続文字列にはパスワードが含まれるため、エラーに元の文字列を含めない。
		return nil, errors.New("invalid database URL")
	}
	if !isLocalHost(cc.Host) && !tlsOnly(cc) {
		return nil, errors.New("database URL must enable TLS (add sslmode=require) for non-local hosts")
	}
	// PgBouncer(transaction mode)越しでも安全なよう、名前付き prepared statement を使わない。
	cc.DefaultQueryExecMode = pgx.QueryExecModeCacheDescribe
	return cc, nil
}

// tlsOnly は平文へのフォールバックがない(sslmode=require 以上)ことを確認する。
func tlsOnly(cc *pgx.ConnConfig) bool {
	if cc.TLSConfig == nil {
		return false
	}
	for _, f := range cc.Fallbacks {
		if f.TLSConfig == nil {
			return false
		}
	}
	return true
}

func isLocalHost(h string) bool {
	if h == "" || h == "localhost" || h[0] == '/' {
		return true
	}
	ip := net.ParseIP(h)
	return ip != nil && ip.IsLoopback()
}

// Open は接続プールを作る。プールはプロセスのグローバルに 1 つ持ち、リクエストごとに作らない。
func Open(ctx context.Context, cfg Config) (*pgxpool.Pool, error) {
	cc, err := connConfig(cfg.URL)
	if err != nil {
		return nil, err
	}
	pc, err := pgxpool.ParseConfig(cfg.URL)
	if err != nil {
		return nil, errors.New("invalid database URL")
	}
	pc.ConnConfig = cc
	pc.MaxConns = cfg.MaxConns
	if pc.MaxConns < 1 {
		pc.MaxConns = DefaultMaxConns
	}
	pc.MinConns = 0
	// 関数の凍結中はアイドル接続を閉じるタイマーが止まるため、寿命とアイドル時間を短くする。
	pc.MaxConnIdleTime = 30 * time.Second
	pc.MaxConnLifetime = 5 * time.Minute
	pool, err := pgxpool.NewWithConfig(ctx, pc)
	if err != nil {
		return nil, fmt.Errorf("create pool: %w", err)
	}
	return pool, nil
}

// Migrate は埋め込み済みのマイグレーションを最新まで適用する。
// url には Neon の direct(-pooler なし)接続を渡すこと(DDL とセッションロックが必要なため)。
func Migrate(ctx context.Context, url string) error {
	cc, err := connConfig(url)
	if err != nil {
		return err
	}
	sqlDB := stdlib.OpenDB(*cc)
	defer sqlDB.Close()
	return MigrateDB(ctx, sqlDB)
}

// MigrateDB は開いた *sql.DB に対してマイグレーションを適用する。
func MigrateDB(ctx context.Context, sqlDB *sql.DB) error {
	p, err := newProvider(sqlDB)
	if err != nil {
		return fmt.Errorf("goose provider: %w", err)
	}
	if _, err := p.Up(ctx); err != nil {
		return fmt.Errorf("migrate up: %w", err)
	}
	return nil
}

// MigrateDown は全マイグレーションを巻き戻す(テスト用)。
func MigrateDown(ctx context.Context, sqlDB *sql.DB) error {
	p, err := newProvider(sqlDB)
	if err != nil {
		return err
	}
	_, err = p.DownTo(ctx, 0)
	return err
}

func newProvider(sqlDB *sql.DB) (*goose.Provider, error) {
	sub, err := fs.Sub(migrationsFS, "migrations")
	if err != nil {
		return nil, err
	}
	return goose.NewProvider(goose.DialectPostgres, sqlDB, sub)
}
