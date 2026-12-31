import asyncio
from datetime import datetime, timezone
import hashlib
import json
import os
from pathlib import Path
import re
import shutil
import subprocess
import sys
import threading
import time
from typing import Any, Dict, List, Optional, Tuple
from urllib.parse import urlparse
import zipfile

from fastapi import APIRouter, HTTPException, Request
import httpx
from pydantic import BaseModel

from ..config import APP_VERSION, BASE_DIR, PROJECT_ROOT, UPDATE_REPO
from ..schemas import UpdaterPrefsRequest

router = APIRouter(prefix="/api/updater", tags=["updater"])

PREFS_FILE = BASE_DIR / "data" / "updater_prefs.json"


def _load_prefs() -> Dict[str, Any]:
    try:
        if PREFS_FILE.is_file():
            data = json.loads(PREFS_FILE.read_text(encoding="utf-8", errors="ignore"))
            if isinstance(data, dict):
                return {"auto_update": bool(data.get("auto_update", False))}
    except Exception:
        pass
    return {"auto_update": False}


def _save_prefs(prefs: Dict[str, Any]) -> Dict[str, Any]:
    clean = {"auto_update": bool(prefs.get("auto_update", False))}
    PREFS_FILE.parent.mkdir(parents=True, exist_ok=True)
    PREFS_FILE.write_text(json.dumps(clean, ensure_ascii=False, indent=2), encoding="utf-8")
    return clean

# 仅允许从官方可信 GitHub 域名拉取更新包
ALLOWED_UPDATE_HOSTS = {
    "github.com",
    "api.github.com",
    "objects.githubusercontent.com",
    "release-assets.githubusercontent.com",
    "codeload.github.com",
}

# 绝对保护的用户个人资料路径（纯覆盖更新过程中绝不覆盖、绝不修改、绝不删除）
PROTECTED_PREFIXES = (
    "backend/data/",
    "backend/.venv/",
    "backend/venv/",
    ".venv/",
    "venv/",
    "frontend/node_modules/",
    "node_modules/",
    ".git/",
)
PROTECTED_EXACT = {
    "backend/.env",
    ".env",
    "backend/data",
}

_CHECK_CACHE: Dict[str, Any] = {"ts": 0.0, "data": None}
_CACHE_TTL_SEC = 1800  # 30 分钟内存缓存，避免频繁请求外部接口


class UpdateApplyRequest(BaseModel):
    download_url: Optional[str] = None
    expected_sha256: Optional[str] = None
    auto_restart: bool = True


def _ver_tuple(ver: str) -> Tuple[int, ...]:
    nums = [int(x) for x in re.findall(r"\d+", (ver or "").strip())]
    return tuple(nums) if nums else (0,)


def _is_newer(latest: str, current: str) -> bool:
    lt, ct = _ver_tuple(latest), _ver_tuple(current)
    max_len = max(len(lt), len(ct))
    lt = lt + (0,) * (max_len - len(lt))
    ct = ct + (0,) * (max_len - len(ct))
    return lt > ct


def _is_protected_relpath(rel_posix: str) -> bool:
    norm = rel_posix.replace("\\", "/").lstrip("/")
    if not norm or norm in PROTECTED_EXACT:
        return True
    if "/__pycache__/" in f"/{norm}/" or norm.endswith((".pyc", ".pyo", ".tsbuildinfo")):
        return True
    for pref in PROTECTED_PREFIXES:
        if norm.startswith(pref):
            return True
    return False


def _detect_archive_prefix(names: List[str]) -> str:
    """自动识别压缩包内的顶层目录前缀（例如 '星幕工坊-v2.1.0/' 或 'owner-repo-sha/'）。"""
    for n in names:
        p = n.replace("\\", "/").lstrip("/")
        if p.endswith("backend/app/main.py"):
            return p[: -len("backend/app/main.py")]
    return ""


