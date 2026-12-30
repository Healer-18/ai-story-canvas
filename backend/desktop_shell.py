"""星幕工坊 · 原生无边框沉浸桌面窗口壳（复用系统内置 WebView2 / WKWebView）。"""
import ctypes
import os
import sys
import time
from pathlib import Path
from urllib.request import urlopen

BACKEND_DIR = Path(__file__).resolve().parent
PROJECT_ROOT = BACKEND_DIR.parent
DATA_DIR = BACKEND_DIR / "data"
PROFILE_DIR = DATA_DIR / "_webview_profile"
ICON_PATH = PROJECT_ROOT / "星幕工坊.ico"
VERSION_FILE = PROJECT_ROOT / "VERSION"
PORT = int(os.getenv("XINGMU_PORT", "8000"))
URL = f"http://127.0.0.1:{PORT}"


def _read_version() -> str:
    try:
        if VERSION_FILE.is_file():
            v = VERSION_FILE.read_text(encoding="utf-8", errors="ignore").strip().lstrip("vV")
            if v:
                return v
    except Exception:
        pass
    return "3.4.5"


def _wait_health(timeout_sec: int = 30) -> bool:
    for _ in range(timeout_sec * 2):
        try:
            with urlopen(f"{URL}/api/health", timeout=2) as r:
                if r.status == 200:
                    return True
        except Exception:
            pass
        time.sleep(0.5)
    return False


def _apply_win_icon(title: str) -> None:
    if os.name != "nt" or not ICON_PATH.is_file():
        return
    try:
        user32 = ctypes.windll.user32
        hwnd = user32.FindWindowW(None, title)
        if not hwnd:
            return
        IMAGE_ICON = 1
        LR_LOADFROMFILE = 0x0010
        WM_SETICON = 0x0080
        hicon_big = user32.LoadImageW(None, str(ICON_PATH), IMAGE_ICON, 48, 48, LR_LOADFROMFILE)
        hicon_small = user32.LoadImageW(None, str(ICON_PATH), IMAGE_ICON, 16, 16, LR_LOADFROMFILE)
        if hicon_big:
            user32.SendMessageW(hwnd, WM_SETICON, 1, hicon_big)
        if hicon_small:
            user32.SendMessageW(hwnd, WM_SETICON, 0, hicon_small)
    except Exception:
        pass


class WindowApi:
    """暴露给前端极简顶栏的原生无边框窗口控制接口。"""

    def __init__(self) -> None:
        self._window = None
        self._is_max = True

    def bind(self, win) -> None:
        self._window = win

    def minimize(self) -> None:
        if self._window:
            self._window.minimize()

    def toggle_maximize(self) -> bool:
        if not self._window:
            return self._is_max
        try:
            if self._is_max:
                self._window.restore()
                self._is_max = False
            else:
                self._window.maximize()
                self._is_max = True
        except Exception:
            pass
        return self._is_max

    def close(self) -> None:
        if self._window:
            self._window.destroy()


def main() -> None:
    import webview

    if not _wait_health(30):
        sys.exit(1)

    PROFILE_DIR.mkdir(parents=True, exist_ok=True)
    ver = _read_version()
    title = "星幕工坊"
    api = WindowApi()

    win_bg = os.getenv("XINGMU_WIN_BG", "").strip()
    if not win_bg:
        # 若用户上次选择的是浅色主题（paper / glacier），窗口底色尽量匹配，减少启动闪黑
        win_bg = "#0B0C0E"
    win = webview.create_window(
        title=title,
        url=f"{URL}/?v={ver}",
        frameless=True,
        resizable=True,
        maximized=True,
        min_size=(1024, 680),
        background_color=win_bg,
        easy_drag=False,
        js_api=api,
    )
    api.bind(win)

    def _on_shown():
        _apply_win_icon(title)

    win.events.shown += _on_shown

    gui_backend = "edgechromium" if os.name == "nt" else None
    webview.start(
        gui=gui_backend,
        private_mode=False,
        storage_path=str(PROFILE_DIR),
    )


if __name__ == "__main__":
    main()
