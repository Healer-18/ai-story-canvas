import asyncio

from fastapi import APIRouter, Depends, HTTPException
from sqlalchemy.orm import Session

from ..db import ExportJob, Project, Shot, get_db
from ..ffmpeg_engine import build_final_mp4
from ..schemas import ExportCreateRequest
from ..serializers import serialize_export

router = APIRouter(prefix="/api/projects", tags=["export"])


@router.get("/{project_id}/exports")
def list_exports(project_id: int, db: Session = Depends(get_db)):
    items = db.query(ExportJob).filter(ExportJob.project_id == project_id).order_by(ExportJob.id.desc()).all()
    return [serialize_export(e) for e in items]


@router.post("/{project_id}/export")
async def create_export(
    project_id: int,
    payload: ExportCreateRequest,
    db: Session = Depends(get_db),
):
    p = db.query(Project).filter(Project.id == project_id).first()
    if not p:
        raise HTTPException(status_code=404, detail="项目不存在")
    shots = (
        db.query(Shot)
        .filter(Shot.project_id == project_id)
        .order_by(Shot.order_index.asc(), Shot.id.asc())
        .all()
    )
    if not shots:
        raise HTTPException(status_code=400, detail="当前项目没有分镜，请先拆解提词器文案")

    if payload.shot_ids:
        picked_ids = {int(i) for i in payload.shot_ids}
        shots = [s for s in shots if s.id in picked_ids]
        if not shots:
            raise HTTPException(status_code=400, detail="选中的分镜不存在，请重新选择")

    job = ExportJob(
        project_id=p.id,
        status="running",
        resolution=payload.resolution or "1080x1920",
        burn_subtitles=payload.burn_subtitles,
        subtitle_style=payload.subtitle_style or "classic_white",
        transition=payload.transition or "none",
        bgm_volume=payload.bgm_volume,
    )
    db.add(job)
    db.commit()
    db.refresh(job)

    try:
        out_url, srt_url, total_dur, log = await asyncio.to_thread(
            build_final_mp4,
            p,
            shots,
            job.resolution,
            job.burn_subtitles,
            job.transition,
            job.bgm_volume,
            payload.subtitle_style or "classic_white",
            payload.subtitle_position or "bottom",
            payload.subtitle_font_size or 22,
            bool(payload.keep_original_audio),
            float(payload.original_audio_volume or 0.25),
        )
        job.status = "done"
        job.output_url = out_url
        job.srt_url = srt_url
        job.duration_sec = round(total_dur, 2)
        job.log = log
    except Exception as exc:
        job.status = "failed"
        job.error_message = str(exc)
        db.commit()
        raise HTTPException(status_code=500, detail=f"一键剪辑成片失败：{exc}")

    db.commit()
    db.refresh(job)
    return serialize_export(job)
