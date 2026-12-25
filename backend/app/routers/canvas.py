import json

from fastapi import APIRouter, Depends, HTTPException
from sqlalchemy.orm import Session

from ..db import Asset, CanvasMeta, ExportJob, Project, Shot, get_db
from ..schemas import CanvasPositionsRequest

router = APIRouter(prefix="/api/projects", tags=["canvas"])


@router.get("/{project_id}/canvas")
def get_canvas_graph(project_id: int, db: Session = Depends(get_db)):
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

    def _pos(node_id: str, default_x: float, default_y: float):
        if node_id in saved_pos:
            return {"x": saved_pos[node_id]["x"], "y": saved_pos[node_id]["y"]}
        return {"x": default_x, "y": default_y}

    nodes = []
    edges = []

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
    edges.append({"id": "e-script-style", "source": "script-main", "target": "style-lock", "animated": True})

    # 第2列：角色/场景/道具资产节点 + 独立创作资产
    col2_assets = [a for a in assets if a.asset_type in ("character", "scene", "prop", "image", "video")]
    for idx, a in enumerate(col2_assets):
        nid = f"asset-{a.id}"
        nodes.append(
            {
                "id": nid,
                "type": "studioNode",
                "position": _pos(nid, 380 + (idx % 2) * 300, 40 + (idx // 2) * 290),
                "data": {
                    "kind": a.asset_type,
                    "entityId": a.id,
                    "title": a.name,
                    "badge": a.badge or a.asset_type,
                    "subtitle": a.description or a.prompt,
                    "imageUrl": a.image_url,
                    "mediaUrl": a.media_url,
                    "status": a.status,
                },
            }
        )
        edges.append({"id": f"e-style-{nid}", "source": "style-lock", "target": nid})

    # 第3列：分镜首帧节点
    # 第4列：分镜视频/配音节点
    for idx, s in enumerate(shots):
        y = 40 + idx * 260
        img_nid = f"shot-img-{s.id}"
        vid_nid = f"shot-vid-{s.id}"
        nodes.append(
            {
                "id": img_nid,
                "type": "studioNode",
                "position": _pos(img_nid, 1060, y),
                "data": {
                    "kind": "shot_image",
                    "entityId": s.id,
                    "title": f"{s.title} · 首帧图",
                    "badge": f"{s.shot_type} · {s.duration_sec}s",
                    "subtitle": s.dialogue or s.visual_prompt,
                    "imageUrl": s.image_url,
                    "status": s.image_status,
                },
            }
        )
        nodes.append(
            {
                "id": vid_nid,
                "type": "studioNode",
                "position": _pos(vid_nid, 1420, y),
                "data": {
                    "kind": "shot_video",
                    "entityId": s.id,
                    "title": f"{s.title} · 视频",
                    "badge": "图生视频" if s.image_url else "文生视频",
                    "subtitle": f"配音：{'已生成' if s.audio_url else '待生成'} | 运镜：{s.camera_motion}",
                    "imageUrl": s.image_url,
                    "mediaUrl": s.video_url,
                    "audioUrl": s.audio_url,
                    "status": s.video_status,
                },
            }
        )

        linked = json.loads(s.linked_asset_ids_json or "[]")
        for aid in linked:
            edges.append({"id": f"e-a{aid}-{img_nid}", "source": f"asset-{aid}", "target": img_nid})
        if not linked:
            edges.append({"id": f"e-style-{img_nid}", "source": "style-lock", "target": img_nid})

        edges.append({"id": f"e-{img_nid}-{vid_nid}", "source": img_nid, "target": vid_nid, "animated": s.video_status == "running"})
        edges.append({"id": f"e-{vid_nid}-export", "source": vid_nid, "target": "export-final"})

    # 第5列：一键成片输出节点
    export_y = max(160, (len(shots) * 260) / 2 - 110) if shots else 180
    nodes.append(
        {
            "id": "export-final",
            "type": "studioNode",
            "position": _pos("export-final", 1800, export_y),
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

    return {"nodes": nodes, "edges": edges}


@router.post("/{project_id}/canvas/positions")
def save_canvas_positions(
    project_id: int,
    payload: CanvasPositionsRequest,
    db: Session = Depends(get_db),
):
    meta = db.query(CanvasMeta).filter(CanvasMeta.project_id == project_id).first()
    if not meta:
        meta = CanvasMeta(project_id=project_id, node_positions_json="{}")
        db.add(meta)
    cur = json.loads(meta.node_positions_json or "{}")
    cur.update(payload.positions)
    meta.node_positions_json = json.dumps(cur, ensure_ascii=False)
    db.commit()
    return {"ok": True}


@router.post("/{project_id}/canvas/reset-layout")
def reset_canvas_layout(project_id: int, db: Session = Depends(get_db)):
    meta = db.query(CanvasMeta).filter(CanvasMeta.project_id == project_id).first()
    if meta:
        meta.node_positions_json = "{}"
        db.commit()
    return {"ok": True}
