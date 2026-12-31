"""智能体编排层：一句话建流、调度生成、逐镜验收、一句话全自动、项目进度汇总与单节点操控。"""

import json
import time
from typing import Any, Dict, List, Optional

from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel, Field
from sqlalchemy.orm import Session

from ..db import Asset, CostRecord, ExportJob, JobRun, ModelConfig, Project, Shot, get_db
from ..ffmpeg_engine import build_final_mp4
from ..job_runner import (
    _execute_single_item,
    build_batch_items,
    create_batch_job,
    estimate_job_cost,
)
from ..providers import DEFAULT_STYLES, parse_script_with_model
from ..qc_engine import verify_project
from ..routers.canvas import _append_custom_edge, _build_canvas_payload, _get_or_create_meta, _save_node_pos, push_canvas_snapshot
from ..serializers import serialize_asset, serialize_job, serialize_project, serialize_shot

router = APIRouter(prefix="/api/agent", tags=["agent"])


def _count_overlap_pairs(nodes: List[Dict[str, Any]], node_w: float = 272.0, node_h: float = 210.0) -> int:
    studio = [n for n in nodes if n.get("type") == "studioNode"]
    overlaps = 0
    for i in range(len(studio)):
        p1 = studio[i].get("position") or {}
        x1, y1 = float(p1.get("x", 0)), float(p1.get("y", 0))
        for j in range(i + 1, len(studio)):
            p2 = studio[j].get("position") or {}
            x2, y2 = float(p2.get("x", 0)), float(p2.get("y", 0))
            if abs(x1 - x2) < node_w - 8 and abs(y1 - y2) < node_h - 8:
                overlaps += 1
    return overlaps


def _auto_layout_no_overlap(db: Session, project_id: int) -> Dict[str, Any]:
    """按五列标准流水线自动防重叠排版并落盘，确保重叠对数为 0。"""
    meta = _get_or_create_meta(db, project_id)
    meta.node_positions_json = "{}"
    db.flush()
    assets = db.query(Asset).filter(Asset.project_id == project_id).order_by(Asset.id.asc()).all()
    for a in assets:
        a.has_custom_pos = False
    db.commit()
    graph = _build_canvas_payload(project_id, db)
    overlaps = _count_overlap_pairs(graph["nodes"])
    # 如果极端情况下还有轻微重叠，按列纵向顺延拉开
    if overlaps > 0:
        col_buckets: Dict[int, List[Dict[str, Any]]] = {}
        for n in graph["nodes"]:
            if n.get("type") != "studioNode":
                continue
            cx = int(round(float((n.get("position") or {}).get("x", 0)) / 300.0))
            col_buckets.setdefault(cx, []).append(n)
        for cx, arr in col_buckets.items():
            arr.sort(key=lambda x: float((x.get("position") or {}).get("y", 0)))
            y = 40.0
            for n in arr:
                _save_node_pos(meta, n["id"], float(n["position"]["x"]), y)
                y += 280.0
        db.commit()
        graph = _build_canvas_payload(project_id, db)
        overlaps = _count_overlap_pairs(graph["nodes"])
    return {
        "node_count": len([n for n in graph["nodes"] if n.get("type") == "studioNode"]),
        "edge_count": len(graph["edges"]),
        "overlap_pairs": overlaps,
    }


def _pick_llm(db: Session, model_config_id: Optional[int] = None) -> Optional[ModelConfig]:
    if model_config_id:
        c = db.query(ModelConfig).filter(ModelConfig.id == model_config_id).first()
        if c:
            return c
    return (
        db.query(ModelConfig).filter(ModelConfig.capability == "llm", ModelConfig.is_default.is_(True)).first()
        or db.query(ModelConfig).filter(ModelConfig.capability == "llm").first()
    )


