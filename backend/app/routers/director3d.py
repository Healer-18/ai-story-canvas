"""3D 导演台路由：场景快照落库、跨镜复制、模板资产库复用、构图导出回填与 MCP/智能体原子调整。"""

import base64
from copy import deepcopy
import json
import uuid
from pathlib import Path
from typing import Any, Dict, List, Optional

from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel, Field
from sqlalchemy.orm import Session

from ..config import STORAGE_DIR
from ..db import Asset, LibraryItem, ModelConfig, Project, Shot, get_db
from ..director3d_engine import (
    BUILTIN_SCENE_TEMPLATES,
    SHOT_SIZE_PRESETS,
    apply_shot_size,
    build_structured_prompts,
    default_scene_state,
    inspect_screen_layout,
    merge_composition_into_prompt,
    move_element_to_screen_slot,
    normalize_scene_state,
    recommend_export_mode,
    render_scene_reference_png,
)
from ..serializers import serialize_library_item, serialize_shot

router = APIRouter(prefix="/api/director3d", tags=["director3d"])


class SceneStatePayload(BaseModel):
    state: Dict[str, Any]


class ExportDirector3DRequest(BaseModel):
    state: Optional[Dict[str, Any]] = None
    mode: Optional[str] = None  # both | prompt_only | ref_only
    ref_image_base64: Optional[str] = None


class CopySnapshotRequest(BaseModel):
    keep_target_camera: bool = True


class SaveSceneTemplateRequest(BaseModel):
    name: str = Field(..., min_length=1, max_length=120)
    description: str = ""
    tags: str = "3D场景模板"
    state: Dict[str, Any]


class AdjustDirector3DRequest(BaseModel):
    shot_size: Optional[str] = None
    yaw: Optional[float] = None
    pitch: Optional[float] = None
    dist: Optional[float] = None
    focal: Optional[float] = None
    aspect_ratio: Optional[str] = None
    template_id: Optional[str] = None
    character_name: Optional[str] = None
    element_id: Optional[str] = None
    screen_position: Optional[str] = None  # left | center | right
    x: Optional[float] = None
    y: Optional[float] = None
    z: Optional[float] = None
    element_yaw: Optional[float] = None
    scale: Optional[float] = None
    motion_type: Optional[str] = None
    enable_motion_track: Optional[bool] = None
    end_shot_size: Optional[str] = None
    auto_export: bool = True
    export_mode: Optional[str] = None


class BenchmarkRequest(BaseModel):
    count: int = Field(default=4, ge=1, le=6)
    model_config_id: Optional[int] = None


def _pick_default_image_model(db: Session) -> Optional[ModelConfig]:
    return (
        db.query(ModelConfig).filter(ModelConfig.capability == "image", ModelConfig.is_default.is_(True)).first()
        or db.query(ModelConfig).filter(ModelConfig.capability == "image").first()
    )


def _save_png_bytes(png_bytes: bytes, prefix: str = "director3d") -> str:
    d3d_dir = STORAGE_DIR / "director3d"
    d3d_dir.mkdir(parents=True, exist_ok=True)
    fname = f"{prefix}_{uuid.uuid4().hex[:10]}.png"
    out_path = d3d_dir / fname
    out_path.write_bytes(png_bytes)
    return f"/media/director3d/{fname}"


def _decode_data_url_png(b64_str: str) -> Optional[bytes]:
    raw = (b64_str or "").strip()
    if not raw:
        return None
    if "," in raw and raw.startswith("data:"):
        raw = raw.split(",", 1)[1]
    try:
        data = base64.b64decode(raw)
        if len(data) > 128:
            return data
    except Exception:
        return None
    return None


