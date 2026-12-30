#!/usr/bin/env bash
set -e

ROOT="$(cd "$(dirname "$0")" && pwd)"
PORT="${XINGMU_PORT:-8000}"
export XINGMU_PORT="${PORT}"
URL="http://127.0.0.1:${PORT}"
VERSION="3.4.5"
if [ -f "${ROOT}/VERSION" ]; then
  v_read="$(tr -d '[:space:]' < "${ROOT}/VERSION" | sed 's/^[vV]//')"
  [ -n "${v_read}" ] && VERSION="${v_read}"
fi
LOG_DIR="${ROOT}/backend/data/logs"
mkdir -p "${LOG_DIR}"
STARTUP_LOG="${LOG_DIR}/startup.log"
SERVER_LOG="${LOG_DIR}/server.log"

if [ ! -f "${ROOT}/backend/app/main.py" ]; then
  osascript -e 'display alert "星幕工坊" message "未找到 backend/app/main.py，请先完整解压缩后再双击运行。" as warning' >/dev/null 2>&1 || true
  exit 1
fi

is_healthy() {
  curl -fsS -o /dev/null "${URL}/api/health" >/dev/null 2>&1
}

if ! is_healthy; then
  VENV="${ROOT}/backend/.venv"
  PY="${VENV}/bin/python"
  if [ ! -x "${PY}" ] || ! "${PY}" -c "import fastapi, uvicorn, sqlalchemy, pydantic, multipart, httpx, PIL, docx, pypdf, edge_tts, dotenv" >/dev/null 2>&1; then
    SYS_PY=""
    for cand in /opt/homebrew/bin/python3 /usr/local/bin/python3 "$(command -v python3 || true)"; do
      if [ -n "${cand}" ] && [ -x "${cand}" ]; then
        SYS_PY="${cand}"
        break
      fi
    done
    if [ -z "${SYS_PY}" ]; then
      osascript -e 'display alert "星幕工坊" message "未检测到 Python 3.10+，请先安装 Python 3 后再启动。" as warning' >/dev/null 2>&1 || true
      exit 1
    fi
    [ -x "${PY}" ] || "${SYS_PY}" -m venv "${VENV}" >> "${STARTUP_LOG}" 2>&1
    "${PY}" -m pip install -r "${ROOT}/backend/requirements.txt" >> "${STARTUP_LOG}" 2>&1
  fi

  cd "${ROOT}/backend"
  nohup "${PY}" -m uvicorn app.main:app --host 127.0.0.1 --port "${PORT}" >> "${SERVER_LOG}" 2>&1 &
  for _ in $(seq 1 45); do
    if is_healthy; then break; fi
    sleep 1
  done
fi

PROFILE="${ROOT}/backend/data/_client_profile"
mkdir -p "${PROFILE}"
APP_URL="${URL}/?v=${VERSION}"

open_browser_fallback() {
  if [ -d "/Applications/Google Chrome.app" ]; then
    open -na "Google Chrome" --args --user-data-dir="${PROFILE}" --no-first-run --no-default-browser-check --app="${APP_URL}" --new-window >/dev/null 2>&1 &
  elif [ -d "/Applications/Microsoft Edge.app" ]; then
    open -na "Microsoft Edge" --args --user-data-dir="${PROFILE}" --no-first-run --no-default-browser-check --app="${APP_URL}" --new-window >/dev/null 2>&1 &
  else
    open "${APP_URL}" >/dev/null 2>&1 &
  fi
}

if [ -f "${ROOT}/backend/desktop_shell.py" ] && [ -x "${ROOT}/backend/.venv/bin/python" ] && "${ROOT}/backend/.venv/bin/python" -c "import webview" >/dev/null 2>&1; then
  nohup "${ROOT}/backend/.venv/bin/python" "${ROOT}/backend/desktop_shell.py" >> "${STARTUP_LOG}" 2>&1 &
  SHELL_PID=$!
  sleep 1
  if ! kill -0 "${SHELL_PID}" >/dev/null 2>&1; then
    open_browser_fallback
  fi
else
  open_browser_fallback
fi

# 自动关闭触发启动的终端窗口，保持桌面清爽
osascript -e 'tell application "Terminal" to close (every window whose name contains "macOS双击启动")' >/dev/null 2>&1 || true
