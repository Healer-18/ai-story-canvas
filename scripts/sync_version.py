"""版本号单一来源同步脚本：以根目录 VERSION 为唯一来源，一键同步所有引用位置。"""

import json
import re
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
VER = (ROOT / "VERSION").read_text(encoding="utf-8").strip().lstrip("vV")


def sync() -> None:
    # 1. frontend/package.json
    pkg_p = ROOT / "frontend" / "package.json"
    if pkg_p.is_file():
        pkg = json.loads(pkg_p.read_text(encoding="utf-8"))
        pkg["version"] = VER
        pkg_p.write_text(json.dumps(pkg, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")

    # 2. frontend/index.html
    html_p = ROOT / "frontend" / "index.html"
    if html_p.is_file():
        txt = html_p.read_text(encoding="utf-8")
        txt = re.sub(r"favicon\.svg\?v=[0-9.]+", f"favicon.svg?v={VER}", txt)
        html_p.write_text(txt, encoding="utf-8")

    # 3. frontend/src/App.tsx fallback version
    app_p = ROOT / "frontend" / "src" / "App.tsx"
    if app_p.is_file():
        txt = app_p.read_text(encoding="utf-8")
        txt = re.sub(r"current_version \|\| '[0-9.]+'", f"current_version || '{VER}'", txt)
        app_p.write_text(txt, encoding="utf-8")

    # 4. scripts/launch_win.ps1 (严格保留 UTF-8 BOM + CRLF)
    ps1_p = ROOT / "scripts" / "launch_win.ps1"
    if ps1_p.is_file():
        txt = ps1_p.read_text(encoding="utf-8-sig")
        txt = re.sub(r'\$Version = "[0-9.]+"', f'$Version = "{VER}"', txt)
        txt = re.sub(r"\?v=[0-9.]+", f"?v={VER}", txt)
        txt = txt.replace("\r\n", "\n").replace("\n", "\r\n")
        ps1_p.write_bytes(b"\xef\xbb\xbf" + txt.encode("utf-8"))

    # 5. macOS双击启动.command (严格保留 LF)
    mac_p = ROOT / "macOS双击启动.command"
    if mac_p.is_file():
        txt = mac_p.read_text(encoding="utf-8")
        txt = re.sub(r"\?v=[0-9.]+", f"?v={VER}", txt)
        txt = txt.replace("\r\n", "\n")
        mac_p.write_bytes(txt.encode("utf-8"))

    print(f"Synced all version references to v{VER}")


if __name__ == "__main__":
    sync()