async def _do_build_flow(
    db: Session,
    prompt_text: str,
    project_name: str = "",
    project_id: Optional[int] = None,
    aspect_ratio: str = "9:16",
    style_name: str = "现实悬疑冷调风",
    model_config_id: Optional[int] = None,
) -> Dict[str, Any]:
    text = (prompt_text or "").strip()
    if not text:
        raise HTTPException(status_code=400, detail="请先输入一句话创意或完整剧本文案")

    if project_id:
        p = db.query(Project).filter(Project.id == project_id).first()
        if not p:
            raise HTTPException(status_code=404, detail="目标项目不存在")
    else:
        style_obj = next((s for s in DEFAULT_STYLES if s["name"] == style_name), DEFAULT_STYLES[1])
        p = Project(
            name=(project_name or text[:18] or "智能体短剧项目").strip(),
            script_title=(project_name or text[:18] or "自动剧本").strip(),
            raw_script=text,
            aspect_ratio=aspect_ratio or "9:16",
            selected_style=style_obj["name"],
            style_prompt=style_obj["prompt"],
            style_options_json=json.dumps(DEFAULT_STYLES, ensure_ascii=False),
            style_confirmed=True,
        )
        db.add(p)
        db.commit()
        db.refresh(p)

    # 拆解剧本 -> 创建资产与分镜
    llm_cfg = _pick_llm(db, model_config_id)
    parsed = await parse_script_with_model(text, p.script_title or p.name, llm_cfg)
    p.raw_script = text
    db.query(Asset).filter(Asset.project_id == p.id).delete()
    db.query(Shot).filter(Shot.project_id == p.id).delete()
    db.flush()

    name_to_id: Dict[str, int] = {}
    for kind, key in (("character", "characters"), ("scene", "scenes"), ("prop", "props")):
        for item in parsed.get(key) or []:
            nm = str(item.get("name") or "未命名").strip()
            a = Asset(
                project_id=p.id,
                asset_type=kind,
                name=nm,
                badge=str(item.get("badge") or kind),
                description=str(item.get("description") or ""),
                prompt=str(item.get("prompt") or nm),
                variants_json=json.dumps(item.get("variants") or ["默认形象"], ensure_ascii=False),
                status="idle",
            )
            db.add(a)
            db.flush()
            name_to_id[nm] = a.id

    for idx, sh in enumerate(parsed.get("shots") or [], start=1):
        linked = [name_to_id[n] for n in (sh.get("linked_names") or []) if n in name_to_id]
        db.add(
            Shot(
                project_id=p.id,
                order_index=idx,
                title=str(sh.get("title") or f"分镜 {idx:02d}"),
                shot_type=str(sh.get("shot_type") or "中景"),
                duration_sec=float(sh.get("duration_sec") or 4.0),
                dialogue=str(sh.get("dialogue") or ""),
                visual_prompt=str(sh.get("visual_prompt") or ""),
                camera_motion=str(sh.get("camera_motion") or "缓慢推近"),
                linked_asset_ids_json=json.dumps(linked, ensure_ascii=False),
            )
        )
    db.commit()
    layout = _auto_layout_no_overlap(db, p.id)
    return {
        "ok": True,
        "project": serialize_project(p),
        "project_id": p.id,
        **layout,
        "asset_count": len(name_to_id),
        "shot_count": len(parsed.get("shots") or []),
    }


class BuildFlowBody(BaseModel):
    prompt: str
    project_name: str = ""
    project_id: Optional[int] = None
    aspect_ratio: str = "9:16"
    style_name: str = "现实悬疑冷调风"
    model_config_id: Optional[int] = None


class ScheduleBody(BaseModel):
    project_id: int
    target: str = "all"
    only_missing: bool = True
    model_config_id: Optional[int] = None
    max_retries: int = 2
    cost_limit_cny: Optional[float] = None
    confirm_over_limit: bool = False


class AutopilotBody(BaseModel):
    prompt: str
    project_name: str = ""
    aspect_ratio: str = "9:16"
    style_name: str = "现实悬疑冷调风"
    resolution: str = "1080x1920"
    burn_subtitles: bool = True
    cost_limit_cny: Optional[float] = None
    confirm_over_limit: bool = False
    static_threshold: float = 1.5
    wait: bool = True


class NodeCreateBody(BaseModel):
    project_id: int
    asset_type: str = "text"
    name: str = "新节点"
    prompt: str = ""
    x: float = 40.0
    y: float = 680.0


class NodeUpdateBody(BaseModel):
    project_id: int
    title: Optional[str] = None
    prompt: Optional[str] = None
    dialogue: Optional[str] = None


class NodeConnectBody(BaseModel):
    project_id: int
    source: str
    target: str


@router.post("/build-flow")
async def agent_build_flow(payload: BuildFlowBody, db: Session = Depends(get_db)):
    """一句话建流：建项目 → 拆剧本 → 建节点 → 连线 → 防重叠自动排版。"""
    return await _do_build_flow(
        db=db,
        prompt_text=payload.prompt,
        project_name=payload.project_name,
        project_id=payload.project_id,
        aspect_ratio=payload.aspect_ratio,
        style_name=payload.style_name,
        model_config_id=payload.model_config_id,
    )


