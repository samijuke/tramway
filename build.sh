#!/usr/bin/env bash
# Build termify.exe (Windows x64) from Linux, macOS or Windows.
# Requires Go >= 1.22 and Node >= 18. No Wails CLI, no cgo.
set -euo pipefail
cd "$(dirname "$0")"

echo "→ frontend"
(cd frontend && npm ci --no-audit --no-fund && npm run build)

echo "→ windows resources (icon + manifest)"
(cd build && go run github.com/tc-hib/go-winres@latest make --arch amd64 --out ../rsrc)

echo "→ go build"
mkdir -p dist
GOOS=windows GOARCH=amd64 CGO_ENABLED=0 \
  go build -tags "desktop,production,devtools" -trimpath -ldflags "-s -w -H windowsgui" -o dist/termify.exe .

echo "✓ dist/termify.exe"
