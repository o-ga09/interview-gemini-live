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
    EXPECTED="$(curl -fsSL "https://go.dev/dl/${ARCHIVE}.sha256")"
    echo "${EXPECTED}  ${TMP}/${ARCHIVE}" | sha256sum -c -
    mkdir -p "${GO_ROOT}"
    tar -C "${GO_ROOT}" --strip-components=1 -xzf "${TMP}/${ARCHIVE}"
    rm -rf "${TMP}"
  fi
  export PATH="${GO_ROOT}/bin:${PATH}"
fi

go version
exec pnpm run build