def _get_or_init_shot_state(shot: Shot, project: Project, db: Session) -> Dict[str, Any]:
    raw_txt = getattr(shot, "director_3d_json", "") or ""
    parsed = {}
    if raw_txt and raw_txt.strip() not in ("", "{}"):
        try:
            parsed = json.loads(raw_txt)
        except Exception:
            parsed = {}
    if isinstance(parsed, dict) and parsed.get("elements") is not None and parsed.get("camera"):
        return normalize_scene_state(parsed, aspect_ratio=project.aspect_ratio or "9:16")

    # 首次打开：自动带入项目中的角色资产并结合当前分镜景别
    linked_ids = json.loads(shot.linked_asset_ids_json or "[]")
    chars_q = db.query(Asset).filter(Asset.project_id == project.id, Asset.asset_type == "character")
    all_chars = chars_q.order_by(Asset.id.asc()).all()
    if linked_ids:
        linked_chars = [c for c in all_chars if c.id in linked_ids]
        chars = linked_chars or all_chars
    else:
        chars = all_chars
    char_dicts = [{"id": c.id, "name": c.name} for c in chars]
    state = default_scene_state(aspect_ratio=project.aspect_ratio or "9:16", template_id="indoor", characters=char_dicts)

    # 若分镜已有景别文字，匹配到最近的标准景别
    st_text = shot.shot_type or ""
    for sz in SHOT_SIZE_PRESETS:
        if sz in st_text:
            state = apply_shot_size(state, sz)
            break
    return state


def export_director3d_for_shot(
    shot: Shot,
    project: Project,
    db: Session,
    state: Dict[str, Any],
    mode: Optional[str] = None,
    ref_image_base64: Optional[str] = None,
) -> Dict[str, Any]:
    """核心导出与回填逻辑（供 HTTP 路由、MCP 工具与 AI 导演一句话操控共同调用）。"""
    norm_state = normalize_scene_state(state, aspect_ratio=project.aspect_ratio or "9:16")
    img_cfg = _pick_default_image_model(db)
    rec = recommend_export_mode(img_cfg)
    chosen_mode = mode if mode in ("both", "prompt_only", "ref_only") else norm_state.get("export_mode") or rec["mode"]
    if chosen_mode not in ("both", "prompt_only", "ref_only"):
        chosen_mode = rec["mode"]

    prompts = build_structured_prompts(norm_state)
    norm_state["export_mode"] = chosen_mode
    norm_state["composition_prompt"] = prompts["composition_prompt"]
    norm_state["motion_prompt"] = prompts["motion_prompt"]

    ref_url = getattr(shot, "director_3d_ref_url", "") or ""
    if chosen_mode in ("both", "ref_only"):
        png_bytes = _decode_data_url_png(ref_image_base64 or "")
        if not png_bytes:
            png_bytes = render_scene_reference_png(norm_state)
        ref_url = _save_png_bytes(png_bytes, prefix=f"shot{shot.id}_3d")
        shot.director_3d_ref_url = ref_url
    elif chosen_mode == "prompt_only":
        shot.director_3d_ref_url = ""
        ref_url = ""

    if chosen_mode in ("both", "prompt_only"):
        shot.visual_prompt = merge_composition_into_prompt(shot.visual_prompt or "", prompts["composition_prompt"])

    # 同步分镜景别与运镜描述
    shot.shot_type = norm_state["camera"].get("shot_size") or shot.shot_type or "中景"
    if prompts["motion_prompt"]:
        shot.camera_motion = prompts["motion_prompt"]

    shot.director_3d_json = json.dumps(norm_state, ensure_ascii=False)
    shot.composition_source = "director_3d"
    db.commit()
    db.refresh(shot)

    return {
        "ok": True,
        "shot": serialize_shot(shot),
        "state": norm_state,
        "export_mode": chosen_mode,
        "recommended_mode": rec,
        "composition_source": "director_3d",
        "composition_prompt": prompts["composition_prompt"],
        "motion_prompt": prompts["motion_prompt"],
        "ref_image_url": ref_url,
        "layout": prompts["layout"],
    }


