import json
import os
import shutil
import subprocess
import time
import uuid
from pathlib import Path
from typing import Dict, Tuple

from .config import FFMPEG_PATH, MUSETALK_ROOT, STORAGE_DIR, safe_media_path
from .providers import get_media_duration


def get_musetalk_paths(root_override: str = "") -> Dict[str, Path]:
    root = Path((root_override or "").strip() or MUSETALK_ROOT)
    repo = root / "MuseTalk"
    py = repo / "venv" / "Scripts" / "python.exe"
    if not py.exists():
        # 兼容 Linux/macOS 服务器部署
        py_unix = repo / "venv" / "bin" / "python"
        if py_unix.exists():
            py = py_unix
    unet = repo / "models" / "musetalkV15" / "unet.pth"
    unet_cfg = repo / "models" / "musetalkV15" / "musetalk.json"
    ff_dir = root / "tools" / "ffmpeg" / "bin"
    if not ff_dir.exists() and FFMPEG_PATH != "ffmpeg":
        ff_dir = Path(FFMPEG_PATH).parent
    return {
        "root": root,
        "repo": repo,
        "python": py,
        "unet": unet,
        "unet_cfg": unet_cfg,
        "ffmpeg_dir": ff_dir,
        "hf_cache": root / "tools" / "hf-cache",
        "torch_cache": root / "tools" / "torch-cache",
    }


_MUSETALK_STATUS_CACHE: Dict[str, Tuple[float, Dict[str, object]]] = {}
_MUSETALK_CACHE_TTL = 30.0


def check_musetalk_status(root_override: str = "", force: bool = False) -> Dict[str, object]:
    cache_key = (root_override or "").strip() or MUSETALK_ROOT
    now = time.monotonic()
    if not force:
        hit = _MUSETALK_STATUS_CACHE.get(cache_key)
        if hit and (now - hit[0]) < _MUSETALK_CACHE_TTL:
            return hit[1]
    paths = get_musetalk_paths(root_override)
    py_ok = paths["python"].exists()
    unet_ok = paths["unet"].exists()
    cfg_ok = paths["unet_cfg"].exists()
    ff_ok = paths["ffmpeg_dir"].exists() or shutil.which("ffmpeg") is not None
    ready = py_ok and unet_ok and cfg_ok and ff_ok
    msg = (
        f"本地 MuseTalk v1.5 已就绪（路径：{paths['root']}）"
        if ready
        else f"环境未完全就绪（目录：{paths['root']}）：Python={py_ok}，权重={unet_ok}，配置={cfg_ok}，FFmpeg={ff_ok}"
    )
    res: Dict[str, object] = {
        "ready": ready,
        "root": str(paths["root"]),
        "python_exists": py_ok,
        "weights_exists": unet_ok and cfg_ok,
        "ffmpeg_exists": ff_ok,
        "message": msg,
    }
    _MUSETALK_STATUS_CACHE[cache_key] = (now, res)
    return res


def _ensure_video_input(src_path: Path, out_video_path: Path, fps: int = 25, duration_sec: float = 5.0) -> Path:
    """如果输入是静态图片，先按音频时长转成一段标准 MP4 供 MuseTalk 读取。"""
    if src_path.suffix.lower() in (".mp4", ".mov", ".mkv", ".avi", ".webm"):
        return src_path
    dur = max(2.0, min(120.0, float(duration_sec or 5.0)))
    cmd = [
        FFMPEG_PATH,
        "-y",
        "-loop",
        "1",
        "-i",
        str(src_path),
        "-t",
        f"{dur:.2f}",
        "-vf",
        f"scale=trunc(iw/2)*2:trunc(ih/2)*2,fps={fps},format=yuv420p",
        "-c:v",
        "libx264",
        "-preset",
        "veryfast",
        "-crf",
        "20",
        str(out_video_path),
    ]
    proc = subprocess.run(cmd, capture_output=True, text=True, encoding="utf-8", errors="replace", timeout=120)
    if proc.returncode != 0:
        raise RuntimeError(f"图片转驱动视频失败：{proc.stderr[-300:]}")
    return out_video_path