@router.post("/schedule")
async def agent_schedule(payload: ScheduleBody, db: Session = Depends(get_db)):
    """按统一任务系统调度生成（带费用预估护栏、重试与续跑）。"""
    job = create_batch_job(
        db=db,
        project_id=payload.project_id,
        target=payload.target,
        only_missing=payload.only_missing,
        model_config_id=payload.model_config_id,
        max_retries=payload.max_retries,
        cost_limit_cny=payload.cost_limit_cny,
        confirm_over_limit=payload.confirm_over_limit,
        title=f"智能体调度 · {payload.target}",
    )
    return serialize_job(job)


@router.post("/verify")
def agent_verify(project_id: int, static_threshold: float = 1.5, db: Session = Depends(get_db)):
    """触发逐镜抽帧与成片自动质检，返回检查明细与抽帧接触表。"""
    try:
        return verify_project(db, project_id, static_threshold=static_threshold)
    except ValueError as exc:
        raise HTTPException(status_code=404, detail=str(exc))


@router.post("/autopilot")
async def agent_autopilot(payload: AutopilotBody, db: Session = Depends(get_db)):
    """一句话全自动：建流 → 生成 → 逐镜验收 → 导出 MP4 → 成片验收。"""
    t0 = time.perf_counter()
    steps: List[Dict[str, Any]] = []

    # 1. 建流
    flow = await _do_build_flow(
        db=db,
        prompt_text=payload.prompt,
        project_name=payload.project_name,
        aspect_ratio=payload.aspect_ratio,
        style_name=payload.style_name,
    )
    pid = flow["project_id"]
    steps.append({"step": "build_flow", "ok": True, "detail": f"创建 {flow['node_count']} 节点 / {flow['edge_count']} 连线 / 重叠 {flow['overlap_pairs']} 对"})

    # 2. 预估费用护栏
    est = estimate_job_cost(db, pid, target="all", only_missing=True, cost_limit_cny=payload.cost_limit_cny)
    if est["over_limit"] and not payload.confirm_over_limit:
        return {
            "ok": False,
            "status": "awaiting_confirm",
            "project_id": pid,
            "flow": flow,
            "estimate": est,
            "steps": steps,
            "message": f"预估花费 ¥{est['estimated_cost_cny']} 超过上限 ¥{est['cost_limit_cny']}，请确认后再继续（confirm_over_limit=true）。",
        }

    # 3. 落盘任务并执行全部子项
    items = build_batch_items(db, pid, target="all", only_missing=True)
    job = JobRun(
        id=f"job-auto-{int(time.time() * 1000)}",
        project_id=pid,
        job_type="autopilot",
        title=f"全自动出片 · {flow['project']['name']}",
        status="running",
        current_step="正在生成资产与分镜...",
        total_items=len(items),
        estimated_calls=len(items),
        estimated_cost_cny=est["estimated_cost_cny"],
        cost_limit_cny=est["cost_limit_cny"],
        items_json=json.dumps(items, ensure_ascii=False),
        payload_json=json.dumps(payload.model_dump(), ensure_ascii=False),
    )
    db.add(job)
    db.commit()

    done_n = fail_n = 0
    for it in items:
        try:
            await _execute_single_item(db, it, {}, job.id, pid)
            it["status"] = "done"
            done_n += 1
        except Exception as exc:
            it["status"] = "failed"
            it["error"] = str(exc)[:240]
            fail_n += 1
    job.done_items = done_n
    job.failed_items = fail_n
    job.items_json = json.dumps(items, ensure_ascii=False)
    job.progress_pct = 75
    job.current_step = "正在导出 MP4 成片..."
    db.commit()
    steps.append({"step": "generate", "ok": fail_n == 0, "detail": f"成功 {done_n} 项，失败 {fail_n} 项"})

    # 4. 导出 MP4
    p = db.query(Project).filter(Project.id == pid).first()
    shots = db.query(Shot).filter(Shot.project_id == pid).order_by(Shot.order_index.asc(), Shot.id.asc()).all()
    export_info: Dict[str, Any] = {}
    if shots:
        exp = ExportJob(
            project_id=pid,
            status="running",
            resolution=payload.resolution or "1080x1920",
            burn_subtitles=bool(payload.burn_subtitles),
            subtitle_style="classic_white",
            transition="fade",
            bgm_volume=0.18,
        )
        db.add(exp)
        db.commit()
        db.refresh(exp)
        import asyncio

        out_url, srt_url, total_dur, _log = await asyncio.to_thread(
            build_final_mp4,
            p,
            shots,
            exp.resolution,
            exp.burn_subtitles,
            exp.transition,
            exp.bgm_volume,
            exp.subtitle_style,
            "bottom",
            0,  # 0 表示按画幅自动适配竖屏安全字号
        )
        exp.status = "done"
        exp.output_url = out_url
        exp.srt_url = srt_url
        exp.duration_sec = round(total_dur, 2)
        db.commit()
        export_info = {
            "export_id": exp.id,
            "output_url": out_url,
            "srt_url": srt_url,
            "resolution": exp.resolution,
            "duration_sec": exp.duration_sec,
        }
        steps.append({"step": "export", "ok": True, "detail": f"导出 {exp.resolution} · {exp.duration_sec}s"})
    else:
        steps.append({"step": "export", "ok": False, "detail": "无分镜可导出"})

    # 5. 逐镜 + 成片抽帧验收
    qc = verify_project(db, pid, static_threshold=payload.static_threshold)
    steps.append(
        {
            "step": "verify",
            "ok": qc["status"] != "fail",
            "detail": f"通过 {qc['summary']['pass']} / 警告 {qc['summary']['warn']} / 失败 {qc['summary']['fail']}",
        }
    )

    elapsed_ms = int((time.perf_counter() - t0) * 1000)
    job.status = "completed"
    job.progress_pct = 100
    job.duration_ms = elapsed_ms
    job.current_step = f"全自动完成（耗时 {elapsed_ms / 1000:.1f}s）"
    summary_result = {
        "ok": True,
        "status": "completed",
        "project_id": pid,
        "job_id": job.id,
        "flow": flow,
        "estimate": est,
        "steps": steps,
        "export": export_info,
        "qc": qc,
        "duration_ms": elapsed_ms,
    }
    job.result_json = json.dumps(summary_result, ensure_ascii=False)
    db.commit()
    return summary_result