def _backup_user_database() -> str:
    """覆盖更新前自动备份用户数据库、.env 与更新偏好配置，默认保留最近 5 份。"""
    db_path = BASE_DIR / "data" / "studio.db"
    backup_dir = BASE_DIR / "data" / "backups"
    backup_dir.mkdir(parents=True, exist_ok=True)
    ts = datetime.now().strftime("%Y%m%d_%H%M%S")
    dst_db = ""
    if db_path.is_file():
        dst = backup_dir / f"studio_before_update_v{APP_VERSION}_{ts}.db"
        shutil.copy2(db_path, dst)
        dst_db = str(dst)

    env_path = BASE_DIR / ".env"
    if env_path.is_file():
        shutil.copy2(env_path, backup_dir / f"env_before_update_v{APP_VERSION}_{ts}.bak")
    if PREFS_FILE.is_file():
        shutil.copy2(PREFS_FILE, backup_dir / f"updater_prefs_before_update_v{APP_VERSION}_{ts}.json")

    backups = sorted(
        backup_dir.glob("studio_before_update_*.db"),
        key=lambda p: p.stat().st_mtime,
        reverse=True,
    )
    for old in backups[5:]:
        try:
            old.unlink(missing_ok=True)
        except Exception:
            pass
    return dst_db


def _extract_sha256_from_notes(notes: str, asset_name: str = "") -> str:
    """从 Release 说明文字中解析 SHA-256 哈希值（若有）。"""
    text = notes or ""
    if asset_name:
        m = re.search(rf"{re.escape(asset_name)}.*?([0-9a-fA-F]{{64}})", text, re.S)
        if m:
            return m.group(1).lower()
    m2 = re.search(r"SHA-?256[^\w]{0,12}([0-9a-fA-F]{64})", text, re.I)
    return m2.group(1).lower() if m2 else ""


def _file_sha256(path: Path) -> str:
    if not path.is_file():
        return ""
    return hashlib.sha256(path.read_bytes()).hexdigest()


def _schedule_self_restart(port: int = 8000) -> None:
    """延迟 1.5 秒平滑退出当前进程并彻底无黑框拉起新版本服务进程，确保前端先收到成功响应。"""

    def _worker():
        time.sleep(1.5)
        py_exe = sys.executable
        backend_dir = str(BASE_DIR)
        log_dir = BASE_DIR / "data" / "logs"
        log_dir.mkdir(parents=True, exist_ok=True)
        log_out = str(log_dir / "server.out.log")
        log_err = str(log_dir / "server.err.log")
        log_file = str(log_dir / "server.log")
        try:
            if os.name == "nt":
                pyw = Path(py_exe).with_name("pythonw.exe")
                runner = str(pyw) if pyw.is_file() else py_exe
                ps_cmd = (
                    f"Start-Sleep -Milliseconds 1400; "
                    f"Set-Location -LiteralPath '{backend_dir}'; "
                    f"Start-Process -FilePath '{runner}' "
                    f"-ArgumentList '-m','uvicorn','app.main:app','--host','127.0.0.1','--port','{port}' "
                    f"-WorkingDirectory '{backend_dir}' -WindowStyle Hidden "
                    f"-RedirectStandardOutput '{log_out}' -RedirectStandardError '{log_err}'"
                )
                flags = (
                    getattr(subprocess, "DETACHED_PROCESS", 0)
                    | getattr(subprocess, "CREATE_NEW_PROCESS_GROUP", 0)
                    | getattr(subprocess, "CREATE_NO_WINDOW", 0)
                )
                subprocess.Popen(
                    ["powershell", "-NoProfile", "-ExecutionPolicy", "Bypass", "-Command", ps_cmd],
                    creationflags=flags,
                    close_fds=True,
                )
            else:
                sh_cmd = (
                    f"sleep 1.5 && cd '{backend_dir}' && "
                    f"nohup '{py_exe}' -m uvicorn app.main:app --host 127.0.0.1 --port {port} >> '{log_file}' 2>&1 &"
                )
                subprocess.Popen(["/bin/sh", "-c", sh_cmd], start_new_session=True, close_fds=True)
        finally:
            os._exit(0)

    t = threading.Thread(target=_worker, daemon=True)
    t.start()


