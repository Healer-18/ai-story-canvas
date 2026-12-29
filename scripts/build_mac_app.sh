#!/usr/bin/env bash
set -e

ROOT="$(cd "$(dirname "$0")/.." && pwd)"
APP_DIR="${ROOT}/星幕工坊.app"
rm -rf "${APP_DIR}"
mkdir -p "${APP_DIR}/Contents/MacOS" "${APP_DIR}/Contents/Resources"

cat > "${APP_DIR}/Contents/Info.plist" << 'EOF'
<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
  <key>CFBundleName</key>
  <string>星幕工坊</string>
  <key>CFBundleDisplayName</key>
  <string>星幕工坊</string>
  <key>CFBundleIdentifier</key>
  <string>com.xingmu.studio</string>
  <key>CFBundleVersion</key>
  <string>3.0.0</string>
  <key>CFBundleExecutable</key>
  <string>launcher</string>
  <key>CFBundlePackageType</key>
  <string>APPL</string>
  <key>LSUIElement</key>
  <true/>
</dict>
</plist>
EOF

cat > "${APP_DIR}/Contents/MacOS/launcher" << EOF
#!/usr/bin/env bash
exec "${ROOT}/macOS双击启动.command" >/dev/null 2>&1 &
EOF
chmod +x "${APP_DIR}/Contents/MacOS/launcher"
chmod +x "${ROOT}/macOS双击启动.command"
chmod +x "${ROOT}/xingmu" 2>/dev/null || true

echo "已生成原生无终端窗口应用：${APP_DIR}"
