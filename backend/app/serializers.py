import json
from typing import Any, Dict

from .db import Asset, ChatMessage, ExportJob, JobRun, LibraryItem, ModelConfig, Project, Shot
from .security import decrypt_secret, is_encrypted_secret


def mask_key(key: str) -> str:
    if not key:
        return ""
    if len(key) <= 8:
        return "****"
    return f"{key[:4]}...{key[-4:]}"


def serialize_project(p: Project) -> Dict[str, Any]:
    return {
        "id": p.id,
        "name": p.name,
        "script_title": p.script_title,
        "raw_script": p.raw_script,
        "aspect_ratio": p.aspect_ratio,
        "selected_style": p.selected_style,
        "style_prompt": p.style_prompt,
        "style_options": json.loads(p.style_options_json or "[]"),
        "style_confirmed": bool(p.style_confirmed),
        "owner_name": p.owner_name,
        "bgm_url": p.bgm_url,
        "qc_report": json.loads(getattr(p, "qc_report_json", "{}") or "{}"),
        "cost_limit_cny": float(getattr(p, "cost_limit_cny", 20.0) or 20.0),
        "created_at": p.created_at.isoformat() if p.created_at else "",
        "updated_at": p.updated_at.isoformat() if p.updated_at else "",
    }


def serialize_asset(a: Asset) -> Dict[str, Any]:
    return {
        "id": a.id,
        "project_id": a.project_id,
        "asset_type": a.asset_type,
        "name": a.name,
        "badge": a.badge,
        "description": a.description,
        "prompt": a.prompt,
        "variants": json.loads(a.variants_json or "[]"),
        "image_url": a.image_url,
        "turnaround_url": getattr(a, "turnaround_url", "") or "",
        "image_history": json.loads(getattr(a, "image_history_json", "[]") or "[]"),
        "voice_name": getattr(a, "voice_name", "") or "",
        "voice_speed": float(getattr(a, "voice_speed", 1.0) or 1.0),
        "voice_sample_url": getattr(a, "voice_sample_url", "") or "",
        "media_url": a.media_url,
        "status": a.status,
        "error_message": a.error_message,
        "canvas_x": a.canvas_x,
        "canvas_y": a.canvas_y,
        "has_custom_pos": bool(a.has_custom_pos),
        "created_at": a.created_at.isoformat() if a.created_at else "",
        "updated_at": a.updated_at.isoformat() if a.updated_at else "",
    }


def serialize_shot(s: Shot) -> Dict[str, Any]:
    return {
        "id": s.id,
        "project_id": s.project_id,
        "order_index": s.order_index,
        "title": s.title,
        "shot_type": s.shot_type,
        "duration_sec": s.duration_sec,
        "dialogue": s.dialogue,
        "visual_prompt": s.visual_prompt,
        "camera_motion": s.camera_motion,
        "camera_strength": int(getattr(s, "camera_strength", 5) or 5),
        "negative_prompt": getattr(s, "negative_prompt", "") or "",
        "linked_asset_ids": json.loads(s.linked_asset_ids_json or "[]"),
        "speaker_asset_id": getattr(s, "speaker_asset_id", 0) or 0,
        "image_url": s.image_url,
        "tail_image_url": getattr(s, "tail_image_url", "") or "",
        "image_history": json.loads(getattr(s, "image_history_json", "[]") or "[]"),
        "image_status": s.image_status,
        "video_url": s.video_url,
        "video_history": json.loads(getattr(s, "video_history_json", "[]") or "[]"),
        "video_status": s.video_status,
        "audio_url": s.audio_url,
        "audio_status": s.audio_status,
        "audio_duration_sec": s.audio_duration_sec,
        "needs_redo": bool(getattr(s, "needs_redo", False)),
        "qc_status": getattr(s, "qc_status", "unchecked") or "unchecked",
        "qc_summary": getattr(s, "qc_summary", "") or "",
        "director_3d": json.loads(getattr(s, "director_3d_json", "{}") or "{}"),
        "director_3d_ref_url": getattr(s, "director_3d_ref_url", "") or "",
        "composition_source": getattr(s, "composition_source", "") or "",
        "error_message": s.error_message,
        "created_at": s.created_at.isoformat() if s.created_at else "",
        "updated_at": s.updated_at.isoformat() if s.updated_at else "",
    }


