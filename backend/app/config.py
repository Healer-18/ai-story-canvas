import os
import shutil
from pathlib import Path
from typing import Iterable, Set
from dotenv import load_dotenv

BASE_DIR = Path(__file__).resolve().parent.parent
PROJECT_ROOT = BASE_DIR.parent if (BASE_DIR.parent / "frontend").is_dir() else BASE_DIR
load_dotenv(BASE_DIR / ".env")


def _read_app_version() -> str:
    vf = PROJECT_ROOT / "VERSION"
    if vf.is_file():
        txt = vf.read_text(encoding="utf-8", errors="ignore").strip()
        if txt:
            return txt.lstrip("vV")
    return "2.1.0"


APP_VERSION = _read_app_version()
UPDATE_REPO = os.getenv("UPDATE_REPO", "Healer-18/ai-story-canvas").strip() or "Healer-18/ai-story-canvas"

DATABASE_URL = os.getenv(
    "DATABASE_URL",
    f"sqlite:///{(BASE_DIR / 'data' / 'studio.db').as_posix()}",
)
STORAGE_DIR = Path(os.getenv("STORAGE_DIR", str(BASE_DIR / "data" / "storage"))).resolve()
STARTER_ASSETS_DIR = (BASE_DIR / "app" / "starter_assets").resolve()
STORAGE_DIR.mkdir(parents=True, exist_ok=True)
STARTER_ASSETS_DIR.mkdir(parents=True, exist_ok=True)
(BASE_DIR / "data").mkdir(parents=True, exist_ok=True)

for sub in ("uploads", "images", "videos", "audio", "exports", "bgm"):
    (STORAGE_DIR / sub).mkdir(parents=True, exist_ok=True)

CORS_ORIGINS = [
    origin.strip()
    for origin in os.getenv(
        "CORS_ORIGINS",
        "http://127.0.0.1:8000,http://localhost:8000,http://localhost:5173,http://127.0.0.1:5173,http://localhost:3000",
    ).split(",")
    if origin.strip()
]

# 上传安全限制
MAX_UPLOAD_MB = max(10, int(os.getenv("MAX_UPLOAD_MB", "200")))
ALLOWED_IMAGE_EXTS: Set[str] = {".png", ".jpg", ".jpeg", ".webp", ".gif", ".bmp"}
ALLOWED_AUDIO_EXTS: Set[str] = {".mp3", ".wav", ".m4a", ".aac", ".ogg", ".flac"}
ALLOWED_VIDEO_EXTS: Set[str] = {".mp4", ".mov", ".mkv", ".avi", ".webm"}
ALLOWED_SCRIPT_EXTS: Set[str] = {".txt", ".md", ".docx", ".srt"}


def safe_media_path(rel_url: str) -> Path:
    """将 /media/... 或 /starter-assets/... 相对路径安全映射到本地存储目录，彻底防止路径穿越。"""
    raw = (rel_url or "").strip()
    if not raw:
        raise ValueError("文件路径为空")
    cleaned = raw.replace("\\", "/")
    if cleaned.startswith("/starter-assets/"):
        sub = cleaned[len("/starter-assets/") :].lstrip("/")
        candidate = (STARTER_ASSETS_DIR / sub).resolve()
        if not candidate.is_relative_to(STARTER_ASSETS_DIR):
            raise ValueError("非法文件路径：不允许访问预置素材目录之外的文件")
        return candidate
    if cleaned.startswith("/media/"):
        cleaned = cleaned[len("/media/") :]
    elif cleaned.startswith("media/"):
        cleaned = cleaned[len("media/") :]
    cleaned = cleaned.lstrip("/")
    candidate = (STORAGE_DIR / cleaned).resolve()
    if not candidate.is_relative_to(STORAGE_DIR):
        raise ValueError("非法文件路径：不允许访问存储目录之外的文件")
    return candidate


def cleanup_media_files(rel_urls: Iterable[str]) -> None:
    """安全删除存储目录内的指定媒体文件，忽略预置素材与不存在的文件。"""
    for url in set(u for u in rel_urls if u and str(u).startswith("/media/")):
        try:
            path = safe_media_path(str(url))
            if path.is_file():
                path.unlink(missing_ok=True)
        except Exception:
            pass


def detect_ffmpeg() -> str:
    env_bin = os.getenv("FFMPEG_PATH", "").strip()
    if env_bin and Path(env_bin).exists():
        return env_bin
    found = shutil.which("ffmpeg")
    if found:
        return found
    # 兼容 Windows 常见安装路径与本地 MuseTalk 内置路径
    candidates = [
        r"D:\MuseTalk\tools\ffmpeg\bin\ffmpeg.exe",
        r"C:\ffmpeg\bin\ffmpeg.exe",
        r"C:\Program Files\ffmpeg\bin\ffmpeg.exe",
    ]
    for c in candidates:
        if Path(c).exists():
            return c
    return "ffmpeg"


def detect_ffprobe() -> str:
    ff = detect_ffmpeg()
    if ff != "ffmpeg":
        probe = Path(ff).with_name("ffprobe.exe" if os.name == "nt" else "ffprobe")
        if probe.exists():
            return str(probe)
    return shutil.which("ffprobe") or "ffprobe"


def detect_cjk_font() -> str:
    env_font = os.getenv("CJK_FONT_PATH", "").strip()
    if env_font and Path(env_font).exists():
        return env_font
    candidates = [
        r"C:\Windows\Fonts\msyh.ttc",
        r"C:\Windows\Fonts\msyhbd.ttc",
        r"C:\Windows\Fonts\simhei.ttf",
        r"C:\Windows\Fonts\simsun.ttc",
        "/usr/share/fonts/opentype/noto/NotoSansCJK-Regular.ttc",
        "/usr/share/fonts/truetype/noto/NotoSansCJK-Regular.ttc",
        "/usr/share/fonts/truetype/wqy/wqy-zenhei.ttc",
        "/System/Library/Fonts/PingFang.ttc",
    ]
    for c in candidates:
        if Path(c).exists():
            return c
    return ""


FFMPEG_PATH = detect_ffmpeg()
FFPROBE_PATH = detect_ffprobe()
CJK_FONT_PATH = detect_cjk_font()
MUSETALK_ROOT = os.getenv("MUSETALK_ROOT", r"D:\MuseTalk")