@router.get("/templates")
def list_scene_templates(db: Session = Depends(get_db)):
    custom_rows = (
        db.query(LibraryItem)
        .filter(LibraryItem.asset_type == "scene_3d")
        .order_by(LibraryItem.created_at.desc())
        .all()
    )
    custom = []
    for row in custom_rows:
        try:
            st = json.loads(row.prompt or "{}")
        except Exception:
            st = {}
        custom.append(
            {
                "id": f"lib-{row.id}",
                "library_item_id": row.id,
                "name": row.name,
                "category": row.badge or "资产库模板",
                "description": row.description or "",
                "image_url": row.image_url or "",
                "state": st,
                "is_custom": True,
            }
        )
    return {
        "builtin": BUILTIN_SCENE_TEMPLATES,
        "custom": custom,
        "shot_sizes": list(SHOT_SIZE_PRESETS.keys()),
    }


@router.post("/templates")
def save_scene_template(payload: SaveSceneTemplateRequest, db: Session = Depends(get_db)):
    norm = normalize_scene_state(payload.state)
    png_bytes = render_scene_reference_png(norm)
    thumb_url = _save_png_bytes(png_bytes, prefix="tpl3d")
    item = LibraryItem(
        asset_type="scene_3d",
        name=payload.name.strip(),
        badge="3D场景模板",
        tags=payload.tags.strip() or "3D场景模板",
        description=payload.description.strip() or f"{norm['aspect_ratio']} · {len(norm['elements'])} 个场景元素",
        prompt=json.dumps(norm, ensure_ascii=False),
        image_url=thumb_url,
    )
    db.add(item)
    db.commit()
    db.refresh(item)
    return {"ok": True, "template": serialize_library_item(item), "state": norm}


@router.delete("/templates/{library_item_id}")
def delete_scene_template(library_item_id: int, db: Session = Depends(get_db)):
    item = db.query(LibraryItem).filter(LibraryItem.id == library_item_id, LibraryItem.asset_type == "scene_3d").first()
    if not item:
        raise HTTPException(status_code=404, detail="3D 场景模板不存在")
    db.delete(item)
    db.commit()
    return {"ok": True, "deleted_id": library_item_id}


@router.get("/shots/{shot_id}")
def get_shot_director3d(shot_id: int, db: Session = Depends(get_db)):
    shot = db.query(Shot).filter(Shot.id == shot_id).first()
    if not shot:
        raise HTTPException(status_code=404, detail="分镜不存在")
    project = db.query(Project).filter(Project.id == shot.project_id).first()
    if not project:
        raise HTTPException(status_code=404, detail="项目不存在")

    state = _get_or_init_shot_state(shot, project, db)
    prompts = build_structured_prompts(state)
    rec = recommend_export_mode(_pick_default_image_model(db))

    chars = (
        db.query(Asset)
        .filter(Asset.project_id == project.id, Asset.asset_type.in_(("character", "prop", "scene")))
        .order_by(Asset.id.asc())
        .all()
    )
    all_shots = (
        db.query(Shot)
        .filter(Shot.project_id == project.id)
        .order_by(Shot.order_index.asc(), Shot.id.asc())
        .all()
    )
    return {
        "shot_id": shot.id,
        "project_id": project.id,
        "shot_title": shot.title,
        "order_index": shot.order_index,
        "aspect_ratio": project.aspect_ratio or "9:16",
        "state": state,
        "composition_prompt": prompts["composition_prompt"],
        "motion_prompt": prompts["motion_prompt"],
        "layout": prompts["layout"],
        "recommended_mode": rec,
        "director_3d_ref_url": getattr(shot, "director_3d_ref_url", "") or "",
        "composition_source": getattr(shot, "composition_source", "") or "",
        "project_assets": [
            {"id": a.id, "asset_type": a.asset_type, "name": a.name, "image_url": a.image_url}
            for a in chars
        ],
        "project_shots": [
            {"id": s.id, "order_index": s.order_index, "title": s.title, "shot_type": s.shot_type}
            for s in all_shots
        ],
    }


