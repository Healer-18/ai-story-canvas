"""统一任务、费用估算、成本统计与质量验收接口。"""

from typing import List, Optional

from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel, Field
from sqlalchemy.orm import Session

from ..db import CostRecord, JobRun, Project, get_db
from ..job_runner import control_job, create_batch_job, create_export_job, estimate_job_cost
from ..qc_engine import verify_project
from ..serializers import serialize_job

router = APIRouter(prefix="/api", tags=["jobs-qc"])


class JobEstimateBody(BaseModel):
    target: str = "all"
    asset_types: List[str] = Field(default_factory=lambda: ["character", "scene", "prop"])
    only_missing: bool = True
    model_config_id: Optional[int] = None
    cost_limit_cny: Optional[float] = None


class JobCreateBody(JobEstimateBody):
    job_type: str = "batch"  # batch | export
    title: str = ""
    max_retries: int = 2
    confirm_over_limit: bool = False
    resolution: str = "1080x1920"
    burn_subtitles: bool = True
    transition: str = "fade"
    bgm_volume: float = 0.18
    shot_ids: Optional[List[int]] = None
    keep_original_audio: bool = False
    original_audio_volume: float = 0.25


class JobControlBody(BaseModel):
    confirm_over_limit: bool = False


class QcVerifyBody(BaseModel):
    static_threshold: float = 1.5


@router.post("/projects/{project_id}/jobs/estimate")
def api_estimate_job(project_id: int, payload: JobEstimateBody, db: Session = Depends(get_db)):
    if not db.query(Project).filter(Project.id == project_id).first():
        raise HTTPException(status_code=404, detail="项目不存在")
    return estimate_job_cost(
        db,
        project_id,
        payload.target,
        payload.asset_types,
        payload.only_missing,
        payload.model_config_id,
        payload.cost_limit_cny,
    )


@router.post("/projects/{project_id}/jobs")
async def api_create_job(project_id: int, payload: JobCreateBody, db: Session = Depends(get_db)):
    if not db.query(Project).filter(Project.id == project_id).first():
        raise HTTPException(status_code=404, detail="项目不存在")
    if payload.job_type == "export":
        job = create_export_job(
            db,
            project_id,
            {
                "resolution": payload.resolution,
                "burn_subtitles": payload.burn_subtitles,
                "transition": payload.transition,
                "bgm_volume": payload.bgm_volume,
                "shot_ids": payload.shot_ids,
                "keep_original_audio": payload.keep_original_audio,
                "original_audio_volume": payload.original_audio_volume,
            },
        )
    else:
        job = create_batch_job(
            db=db,
            project_id=project_id,
            target=payload.target,
            asset_types=payload.asset_types,
            only_missing=payload.only_missing,
            model_config_id=payload.model_config_id,
            max_retries=payload.max_retries,
            cost_limit_cny=payload.cost_limit_cny,
            confirm_over_limit=payload.confirm_over_limit,
            title=payload.title,
        )
    return serialize_job(job)


@router.get("/jobs")
def api_list_jobs(project_id: Optional[int] = None, limit: int = 30, db: Session = Depends(get_db)):
    q = db.query(JobRun)
    if project_id:
        q = q.filter(JobRun.project_id == project_id)
    rows = q.order_by(JobRun.created_at.desc()).limit(max(1, min(100, limit))).all()
    return [serialize_job(r) for r in rows]


@router.get("/jobs/{job_id}")
def api_get_job(job_id: str, db: Session = Depends(get_db)):
    row = db.query(JobRun).filter(JobRun.id == job_id).first()
    if not row:
        raise HTTPException(status_code=404, detail="任务不存在")
    return serialize_job(row)


@router.post("/jobs/{job_id}/cancel")
def api_cancel_job(job_id: str, db: Session = Depends(get_db)):
    try:
        return control_job(db, job_id, "cancel")
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc))


@router.post("/jobs/{job_id}/pause")
def api_pause_job(job_id: str, db: Session = Depends(get_db)):
    try:
        return control_job(db, job_id, "pause")
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc))


@router.post("/jobs/{job_id}/resume")
async def api_resume_job(job_id: str, payload: JobControlBody = JobControlBody(), db: Session = Depends(get_db)):
    try:
        return control_job(db, job_id, "resume", confirm_over_limit=payload.confirm_over_limit)
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc))


@router.get("/projects/{project_id}/costs")
def api_project_costs(project_id: int, db: Session = Depends(get_db)):
    rows = db.query(CostRecord).filter(CostRecord.project_id == project_id).order_by(CostRecord.id.desc()).all()
    total_cost = round(sum(float(r.estimated_cost_cny or 0.0) for r in rows), 4)
    total_calls = len(rows)
    failed_calls = sum(1 for r in rows if not r.success)
    by_model = {}
    for r in rows:
        k = r.model_name or r.provider_type or "unknown"
        d = by_model.setdefault(k, {"calls": 0, "failed": 0, "cost_cny": 0.0, "avg_ms": 0, "_ms": 0})
        d["calls"] += 1
        d["failed"] += 0 if r.success else 1
        d["cost_cny"] = round(d["cost_cny"] + float(r.estimated_cost_cny or 0.0), 4)
        d["_ms"] += int(r.duration_ms or 0)
    for d in by_model.values():
        d["avg_ms"] = int(d["_ms"] / max(1, d["calls"]))
        d.pop("_ms", None)
    return {
        "project_id": project_id,
        "total_calls": total_calls,
        "failed_calls": failed_calls,
        "total_cost_cny": total_cost,
        "by_model": by_model,
    }


@router.post("/projects/{project_id}/qc/verify")
def api_qc_verify(project_id: int, payload: QcVerifyBody = QcVerifyBody(), db: Session = Depends(get_db)):
    try:
        return verify_project(db, project_id, static_threshold=float(payload.static_threshold or 1.5))
    except ValueError as exc:
        raise HTTPException(status_code=404, detail=str(exc))


@router.post("/projects/{project_id}/qc/retry-failed")
async def api_qc_retry_failed(project_id: int, db: Session = Depends(get_db)):
    if not db.query(Project).filter(Project.id == project_id).first():
        raise HTTPException(status_code=404, detail="项目不存在")
    job = create_batch_job(db=db, project_id=project_id, target="redo_qc", title="重跑不合格镜头")
    return serialize_job(job)
