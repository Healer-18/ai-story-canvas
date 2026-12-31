"""统一异步任务调度器：落盘进度、失败重试与指数退避、取消/暂停/断点续跑、费用预估与超限护栏。"""

import asyncio
from datetime import datetime, timezone
import json
import logging
import time
import uuid
from typing import Any, Dict, List, Optional

from sqlalchemy.orm import Session

from .db import Asset, CostRecord, ExportJob, JobRun, ModelConfig, Project, SessionLocal, Shot
from .ffmpeg_engine import build_final_mp4
from .schemas import AssetGenerateRequest
from .serializers import serialize_job

logger = logging.getLogger("xingmu.jobs")

# 活跃后台 asyncio.Task 与控制信号
_ACTIVE_TASKS: Dict[str, asyncio.Task] = {}
_CONTROL_FLAGS: Dict[str, str] = {}  # job_id -> "cancel" | "pause"

# 保守单次估算单价（人民币），演示模式与免费 Edge TTS 为 0
UNIT_COST_CNY = {
    ("demo", "llm"): 0.0,
    ("demo", "image"): 0.0,
    ("demo", "video"): 0.0,
    ("demo", "tts"): 0.0,
    ("edge_tts", "tts"): 0.0,
    ("local_tts", "tts"): 0.0,
    ("comfyui_local", "image"): 0.0,
    ("comfyui_local", "video"): 0.0,
    ("musetalk_local", "video"): 0.0,
}

DEFAULT_PAID_UNIT_COST = {
    "llm": 0.05,
    "image": 0.25,
    "video": 1.80,
    "tts": 0.03,
}


def estimate_unit_cost(model_cfg: Optional[ModelConfig], capability: str) -> float:
    if not model_cfg:
        return 0.0
    key = (model_cfg.provider_type or "openai_compatible", capability)
    if key in UNIT_COST_CNY:
        return UNIT_COST_CNY[key]
    return DEFAULT_PAID_UNIT_COST.get(capability, 0.2)


def _pick_model(db: Session, capability: str, model_config_id: Optional[int] = None) -> Optional[ModelConfig]:
    if model_config_id:
        cfg = db.query(ModelConfig).filter(ModelConfig.id == model_config_id).first()
        if cfg:
            return cfg
    cfg = (
        db.query(ModelConfig)
        .filter(ModelConfig.capability == capability, ModelConfig.is_default.is_(True))
        .first()
    )
    return cfg or db.query(ModelConfig).filter(ModelConfig.capability == capability).first()


def build_batch_items(
    db: Session,
    project_id: int,
    target: str,
    asset_types: Optional[List[str]] = None,
    only_missing: bool = True,
) -> List[Dict[str, Any]]:
    """构造可落盘、可断点续跑的任务子项清单。"""
    types = asset_types or ["character", "scene", "prop"]
    items: List[Dict[str, Any]] = []
    if target in ("assets", "failed"):
        q = db.query(Asset).filter(Asset.project_id == project_id, Asset.asset_type.in_(types))
        if target == "failed":
            q = q.filter(Asset.status == "failed")
        elif only_missing:
            q = q.filter((Asset.image_url == "") | (Asset.image_url.is_(None)))
        for a in q.order_by(Asset.id.asc()).all():
            items.append({"kind": "asset", "entity_id": a.id, "label": a.name, "capability": "image", "status": "pending", "error": "", "retries": 0})
    elif target == "shots_image":
        for s in db.query(Shot).filter(Shot.project_id == project_id).order_by(Shot.order_index.asc(), Shot.id.asc()).all():
            if only_missing and s.image_url:
                continue
            items.append({"kind": "shot_image", "entity_id": s.id, "label": f"{s.title} · 首帧", "capability": "image", "status": "pending", "error": "", "retries": 0})
    elif target == "shots_video":
        for s in db.query(Shot).filter(Shot.project_id == project_id).order_by(Shot.order_index.asc(), Shot.id.asc()).all():
            if only_missing and s.video_url:
                continue
            items.append({"kind": "shot_video", "entity_id": s.id, "label": f"{s.title} · 视频", "capability": "video", "status": "pending", "error": "", "retries": 0})
    elif target == "shots_audio":
        for s in db.query(Shot).filter(Shot.project_id == project_id).order_by(Shot.order_index.asc(), Shot.id.asc()).all():
            if only_missing and s.audio_url:
                continue
            items.append({"kind": "shot_audio", "entity_id": s.id, "label": f"{s.title} · 配音", "capability": "tts", "status": "pending", "error": "", "retries": 0})
    elif target == "all":
        items.extend(build_batch_items(db, project_id, "assets", types, only_missing))
        items.extend(build_batch_items(db, project_id, "shots_image", types, only_missing))
        items.extend(build_batch_items(db, project_id, "shots_video", types, only_missing))
        items.extend(build_batch_items(db, project_id, "shots_audio", types, only_missing))
    elif target == "redo_qc":
        for s in db.query(Shot).filter(Shot.project_id == project_id, Shot.needs_redo.is_(True)).order_by(Shot.order_index.asc(), Shot.id.asc()).all():
            items.append({"kind": "shot_image", "entity_id": s.id, "label": f"{s.title} · 重做首帧", "capability": "image", "status": "pending", "error": "", "retries": 0})
            items.append({"kind": "shot_video", "entity_id": s.id, "label": f"{s.title} · 重做视频", "capability": "video", "status": "pending", "error": "", "retries": 0})
    return items