@router.put("/shots/{shot_id}")
def save_shot_director3d(shot_id: int, payload: SceneStatePayload, db: Session = Depends(get_db)):
    shot = db.query(Shot).filter(Shot.id == shot_id).first()
    if not shot:
        raise HTTPException(status_code=404, detail="分镜不存在")
    project = db.query(Project).filter(Project.id == shot.project_id).first()
    if not project:
        raise HTTPException(status_code=404, detail="项目不存在")

    norm = normalize_scene_state(payload.state, aspect_ratio=project.aspect_ratio or "9:16")
    prompts = build_structured_prompts(norm)
    norm["composition_prompt"] = prompts["composition_prompt"]
    norm["motion_prompt"] = prompts["motion_prompt"]
    shot.director_3d_json = json.dumps(norm, ensure_ascii=False)
    db.commit()
    db.refresh(shot)
    return {
        "ok": True,
        "shot_id": shot.id,
        "state": norm,
        "composition_prompt": prompts["composition_prompt"],
        "motion_prompt": prompts["motion_prompt"],
        "layout": prompts["layout"],
    }


@router.post("/shots/{shot_id}/export")
def export_shot_director3d(
    shot_id: int,
    payload: ExportDirector3DRequest = ExportDirector3DRequest(),
    db: Session = Depends(get_db),
):
    shot = db.query(Shot).filter(Shot.id == shot_id).first()
    if not shot:
        raise HTTPException(status_code=404, detail="分镜不存在")
    project = db.query(Project).filter(Project.id == shot.project_id).first()
    if not project:
        raise HTTPException(status_code=404, detail="项目不存在")

    state = payload.state if payload.state else _get_or_init_shot_state(shot, project, db)
    return export_director3d_for_shot(
        shot=shot,
        project=project,
        db=db,
        state=state,
        mode=payload.mode,
        ref_image_base64=payload.ref_image_base64,
    )


@router.post("/shots/{shot_id}/copy-to/{target_shot_id}")
def copy_snapshot_to_shot(
    shot_id: int,
    target_shot_id: int,
    payload: CopySnapshotRequest = CopySnapshotRequest(),
    db: Session = Depends(get_db),
):
    src = db.query(Shot).filter(Shot.id == shot_id).first()
    dst = db.query(Shot).filter(Shot.id == target_shot_id).first()
    if not src or not dst:
        raise HTTPException(status_code=404, detail="源分镜或目标分镜不存在")
    project = db.query(Project).filter(Project.id == dst.project_id).first()
    if not project:
        raise HTTPException(status_code=404, detail="项目不存在")

    src_state = _get_or_init_shot_state(src, project, db)
    dst_state = _get_or_init_shot_state(dst, project, db)

    new_state = deepcopy(src_state)
    # 保证多镜头构图连续：默认只复用站位与场景元素，保留目标镜头独立机位（可后续自由切换机位）
    if payload.keep_target_camera:
        new_state["camera"] = deepcopy(dst_state["camera"])
        new_state["motion_track"] = deepcopy(dst_state["motion_track"])

    prompts = build_structured_prompts(new_state)
    new_state["composition_prompt"] = prompts["composition_prompt"]
    new_state["motion_prompt"] = prompts["motion_prompt"]
    dst.director_3d_json = json.dumps(new_state, ensure_ascii=False)
    db.commit()
    db.refresh(dst)
    return {
        "ok": True,
        "source_shot_id": src.id,
        "target_shot_id": dst.id,
        "keep_target_camera": payload.keep_target_camera,
        "state": new_state,
        "layout": prompts["layout"],
    }


