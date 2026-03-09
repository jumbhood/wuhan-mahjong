#!/usr/bin/env bash
set -euo pipefail

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
cd "$ROOT_DIR"

BACKEND_HOST="${BACKEND_HOST:-0.0.0.0}"
BACKEND_PORT="${BACKEND_PORT:-8000}"
FRONTEND_PORT="${FRONTEND_PORT:-3000}"
BACKEND_PID=""
FRONTEND_PID=""

if [[ -x "$ROOT_DIR/.venv/bin/python" ]]; then
  PYTHON_BIN="$ROOT_DIR/.venv/bin/python"
else
  PYTHON_BIN="python"
fi

port_in_use() {
  local port="$1"
  lsof -nP -iTCP:"$port" -sTCP:LISTEN >/dev/null 2>&1
}

stop_tree() {
  local pid="$1"
  if [[ -z "$pid" ]]; then
    return
  fi
  if ! kill -0 "$pid" >/dev/null 2>&1; then
    return
  fi
  pkill -TERM -P "$pid" >/dev/null 2>&1 || true
  kill -TERM "$pid" >/dev/null 2>&1 || true
}

force_stop_tree() {
  local pid="$1"
  if [[ -z "$pid" ]]; then
    return
  fi
  if ! kill -0 "$pid" >/dev/null 2>&1; then
    return
  fi
  pkill -KILL -P "$pid" >/dev/null 2>&1 || true
  kill -KILL "$pid" >/dev/null 2>&1 || true
}

cleanup() {
  local code=$?
  trap - EXIT INT TERM
  stop_tree "$BACKEND_PID"
  stop_tree "$FRONTEND_PID"
  sleep 0.5
  force_stop_tree "$BACKEND_PID"
  force_stop_tree "$FRONTEND_PID"
  wait || true
  exit "$code"
}
trap cleanup EXIT INT TERM

if port_in_use "$BACKEND_PORT"; then
  echo "[dev] Port ${BACKEND_PORT} is already in use."
  echo "[dev] Stop the existing process or run with BACKEND_PORT=<port> make dev"
  exit 1
fi
if port_in_use "$FRONTEND_PORT"; then
  echo "[dev] Port ${FRONTEND_PORT} is already in use."
  echo "[dev] Stop the existing process or run with FRONTEND_PORT=<port> make dev"
  exit 1
fi

echo "[dev] Starting backend at http://localhost:${BACKEND_PORT}"
"$PYTHON_BIN" -m uvicorn backend.main:app --reload --host "$BACKEND_HOST" --port "$BACKEND_PORT" &
BACKEND_PID=$!

if [[ ! -d "$ROOT_DIR/frontend/node_modules" ]]; then
  echo "[dev] frontend/node_modules not found. Run: cd frontend && npm install"
  exit 1
fi

echo "[dev] Starting frontend at http://localhost:${FRONTEND_PORT}"
(
  cd "$ROOT_DIR/frontend"
  npm run dev -- --port "$FRONTEND_PORT"
) &
FRONTEND_PID=$!

while true; do
  if ! kill -0 "$BACKEND_PID" >/dev/null 2>&1; then
    echo "[dev] Backend exited. Stopping frontend..."
    break
  fi
  if ! kill -0 "$FRONTEND_PID" >/dev/null 2>&1; then
    echo "[dev] Frontend exited. Stopping backend..."
    break
  fi
  sleep 1
done