def estimate_job_cost(
    db: Session,
    project_id: int,
    target: str = "all",
    asset_types: Optional[List[str]] = None,
    only_missing: bool = True,
    model_config_id: Optional[int] = None,
    cost_limit_cny: Optional[float] = None,
) -> Dict[str, Any]:
    p = db.query(Project).filter(Project.id == project_id).first()
    limit = float(cost_limit_cny if cost_limit_cny is not None else (getattr(p, "cost_limit_cny", 20.0) or 20.0))
    items = build_batch_items(db, project_id, target, asset_types, only_missing)
    total_cost = 0.0
    breakdown: Dict[str, Dict[str, Any]] = {}
    for it in items:
        cap = it["capability"]
        cfg = _pick_model(db, cap, model_config_id if cap != "tts" else None)
        unit = estimate_unit_cost(cfg, cap)
        total_cost += unit
        b = breakdown.setdefault(cap, {"calls": 0, "unit_cny": unit, "cost_cny": 0.0, "model": cfg.name if cfg else "未配置"})
        b["calls"] += 1
        b["cost_cny"] = round(b["cost_cny"] + unit, 4)
    total_cost = round(total_cost, 4)
    return {
        "project_id": project_id,
        "target": target,
        "estimated_calls": len(items),
        "estimated_cost_cny": total_cost,
        "cost_limit_cny": round(limit, 2),
        "over_limit": total_cost > limit,
        "breakdown": breakdown,
        "items_preview": items[:30],
    }


def record_cost(
    db: Session,
    project_id: Optional[int],
    job_id: str,
    capability: str,
    model_cfg: Optional[ModelConfig],
    duration_ms: int,
    success: bool,
    error_message: str = "",
) -> None:
    try:
        db.add(
            CostRecord(
                project_id=project_id,
                job_id=job_id,
                capability=capability,
                model_name=(model_cfg.name if model_cfg else "unknown")[:160],
                provider_type=(model_cfg.provider_type if model_cfg else "")[:40],
                duration_ms=max(0, int(duration_ms)),
                success=bool(success),
                estimated_cost_cny=estimate_unit_cost(model_cfg, capability) if success else 0.0,
                error_message=(error_message or "")[:400],
            )
        )
        db.commit()
    except Exception:
        db.rollback()


def _create_job_row(
    db: Session,
    project_id: Optional[int],
    job_type: str,
    title: str,
    items: List[Dict[str, Any]],
    payload: Dict[str, Any],
    estimated_cost_cny: float = 0.0,
    cost_limit_cny: float = 20.0,
    max_retries: int = 2,
    status: str = "queued",
    model_name: str = "",
) -> JobRun:
    jid = f"job-{uuid.uuid4().hex[:12]}"
    row = JobRun(
        id=jid,
        project_id=project_id,
        job_type=job_type,
        title=title[:200],
        status=status,
        current_step="等待开始" if status == "queued" else ("超过费用上限，等待确认" if status == "awaiting_confirm" else ""),
        progress_pct=0,
        total_items=len(items),
        done_items=0,
        failed_items=0,
        retry_count=0,
        max_retries=max(0, min(5, int(max_retries))),
        estimated_calls=len(items),
        estimated_cost_cny=round(float(estimated_cost_cny), 4),
        cost_limit_cny=round(float(cost_limit_cny), 2),
        model_name=model_name[:160],
        payload_json=json.dumps(payload, ensure_ascii=False),
        items_json=json.dumps(items, ensure_ascii=False),
        result_json="{}",
    )
    db.add(row)
    db.commit()
    db.refresh(row)
    return row