def run_musetalk_lipsync(
    video_or_image_rel_url: str,
    audio_rel_url: str,
    fps: int = 25,
    batch_size: int = 8,
    use_float16: bool = True,
    root_override: str = "",
) -> Tuple[str, str]:
    """调用本地 MuseTalk v1.5 执行音频驱动对口型，返回 (/media/videos/xxx.mp4, 日志摘要)。"""
    status = check_musetalk_status(root_override)
    if not status["ready"]:
        raise RuntimeError(str(status["message"]))

    paths = get_musetalk_paths(root_override)
    src_visual = safe_media_path(video_or_image_rel_url)
    src_audio = safe_media_path(audio_rel_url)
    if not src_visual.exists():
        raise FileNotFoundError(f"找不到底图或底视频：{src_visual.name}")
    if not src_audio.exists():
        raise FileNotFoundError(f"找不到驱动音频：{src_audio.name}")

    # 读取驱动音频真实时长，避免静态底图被写死截断或过度编码
    audio_dur = get_media_duration(src_audio)
    driver_dur = max(2.5, min(120.0, (audio_dur + 0.5) if audio_dur > 0.3 else 8.0))

    job_id = uuid.uuid4().hex[:10]
    work_dir = STORAGE_DIR / "videos" / f"mt_tmp_{job_id}"
    work_dir.mkdir(parents=True, exist_ok=True)
    result_dir = work_dir / "out"
    result_dir.mkdir(parents=True, exist_ok=True)
    cfg_dir = paths["repo"] / "configs" / "inference"
    cfg_dir.mkdir(parents=True, exist_ok=True)
    cfg_path = cfg_dir / f"canvas-{job_id}.yaml"
    out_name = f"musetalk_{job_id}.mp4"

    try:
        video_input = _ensure_video_input(src_visual, work_dir / "driver.mp4", fps=fps, duration_sec=driver_dur)
        # 使用 json.dumps 安全转义路径，避免特殊字符破坏 YAML 语法
        cfg_text = (
            "task_0:\n"
            f"  video_path: {json.dumps(video_input.resolve().as_posix(), ensure_ascii=False)}\n"
            f"  audio_path: {json.dumps(src_audio.resolve().as_posix(), ensure_ascii=False)}\n"
            f"  result_name: {json.dumps(out_name, ensure_ascii=False)}\n"
        )
        cfg_path.write_text(cfg_text, encoding="utf-8")

        cmd = [
            str(paths["python"]),
            "-m",
            "scripts.inference",
            "--inference_config",
            str(cfg_path),
            "--result_dir",
            str(result_dir),
            "--unet_model_path",
            "models/musetalkV15/unet.pth",
            "--unet_config",
            "models/musetalkV15/musetalk.json",
            "--version",
            "v15",
            "--ffmpeg_path",
            str(paths["ffmpeg_dir"]),
            "--batch_size",
            str(max(1, min(16, int(batch_size or 8)))),
            "--fps",
            str(max(15, min(30, int(fps or 25)))),
            "--output_vid_name",
            out_name,
        ]
        if use_float16:
            cmd.append("--use_float16")

        env = dict(os.environ)
        env["PYTHONUTF8"] = "1"
        env["PATH"] = f"{paths['ffmpeg_dir']}{os.pathsep}{env.get('PATH', '')}"
        if paths["hf_cache"].exists():
            env["HF_HOME"] = str(paths["hf_cache"])
            env["TRANSFORMERS_CACHE"] = str(paths["hf_cache"])
        if paths["torch_cache"].exists():
            env["TORCH_HOME"] = str(paths["torch_cache"])

        proc = subprocess.run(
            cmd,
            cwd=str(paths["repo"]),
            env=env,
            capture_output=True,
            text=True,
            encoding="utf-8",
            errors="replace",
            timeout=600,
        )
        if proc.returncode != 0:
            raise RuntimeError(f"MuseTalk 推理失败（退出码 {proc.returncode}）：{(proc.stderr or proc.stdout)[-800:]}")

        found = list(result_dir.rglob(out_name))
        if not found:
            found = list(result_dir.rglob("*.mp4"))
        if not found:
            raise RuntimeError(
                f"MuseTalk 运行结束但未找到输出视频（请确认画面里有清晰的人脸）：{((proc.stdout or '') + (proc.stderr or ''))[-800:]}"
            )

        final_path = STORAGE_DIR / "videos" / out_name
        shutil.copy2(found[0], final_path)
        return f"/media/videos/{out_name}", f"MuseTalk v1.5 对口型合成成功（{final_path.stat().st_size // 1024} KB）"
    finally:
        try:
            if cfg_path.exists():
                cfg_path.unlink()
        except Exception:
            pass
        shutil.rmtree(work_dir, ignore_errors=True)
