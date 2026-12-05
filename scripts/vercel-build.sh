#!/bin/sh
# Vercel のビルド用。Next.js の experimental.goRoutes(Turbopack)は `go` を PATH から呼ぶが、
# Vercel のビルドイメージには Go が無いため、go.mod の版を取得して PATH に通してから next build する。
set -eu

GO_VERSION="$(awk '/^go /{print $2; exit}' go.mod)"
GO_ROOT="${PWD}/.vercel-go/go${GO_VERSION}"

if ! command -v go >/dev/null 2>&1; then
  if [ ! -x "${GO_ROOT}/bin/go" ]; then
    ARCHIVE="go${GO_VERSION}.linux-amd64.tar.gz"
    TMP="$(mktemp -d)"
    echo "Installing Go ${GO_VERSION}"
    curl -fsSL "https://go.dev/dl/${ARCHIVE}" -o "${TMP}/${ARCHIVE}"
    # 期待する sha256 は go.dev の公式リリース JSON から取得する(Node は Vercel のビルドイメージにある)
    EXPECTED="$(curl -fsSL "https://go.dev/dl/?mode=json&include=all" | node -e '
      let d = ""; process.stdin.on("data", (c) => (d += c)).on("end", () => {
        const f = JSON.parse(d).flatMap((r) => r.files).find((x) => x.filename === process.argv[1]);
        if (!f || !/^[0-9a-f]{64}$/.test(f.sha256)) { console.error("sha256 not found for " + process.argv[1]); process.exit(1); }
        console.log(f.sha256);
      });' "${ARCHIVE}")"
    echo "${EXPECTED}  ${TMP}/${ARCHIVE}" | sha256sum -c -
    mkdir -p "${GO_ROOT}"
    tar -C "${GO_ROOT}" --strip-components=1 -xzf "${TMP}/${ARCHIVE}"
    rm -rf "${TMP}"
  fi
  export PATH="${GO_ROOT}/bin:${PATH}"
fi

go version

# マイグレーションは Production のみ適用する。接続先は DATABASE_URL_UNPOOLED(direct)。
# Preview には DB を接続しない(Neon は Production 環境のみ許可。Free プランのブランチ上限回避)ため、
# Production 以外ではスキップする。Production で失敗するとビルドが止まり、
# スキーマが古いままコードがデプロイされるのを防ぐ。
if [ "${VERCEL_ENV:-}" = "production" ]; then
  echo "Applying DB migrations"
  go run ./cmd/migrate
else
  echo "Skipping DB migrations (VERCEL_ENV=${VERCEL_ENV:-unset})"
fi

exec pnpm run build