async def _execute_single_item(db: Session, item: Dict[str, Any], payload: Dict[str, Any], job_id: str, project_id: int) -> None:
    from .routers.assets import generate_asset, generate_shot_audio, generate_shot_image, generate_shot_video

    kind = item["kind"]
    eid = int(item["entity_id"])
    cap = item.get("capability", "image")
    model_config_id = payload.get("model_config_id")
    if cap == "video" and payload.get("video_model_config_id"):
        model_config_id = payload.get("video_model_config_id")
    if cap == "tts" and payload.get("tts_model_config_id"):
        model_config_id = payload.get("tts_model_config_id")
    if cap == "image" and payload.get("image_model_config_id"):
        model_config_id = payload.get("image_model_config_id")

    cfg = _pick_model(db, cap, model_config_id)
    t0 = time.perf_counter()
    try:
        if kind == "asset":
            await generate_asset(eid, AssetGenerateRequest(model_config_id=cfg.id if cfg else None), db)
        elif kind == "shot_image":
            await generate_shot_image(eid, AssetGenerateRequest(model_config_id=cfg.id if cfg else None), db)
        elif kind == "shot_video":
            await generate_shot_video(eid, AssetGenerateRequest(model_config_id=cfg.id if cfg else None), db)
        elif kind == "shot_audio":
            await generate_shot_audio(eid, AssetGenerateRequest(model_config_id=cfg.id if cfg else None), db)
        else:
            raise ValueError(f"未知任务子项类型：{kind}")
        ms = int((time.perf_counter() - t0) * 1000)
        record_cost(db, project_id, job_id, cap, cfg, ms, True)
    except Exception as exc:
        ms = int((time.perf_counter() - t0) * 1000)
        err_text = getattr(exc, "detail", None) or str(exc)
        record_cost(db, project_id, job_id, cap, cfg, ms, False, str(err_text))
        raise RuntimeError(str(err_text))


async def _run_batch_job_coro(job_id: str) -> None:
    t_start = time.perf_counter()
    db = SessionLocal()
    try:
        job = db.query(JobRun).filter(JobRun.id == job_id).first()
        if not job:
            return
        if job.status in ("cancelled", "paused"):
            return
        job.status = "running"
        job.current_step = "正在准备任务队列..."
        job.error_message = ""
        db.commit()

        payload = json.loads(job.payload_json or "{}")
        items: List[Dict[str, Any]] = json.loads(job.items_json or "[]")
        max_retries = int(job.max_retries or 2)
        total = len(items)
        done_count = sum(1 for x in items if x.get("status") == "done")
        fail_count = 0
        total_retries = int(job.retry_count or 0)

        for idx, item in enumerate(items):
            # 检查暂停 / 取消信号
            ctrl = _CONTROL_FLAGS.pop(job_id, None)
            if ctrl == "cancel":
                job.status = "cancelled"
                job.current_step = "已手动取消"
                break
            if ctrl == "pause":
                job.status = "paused"
                job.current_step = f"已暂停（已完成 {done_count}/{total}，可续跑未完成项）"
                break

            if item.get("status") == "done":
                continue

            job.current_step = f"正在处理 ({done_count + fail_count + 1}/{total})：{item['label']}"
            job.progress_pct = int(round((done_count + fail_count) / max(1, total) * 100))
            db.commit()

            succeeded = False
            last_err = ""
            attempts = max_retries + 1
            for attempt in range(attempts):
                try:
                    await _execute_single_item(db, item, payload, job_id, int(job.project_id or 0))
                    item["status"] = "done"
                    item["error"] = ""
                    succeeded = True
                    done_count += 1
                    break
                except Exception as exc:
                    last_err = str(exc)
                    item["error"] = last_err[:300]
                    if attempt < attempts - 1:
                        total_retries += 1
                        item["retries"] = int(item.get("retries", 0)) + 1
                        backoff = 0.6 * (2 ** attempt)
                        if "429" in last_err or "限流" in last_err or "太快" in last_err:
                            backoff = min(4.0, backoff * 2)
                        job.current_step = f"{item['label']} 失败，{backoff:.1f}s 后第 {attempt + 2} 次重试..."
                        db.commit()
                        await asyncio.sleep(backoff)

            if not succeeded:
                item["status"] = "failed"
                fail_count += 1

            job.done_items = done_count
            job.failed_items = fail_count
            job.retry_count = total_retries
            job.progress_pct = int(round((done_count + fail_count) / max(1, total) * 100))
            job.items_json = json.dumps(items, ensure_ascii=False)
            db.commit()

        if job.status == "running":
            job.progress_pct = 100
            if fail_count > 0 and done_count == 0:
                job.status = "failed"
                job.current_step = f"全部失败（{fail_count} 项）"
                job.error_message = next((x["error"] for x in items if x.get("error")), "执行失败")
            elif fail_count > 0:
                job.status = "completed"
                job.current_step = f"已完成（成功 {done_count} / 失败 {fail_count}，可点击续跑补齐）"
                job.error_message = next((x["error"] for x in items if x.get("error")), "")
            else:
                job.status = "completed"
                job.current_step = f"全部完成（{done_count}/{total}）"
            job.result_json = json.dumps(
                {"ok_count": done_count, "fail_count": fail_count, "retry_count": total_retries},
                ensure_ascii=False,
            )

        job.duration_ms = int((time.perf_counter() - t_start) * 1000)
        job.items_json = json.dumps(items, ensure_ascii=False)
        db.commit()
    except Exception as exc:
        logger.exception("后台任务 %s 执行异常", job_id)
        try:
            job = db.query(JobRun).filter(JobRun.id == job_id).first()
            if job:
                job.status = "failed"
                job.error_message = str(exc)[:400]
                job.current_step = "任务异常中断"
                db.commit()
        except Exception:
            pass
    finally:
        _ACTIVE_TASKS.pop(job_id, None)
        _CONTROL_FLAGS.pop(job_id, None)
        db.close()


