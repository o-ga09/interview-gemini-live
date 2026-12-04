// Package db は Neon(Postgres)への接続(GORM)とマイグレーション適用(sql-migrate)を提供する。
// 方針は docs/adr/0011-neon-connection-and-migrations.md。
package db

import (
	"context"
	"database/sql"
	"embed"
	"errors"
	"fmt"
	"net"
	"os"
	"strconv"
	"time"

	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/stdlib"
	migrate "github.com/rubenv/sql-migrate"
	"gorm.io/driver/postgres"
	"gorm.io/gorm"
	"gorm.io/gorm/logger"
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

// Open は GORM の DB ハンドルを作る。ハンドル(コネクションプール)はプロセスのグローバルに 1 つ持ち、
// リクエストごとに作らない。
func Open(ctx context.Context, cfg Config) (*gorm.DB, error) {
	cc, err := connConfig(cfg.URL)
	if err != nil {
		return nil, err
	}
	sqlDB := stdlib.OpenDB(*cc)
	maxConns := int(cfg.MaxConns)
	if maxConns < 1 {
		maxConns = DefaultMaxConns
	}
	sqlDB.SetMaxOpenConns(maxConns)
	sqlDB.SetMaxIdleConns(maxConns)
	// 関数の凍結中はアイドル接続を閉じるタイマーが止まるため、寿命とアイドル時間を短くする。
	sqlDB.SetConnMaxIdleTime(30 * time.Second)
	sqlDB.SetConnMaxLifetime(5 * time.Minute)

	g, err := gorm.Open(postgres.New(postgres.Config{Conn: sqlDB}), &gorm.Config{
		// SQL のパラメータ値(個人情報を含みうる)をログに出さない(NF-9)。
		Logger:         logger.Default.LogMode(logger.Silent),
		TranslateError: true,
		// 初期化時に接続しない(接続は最初のクエリで遅延して張る)。
		DisableAutomaticPing: true,
		// 単純な CRUD に暗黙のトランザクションは不要(往復回数を減らす)。
		SkipDefaultTransaction: true,
	})
	if err != nil {
		_ = sqlDB.Close()
		return nil, errors.New("open database") // 元のエラーは接続文字列を含みうるため出さない
	}
	return g, nil
}

// Close は GORM ハンドルの接続プールを閉じる。
func Close(g *gorm.DB) error {
	sqlDB, err := g.DB()
	if err != nil {
		return err
	}
	return sqlDB.Close()
}

// Migrate は埋め込み済みのマイグレーションを最新まで適用する。
// url には Neon の direct(-pooler なし)接続を渡すこと(DDL が必要なため)。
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
	if _, err := migrate.ExecContext(ctx, sqlDB, dialect, migrationSource(), migrate.Up); err != nil {
		return fmt.Errorf("migrate up: %w", err)
	}
	return nil
}

// MigrateDown は全マイグレーションを巻き戻す(テスト用)。
func MigrateDown(ctx context.Context, sqlDB *sql.DB) error {
	if _, err := migrate.ExecMaxContext(ctx, sqlDB, dialect, migrationSource(), migrate.Down, 0); err != nil {
		return fmt.Errorf("migrate down: %w", err)
	}
	return nil
}

const dialect = "postgres"

func migrationSource() migrate.MigrationSource {
	return migrate.EmbedFileSystemMigrationSource{FileSystem: migrationsFS, Root: "migrations"}
}