def serialize_model(m: ModelConfig) -> Dict[str, Any]:
    plain_key = decrypt_secret(m.api_key)
    return {
        "id": m.id,
        "name": m.name,
        "capability": m.capability,
        "provider_type": m.provider_type,
        "base_url": m.base_url,
        "has_api_key": bool(plain_key),
        "api_key_encrypted": is_encrypted_secret(m.api_key),
        "api_key_masked": mask_key(plain_key),
        "model_name": m.model_name,
        "extra": json.loads(m.extra_json or "{}"),
        "is_default": bool(m.is_default),
        "created_at": m.created_at.isoformat() if m.created_at else "",
    }


def serialize_job(j: JobRun) -> Dict[str, Any]:
    return {
        "id": j.id,
        "project_id": j.project_id,
        "job_type": j.job_type,
        "title": j.title,
        "status": j.status,
        "current_step": j.current_step,
        "progress_pct": int(j.progress_pct or 0),
        "total_items": int(j.total_items or 0),
        "done_items": int(j.done_items or 0),
        "failed_items": int(j.failed_items or 0),
        "retry_count": int(j.retry_count or 0),
        "max_retries": int(j.max_retries or 0),
        "estimated_calls": int(j.estimated_calls or 0),
        "estimated_cost_cny": round(float(j.estimated_cost_cny or 0.0), 4),
        "cost_limit_cny": round(float(j.cost_limit_cny or 20.0), 2),
        "model_name": j.model_name or "",
        "duration_ms": int(j.duration_ms or 0),
        "items": json.loads(j.items_json or "[]"),
        "result": json.loads(j.result_json or "{}"),
        "error_message": j.error_message or "",
        "created_at": j.created_at.isoformat() if j.created_at else "",
        "updated_at": j.updated_at.isoformat() if j.updated_at else "",
    }


def serialize_message(msg: ChatMessage) -> Dict[str, Any]:
    return {
        "id": msg.id,
        "project_id": msg.project_id,
        "role": msg.role,
        "content": msg.content,
        "message_type": msg.message_type,
        "meta": json.loads(msg.meta_json or "{}"),
        "created_at": msg.created_at.isoformat() if msg.created_at else "",
    }


def serialize_export(e: ExportJob) -> Dict[str, Any]:
    return {
        "id": e.id,
        "project_id": e.project_id,
        "status": e.status,
        "output_url": e.output_url,
        "srt_url": e.srt_url,
        "resolution": e.resolution,
        "burn_subtitles": bool(e.burn_subtitles),
        "subtitle_style": getattr(e, "subtitle_style", "classic_white") or "classic_white",
        "transition": e.transition,
        "bgm_volume": e.bgm_volume,
        "duration_sec": e.duration_sec,
        "log": e.log,
        "error_message": e.error_message,
        "created_at": e.created_at.isoformat() if e.created_at else "",
    }


def serialize_library_item(item: LibraryItem) -> Dict[str, Any]:
    return {
        "id": item.id,
        "asset_type": item.asset_type,
        "name": item.name,
        "badge": item.badge,
        "tags": item.tags,
        "description": item.description,
        "prompt": item.prompt,
        "variants": json.loads(item.variants_json or "[]"),
        "image_url": item.image_url,
        "turnaround_url": getattr(item, "turnaround_url", "") or "",
        "voice_name": getattr(item, "voice_name", "") or "",
        "media_url": item.media_url,
        "created_at": item.created_at.isoformat() if item.created_at else "",
        "updated_at": item.updated_at.isoformat() if item.updated_at else "",
    }