@router.get("/projects/{project_id}/summary")
def agent_project_summary(project_id: int, db: Session = Depends(get_db)):
    """集中返回项目进度、最新任务、每镜状态、失败原因、验收结果与成本汇总。"""
    p = db.query(Project).filter(Project.id == project_id).first()
    if not p:
        raise HTTPException(status_code=404, detail="项目不存在")
    shots = db.query(Shot).filter(Shot.project_id == project_id).order_by(Shot.order_index.asc(), Shot.id.asc()).all()
    assets = db.query(Asset).filter(Asset.project_id == project_id).all()
    jobs = db.query(JobRun).filter(JobRun.project_id == project_id).order_by(JobRun.created_at.desc()).limit(8).all()
    costs = db.query(CostRecord).filter(CostRecord.project_id == project_id).all()
    return {
        "project_id": pid_val if (pid_val := p.id) else project_id,
        "project_name": p.name,
        "assets_total": len(assets),
        "assets_done": sum(1 for a in assets if a.image_url or a.status == "done"),
        "shots_total": len(shots),
        "shots": [serialize_shot(s) for s in shots],
        "jobs": [serialize_job(j) for j in jobs],
        "qc_report": json.loads(getattr(p, "qc_report_json", "{}") or "{}"),
        "cost_summary": {
            "total_calls": len(costs),
            "failed_calls": sum(1 for c in costs if not c.success),
            "total_cost_cny": round(sum(float(c.estimated_cost_cny or 0.0) for c in costs), 4),
            "cost_limit_cny": float(getattr(p, "cost_limit_cny", 20.0) or 20.0),
        },
    }


# ---------- 单节点精细操控（MCP / CLI / 智能体通用） ----------

