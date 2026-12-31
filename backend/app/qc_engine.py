"""逐镜自动抽帧验收引擎 + 抽帧接触表生成器。"""

from datetime import datetime
import json
from pathlib import Path
import re
import subprocess
import uuid
from typing import Any, Dict, List, Optional, Tuple

from PIL import Image, ImageDraw
from sqlalchemy.orm import Session

from .config import CJK_FONT_PATH, FFMPEG_PATH, FFPROBE_PATH, STORAGE_DIR, safe_media_path
from .db import ExportJob, Project, Shot


def _get_font(size: int):
    try:
        from PIL import ImageFont

        if CJK_FONT_PATH and Path(CJK_FONT_PATH).exists():
            return ImageFont.truetype(CJK_FONT_PATH, size=size)
        return ImageFont.load_default()
    except Exception:
        return None


def _rel_path(url: str) -> Optional[Path]:
    if not url:
        return None
    try:
        p = safe_media_path(url)
        return p if p.is_file() else None
    except ValueError:
        return None


def _probe_video_info(path: Path) -> Dict[str, Any]:
    try:
        proc = subprocess.run(
            [
                FFPROBE_PATH,
                "-v",
                "error",
                "-print_format",
                "json",
                "-show_format",
                "-show_streams",
                str(path),
            ],
            capture_output=True,
            text=True,
            encoding="utf-8",
            errors="replace",
            timeout=15,
        )
        if proc.returncode != 0:
            return {}
        data = json.loads(proc.stdout or "{}")
        streams = data.get("streams") or []
        vstream = next((s for s in streams if s.get("codec_type") == "video"), {})
        astream = next((s for s in streams if s.get("codec_type") == "audio"), None)
        dur = float((data.get("format") or {}).get("duration") or vstream.get("duration") or 0.0)
        return {
            "width": int(vstream.get("width") or 0),
            "height": int(vstream.get("height") or 0),
            "duration": dur,
            "has_audio": astream is not None,
        }
    except Exception:
        return {}


def _extract_frame_pil(video_path: Path, at_sec: float) -> Optional[Image.Image]:
    tmp = STORAGE_DIR / "exports" / f"_qc_f_{uuid.uuid4().hex[:8]}.png"
    try:
        proc = subprocess.run(
            [
                FFMPEG_PATH,
                "-y",
                "-ss",
                f"{max(0.0, at_sec):.2f}",
                "-i",
                str(video_path),
                "-frames:v",
                "1",
                str(tmp),
            ],
            capture_output=True,
            timeout=20,
        )
        if proc.returncode == 0 and tmp.is_file():
            with Image.open(tmp) as im:
                return im.convert("RGB").copy()
        return None
    except Exception:
        return None
    finally:
        tmp.unlink(missing_ok=True)


def _mean_luma(im: Image.Image) -> float:
    small = im.resize((64, 64)).convert("L")
    px = list(small.getdata())
    return sum(px) / max(1, len(px))


def _frame_diff(im1: Image.Image, im2: Image.Image) -> float:
    a = list(im1.resize((64, 64)).convert("L").getdata())
    b = list(im2.resize((64, 64)).convert("L").getdata())
    return sum(abs(x - y) for x, y in zip(a, b)) / max(1, len(a))


