#!/usr/bin/env bash
set -euo pipefail

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
DESKTOP_DIR="$ROOT_DIR/packages/desktop"
VITE_LOG="$DESKTOP_DIR/.vite-dev.log"
VITE_PID="$DESKTOP_DIR/.vite-dev.pid"

pkill -f "$ROOT_DIR.*src/dev-server.ts" >/dev/null 2>&1 || true
lsof -ti tcp:3001 | xargs -r kill >/dev/null 2>&1 || true
pkill -f "$ROOT_DIR.*node_modules/.pnpm/electron" >/dev/null 2>&1 || true
pkill -f "$DESKTOP_DIR/resources/ollama" >/dev/null 2>&1 || true
pkill -f "$DESKTOP_DIR/release/mac-arm64/Praxia.app/Contents/Resources/ollama" >/dev/null 2>&1 || true
pkill -f "$DESKTOP_DIR/release/mac-arm64/Praxia.app/Contents/Resources/anythingllm" >/dev/null 2>&1 || true

pnpm --filter @praxia/desktop bundle:backend
pnpm --filter @praxia/desktop build:electron

if lsof -ti tcp:5173 >/dev/null 2>&1; then
  lsof -ti tcp:5173 | xargs -r kill >/dev/null 2>&1 || true
fi

(
  cd "$DESKTOP_DIR"
  pnpm dev >"$VITE_LOG" 2>&1
) &
echo $! >"$VITE_PID"

until curl -fsS http://127.0.0.1:5173 >/dev/null 2>&1; do
  sleep 0.25
done

(
  cd "$DESKTOP_DIR"
  pnpm start:electron
)