async def _fetch_latest_release() -> Dict[str, Any]:
    api_url = f"https://api.github.com/repos/{UPDATE_REPO}/releases/latest"
    headers = {
        "Accept": "application/vnd.github+json",
        "User-Agent": f"XingMu-Studio/{APP_VERSION}",
    }
    async with httpx.AsyncClient(timeout=15.0, follow_redirects=True) as client:
        resp = await client.get(api_url, headers=headers)
        if resp.status_code == 404:
            return {
                "current_version": APP_VERSION,
                "latest_version": APP_VERSION,
                "has_update": False,
                "release_name": "",
                "release_notes": "",
                "release_url": f"https://github.com/{UPDATE_REPO}/releases",
                "download_url": "",
                "asset_name": "",
                "asset_size_kb": 0,
                "published_at": "",
                "checked_at": datetime.now(timezone.utc).isoformat(),
                "error": "",
            }
        resp.raise_for_status()
        rel = resp.json()

    tag = str(rel.get("tag_name") or "").strip()
    latest_ver = tag.lstrip("vV") or APP_VERSION
    assets = rel.get("assets") or []

    # 优先挑选内置编译前端的双平台开箱成品包
    picked = None
    for kw in ("win-mac-ready", "win-ready", "ready"):
        for a in assets:
            name = str(a.get("name") or "").lower()
            if name.endswith(".zip") and kw in name:
                picked = a
                break
        if picked:
            break
    if not picked:
        for a in assets:
            if str(a.get("name") or "").lower().endswith(".zip"):
                picked = a
                break

    download_url = (picked.get("browser_download_url") if picked else "") or str(rel.get("zipball_url") or "")
    prefs = _load_prefs()
    return {
        "current_version": APP_VERSION,
        "latest_version": latest_ver,
        "has_update": _is_newer(latest_ver, APP_VERSION),
        "auto_update": prefs["auto_update"],
        "release_name": str(rel.get("name") or tag or f"v{latest_ver}"),
        "release_notes": str(rel.get("body") or ""),
        "release_url": str(rel.get("html_url") or f"https://github.com/{UPDATE_REPO}/releases"),
        "download_url": download_url,
        "asset_name": str(picked.get("name") if picked else f"v{latest_ver}.zip"),
        "asset_size_kb": int((picked.get("size") or 0) // 1024) if picked else 0,
        "published_at": str(rel.get("published_at") or ""),
        "checked_at": datetime.now(timezone.utc).isoformat(),
        "error": "",
    }


@router.get("/status")
def updater_status():
    backup_dir = BASE_DIR / "data" / "backups"
    backups = []
    if backup_dir.is_dir():
        for p in sorted(
            backup_dir.glob("studio_before_update_*.db"),
            key=lambda x: x.stat().st_mtime,
            reverse=True,
        )[:5]:
            backups.append({"name": p.name, "size_kb": p.stat().st_size // 1024})
    prefs = _load_prefs()
    return {
        "current_version": APP_VERSION,
        "update_repo": UPDATE_REPO,
        "auto_update": prefs["auto_update"],
        "protected_data": [
            "backend/data/studio.db（项目、API 密钥、公共素材库）",
            "backend/data/storage（全部图片、视频、配音与成片）",
            "backend/.env（个人环境配置）",
        ],
        "backups": backups,
    }


@router.post("/prefs")
def update_updater_prefs(payload: UpdaterPrefsRequest):
    """开启或关闭「启动时自动拉取并静默覆盖更新」偏好。"""
    saved = _save_prefs({"auto_update": payload.auto_update})
    return {"ok": True, **saved}


@router.get("/check")
async def check_update(force: bool = False):
    """自动检测 GitHub 是否有新版本，默认缓存 30 分钟；离线时优雅降级不报错。"""
    now = time.time()
    if not force and _CHECK_CACHE["data"] and (now - _CHECK_CACHE["ts"] < _CACHE_TTL_SEC):
        return _CHECK_CACHE["data"]

    try:
        info = await _fetch_latest_release()
        _CHECK_CACHE["ts"] = now
        _CHECK_CACHE["data"] = info
        return info
    except Exception as exc:
        return {
            "current_version": APP_VERSION,
            "latest_version": APP_VERSION,
            "has_update": False,
            "auto_update": _load_prefs()["auto_update"],
            "release_name": "",
            "release_notes": "",
            "release_url": f"https://github.com/{UPDATE_REPO}/releases",
            "download_url": "",
            "asset_name": "",
            "asset_size_kb": 0,
            "published_at": "",
            "checked_at": datetime.now(timezone.utc).isoformat(),
            "error": f"暂时无法连接更新服务器（可稍后重试或检查网络）：{str(exc)[:140]}",
        }


def _extract_overlay_zip(zip_path: Path) -> Tuple[int, int, List[str], str]:
    """仅覆盖程序文件、绝对跳过全部用户资料目录，返回 (覆盖文件数, 跳过受保护文件数, 警告列表, 新版本号)。"""
    updated = 0
    skipped = 0
    warnings: List[str] = []
    new_version = APP_VERSION

    with zipfile.ZipFile(zip_path, "r") as zf:
        names = zf.namelist()
        prefix = _detect_archive_prefix(names)
        if not any(n.replace("\\", "/").lstrip("/") == f"{prefix}backend/app/main.py" for n in names):
            raise ValueError("更新包结构校验失败：未找到主程序 backend/app/main.py，已取消覆盖")

        root_resolved = PROJECT_ROOT.resolve()
        for info in zf.infolist():
            if info.is_dir():
                continue
            raw_name = info.filename.replace("\\", "/").lstrip("/")
            if prefix and not raw_name.startswith(prefix):
                continue
            rel = raw_name[len(prefix) :].lstrip("/")
            if not rel:
                continue
            if _is_protected_relpath(rel):
                skipped += 1
                continue

            target = (PROJECT_ROOT / rel).resolve()
            if not target.is_relative_to(root_resolved):
                skipped += 1
                continue

            data = zf.read(info)
            if rel == "VERSION":
                vtxt = data.decode("utf-8", errors="ignore").strip().lstrip("vV")
                if vtxt:
                    new_version = vtxt

            tmp_target = target.with_name(f"{target.name}.upd_tmp")
            try:
                target.parent.mkdir(parents=True, exist_ok=True)
                tmp_target.write_bytes(data)
                os.replace(tmp_target, target)
                if os.name != "nt" and (rel.endswith((".command", ".sh")) or rel == "xingmu"):
                    try:
                        os.chmod(target, 0o755)
                    except Exception:
                        pass
                updated += 1
            except PermissionError:
                warnings.append(f"跳过占用中文件：{rel}")
                try:
                    tmp_target.unlink(missing_ok=True)
                except Exception:
                    pass

    return updated, skipped, warnings, new_version


@router.post("/apply")
async def apply_update(request: Request, payload: UpdateApplyRequest = UpdateApplyRequest()):
    """一键下载最新程序包并执行纯覆盖更新：自动备份数据库、100% 保留用户资料、增量补齐依赖并平滑重启。"""
    download_url = (payload.download_url or "").strip()
    expected_sha256 = (payload.expected_sha256 or "").strip().lower()
    if not download_url:
        info = await _fetch_latest_release()
        download_url = info.get("download_url") or ""
        if not expected_sha256:
            expected_sha256 = _extract_sha256_from_notes(
                info.get("release_notes") or "",
                info.get("asset_name") or "",
            )
        if not download_url:
            raise HTTPException(status_code=400, detail="未找到可下载的更新压缩包地址")

    parsed = urlparse(download_url)
    if parsed.scheme != "https" or (parsed.hostname or "").lower() not in ALLOWED_UPDATE_HOSTS:
        raise HTTPException(status_code=400, detail="出于安全限制，仅允许从官方 GitHub 发行版地址拉取更新包")

    staging_dir = BASE_DIR / "data" / "_update_staging"
    staging_dir.mkdir(parents=True, exist_ok=True)
    zip_path = staging_dir / "latest_update.zip"

    try:
        headers = {"User-Agent": f"XingMu-Studio/{APP_VERSION}"}
        async with httpx.AsyncClient(timeout=180.0, follow_redirects=True) as client:
            async with client.stream("GET", download_url, headers=headers) as resp:
                resp.raise_for_status()
                with zip_path.open("wb") as fp:
                    async for chunk in resp.aiter_bytes(1024 * 256):
                        fp.write(chunk)
    except Exception as exc:
        zip_path.unlink(missing_ok=True)
        raise HTTPException(status_code=502, detail=f"下载更新包失败：{exc}")

    # 校验下载包 SHA-256 完整性（如提供了校验值或 Release 说明包含 SHA-256）
    actual_sha256 = await asyncio.to_thread(_file_sha256, zip_path)
    if expected_sha256 and actual_sha256 != expected_sha256:
        zip_path.unlink(missing_ok=True)
        raise HTTPException(
            status_code=400,
            detail=f"更新包 SHA-256 校验失败，已取消安装（期望 {expected_sha256[:12]}...，实际 {actual_sha256[:12]}...）",
        )

    # 覆盖前记录 requirements.txt 指纹并自动备份用户数据库与配置
    req_file = BASE_DIR / "requirements.txt"
    old_req_hash = _file_sha256(req_file)
    backup_path = await asyncio.to_thread(_backup_user_database)

    try:
        updated_count, skipped_count, warnings, new_ver = await asyncio.to_thread(_extract_overlay_zip, zip_path)
    except Exception as exc:
        raise HTTPException(status_code=500, detail=f"覆盖更新失败（你的个人资料完全未受影响）：{exc}")
    finally:
        try:
            zip_path.unlink(missing_ok=True)
        except Exception:
            pass

    # 若新版新增了 Python 依赖包，自动在当前环境增量安装
    deps_updated = False
    new_req_hash = _file_sha256(req_file)
    if new_req_hash and new_req_hash != old_req_hash:
        proc = await asyncio.to_thread(
            subprocess.run,
            [sys.executable, "-m", "pip", "install", "-r", str(req_file)],
            capture_output=True,
            text=True,
            encoding="utf-8",
            errors="replace",
            timeout=300,
        )
        deps_updated = proc.returncode == 0
        if proc.returncode != 0:
            warnings.append("部分新增 Python 依赖自动安装失败，下次双击启动时会自动重试")

    _CHECK_CACHE["ts"] = 0.0
    _CHECK_CACHE["data"] = None

    if payload.auto_restart:
        try:
            current_port = int(request.url.port or os.getenv("XINGMU_PORT", "8000"))
        except Exception:
            current_port = 8000
        _schedule_self_restart(port=current_port)

    return {
        "ok": True,
        "previous_version": APP_VERSION,
        "new_version": new_ver,
        "updated_files": updated_count,
        "protected_skipped": skipped_count,
        "sha256": actual_sha256,
        "sha256_verified": bool(expected_sha256),
        "backup_path": backup_path,
        "deps_updated": deps_updated,
        "warnings": warnings[:5],
        "restarting": bool(payload.auto_restart),
        "message": f"已完成纯覆盖更新（更新 {updated_count} 个程序文件，全部个人资料与密钥原样保留），正在平滑重启服务...",
    }