async def _run_export_job_coro(job_id: str) -> None:
    t_start = time.perf_counter()
    db = SessionLocal()
    try:
        job = db.query(JobRun).filter(JobRun.id == job_id).first()
        if not job:
            return
        job.status = "running"
        job.current_step = "正在拼接画面、音轨与字幕..."
        job.progress_pct = 20
        db.commit()

        payload = json.loads(job.payload_json or "{}")
        p = db.query(Project).filter(Project.id == job.project_id).first()
        if not p:
            raise RuntimeError("项目不存在")
        shots = db.query(Shot).filter(Shot.project_id == p.id).order_by(Shot.order_index.asc(), Shot.id.asc()).all()
        if payload.get("shot_ids"):
            picked = {int(x) for x in payload["shot_ids"]}
            shots = [s for s in shots if s.id in picked]
        if not shots:
            raise RuntimeError("没有可导出的分镜")

        exp = ExportJob(
            project_id=p.id,
            status="running",
            resolution=payload.get("resolution") or "1080x1920",
            burn_subtitles=bool(payload.get("burn_subtitles", True)),
            subtitle_style=payload.get("subtitle_style") or "classic_white",
            transition=payload.get("transition") or "fade",
            bgm_volume=float(payload.get("bgm_volume", 0.18)),
        )
        db.add(exp)
        db.commit()
        db.refresh(exp)

        out_url, srt_url, total_dur, log = await asyncio.to_thread(
            build_final_mp4,
            p,
            shots,
            exp.resolution,
            exp.burn_subtitles,
            exp.transition,
            exp.bgm_volume,
            exp.subtitle_style,
            payload.get("subtitle_position") or "bottom",
            int(payload.get("subtitle_font_size") or 0),
            bool(payload.get("keep_original_audio", False)),
            float(payload.get("original_audio_volume", 0.25)),
        )
        exp.status = "done"
        exp.output_url = out_url
        exp.srt_url = srt_url
        exp.duration_sec = round(total_dur, 2)
        exp.log = log

        job.status = "completed"
        job.progress_pct = 100
        job.done_items = 1
        job.current_step = f"导出完成（{exp.duration_sec}s）"
        job.duration_ms = int((time.perf_counter() - t_start) * 1000)
        job.result_json = json.dumps(
            {
                "export_id": exp.id,
                "output_url": out_url,
                "srt_url": srt_url,
                "resolution": exp.resolution,
                "duration_sec": exp.duration_sec,
            },
            ensure_ascii=False,
        )
        db.commit()
    except Exception as exc:
        job = db.query(JobRun).filter(JobRun.id == job_id).first()
        if job:
            job.status = "failed"
            job.failed_items = 1
            job.error_message = str(exc)[:400]
            job.current_step = "导出失败"
            db.commit()
    finally:
        _ACTIVE_TASKS.pop(job_id, None)
        _CONTROL_FLAGS.pop(job_id, None)
        db.close()


