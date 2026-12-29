import asyncio
from collections import deque
import json
import uuid
from pathlib import Path
from typing import Any, Dict, List, Optional

from fastapi import APIRouter, Depends, File, Form, HTTPException, UploadFile
from sqlalchemy.orm import Session

from ..config import (
    ALLOWED_AUDIO_EXTS,
    ALLOWED_IMAGE_EXTS,
    ALLOWED_VIDEO_EXTS,
    MAX_UPLOAD_MB,
    STORAGE_DIR,
)
from ..db import Asset, CanvasMeta, ExportJob, ModelConfig, Project, Shot, WorkflowTemplate, get_db
from ..providers import (
    _is_demo,
    generate_image_with_model,
    render_demo_grid_image,
    split_grid_cell_image,
)
from ..schemas import (
    AssetGenerateRequest,
    CanvasEdgeDeleteRequest,
    CanvasEdgeRequest,
    CanvasGroupsSaveRequest,
    CanvasPositionsRequest,
    CanvasQuickNodeRequest,
    CanvasRunDownstreamRequest,
    CanvasWritebackShotRequest,
    ExtrapolateFrameRequest,
    FreeCanvasSaveRequest,
    GridGenerateRequest,
    GridSplitRequest,
    WorkflowTemplateCreate,
)
from ..serializers import serialize_asset, serialize_shot
from .assets import (
    _pick_model,
    _push_history,
    generate_asset,
    generate_shot_image,
    generate_shot_video,
)

router = APIRouter(prefix="/api", tags=["canvas"])


def _get_or_create_meta(db: Session, project_id: int) -> CanvasMeta:
    meta = db.query(CanvasMeta).filter(CanvasMeta.project_id == project_id).first()
    if not meta:
        meta = CanvasMeta(project_id=project_id, node_positions_json="{}", custom_edges_json="[]", groups_json="[]")
        db.add(meta)
        db.flush()
    return meta


def _save_node_pos(meta: CanvasMeta, node_id: str, x: float, y: float) -> None:
    pos = json.loads(meta.node_positions_json or "{}")
    pos[node_id] = {"x": float(x), "y": float(y)}
    meta.node_positions_json = json.dumps(pos, ensure_ascii=False)


def _append_custom_edge(meta: CanvasMeta, source: str, target: str) -> Dict[str, Any]:
    edges = json.loads(getattr(meta, "custom_edges_json", "[]") or "[]")
    if not isinstance(edges, list):
        edges = []
    for e in edges:
        if e.get("source") == source and e.get("target") == target:
            return e
    new_edge = {
        "id": f"ce-{uuid.uuid4().hex[:8]}",
        "source": source,
        "target": target,
        "animated": True,
        "data": {"custom": True},
    }
    edges.append(new_edge)
    meta.custom_edges_json = json.dumps(edges, ensure_ascii=False)
    return new_edge