@router.post("/nodes/create")
def agent_node_create(payload: NodeCreateBody, db: Session = Depends(get_db)):
    a = Asset(
        project_id=payload.project_id,
        asset_type=payload.asset_type,
        name=payload.name.strip() or "新节点",
        badge=payload.asset_type,
        description=payload.prompt[:120],
        prompt=payload.prompt,
        status="done" if payload.asset_type == "text" else "idle",
        canvas_x=payload.x,
        canvas_y=payload.y,
        has_custom_pos=True,
    )
    db.add(a)
    db.commit()
    db.refresh(a)
    meta = _get_or_create_meta(db, payload.project_id)
    _save_node_pos(meta, f"asset-{a.id}", payload.x, payload.y)
    db.commit()
    return {"ok": True, "node_id": f"asset-{a.id}", "asset": serialize_asset(a)}


@router.patch("/nodes/{node_id}")
def agent_node_update(node_id: str, payload: NodeUpdateBody, db: Session = Depends(get_db)):
    if node_id.startswith("asset-"):
        aid = int(node_id.split("-", 1)[1])
        a = db.query(Asset).filter(Asset.id == aid, Asset.project_id == payload.project_id).first()
        if not a:
            raise HTTPException(status_code=404, detail="节点不存在")
        if payload.title is not None:
            a.name = payload.title
        if payload.prompt is not None:
            a.prompt = payload.prompt
            a.description = payload.prompt[:160]
        db.commit()
        db.refresh(a)
        return {"ok": True, "node_id": node_id, "asset": serialize_asset(a)}
    if node_id.startswith(("shot-img-", "shot-vid-")):
        sid = int(node_id.rsplit("-", 1)[1])
        s = db.query(Shot).filter(Shot.id == sid, Shot.project_id == payload.project_id).first()
        if not s:
            raise HTTPException(status_code=404, detail="分镜节点不存在")
        if payload.title is not None:
            s.title = payload.title
        if payload.prompt is not None:
            s.visual_prompt = payload.prompt
        if payload.dialogue is not None:
            s.dialogue = payload.dialogue
        db.commit()
        db.refresh(s)
        return {"ok": True, "node_id": node_id, "shot": serialize_shot(s)}
    raise HTTPException(status_code=400, detail=f"不支持修改的系统节点：{node_id}")


@router.delete("/nodes/{node_id}")
def agent_node_delete(node_id: str, project_id: int, confirm: bool = False, db: Session = Depends(get_db)):
    if not confirm:
        raise HTTPException(status_code=400, detail="删除节点属于高风险操作，必须传 confirm=true 二次确认")
    if node_id in ("script-main", "style-lock", "export-final"):
        raise HTTPException(status_code=400, detail="系统主节点不可删除")
    push_canvas_snapshot(db, project_id, f"智能体删除节点 {node_id} 前")
    if node_id.startswith("asset-"):
        aid = int(node_id.split("-", 1)[1])
        a = db.query(Asset).filter(Asset.id == aid, Asset.project_id == project_id).first()
        if not a:
            raise HTTPException(status_code=404, detail="节点不存在")
        db.delete(a)
        db.commit()
        return {"ok": True, "deleted": node_id}
    if node_id.startswith(("shot-img-", "shot-vid-")):
        sid = int(node_id.rsplit("-", 1)[1])
        s = db.query(Shot).filter(Shot.id == sid, Shot.project_id == project_id).first()
        if not s:
            raise HTTPException(status_code=404, detail="分镜节点不存在")
        db.delete(s)
        db.commit()
        return {"ok": True, "deleted": node_id}
    raise HTTPException(status_code=400, detail=f"不支持删除的节点：{node_id}")


@router.post("/nodes/connect")
def agent_node_connect(payload: NodeConnectBody, db: Session = Depends(get_db)):
    meta = _get_or_create_meta(db, payload.project_id)
    edge = _append_custom_edge(meta, payload.source, payload.target)
    db.commit()
    return {"ok": True, "edge": edge}


@router.post("/shots/{shot_id}/rerun")
async def agent_shot_rerun(shot_id: int, kind: str = "both", model_config_id: Optional[int] = None, db: Session = Depends(get_db)):
    from .assets import generate_shot_image, generate_shot_video
    from ..schemas import AssetGenerateRequest

    s = db.query(Shot).filter(Shot.id == shot_id).first()
    if not s:
        raise HTTPException(status_code=404, detail="分镜不存在")
    req = AssetGenerateRequest(model_config_id=model_config_id)
    if kind in ("image", "both"):
        await generate_shot_image(shot_id, req, db)
    if kind in ("video", "both"):
        await generate_shot_video(shot_id, req, db)
    db.refresh(s)
    return {"ok": True, "shot": serialize_shot(s)}