def launch_job_task(job: JobRun) -> None:
    if job.job_type == "export":
        task = asyncio.create_task(_run_export_job_coro(job.id))
    else:
        task = asyncio.create_task(_run_batch_job_coro(job.id))
    _ACTIVE_TASKS[job.id] = task


def create_batch_job(
    db: Session,
    project_id: int,
    target: str = "all",
    asset_types: Optional[List[str]] = None,
    only_missing: bool = True,
    model_config_id: Optional[int] = None,
    max_retries: int = 2,
    cost_limit_cny: Optional[float] = None,
    confirm_over_limit: bool = False,
    title: str = "",
) -> JobRun:
    est = estimate_job_cost(db, project_id, target, asset_types, only_missing, model_config_id, cost_limit_cny)
    items = build_batch_items(db, project_id, target, asset_types, only_missing)
    status = "awaiting_confirm" if (est["over_limit"] and not confirm_over_limit) else "queued"
    job = _create_job_row(
        db=db,
        project_id=project_id,
        job_type="batch",
        title=title or f"批量生成 · {target}",
        items=items,
        payload={
            "target": target,
            "asset_types": asset_types or ["character", "scene", "prop"],
            "only_missing": only_missing,
            "model_config_id": model_config_id,
        },
        estimated_cost_cny=est["estimated_cost_cny"],
        cost_limit_cny=est["cost_limit_cny"],
        max_retries=max_retries,
        status=status,
    )
    if status == "queued" and items:
        launch_job_task(job)
    elif status == "queued" and not items:
        job.status = "completed"
        job.progress_pct = 100
        job.current_step = "没有待生成的缺失项"
        db.commit()
        db.refresh(job)
    return job


def create_export_job(db: Session, project_id: int, payload: Dict[str, Any]) -> JobRun:
    job = _create_job_row(
        db=db,
        project_id=project_id,
        job_type="export",
        title="导出 MP4 成片",
        items=[{"kind": "export", "entity_id": project_id, "label": "MP4 合成", "capability": "export", "status": "pending"}],
        payload=payload,
        estimated_cost_cny=0.0,
        cost_limit_cny=999.0,
        max_retries=0,
        status="queued",
    )
    launch_job_task(job)
    return job


def control_job(db: Session, job_id: str, action: str, confirm_over_limit: bool = False) -> Dict[str, Any]:
    job = db.query(JobRun).filter(JobRun.id == job_id).first()
    if not job:
        raise ValueError("任务不存在")
    act = (action or "").strip().lower()
    if act == "cancel":
        _CONTROL_FLAGS[job_id] = "cancel"
        if job.status in ("queued", "paused", "awaiting_confirm"):
            job.status = "cancelled"
            job.current_step = "已取消"
            db.commit()
    elif act == "pause":
        _CONTROL_FLAGS[job_id] = "pause"
        if job.status in ("queued",):
            job.status = "paused"
            job.current_step = "已暂停"
            db.commit()
    elif act == "resume":
        if job.status == "awaiting_confirm" and not confirm_over_limit:
            raise ValueError("当前任务超出预算上限，请传 confirm_over_limit=true 确认继续")
        if job.status in ("paused", "failed", "completed", "awaiting_confirm"):
            items = json.loads(job.items_json or "[]")
            pending = [x for x in items if x.get("status") != "done"]
            if not pending:
                job.status = "completed"
                job.progress_pct = 100
                job.current_step = "所有子项已完成，无需重复续跑"
                db.commit()
                return serialize_job(job)
            job.status = "queued"
            job.current_step = f"正在续跑剩余 {len(pending)} 项（跳过已完成）..."
            db.commit()
            launch_job_task(job)
    else:
        raise ValueError(f"不支持的任务控制动作：{action}")
    db.refresh(job)
    return serialize_job(job)