def _build_canvas_payload(project_id: int, db: Session) -> Dict[str, Any]:
    p = db.query(Project).filter(Project.id == project_id).first()
    if not p:
        raise HTTPException(status_code=404, detail="项目不存在")

    assets = db.query(Asset).filter(Asset.project_id == project_id).order_by(Asset.id.asc()).all()
    shots = db.query(Shot).filter(Shot.project_id == project_id).order_by(Shot.order_index.asc(), Shot.id.asc()).all()
    latest_export = (
        db.query(ExportJob)
        .filter(ExportJob.project_id == project_id, ExportJob.status == "done")
        .order_by(ExportJob.id.desc())
        .first()
    )
    meta = db.query(CanvasMeta).filter(CanvasMeta.project_id == project_id).first()
    saved_pos = json.loads(meta.node_positions_json or "{}") if meta else {}
    custom_edges = json.loads(getattr(meta, "custom_edges_json", "[]") or "[]") if meta else []
    groups = json.loads(getattr(meta, "groups_json", "[]") or "[]") if meta else []

    def _pos(node_id: str, default_x: float, default_y: float):
        if node_id in saved_pos:
            return {"x": saved_pos[node_id]["x"], "y": saved_pos[node_id]["y"]}
        return {"x": default_x, "y": default_y}

    nodes: List[Dict[str, Any]] = []
    edges: List[Dict[str, Any]] = []
    edge_pairs = set()

    def _add_edge(edge_obj: Dict[str, Any]):
        pair = (edge_obj.get("source"), edge_obj.get("target"))
        if pair not in edge_pairs and pair[0] and pair[1]:
            edge_pairs.add(pair)
            edges.append(edge_obj)

    # 先放入工作流打组背景框（层级置底，方便拖拽与视觉归类）
    for g in groups:
        gid = g.get("id")
        if not gid:
            continue
        nodes.append(
            {
                "id": gid,
                "type": "groupNode",
                "position": _pos(gid, float(g.get("x", 340)), float(g.get("y", 20))),
                "zIndex": -1,
                "style": {
                    "width": float(g.get("width", 660)),
                    "height": float(g.get("height", 380)),
                },
                "data": {
                    "kind": "group",
                    "label": g.get("label") or "工作流模板组",
                    "color": g.get("color") or "sky",
                    "nodeIds": g.get("node_ids") or g.get("nodeIds") or [],
                },
            }
        )

    # 第1列：剧本节点 + 画风节点
    nodes.append(
        {
            "id": "script-main",
            "type": "studioNode",
            "position": _pos("script-main", 40, 120),
            "data": {
                "kind": "script",
                "title": p.script_title or "提词器大字稿",
                "badge": "剧本原文",
                "subtitle": (p.raw_script or "暂未上传文案")[:110],
                "status": "done" if p.raw_script else "idle",
            },
        }
    )
    nodes.append(
        {
            "id": "style-lock",
            "type": "studioNode",
            "position": _pos("style-lock", 40, 380),
            "data": {
                "kind": "style",
                "title": p.selected_style or "未确认画风",
                "badge": f"比例 {p.aspect_ratio}",
                "subtitle": p.style_prompt or "请在右侧选择并确认画风，保证全片一致。",
                "status": "done" if p.style_confirmed else "idle",
            },
        }
    )
    _add_edge({"id": "e-script-style", "source": "script-main", "target": "style-lock", "animated": True})

    # 第2列：角色/场景/道具 + 自由编排节点（文本/图片/视频/音频/3D机位/四九宫格）
    col2_types = ("character", "scene", "prop", "image", "video", "text", "audio", "camera3d", "storyboard_grid")
    col2_assets = [a for a in assets if a.asset_type in col2_types]
    for idx, a in enumerate(col2_assets):
        nid = f"asset-{a.id}"
        default_x = a.canvas_x if a.has_custom_pos else (380 + (idx % 2) * 310)
        default_y = a.canvas_y if a.has_custom_pos else (40 + (idx // 2) * 290)
        grid_size = 9 if "九宫格" in (a.badge or "") else 4
        nodes.append(
            {
                "id": nid,
                "type": "studioNode",
                "position": _pos(nid, default_x, default_y),
                "data": {
                    "kind": a.asset_type,
                    "entityId": a.id,
                    "title": a.name,
                    "badge": a.badge or a.asset_type,
                    "subtitle": a.description or a.prompt,
                    "prompt": a.prompt,
                    "imageUrl": a.image_url,
                    "turnaroundUrl": getattr(a, "turnaround_url", "") or "",
                    "mediaUrl": a.media_url,
                    "voiceName": getattr(a, "voice_name", "") or "",
                    "gridSize": grid_size,
                    "status": a.status,
                },
            }
        )
        if a.asset_type in ("character", "scene", "prop"):
            _add_edge({"id": f"e-style-{nid}", "source": "style-lock", "target": nid})

    # 第3列：分镜首帧节点；第4列：分镜视频/配音节点
    for idx, s in enumerate(shots):
        y = 40 + idx * 270
        img_nid = f"shot-img-{s.id}"
        vid_nid = f"shot-vid-{s.id}"
        nodes.append(
            {
                "id": img_nid,
                "type": "studioNode",
                "position": _pos(img_nid, 1080, y),
                "data": {
                    "kind": "shot_image",
                    "entityId": s.id,
                    "title": f"{s.title} · 首帧图",
                    "badge": f"{s.shot_type} · {s.duration_sec}s",
                    "subtitle": s.dialogue or s.visual_prompt,
                    "dialogue": s.dialogue or "",
                    "prompt": s.visual_prompt,
                    "imageUrl": s.image_url,
                    "status": s.image_status,
                },
            }
        )
        nodes.append(
            {
                "id": vid_nid,
                "type": "studioNode",
                "position": _pos(vid_nid, 1440, y),
                "data": {
                    "kind": "shot_video",
                    "entityId": s.id,
                    "title": f"{s.title} · 视频",
                    "badge": "图生视频" if s.image_url else "文生视频",
                    "subtitle": f"配音：{'已生成' if s.audio_url else '待生成'} | 运镜：{s.camera_motion}",
                    "dialogue": s.dialogue or "",
                    "prompt": s.visual_prompt,
                    "imageUrl": s.image_url,
                    "mediaUrl": s.video_url,
                    "audioUrl": s.audio_url,
                    "status": s.video_status,
                },
            }
        )

        linked = json.loads(s.linked_asset_ids_json or "[]")
        for aid in linked:
            _add_edge({"id": f"e-a{aid}-{img_nid}", "source": f"asset-{aid}", "target": img_nid})
        if not linked:
            _add_edge({"id": f"e-style-{img_nid}", "source": "style-lock", "target": img_nid})

        _add_edge({"id": f"e-{img_nid}-{vid_nid}", "source": img_nid, "target": vid_nid, "animated": s.video_status == "running"})
        _add_edge({"id": f"e-{vid_nid}-export", "source": vid_nid, "target": "export-final"})

    # 第5列：一键成片输出节点
    export_y = max(160, (len(shots) * 270) / 2 - 110) if shots else 180
    nodes.append(
        {
            "id": "export-final",
            "type": "studioNode",
            "position": _pos("export-final", 1820, export_y),
            "data": {
                "kind": "export",
                "title": "一键剪辑成片",
                "badge": latest_export.resolution if latest_export else "MP4 合成",
                "subtitle": (
                    f"已完成成片：{latest_export.duration_sec:.1f}s，可点击预览或下载"
                    if latest_export
                    else f"汇集 {len(shots)} 个分镜，点击即可合成 MP4"
                ),
                "mediaUrl": latest_export.output_url if latest_export else "",
                "status": "done" if latest_export else "idle",
            },
        }
    )

    # 合并用户手动拉线（仅保留两端节点仍存在的连线）
    valid_ids = {n["id"] for n in nodes}
    for ce in custom_edges:
        src, tgt = ce.get("source"), ce.get("target")
        if src in valid_ids and tgt in valid_ids:
            _add_edge(ce)

    return {"nodes": nodes, "edges": edges, "groups": groups}


@router.get("/projects/{project_id}/canvas")
def get_canvas_graph(project_id: int, db: Session = Depends(get_db)):
    return _build_canvas_payload(project_id, db)


@router.post("/projects/{project_id}/canvas/positions")
def save_canvas_positions(
    project_id: int,
    payload: CanvasPositionsRequest,
    db: Session = Depends(get_db),
):
    meta = _get_or_create_meta(db, project_id)
    cur = json.loads(meta.node_positions_json or "{}")
    cur.update(payload.positions)
    meta.node_positions_json = json.dumps(cur, ensure_ascii=False)
    # 若拖动的是分组框，同步更新分组坐标
    groups = json.loads(getattr(meta, "groups_json", "[]") or "[]")
    changed_g = False
    for g in groups:
        gid = g.get("id")
        if gid and gid in payload.positions:
            g["x"] = payload.positions[gid]["x"]
            g["y"] = payload.positions[gid]["y"]
            changed_g = True
    if changed_g:
        meta.groups_json = json.dumps(groups, ensure_ascii=False)
    db.commit()
    return {"ok": True}


@router.post("/projects/{project_id}/canvas/reset-layout")
def reset_canvas_layout(project_id: int, db: Session = Depends(get_db)):
    meta = db.query(CanvasMeta).filter(CanvasMeta.project_id == project_id).first()
    if meta:
        meta.node_positions_json = "{}"
        db.commit()
    return {"ok": True}


@router.post("/projects/{project_id}/canvas/edges")
def create_canvas_edge(
    project_id: int,
    payload: CanvasEdgeRequest,
    db: Session = Depends(get_db),
):
    """用户鼠标自由拉线连接画布节点：上游参考图/提示词会自动关联到下游分镜或资产节点。"""
    p = db.query(Project).filter(Project.id == project_id).first()
    if not p:
        raise HTTPException(status_code=404, detail="项目不存在")
    if payload.source == payload.target:
        raise HTTPException(status_code=400, detail="不能把节点连到自己身上")

    meta = _get_or_create_meta(db, project_id)
    edge = _append_custom_edge(meta, payload.source, payload.target)

    # 若将资产节点（含角色/场景/3D机位/切图）连线到分镜首帧或视频，自动写入分镜关联资产列表
    if payload.source.startswith("asset-") and (
        payload.target.startswith("shot-img-") or payload.target.startswith("shot-vid-")
    ):
        try:
            aid = int(payload.source.split("-", 1)[1])
            sid = int(payload.target.rsplit("-", 1)[1])
            shot = db.query(Shot).filter(Shot.id == sid, Shot.project_id == project_id).first()
            if shot:
                linked = json.loads(shot.linked_asset_ids_json or "[]")
                if aid not in linked:
                    linked.append(aid)
                    shot.linked_asset_ids_json = json.dumps(linked, ensure_ascii=False)
        except Exception:
            pass

    db.commit()
    return {"ok": True, "edge": edge}


@router.post("/projects/{project_id}/canvas/edges/delete")
def delete_canvas_edge(
    project_id: int,
    payload: CanvasEdgeDeleteRequest,
    db: Session = Depends(get_db),
):
    meta = _get_or_create_meta(db, project_id)
    edges = json.loads(getattr(meta, "custom_edges_json", "[]") or "[]")
    target_edge = next((e for e in edges if e.get("id") == payload.edge_id), None)
    edges = [e for e in edges if e.get("id") != payload.edge_id]
    meta.custom_edges_json = json.dumps(edges, ensure_ascii=False)

    # 若删的是资产 -> 分镜关联线，同步取消关联
    src = target_edge.get("source", "") if target_edge else ""
    tgt = target_edge.get("target", "") if target_edge else ""
    if not src and payload.edge_id.startswith("e-a") and "-shot-img-" in payload.edge_id:
        parts = payload.edge_id.split("-shot-img-")
        src = f"asset-{parts[0][3:]}"
        tgt = f"shot-img-{parts[1]}"
    if src.startswith("asset-") and (tgt.startswith("shot-img-") or tgt.startswith("shot-vid-")):
        try:
            aid = int(src.split("-", 1)[1])
            sid = int(tgt.rsplit("-", 1)[1])
            shot = db.query(Shot).filter(Shot.id == sid, Shot.project_id == project_id).first()
            if shot:
                linked = [x for x in json.loads(shot.linked_asset_ids_json or "[]") if x != aid]
                shot.linked_asset_ids_json = json.dumps(linked, ensure_ascii=False)
        except Exception:
            pass

    db.commit()
    return {"ok": True}


@router.post("/projects/{project_id}/canvas/quick-node")
def create_quick_canvas_node(
    project_id: int,
    payload: CanvasQuickNodeRequest,
    db: Session = Depends(get_db),
):
    """双击画布空白处或底部工具坞一键新建积木节点（文本 / 图片 / 视频 / 音频 / 3D机位 / 选镜宫格 / 分镜）。"""
    p = db.query(Project).filter(Project.id == project_id).first()
    if not p:
        raise HTTPException(status_code=404, detail="项目不存在")
    meta = _get_or_create_meta(db, project_id)

    kind = (payload.asset_type or "text").strip()
    if kind == "shot":
        cnt = db.query(Shot).filter(Shot.project_id == project_id).count()
        s = Shot(
            project_id=project_id,
            order_index=cnt + 1,
            title=payload.name.strip() or f"分镜 {cnt + 1:02d}",
            shot_type="中景",
            duration_sec=4.0,
            dialogue=payload.prompt.strip() or "新镜头台词",
            visual_prompt=payload.prompt.strip() or "电影感中景画面",
            camera_motion="缓慢推近",
        )
        db.add(s)
        db.commit()
        db.refresh(s)
        _save_node_pos(meta, f"shot-img-{s.id}", payload.x, payload.y)
        _save_node_pos(meta, f"shot-vid-{s.id}", payload.x + 340, payload.y)
        db.commit()
        return {"node_id": f"shot-img-{s.id}", "shot": serialize_shot(s)}

    label_map = {
        "text": ("提示词文本", "文本积木"),
        "image": ("画面参考图", "图片节点"),
        "video": ("动态视频片段", "视频节点"),
        "audio": ("音频素材", "音频节点"),
        "camera3d": ("3D 机位构图", "3D机位取景"),
        "storyboard_grid": ("四宫格选镜", "四宫格选镜"),
    }
    def_name, badge = label_map.get(kind, ("自由节点", kind))
    a = Asset(
        project_id=project_id,
        asset_type=kind if kind in label_map else "image",
        name=payload.name.strip() or def_name,
        badge=badge,
        description=payload.prompt.strip() or f"在画布上创建的{badge}，可自由连线传递给下游节点",
        prompt=payload.prompt.strip(),
        status="done" if kind == "text" else "idle",
        canvas_x=payload.x,
        canvas_y=payload.y,
        has_custom_pos=True,
    )
    db.add(a)
    db.commit()
    db.refresh(a)
    nid = f"asset-{a.id}"
    _save_node_pos(meta, nid, payload.x, payload.y)
    db.commit()
    return {"node_id": nid, "asset": serialize_asset(a)}


@router.post("/projects/{project_id}/canvas/drop-file")
async def drop_file_to_canvas(
    project_id: int,
    file: UploadFile = File(...),
    x: float = Form(420.0),
    y: float = Form(180.0),
    db: Session = Depends(get_db),
):
    """直接将本地图片/视频/音频/脚本文档（TXT/MD/DOCX/PDF）拖进无限画布，自动落点为节点。"""
    p = db.query(Project).filter(Project.id == project_id).first()
    if not p:
        raise HTTPException(status_code=404, detail="项目不存在")

    ext = Path(file.filename or ".png").suffix.lower()
    if ext in (".txt", ".md", ".docx", ".pdf"):
        raw_bytes = await file.read(MAX_UPLOAD_MB * 1024 * 1024 + 1)
        if len(raw_bytes) > MAX_UPLOAD_MB * 1024 * 1024:
            raise HTTPException(status_code=413, detail=f"文件超过大小限制（最大 {MAX_UPLOAD_MB} MB）")

        extracted = ""
        if ext in (".txt", ".md"):
            for enc in ("utf-8-sig", "utf-8", "gb18030"):
                try:
                    extracted = raw_bytes.decode(enc)
                    break
                except UnicodeDecodeError:
                    continue
        elif ext == ".docx":
            try:
                import io
                from docx import Document

                doc = Document(io.BytesIO(raw_bytes))
                extracted = "\n".join(par.text.strip() for par in doc.paragraphs if par.text.strip())
            except Exception as exc:
                raise HTTPException(status_code=400, detail=f"读取 DOCX 文档失败：{exc}")
        elif ext == ".pdf":
            import io

            pdf_text = ""
            try:
                from pypdf import PdfReader

                reader = PdfReader(io.BytesIO(raw_bytes))
                pdf_text = "\n".join((page.extract_text() or "").strip() for page in reader.pages)
            except ImportError:
                try:
                    import fitz  # type: ignore

                    doc = fitz.open(stream=raw_bytes, filetype="pdf")
                    pdf_text = "\n".join(page.get_text().strip() for page in doc)
                except ImportError:
                    raise HTTPException(
                        status_code=400,
                        detail="当前环境暂未安装 PDF 文字解析组件，建议先另存为 TXT / DOCX 再拖入，或直接复制文字点「+ 写剧情」粘贴。",
                    )
            except Exception as exc:
                raise HTTPException(status_code=400, detail=f"读取 PDF 失败：{exc}")
            extracted = pdf_text.strip()
            if not extracted:
                raise HTTPException(status_code=400, detail="这个 PDF 里没有可提取的文字（可能是扫描图片版），建议直接粘贴剧情或改用 TXT/DOCX。")

        extracted = extracted.strip()
        if not extracted:
            raise HTTPException(status_code=400, detail="文档内容为空，换一个有文字的剧本文件试试吧")
        clipped = extracted[:3000]
        a = Asset(
            project_id=project_id,
            asset_type="text",
            name=Path(file.filename or "拖入剧本").stem[:60],
            badge="拖入剧本",
            description=clipped[:140],
            prompt=clipped,
            status="done",
            canvas_x=x,
            canvas_y=y,
            has_custom_pos=True,
        )
        db.add(a)
        db.commit()
        db.refresh(a)
        meta = _get_or_create_meta(db, project_id)
        _save_node_pos(meta, f"asset-{a.id}", x, y)
        db.commit()
        return {"node_id": f"asset-{a.id}", "asset": serialize_asset(a)}

    if ext in ALLOWED_IMAGE_EXTS:
        subdir, kind, badge = "images", "image", "拖入图片"
    elif ext in ALLOWED_VIDEO_EXTS:
        subdir, kind, badge = "videos", "video", "拖入视频"
    elif ext in ALLOWED_AUDIO_EXTS:
        subdir, kind, badge = "audio", "audio", "拖入音频"
    else:
        raise HTTPException(status_code=400, detail=f"暂不支持拖入「{ext}」格式，请拖入图片、视频、音频或 TXT/MD/DOCX/PDF 文档")

    filename = f"drop_{uuid.uuid4().hex[:12]}{ext}"
    out_path = STORAGE_DIR / subdir / filename
    max_bytes = MAX_UPLOAD_MB * 1024 * 1024
    total = 0
    try:
        with out_path.open("wb") as fp:
            while True:
                chunk = await file.read(1024 * 1024)
                if not chunk:
                    break
                total += len(chunk)
                if total > max_bytes:
                    raise HTTPException(status_code=413, detail=f"文件超过大小限制（最大 {MAX_UPLOAD_MB} MB）")
                fp.write(chunk)
    except HTTPException:
        out_path.unlink(missing_ok=True)
        raise

    rel_url = f"/media/{subdir}/{filename}"
    a = Asset(
        project_id=project_id,
        asset_type=kind,
        name=Path(file.filename or "本地素材").stem[:60],
        badge=badge,
        description=f"拖入自本地：{file.filename}",
        prompt=Path(file.filename or "").stem,
        image_url=rel_url if kind == "image" else "",
        media_url=rel_url if kind in ("video", "audio") else "",
        status="done",
        canvas_x=x,
        canvas_y=y,
        has_custom_pos=True,
    )
    db.add(a)
    db.commit()
    db.refresh(a)
    meta = _get_or_create_meta(db, project_id)
    _save_node_pos(meta, f"asset-{a.id}", x, y)
    db.commit()
    return {"node_id": f"asset-{a.id}", "asset": serialize_asset(a)}


@router.post("/projects/{project_id}/canvas/groups")
def save_canvas_groups(
    project_id: int,
    payload: CanvasGroupsSaveRequest,
    db: Session = Depends(get_db),
):
    meta = _get_or_create_meta(db, project_id)
    groups_data = [g.model_dump() for g in payload.groups]
    meta.groups_json = json.dumps(groups_data, ensure_ascii=False)
    pos = json.loads(meta.node_positions_json or "{}")
    for g in groups_data:
        pos[g["id"]] = {"x": g["x"], "y": g["y"]}
    meta.node_positions_json = json.dumps(pos, ensure_ascii=False)
    db.commit()
    return {"ok": True, "groups": groups_data}


@router.post("/projects/{project_id}/canvas/grid-generate")
async def generate_canvas_grid(
    project_id: int,
    payload: GridGenerateRequest,
    db: Session = Depends(get_db),
):
    """四宫格/九宫格低成本一次选镜：单次出图生成 4 或 9 个不同景别/推演画面，选中后本地无损裁切。"""
    p = db.query(Project).filter(Project.id == project_id).first()
    if not p:
        raise HTTPException(status_code=404, detail="项目不存在")

    grid_size = 9 if payload.grid_size == 9 else 4
    img_cfg = _pick_model(db, "image", payload.model_config_id)
    base_prompt = (payload.prompt or p.raw_script[:120] or "短剧关键冲突场景").strip()
    layout_desc = "3x3 九宫格" if grid_size == 9 else "2x2 四宫格"
    grid_prompt = (
        f"专业影视分镜故事板 {layout_desc}（等分无白边画面矩阵），围绕同一场景和同一主角展示连续变化的镜头景别与情绪推进"
        f"（远景建立、中景互动、近景情绪特写、3秒后动作推进），人物五官服装保持一致，高清晰度。剧情内容：{base_prompt}"
    )

    try:
        if _is_demo(img_cfg):
            url = await asyncio.to_thread(
                render_demo_grid_image,
                payload.title or f"{layout_desc}选镜",
                base_prompt,
                p.selected_style or "现实悬疑冷调风",
                p.aspect_ratio or "9:16",
                grid_size,
            )
        else:
            url = await generate_image_with_model(
                prompt=grid_prompt,
                title=payload.title or f"{layout_desc}选镜",
                subtitle=base_prompt,
                badge=f"{layout_desc}选镜",
                style_name=p.selected_style or "",
                style_prompt=p.style_prompt or "",
                aspect_ratio="1:1",
                model_cfg=img_cfg,
                ref_image_rel_url=payload.ref_image_url,
                ref_image_rel_urls=payload.ref_image_urls,
            )
    except Exception as exc:
        raise HTTPException(status_code=500, detail=f"生成{layout_desc}失败：{exc}")

    target_asset = None
    if payload.target_asset_id:
        target_asset = (
            db.query(Asset)
            .filter(Asset.id == payload.target_asset_id, Asset.project_id == project_id)
            .first()
        )

    if target_asset:
        target_asset.name = payload.title.strip() or target_asset.name or ("九宫格选镜板" if grid_size == 9 else "四宫格选镜板")
        target_asset.badge = "九宫格选镜" if grid_size == 9 else "四宫格选镜"
        target_asset.description = f"点选任意一格可本地无损裁切为独立首帧（0 额外算力）｜{base_prompt[:60]}"
        target_asset.prompt = base_prompt
        target_asset.image_history_json = _push_history(
            getattr(target_asset, "image_history_json", "[]"),
            url,
            target_asset.image_url,
            label=f"{layout_desc}重绘",
        )
        target_asset.image_url = url
        target_asset.status = "done"
        db.commit()
        db.refresh(target_asset)
        return {"node_id": f"asset-{target_asset.id}", "asset": serialize_asset(target_asset)}

    x = float(payload.canvas_x if payload.canvas_x is not None else 740.0)
    y = float(payload.canvas_y if payload.canvas_y is not None else 120.0)
    a = Asset(
        project_id=project_id,
        asset_type="storyboard_grid",
        name=payload.title.strip() or ("九宫格选镜板" if grid_size == 9 else "四宫格选镜板"),
        badge="九宫格选镜" if grid_size == 9 else "四宫格选镜",
        description=f"点选任意一格可本地无损裁切为独立首帧（0 额外算力）｜{base_prompt[:60]}",
        prompt=base_prompt,
        image_url=url,
        image_history_json=_push_history("[]", url, label=f"{layout_desc}"),
        status="done",
        canvas_x=x,
        canvas_y=y,
        has_custom_pos=True,
    )
    db.add(a)
    db.commit()
    db.refresh(a)

    meta = _get_or_create_meta(db, project_id)
    nid = f"asset-{a.id}"
    _save_node_pos(meta, nid, x, y)
    if payload.source_node_id:
        _append_custom_edge(meta, payload.source_node_id, nid)
    db.commit()
    return {"node_id": nid, "asset": serialize_asset(a)}


@router.post("/projects/{project_id}/canvas/split-grid/{asset_id}")
async def split_canvas_grid(
    project_id: int,
    asset_id: int,
    payload: GridSplitRequest,
    db: Session = Depends(get_db),
):
    """从四宫格/九宫格原图中本地裁切出选中的分镜格，创建新节点或直接设为指定分镜首帧。"""
    a = db.query(Asset).filter(Asset.id == asset_id, Asset.project_id == project_id).first()
    if not a or not a.image_url:
        raise HTTPException(status_code=404, detail="找不到该宫格节点或其图片")

    try:
        cropped_url = await asyncio.to_thread(
            split_grid_cell_image,
            a.image_url,
            payload.grid_size,
            payload.cell_index,
        )
    except Exception as exc:
        raise HTTPException(status_code=500, detail=f"裁切宫格失败：{exc}")

    cell_num = payload.cell_index + 1
    if payload.target_shot_id:
        s = db.query(Shot).filter(Shot.id == payload.target_shot_id, Shot.project_id == project_id).first()
        if not s:
            raise HTTPException(status_code=404, detail="目标分镜不存在")
        s.image_history_json = _push_history(
            getattr(s, "image_history_json", "[]"),
            cropped_url,
            s.image_url,
            label=f"宫格切图 #{cell_num}",
        )
        s.image_url = cropped_url
        s.image_status = "done"
        db.commit()
        db.refresh(s)
        return {"kind": "shot", "url": cropped_url, "shot": serialize_shot(s)}

    meta = _get_or_create_meta(db, project_id)
    saved_pos = json.loads(meta.node_positions_json or "{}")
    src_nid = f"asset-{a.id}"
    src_pos = saved_pos.get(src_nid, {"x": a.canvas_x or 740, "y": a.canvas_y or 120})
    nx, ny = float(src_pos["x"]) + 330.0, float(src_pos["y"]) + (payload.cell_index % 3) * 60.0

    child = Asset(
        project_id=project_id,
        asset_type="image",
        name=f"{a.name} · 第{cell_num}格",
        badge=f"宫格精选 #{cell_num}",
        description=f"从「{a.name}」无损裁切的高清分镜首帧",
        prompt=a.prompt,
        image_url=cropped_url,
        image_history_json=_push_history("[]", cropped_url, label=f"宫格切图 #{cell_num}"),
        status="done",
        canvas_x=nx,
        canvas_y=ny,
        has_custom_pos=True,
    )
    db.add(child)
    db.commit()
    db.refresh(child)
    child_nid = f"asset-{child.id}"
    _save_node_pos(meta, child_nid, nx, ny)
    _append_custom_edge(meta, src_nid, child_nid)
    db.commit()
    return {"kind": "asset", "node_id": child_nid, "url": cropped_url, "asset": serialize_asset(child)}


@router.post("/projects/{project_id}/canvas/extrapolate")
async def extrapolate_canvas_frame(
    project_id: int,
    payload: ExtrapolateFrameRequest,
    db: Session = Depends(get_db),
):
    """剧情前后推演（3秒后 / 3秒前 / 过肩反打视角），基于当前画面自然延续生成下一张连线节点。"""
    p = db.query(Project).filter(Project.id == project_id).first()
    if not p:
        raise HTTPException(status_code=404, detail="项目不存在")
    if not payload.source_image_url:
        raise HTTPException(status_code=400, detail="请先在有画面的节点上使用剧情推演")

    dir_map = {
        "next_3s": ("3秒后推演", "紧接参考画面 3 秒后的下一瞬动作与剧情推进，保持同一人物长相、服装、光线与场景连贯，镜头微微推进更具戏剧张力"),
        "prev_3s": ("3秒前推演", "回溯参考画面 3 秒前的铺垫瞬间，保持同一人物长相、服装、光线与场景连贯，展示冲突爆发前的紧张氛围"),
        "reverse_angle": ("反打视角", "同一时间、同一场景和同一人物的过肩反打机位（Reverse Shot），保持服装、布光与环境完全一致，切换对面视角"),
    }
    badge, guide = dir_map.get(payload.direction, dir_map["next_3s"])
    final_prompt = f"{guide}。{payload.prompt.strip()}" if payload.prompt.strip() else guide
    img_cfg = _pick_model(db, "image", payload.model_config_id)

    try:
        url = await generate_image_with_model(
            prompt=final_prompt,
            title=badge,
            subtitle=payload.prompt or guide[:50],
            badge=badge,
            style_name=p.selected_style or "",
            style_prompt=p.style_prompt or "",
            aspect_ratio=p.aspect_ratio or "9:16",
            model_cfg=img_cfg,
            ref_image_rel_url=payload.source_image_url,
        )
    except Exception as exc:
        raise HTTPException(status_code=500, detail=f"{badge}失败：{exc}")

    meta = _get_or_create_meta(db, project_id)
    saved_pos = json.loads(meta.node_positions_json or "{}")
    src_pos = saved_pos.get(payload.source_node_id or "", {"x": 740, "y": 160})
    nx = float(payload.canvas_x if payload.canvas_x is not None else float(src_pos["x"]) + 330.0)
    ny = float(payload.canvas_y if payload.canvas_y is not None else float(src_pos["y"]) + 30.0)

    a = Asset(
        project_id=project_id,
        asset_type="image",
        name=f"{badge}画面",
        badge=badge,
        description=payload.prompt.strip() or guide[:60],
        prompt=final_prompt,
        image_url=url,
        image_history_json=_push_history("[]", url, label=badge),
        status="done",
        canvas_x=nx,
        canvas_y=ny,
        has_custom_pos=True,
    )
    db.add(a)
    db.commit()
    db.refresh(a)
    nid = f"asset-{a.id}"
    _save_node_pos(meta, nid, nx, ny)
    if payload.source_node_id:
        _append_custom_edge(meta, payload.source_node_id, nid)
    db.commit()
    return {"node_id": nid, "asset": serialize_asset(a)}


@router.post("/projects/{project_id}/canvas/run-downstream")
async def run_downstream_nodes(
    project_id: int,
    payload: CanvasRunDownstreamRequest,
    db: Session = Depends(get_db),
):
    """从选中的画布节点出发，沿连线拓扑顺序一键向后连跑所有下游生成节点。"""
    graph = _build_canvas_payload(project_id, db)
    node_map = {n["id"]: n for n in graph["nodes"]}
    if payload.start_node_id not in node_map:
        raise HTTPException(status_code=404, detail="起始节点不存在")

    adj: Dict[str, List[str]] = {}
    rev_adj: Dict[str, List[str]] = {}
    for e in graph["edges"]:
        s, t = e.get("source"), e.get("target")
        if s and t:
            adj.setdefault(s, []).append(t)
            rev_adj.setdefault(t, []).append(s)

    order: List[str] = []
    visited = {payload.start_node_id}
    q = deque([payload.start_node_id])
    while q:
        cur = q.popleft()
        order.append(cur)
        for nxt in adj.get(cur, []):
            if nxt not in visited:
                visited.add(nxt)
                q.append(nxt)

    executed: List[str] = []
    errors: List[str] = []

    for nid in order:
        node = node_map.get(nid)
        if not node:
            continue
        d = node.get("data") or {}
        kind = d.get("kind")
        eid = d.get("entityId")
        if not eid:
            continue

        # 自动收集直接连入该节点的上游资产图片与文本提示词
        up_imgs: List[str] = []
        up_texts: List[str] = []
        for up_id in rev_adj.get(nid, []):
            if up_id.startswith("asset-"):
                ua = db.query(Asset).filter(Asset.id == int(up_id.split("-", 1)[1])).first()
                if ua:
                    if ua.image_url:
                        up_imgs.append(ua.image_url)
                    if ua.asset_type == "text" and (ua.prompt or ua.description):
                        up_texts.append((ua.prompt or ua.description).strip())

        prompt_extra = "，".join(up_texts)
        try:
            if kind in ("character", "scene", "prop", "image", "video", "camera3d"):
                a = db.query(Asset).filter(Asset.id == eid).first()
                if not a:
                    continue
                if kind == "camera3d" and a.image_url:
                    continue  # 3D 机位构图本身作为上游参考，不重绘覆盖
                mode = "image_to_video" if kind == "video" else ("image_to_image" if up_imgs else "text_to_image")
                merged_prompt = f"{prompt_extra}，{a.prompt or a.description or a.name}" if prompt_extra else (a.prompt or a.description or a.name)
                await generate_asset(
                    a.id,
                    AssetGenerateRequest(
                        model_config_id=payload.model_config_id,
                        prompt_override=merged_prompt,
                        ref_image_url=up_imgs[0] if up_imgs else None,
                        mode=mode,
                    ),
                    db,
                )
                executed.append(d.get("title") or nid)
            elif kind == "shot_image":
                s = db.query(Shot).filter(Shot.id == eid).first()
                merged_prompt = f"{prompt_extra}，{s.visual_prompt or s.dialogue}" if (s and prompt_extra) else None
                await generate_shot_image(
                    eid,
                    AssetGenerateRequest(
                        model_config_id=payload.model_config_id,
                        prompt_override=merged_prompt,
                        ref_image_url=up_imgs[0] if up_imgs else None,
                    ),
                    db,
                )
                executed.append(d.get("title") or nid)
            elif kind == "shot_video":
                await generate_shot_video(
                    eid,
                    AssetGenerateRequest(model_config_id=payload.model_config_id),
                    db,
                )
                executed.append(d.get("title") or nid)
        except Exception as exc:
            msg = str(exc.detail) if isinstance(exc, HTTPException) else str(exc)
            errors.append(f"{d.get('title') or nid}: {msg}")

    return {
        "ok": len(errors) == 0,
        "executed_count": len(executed),
        "failed_count": len(errors),
        "executed": executed,
        "errors": errors[:5],
    }


@router.get("/canvas/templates")
def list_workflow_templates(db: Session = Depends(get_db)):
    items = db.query(WorkflowTemplate).order_by(WorkflowTemplate.id.desc()).all()
    return [
        {
            "id": t.id,
            "name": t.name,
            "description": t.description,
            "category": t.category,
            "nodes": json.loads(t.nodes_json or "[]"),
            "edges": json.loads(t.edges_json or "[]"),
            "created_at": t.created_at.isoformat() if t.created_at else "",
        }
        for t in items
    ]


@router.post("/canvas/templates")
def create_workflow_template(payload: WorkflowTemplateCreate, db: Session = Depends(get_db)):
    t = WorkflowTemplate(
        name=payload.name.strip() or "自定义工作流模板",
        description=payload.description.strip(),
        category=payload.category.strip() or "短剧流水线",
        nodes_json=json.dumps(payload.nodes, ensure_ascii=False),
        edges_json=json.dumps(payload.edges, ensure_ascii=False),
    )
    db.add(t)
    db.commit()
    db.refresh(t)
    return {
        "id": t.id,
        "name": t.name,
        "description": t.description,
        "category": t.category,
        "nodes": payload.nodes,
        "edges": payload.edges,
        "created_at": t.created_at.isoformat() if t.created_at else "",
    }


@router.delete("/canvas/templates/{template_id}")
def delete_workflow_template(template_id: int, db: Session = Depends(get_db)):
    t = db.query(WorkflowTemplate).filter(WorkflowTemplate.id == template_id).first()
    if not t:
        raise HTTPException(status_code=404, detail="工作流模板不存在")
    db.delete(t)
    db.commit()
    return {"ok": True}


@router.post("/projects/{project_id}/canvas/templates/{template_id}/apply")
def apply_workflow_template(project_id: int, template_id: int, db: Session = Depends(get_db)):
    """将工作流模板一键展开为当前画布上的实体打组节点与连线。"""
    p = db.query(Project).filter(Project.id == project_id).first()
    if not p:
        raise HTTPException(status_code=404, detail="项目不存在")
    t = db.query(WorkflowTemplate).filter(WorkflowTemplate.id == template_id).first()
    if not t:
        raise HTTPException(status_code=404, detail="工作流模板不存在")

    tpl_nodes = json.loads(t.nodes_json or "[]")
    tpl_edges = json.loads(t.edges_json or "[]")
    meta = _get_or_create_meta(db, project_id)
    base_x, base_y = 420.0, 620.0
    id_map: Dict[str, str] = {}
    created_ids: List[str] = []
    min_x, min_y, max_x, max_y = 99999.0, 99999.0, -99999.0, -99999.0

    for idx, tn in enumerate(tpl_nodes):
        kind = tn.get("kind") or "text"
        nx = base_x + float(tn.get("dx", idx * 320))
        ny = base_y + float(tn.get("dy", 0))
        min_x, min_y = min(min_x, nx), min(min_y, ny)
        max_x, max_y = max(max_x, nx + 280), max(max_y, ny + 220)

        if kind == "shot":
            cnt = db.query(Shot).filter(Shot.project_id == project_id).count()
            s = Shot(
                project_id=project_id,
                order_index=cnt + 1,
                title=tn.get("title") or f"模板分镜 {cnt + 1:02d}",
                shot_type=tn.get("shot_type") or "中景",
                duration_sec=float(tn.get("duration_sec") or 4.0),
                dialogue=tn.get("dialogue") or "在此填入台词",
                visual_prompt=tn.get("prompt") or "电影质感镜头",
            )
            db.add(s)
            db.flush()
            nid = f"shot-img-{s.id}"
            _save_node_pos(meta, nid, nx, ny)
            _save_node_pos(meta, f"shot-vid-{s.id}", nx + 330, ny)
        else:
            a = Asset(
                project_id=project_id,
                asset_type=kind,
                name=tn.get("title") or "模板节点",
                badge=tn.get("badge") or kind,
                description=tn.get("description") or "",
                prompt=tn.get("prompt") or "",
                status="done" if kind == "text" else "idle",
                canvas_x=nx,
                canvas_y=ny,
                has_custom_pos=True,
            )
            db.add(a)
            db.flush()
            nid = f"asset-{a.id}"
            _save_node_pos(meta, nid, nx, ny)
        id_map[str(tn.get("key") or idx)] = nid
        created_ids.append(nid)

    for te in tpl_edges:
        s_id = id_map.get(str(te.get("source")))
        t_id = id_map.get(str(te.get("target")))
        if s_id and t_id:
            _append_custom_edge(meta, s_id, t_id)

    # 自动生成包围该模板的打组框
    groups = json.loads(getattr(meta, "groups_json", "[]") or "[]")
    gid = f"grp-{uuid.uuid4().hex[:8]}"
    gx = (min_x - 36) if created_ids else base_x - 36
    gy = (min_y - 54) if created_ids else base_y - 54
    gw = max(420.0, (max_x - min_x) + 72) if created_ids else 640.0
    gh = max(280.0, (max_y - min_y) + 90) if created_ids else 320.0
    groups.append(
        {
            "id": gid,
            "label": t.name,
            "x": gx,
            "y": gy,
            "width": gw,
            "height": gh,
            "color": "sky",
            "node_ids": created_ids,
        }
    )
    meta.groups_json = json.dumps(groups, ensure_ascii=False)
    _save_node_pos(meta, gid, gx, gy)
    db.commit()
    return {"ok": True, "group_id": gid, "created_count": len(created_ids)}


def _default_free_canvas_state() -> Dict[str, Any]:
    return {
        "active_board_id": "main",
        "boards": [
            {
                "id": "main",
                "name": "主画板 · 灵感编排",
                "nodes": [],
                "edges": [],
            }
        ],
    }


@router.get("/projects/{project_id}/canvas/free")
def get_free_canvas(project_id: int, db: Session = Depends(get_db)):
    """读取独立的多画板自由节点工作区（与剧本流水线彻底隔离，互不干扰）。"""
    p = db.query(Project).filter(Project.id == project_id).first()
    if not p:
        raise HTTPException(status_code=404, detail="项目不存在")
    meta = _get_or_create_meta(db, project_id)
    raw = getattr(meta, "free_canvas_json", "{}") or "{}"
    try:
        data = json.loads(raw)
        if not isinstance(data, dict) or not isinstance(data.get("boards"), list) or len(data["boards"]) == 0:
            return _default_free_canvas_state()
        return {
            "active_board_id": data.get("active_board_id") or data["boards"][0].get("id") or "main",
            "boards": data["boards"],
        }
    except Exception:
        return _default_free_canvas_state()


@router.put("/projects/{project_id}/canvas/free")
def save_free_canvas(
    project_id: int,
    payload: FreeCanvasSaveRequest,
    db: Session = Depends(get_db),
):
    """保存独立的多画板自由节点工作区状态。"""
    p = db.query(Project).filter(Project.id == project_id).first()
    if not p:
        raise HTTPException(status_code=404, detail="项目不存在")
    meta = _get_or_create_meta(db, project_id)
    boards = payload.boards if payload.boards else _default_free_canvas_state()["boards"]
    state = {"active_board_id": payload.active_board_id or boards[0].get("id") or "main", "boards": boards}
    meta.free_canvas_json = json.dumps(state, ensure_ascii=False)
    db.commit()
    return {"ok": True, **state}


@router.post("/projects/{project_id}/canvas/writeback-shot")
def writeback_canvas_to_shot(
    project_id: int,
    payload: CanvasWritebackShotRequest,
    db: Session = Depends(get_db),
):
    """将画布节点产出的高清图片或视频一键回写到指定分镜的首帧、尾帧或视频槽位。"""
    shot = db.query(Shot).filter(Shot.id == payload.target_shot_id, Shot.project_id == project_id).first()
    if not shot:
        raise HTTPException(status_code=404, detail="目标分镜不存在")

    src = (payload.source_node_id or "").strip()
    img_url = ""
    vid_url = ""
    if src.startswith("asset-"):
        try:
            aid = int(src.split("-", 1)[1])
            a = db.query(Asset).filter(Asset.id == aid, Asset.project_id == project_id).first()
            if a:
                img_url = a.image_url or ""
                vid_url = a.media_url or ""
        except Exception:
            pass
    elif src.startswith("shot-img-") or src.startswith("shot-vid-"):
        try:
            sid = int(src.rsplit("-", 1)[1])
            s0 = db.query(Shot).filter(Shot.id == sid, Shot.project_id == project_id).first()
            if s0:
                img_url = s0.image_url or ""
                vid_url = s0.video_url or ""
        except Exception:
            pass
    elif src.startswith("free-"):
        meta = _get_or_create_meta(db, project_id)
        try:
            data = json.loads(getattr(meta, "free_canvas_json", "{}") or "{}")
            for b in data.get("boards") or []:
                for n in b.get("nodes") or []:
                    if n.get("id") == src:
                        nd = n.get("data") or {}
                        img_url = nd.get("imageUrl") or ""
                        vid_url = nd.get("mediaUrl") or ""
                        break
        except Exception:
            pass

    slot = (payload.slot or "image").strip().lower()
    if slot == "video":
        if not vid_url:
            raise HTTPException(status_code=400, detail="当前节点还没有可回写的视频文件")
        shot.video_history_json = _push_history(getattr(shot, "video_history_json", "[]"), vid_url, shot.video_url, label="画布回写")
        shot.video_url = vid_url
        shot.video_status = "done"
    elif slot == "tail":
        if not img_url:
            raise HTTPException(status_code=400, detail="当前节点还没有可回写的图片文件")
        shot.tail_image_url = img_url
    else:
        if not img_url:
            raise HTTPException(status_code=400, detail="当前节点还没有可回写的图片文件")
        shot.image_history_json = _push_history(getattr(shot, "image_history_json", "[]"), img_url, shot.image_url, label="画布回写")
        shot.image_url = img_url
        shot.image_status = "done"

    db.commit()
    db.refresh(shot)
    return {"ok": True, "slot": slot, "shot": serialize_shot(shot)}