def _corner_watermark_hint(im: Image.Image) -> bool:
    """启发式检查四角是否存在异常高亮度硬边角标。"""
    g = im.resize((160, 160)).convert("L")
    w, h = g.size
    corners = [
        g.crop((w - 36, h - 18, w - 4, h - 4)),
        g.crop((4, h - 18, 36, h - 4)),
    ]
    center = g.crop((w // 3, h // 3, w * 2 // 3, h * 2 // 3))
    c_px = list(center.getdata())
    c_mean = sum(c_px) / max(1, len(c_px))
    for box in corners:
        px = list(box.getdata())
        b_mean = sum(px) / max(1, len(px))
        hi = sum(1 for v in px if v > 235) / max(1, len(px))
        if hi > 0.35 and (b_mean - c_mean) > 45:
            return True
    return False


def _measure_volume_db(path: Path) -> Tuple[Optional[float], Optional[float]]:
    try:
        proc = subprocess.run(
            [FFMPEG_PATH, "-i", str(path), "-af", "volumedetect", "-f", "null", "-"],
            capture_output=True,
            text=True,
            encoding="utf-8",
            errors="replace",
            timeout=25,
        )
        m_mean = re.search(r"mean_volume:\s*(-?[\d.]+)\s*dB", proc.stderr or "")
        m_max = re.search(r"max_volume:\s*(-?[\d.]+)\s*dB", proc.stderr or "")
        return (float(m_mean.group(1)) if m_mean else None, float(m_max.group(1)) if m_max else None)
    except Exception:
        return None, None


def _expected_ratio(aspect_ratio: str) -> float:
    mapping = {"9:16": 9 / 16, "16:9": 16 / 9, "1:1": 1.0, "3:4": 3 / 4, "4:3": 4 / 3}
    return mapping.get((aspect_ratio or "9:16").strip(), 9 / 16)


def _check_item(name: str, status: str, detail: str) -> Dict[str, str]:
    return {"name": name, "status": status, "detail": detail}


def _build_contact_sheet(tiles: List[Tuple[str, Optional[Image.Image]]], out_path: Path) -> None:
    cols = min(4, max(1, len(tiles)))
    rows = max(1, (len(tiles) + cols - 1) // cols)
    tw, th = 280, 200
    pad = 16
    sheet = Image.new("RGB", (cols * (tw + pad) + pad, rows * (th + 34 + pad) + pad + 42), (14, 17, 24))
    draw = ImageDraw.Draw(sheet)
    font_title = _get_font(18)
    font_sm = _get_font(13)
    draw.text((pad, 12), f"星幕工坊 · 逐镜抽帧验收接触表（{datetime.now().strftime('%Y-%m-%d %H:%M')}）", fill=(241, 245, 249), font=font_title)

    for i, (label, im) in enumerate(tiles):
        r, c = divmod(i, cols)
        x = pad + c * (tw + pad)
        y = 48 + pad + r * (th + 34 + pad)
        draw.rounded_rectangle([x, y, x + tw, y + th], radius=8, fill=(24, 29, 40), outline=(56, 70, 92))
        if im is not None:
            thumb = im.copy()
            thumb.thumbnail((tw - 4, th - 4))
            sheet.paste(thumb, (x + (tw - thumb.width) // 2, y + (th - thumb.height) // 2))
        else:
            draw.text((x + tw // 2 - 28, y + th // 2 - 8), "无画面", fill=(148, 163, 184), font=font_sm)
        draw.text((x + 4, y + th + 6), label[:26], fill=(226, 232, 240), font=font_sm)

    sheet.save(out_path, "PNG", optimize=True)


def verify_project(db: Session, project_id: int, static_threshold: float = 1.5) -> Dict[str, Any]:
    """执行 9 项逐镜与成片自动质检，生成抽帧接触表并自动标记不合格镜头。"""
    p = db.query(Project).filter(Project.id == project_id).first()
    if not p:
        raise ValueError("项目不存在")
    shots = db.query(Shot).filter(Shot.project_id == project_id).order_by(Shot.order_index.asc(), Shot.id.asc()).all()
    exp_ratio = _expected_ratio(p.aspect_ratio)
    contact_tiles: List[Tuple[str, Optional[Image.Image]]] = []
    shot_reports: List[Dict[str, Any]] = []
    pass_shots = warn_shots = fail_shots = 0

    for s in shots:
        checks: List[Dict[str, str]] = []
        vpath = _rel_path(s.video_url)
        ipath = _rel_path(s.image_url)
        apath = _rel_path(s.audio_url)
        sample_im: Optional[Image.Image] = None

        # 1. 文件缺失
        if vpath:
            checks.append(_check_item("文件存在", "pass", "视频文件存在"))
        elif ipath:
            checks.append(_check_item("文件存在", "warn", "仅有首帧图，尚未生成动态视频"))
        else:
            checks.append(_check_item("文件存在", "fail", "缺失首帧图与视频文件"))

        # 2-6. 抽帧与流检查
        if vpath:
            info = _probe_video_info(vpath)
            dur = info.get("duration", 0.0)
            w, h = info.get("width", 0), info.get("height", 0)
            f1 = _extract_frame_pil(vpath, max(0.05, dur * 0.1))
            f2 = _extract_frame_pil(vpath, max(0.1, dur * 0.5))
            f3 = _extract_frame_pil(vpath, max(0.15, dur * 0.85))
            sample_im = f2 or f1 or f3

            # 2. 黑帧检查
            lumas = [_mean_luma(f) for f in (f1, f2, f3) if f is not None]
            if lumas and min(lumas) < 12:
                checks.append(_check_item("黑帧检测", "fail", f"检测到暗黑帧（最低亮度 {min(lumas):.1f}）"))
            elif lumas:
                checks.append(_check_item("黑帧检测", "pass", f"亮度正常（{min(lumas):.1f}～{max(lumas):.1f}）"))
            else:
                checks.append(_check_item("黑帧检测", "warn", "抽帧失败，请检查 FFmpeg"))

            # 3. 画面静止检查
            if f1 and f3:
                diff = _frame_diff(f1, f3)
                if diff < static_threshold:
                    checks.append(_check_item("画面动态", "warn", f"帧差 {diff:.2f} < 阈值 {static_threshold}（偏静止或演示占位）"))
                else:
                    checks.append(_check_item("画面动态", "pass", f"动态正常（帧差 {diff:.2f}）"))

            # 4. 时长偏差
            target_dur = float(s.audio_duration_sec or s.duration_sec or 4.0)
            if dur > 0 and abs(dur - target_dur) > max(1.5, target_dur * 0.45):
                checks.append(_check_item("时长偏差", "warn", f"视频 {dur:.1f}s vs 目标 {target_dur:.1f}s"))
            else:
                checks.append(_check_item("时长偏差", "pass", f"时长 {dur:.1f}s"))

            # 5. 画幅比例
            if w > 0 and h > 0:
                real_ratio = w / h
                if abs(real_ratio - exp_ratio) / exp_ratio > 0.15:
                    checks.append(_check_item("画幅比例", "fail", f"分辨率 {w}×{h} 与项目比例 {p.aspect_ratio} 不符"))
                else:
                    checks.append(_check_item("画幅比例", "pass", f"{w}×{h}"))

            # 6. 音轨有无 + 7. 音量检测
            if apath or info.get("has_audio"):
                audio_src = apath or vpath
                mean_db, max_db = _measure_volume_db(audio_src)
                checks.append(_check_item("音轨检查", "pass", "音轨存在" if apath else "使用视频自带音轨"))
                if max_db is not None and max_db > -0.3:
                    checks.append(_check_item("音量检测", "warn", f"峰值 {max_db:.1f} dB 接近爆音"))
                elif mean_db is not None and mean_db < -48:
                    checks.append(_check_item("音量检测", "warn", f"平均音量过低（{mean_db:.1f} dB，可能为静音）"))
                else:
                    checks.append(_check_item("音量检测", "pass", f"音量正常（均值 {mean_db if mean_db is not None else '-'} dB）"))
            else:
                checks.append(_check_item("音轨检查", "warn", "当前无配音或视频原声"))
        elif ipath:
            with Image.open(ipath) as im0:
                sample_im = im0.convert("RGB").copy()
            luma = _mean_luma(sample_im)
            checks.append(_check_item("黑帧检测", "fail" if luma < 12 else "pass", f"首帧亮度 {luma:.1f}"))
            checks.append(_check_item("音轨检查", "pass" if apath else "warn", "已有独立配音" if apath else "尚未配音"))

        # 8. 字幕与口播对齐
        if (s.dialogue or "").strip():
            checks.append(_check_item("字幕对齐", "pass" if apath else "warn", "台词与配音就绪" if apath else "有台词但未配音"))
        else:
            checks.append(_check_item("字幕对齐", "pass", "无台词镜头"))

        # 9. 水印启发式检查
        if sample_im is not None and _corner_watermark_hint(sample_im):
            checks.append(_check_item("水印检查", "warn", "画面底角检测到高亮角标，建议人工复核"))
        elif sample_im is not None:
            checks.append(_check_item("水印检查", "pass", "未见明显高亮角标"))

        statuses = {c["status"] for c in checks}
        if "fail" in statuses:
            overall = "fail"
            fail_shots += 1
            s.needs_redo = True
        elif "warn" in statuses:
            overall = "warn"
            warn_shots += 1
            s.needs_redo = False
        else:
            overall = "pass"
            pass_shots += 1
            s.needs_redo = False

        s.qc_status = overall
        bad_msgs = [f"{c['name']}:{c['detail']}" for c in checks if c["status"] != "pass"]
        s.qc_summary = "；".join(bad_msgs[:3]) if bad_msgs else "全部通过"
        contact_tiles.append((f"{s.title} [{overall.upper()}]", sample_im))
        shot_reports.append({"shot_id": s.id, "title": s.title, "status": overall, "needs_redo": bool(s.needs_redo), "checks": checks})

    # 成片导出检查
    latest_exp = db.query(ExportJob).filter(ExportJob.project_id == project_id, ExportJob.status == "done").order_by(ExportJob.id.desc()).first()
    export_report: Optional[Dict[str, Any]] = None
    if latest_exp and latest_exp.output_url:
        epath = _rel_path(latest_exp.output_url)
        if epath:
            einfo = _probe_video_info(epath)
            mean_db, max_db = _measure_volume_db(epath)
            export_report = {
                "export_id": latest_exp.id,
                "output_url": latest_exp.output_url,
                "resolution": f"{einfo.get('width', 0)}x{einfo.get('height', 0)}" if einfo else latest_exp.resolution,
                "duration_sec": round(einfo.get("duration", latest_exp.duration_sec or 0.0), 2),
                "has_audio": bool(einfo.get("has_audio")),
                "mean_volume_db": mean_db,
                "max_volume_db": max_db,
            }
            eframe = _extract_frame_pil(epath, max(0.1, (einfo.get("duration", 2.0) or 2.0) * 0.5))
            contact_tiles.append((f"成片 #{latest_exp.id}", eframe))

    sheet_url = ""
    if contact_tiles:
        fname = f"qc_contact_{project_id}_{uuid.uuid4().hex[:8]}.png"
        out_path = STORAGE_DIR / "exports" / fname
        _build_contact_sheet(contact_tiles, out_path)
        sheet_url = f"/media/exports/{fname}"

    overall_status = "fail" if fail_shots > 0 else ("warn" if warn_shots > 0 else "pass")
    report = {
        "project_id": project_id,
        "status": overall_status,
        "checked_at": datetime.now().strftime("%Y-%m-%d %H:%M:%S"),
        "static_threshold": static_threshold,
        "summary": {
            "total": len(shots),
            "pass": pass_shots,
            "warn": warn_shots,
            "fail": fail_shots,
            "needs_redo": fail_shots,
        },
        "contact_sheet_url": sheet_url,
        "export_report": export_report,
        "shots": shot_reports,
    }
    p.qc_report_json = json.dumps(report, ensure_ascii=False)
    db.commit()
    return report
