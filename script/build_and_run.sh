#!/usr/bin/env bash
set -euo pipefail

MODE="${1:-run}"
ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
VITE_LOG="${TMPDIR:-/tmp}/praxia-vite.log"
VITE_PID=""
PACKAGED_APP="${PRAXIA_APP_PATH:-$HOME/Desktop/Praxia.app}"

cd "$ROOT_DIR"

usage() {
  echo "usage: $0 [run|packaged|dev|--verify|verify|--logs|logs|--debug|debug|--telemetry|telemetry]" >&2
}

kill_matching() {
  local pattern="$1"
  pgrep -f "$pattern" 2>/dev/null | while read -r pid; do
    if [[ -n "$pid" && "$pid" != "$$" ]]; then
      kill "$pid" >/dev/null 2>&1 || true
    fi
  done || true
}

wait_until_gone() {
  local pattern="$1"
  local timeout="${2:-10}"
  local start
  start="$(date +%s)"

  while pgrep -f "$pattern" >/dev/null 2>&1; do
    if (( $(date +%s) - start >= timeout )); then
      pgrep -f "$pattern" 2>/dev/null | while read -r pid; do
        if [[ -n "$pid" && "$pid" != "$$" ]]; then
          kill -9 "$pid" >/dev/null 2>&1 || true
        fi
      done || true
      return 0
    fi
    sleep 0.5
  done
}

stop_running_praxia() {
  osascript -e 'tell application "Praxia" to quit' >/dev/null 2>&1 || true

  kill_matching "$ROOT_DIR/packages/desktop/release/mac-arm64/Praxia.app/Contents/MacOS/Praxia"
  kill_matching "$HOME/Desktop/Praxia.app/Contents/MacOS/Praxia"
  kill_matching "Praxia.app/Contents/Resources/anythingllm"
  kill_matching "Praxia.app/Contents/Resources/app.asar/dist-electron/backend-bundle.cjs"
  kill_matching "Praxia.app/Contents/Resources/ollama/.*/ollama serve"
  kill_matching "$ROOT_DIR/packages/desktop/resources/ollama/.*/ollama serve"
  kill_matching "$ROOT_DIR/node_modules/.pnpm/electron.*/Electron.app/Contents/MacOS/Electron .*packages/desktop"
  kill_matching "$ROOT_DIR/packages/desktop/node_modules/.bin/../vite/bin/vite.js --port 5173"
  kill_matching "pnpm --filter @praxia/desktop exec vite --port 5173"
  kill_matching "pnpm --filter @praxia/desktop start:electron"

  for port in 5173 3001 3002 8888; do
    lsof -ti "tcp:${port}" 2>/dev/null | while read -r pid; do
      kill "$pid" >/dev/null 2>&1 || true
    done || true
  done

  wait_until_gone "$ROOT_DIR/packages/desktop/release/mac-arm64/Praxia.app/Contents/MacOS/Praxia" 10
  wait_until_gone "$HOME/Desktop/Praxia.app/Contents/MacOS/Praxia" 10
  wait_until_gone "Praxia.app/Contents/Resources/anythingllm" 10
  wait_until_gone "Praxia.app/Contents/Resources/app.asar/dist-electron/backend-bundle.cjs" 10
  wait_until_gone "Praxia.app/Contents/Resources/ollama/.*/ollama serve" 10
}

wait_http() {
  local url="$1"
  local timeout="${2:-20}"
  local start
  start="$(date +%s)"

  until curl -fsS "$url" >/dev/null 2>&1; do
    if (( $(date +%s) - start >= timeout )); then
      echo "Timed out waiting for $url" >&2
      return 1
    fi
    sleep 0.5
  done
}

cleanup() {
  if [[ -n "$VITE_PID" ]]; then
    kill "$VITE_PID" >/dev/null 2>&1 || true
  fi
}
trap cleanup EXIT

verify_fast() {
  pnpm --filter @praxia/desktop test -- anythingllm-manager.test.ts document-runtime-package.test.ts
  pnpm --filter @praxia/desktop build:renderer
  pnpm --filter @praxia/desktop build:electron
}

run_dev() {
  stop_running_praxia
  pnpm --filter @praxia/desktop build:electron

  : >"$VITE_LOG"
  pnpm --filter @praxia/desktop exec vite --port 5173 --host 127.0.0.1 >"$VITE_LOG" 2>&1 &
  VITE_PID="$!"
  wait_http "http://127.0.0.1:5173" 30

  if [[ "${1:-}" == "logs" ]]; then
    tail -f "$VITE_LOG" &
  fi

  pnpm --filter @praxia/desktop start:electron
}

run_packaged() {
  stop_running_praxia

  if [[ ! -x "$PACKAGED_APP/Contents/MacOS/Praxia" ]]; then
    echo "Packaged app not found at $PACKAGED_APP; building local DMG/app first..."
    pnpm --filter @praxia/desktop dist
  fi

  local log_path="${TMPDIR:-/tmp}/praxia-packaged-run.log"
  local err_path="${TMPDIR:-/tmp}/praxia-packaged-run.err.log"
  : >"$log_path"
  : >"$err_path"
  open -n -F -o "$log_path" --stderr "$err_path" "$PACKAGED_APP"

  local app_pid=""
  for _ in {1..30}; do
    app_pid="$(pgrep -f "${PACKAGED_APP}/Contents/MacOS/Praxia$" | head -n 1 || true)"
    if [[ -n "$app_pid" ]]; then
      break
    fi
    sleep 1
  done

  if [[ -z "$app_pid" ]]; then
    echo "Praxia did not stay running after LaunchServices opened $PACKAGED_APP" >&2
    tail -n 80 "$err_path" >&2 || true
    return 1
  fi

  if ! wait_http "http://127.0.0.1:3001/health" 90; then
    echo "Praxia local services did not become healthy. Logs:" >&2
    tail -n 120 "$log_path" >&2 || true
    tail -n 120 "$err_path" >&2 || true
    return 1
  fi

  echo "Praxia launched from $PACKAGED_APP"
  echo "pid: $app_pid"
  echo "health: http://127.0.0.1:3001/health"
  echo "log: $log_path"
}

case "$MODE" in
  run|packaged)
    run_packaged
    ;;
  dev)
    run_dev
    ;;
  --logs|logs)
    run_dev logs
    ;;
  --debug|debug)
    ELECTRON_ENABLE_LOGGING=1 run_dev logs
    ;;
  --telemetry|telemetry)
    run_dev logs &
    /usr/bin/log stream --info --style compact --predicate 'process == "Praxia" OR process == "Electron"'
    ;;
  --verify|verify)
    stop_running_praxia
    verify_fast
    ;;
  *)
    usage
    exit 2
    ;;
esac