@router.post("/shots/{shot_id}/adjust")
def adjust_shot_director3d(shot_id: int, payload: AdjustDirector3DRequest, db: Session = Depends(get_db)):
    """供 MCP 工具与智能体一句话操控调用：修改景别/机位/人物站位/运镜并按需自动导出回填。"""
    shot = db.query(Shot).filter(Shot.id == shot_id).first()
    if not shot:
        raise HTTPException(status_code=404, detail="分镜不存在")
    project = db.query(Project).filter(Project.id == shot.project_id).first()
    if not project:
        raise HTTPException(status_code=404, detail="项目不存在")

    if payload.template_id:
        chars = [
            {"id": a.id, "name": a.name}
            for a in db.query(Asset).filter(Asset.project_id == project.id, Asset.asset_type == "character").all()
        ]
        state = default_scene_state(
            aspect_ratio=payload.aspect_ratio or project.aspect_ratio or "9:16",
            template_id=payload.template_id,
            characters=chars,
        )
    else:
        state = _get_or_init_shot_state(shot, project, db)

    if payload.aspect_ratio in ("16:9", "9:16"):
        state["aspect_ratio"] = payload.aspect_ratio

    # 1. 景别预设
    if payload.shot_size:
        if payload.shot_size not in SHOT_SIZE_PRESETS:
            raise HTTPException(status_code=400, detail=f"不支持的景别：{payload.shot_size}，可选：{', '.join(SHOT_SIZE_PRESETS.keys())}")
        state = apply_shot_size(state, payload.shot_size)

    # 2. 机位精细参数
    cam = state["camera"]
    if payload.yaw is not None:
        cam["yaw"] = round(float(payload.yaw), 2)
    if payload.pitch is not None:
        cam["pitch"] = round(float(payload.pitch), 2)
    if payload.dist is not None:
        cam["dist"] = round(float(payload.dist), 2)
    if payload.focal is not None:
        cam["focal"] = round(float(payload.focal), 1)

    # 3. 移动/旋转/缩放目标人物或元素
    wants_move = any(
        v is not None
        for v in (payload.screen_position, payload.x, payload.y, payload.z, payload.element_yaw, payload.scale)
    )
    moved_el = None
    if wants_move:
        elements = state.get("elements") or []
        if payload.element_id:
            moved_el = next((e for e in elements if e["id"] == payload.element_id), None)
        if not moved_el and payload.character_name:
            moved_el = next((e for e in elements if payload.character_name in str(e.get("name", ""))), None)
        if not moved_el:
            moved_el = next((e for e in elements if e.get("kind") == "character"), None)
        if not moved_el and elements:
            moved_el = elements[0]
        if moved_el:
            if payload.screen_position in ("left", "center", "right"):
                move_element_to_screen_slot(state, moved_el, payload.screen_position)
            if payload.x is not None:
                moved_el["x"] = round(float(payload.x), 2)
            if payload.y is not None:
                moved_el["y"] = round(float(payload.y), 2)
            if payload.z is not None:
                moved_el["z"] = round(float(payload.z), 2)
            if payload.element_yaw is not None:
                moved_el["yaw"] = round(float(payload.element_yaw), 1)
            if payload.scale is not None:
                moved_el["scale"] = round(float(payload.scale), 2)

    # 4. 运镜轨迹设置
    if payload.motion_type is not None or payload.enable_motion_track is not None or payload.end_shot_size:
        mt = state["motion_track"]
        mt["enabled"] = True if payload.enable_motion_track is None else bool(payload.enable_motion_track)
        if payload.motion_type:
            mt["motion_type"] = payload.motion_type
        mt["start_camera"] = deepcopy(state["camera"])
        end_cam = deepcopy(state["camera"])
        if payload.end_shot_size and payload.end_shot_size in SHOT_SIZE_PRESETS:
            tmp = apply_shot_size(state, payload.end_shot_size)
            end_cam = tmp["camera"]
        elif mt["motion_type"] == "推":
            end_cam["dist"] = round(max(1.2, end_cam["dist"] - 1.2), 2)
        elif mt["motion_type"] == "拉":
            end_cam["dist"] = round(min(15.0, end_cam["dist"] + 1.5), 2)
        elif mt["motion_type"] == "环绕":
            end_cam["yaw"] = round(end_cam["yaw"] + 35.0, 2)
        elif mt["motion_type"] == "摇":
            end_cam["yaw"] = round(end_cam["yaw"] + 22.0, 2)
        elif mt["motion_type"] == "移":
            end_cam["target_x"] = round(end_cam["target_x"] + 0.9, 2)
        mt["end_camera"] = end_cam

    state = normalize_scene_state(state, aspect_ratio=state["aspect_ratio"])

    if payload.auto_export:
        res = export_director3d_for_shot(
            shot=shot,
            project=project,
            db=db,
            state=state,
            mode=payload.export_mode,
        )
        res["moved_element"] = moved_el
        return res

    prompts = build_structured_prompts(state)
    state["composition_prompt"] = prompts["composition_prompt"]
    state["motion_prompt"] = prompts["motion_prompt"]
    shot.director_3d_json = json.dumps(state, ensure_ascii=False)
    db.commit()
    db.refresh(shot)
    return {
        "ok": True,
        "shot": serialize_shot(shot),
        "state": state,
        "composition_prompt": prompts["composition_prompt"],
        "motion_prompt": prompts["motion_prompt"],
        "layout": inspect_screen_layout(state),
        "moved_element": moved_el,
    }


