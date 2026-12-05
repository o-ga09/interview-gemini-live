#!/bin/sh
# docs/api/openapi.yaml から Pages 公開用の静的ファイルを dist-api/ に生成する。
set -eu

rm -rf dist-api
mkdir -p dist-api
redocly build-docs docs/api/openapi.yaml --output dist-api/index.html
cp docs/api/openapi.yaml dist-api/openapi.yaml
