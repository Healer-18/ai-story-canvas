#!/usr/bin/env bash
set -e
ROOT="$(cd "$(dirname "$0")" && pwd)"
chmod +x "${ROOT}/scripts/build_mac_app.sh"
"${ROOT}/scripts/build_mac_app.sh"
osascript -e 'display notification "已在当前目录生成原生「星幕工坊.app」，以后直接双击即可无黑框启动。" with title "星幕工坊"' >/dev/null 2>&1 || true