@router.post("/shots/{shot_id}/ab-benchmark")
async def run_director3d_ab_benchmark(shot_id: int, payload: BenchmarkRequest, db: Session = Depends(get_db)):
    """验收辅助接口：对同一分镜分别用「纯文字提示词」与「3D 导演台导出」各生成 N 张首帧供对比。"""
    import re
    from ..providers import generate_image_with_model

    shot = db.query(Shot).filter(Shot.id == shot_id).first()
    if not shot:
        raise HTTPException(status_code=404, detail="分镜不存在")
    project = db.query(Project).filter(Project.id == shot.project_id).first()
    if not project:
        raise HTTPException(status_code=404, detail="项目不存在")

    img_cfg = (
        db.query(ModelConfig).filter(ModelConfig.id == payload.model_config_id).first()
        if payload.model_config_id
        else _pick_default_image_model(db)
    )
    state = _get_or_init_shot_state(shot, project, db)
    exported = export_director3d_for_shot(shot, project, db, state, mode="both")
    plain_prompt = re.sub(r"【3D导演台构图】[^。]*。?\s*", "", shot.visual_prompt or "").strip() or shot.dialogue or shot.title
    d3d_prompt = f"{exported['composition_prompt']} {plain_prompt}"

    plain_urls: List[str] = []
    d3d_urls: List[str] = []
    for idx in range(payload.count):
        u_plain = await generate_image_with_model(
            prompt=plain_prompt,
            title=f"{shot.title}-纯文字#{idx + 1}",
            subtitle=shot.dialogue,
            badge="纯文字对比",
            style_name=project.selected_style,
            style_prompt=project.style_prompt,
            aspect_ratio=state["aspect_ratio"],
            model_cfg=img_cfg,
        )
        plain_urls.append(u_plain)
        u_3d = await generate_image_with_model(
            prompt=d3d_prompt,
            title=f"{shot.title}-3D导演台#{idx + 1}",
            subtitle=shot.dialogue,
            badge="3D导演台",
            style_name=project.selected_style,
            style_prompt=project.style_prompt,
            aspect_ratio=state["aspect_ratio"],
            model_cfg=img_cfg,
            ref_image_rel_url=exported["ref_image_url"],
        )
        d3d_urls.append(u_3d)

    return {
        "ok": True,
        "shot_id": shot.id,
        "model_name": getattr(img_cfg, "model_name", "demo-image") if img_cfg else "demo-image",
        "count": payload.count,
        "director_3d_ref_url": exported["ref_image_url"],
        "plain_prompt": plain_prompt,
        "director_3d_prompt": d3d_prompt,
        "plain_results": plain_urls,
        "director_3d_results": d3d_urls,
    }
