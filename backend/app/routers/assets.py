import asyncio
from datetime import datetime, timezone
import json
import uuid
from pathlib import Path
from typing import Any, Dict, Optional, Set, Tuple

from fastapi import APIRouter, Depends, File, HTTPException, UploadFile
from sqlalchemy.orm import Session

from ..config import (
    ALLOWED_AUDIO_EXTS,
    ALLOWED_IMAGE_EXTS,
    ALLOWED_VIDEO_EXTS,
    MAX_UPLOAD_MB,
    STORAGE_DIR,
    cleanup_media_files,
    safe_media_path,
)
from ..db import Asset, CanvasMeta, LibraryItem, ModelConfig, Project, Shot, get_db
from ..ffmpeg_engine import extract_last_frame
from ..musetalk_runner import check_musetalk_status, run_musetalk_lipsync
from ..providers import (
    EDGE_TTS_VOICES,
    generate_image_with_model,
    generate_tts_with_model,
    generate_video_with_model,
    get_media_duration,
)
from ..schemas import (
    AssetCreate,
    AssetGenerateRequest,
    AssetUpdate,
    BatchGenerateRequest,
    HistorySelectRequest,
    ShotCreate,
    ShotLipsyncRequest,
    ShotReorderRequest,
    ShotUpdate,
    StudioGenerateRequest,
    StudioLipsyncRequest,
    TtsPreviewRequest,
)
from ..serializers import serialize_asset, serialize_shot

router = APIRouter(prefix="/api", tags=["assets-shots-studio"])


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


def _get_musetalk_runtime_config(db: Session) -> Tuple[str, Dict[str, Any]]:
    """读取用户在模型配置中设置的 MuseTalk 路径与默认推理参数。"""
    cfg = db.query(ModelConfig).filter(ModelConfig.provider_type == "musetalk_local").first()
    if not cfg:
        return "", {}
    try:
        extra = json.loads(cfg.extra_json or "{}")
        if not isinstance(extra, dict):
            extra = {}
    except Exception:
        extra = {}
    return (cfg.base_url or "").strip(), extra


async def _save_upload_file(
    file: UploadFile,
    subdir: str,
    prefix: str,
    allowed_exts: Set[str],
    default_ext: str,
) -> Tuple[str, str]:
    """安全流式保存上传文件：校验后缀白名单与体积上限，避免内存溢出和脚本注入。"""
    ext = Path(file.filename or default_ext).suffix.lower() or default_ext
    if ext not in allowed_exts:
        allow_str = " / ".join(sorted(allowed_exts))
        raise HTTPException(status_code=400, detail=f"不支持的文件格式「{ext}」，仅支持：{allow_str}")

    filename = f"{prefix}_{uuid.uuid4().hex[:12]}{ext}"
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
    except Exception as exc:
        out_path.unlink(missing_ok=True)
        raise HTTPException(status_code=500, detail=f"保存上传文件失败：{exc}")

    return f"/media/{subdir}/{filename}", file.filename or filename


def _push_history(existing_json: str, new_url: str, prev_url: str = "", label: str = "") -> str:
    """记录最近 10 个生成历史版本，方便抽卡后一键无损切回。"""
    try:
        items = json.loads(existing_json or "[]")
        if not isinstance(items, list):
            items = []
    except Exception:
        items = []
    ts = datetime.now(timezone.utc).strftime("%H:%M:%S")
    seen = {it.get("url") for it in items if isinstance(it, dict) and it.get("url")}
    if prev_url and prev_url != new_url and prev_url not in seen:
        items.insert(0, {"url": prev_url, "label": "旧版本", "ts": ts})
        seen.add(prev_url)
    if new_url:
        items = [it for it in items if isinstance(it, dict) and it.get("url") != new_url]
        items.insert(0, {"url": new_url, "label": label or "生成版本", "ts": ts})
    return json.dumps(items[:10], ensure_ascii=False)


def _extract_history_urls(raw_json: str) -> list[str]:
    try:
        items = json.loads(raw_json or "[]")
        if isinstance(items, list):
            return [str(it.get("url")) for it in items if isinstance(it, dict) and it.get("url")]
    except Exception:
        pass
    return []


def _resolve_shot_voice_and_speed(db: Session, shot: Shot) -> Tuple[str, float]:
    """优先使用分镜指定的说话角色音色与语速，其次取首个已绑定音色的关联角色。"""
    speaker_id = getattr(shot, "speaker_asset_id", 0) or 0
    if speaker_id:
        sp = db.query(Asset).filter(Asset.id == speaker_id).first()
        if sp and getattr(sp, "voice_name", ""):
            return sp.voice_name, float(getattr(sp, "voice_speed", 1.0) or 1.0)
    try:
        linked_ids = json.loads(shot.linked_asset_ids_json or "[]")
    except Exception:
        linked_ids = []
    if linked_ids:
        chars = (
            db.query(Asset)
            .filter(Asset.id.in_(linked_ids), Asset.asset_type == "character")
            .all()
        )
        by_id = {c.id: c for c in chars}
        for lid in linked_ids:
            c = by_id.get(lid)
            if c and getattr(c, "voice_name", ""):
                return c.voice_name, float(getattr(c, "voice_speed", 1.0) or 1.0)
    return "", 1.0


def _resolve_shot_voice(db: Session, shot: Shot) -> str:
    voice, _ = _resolve_shot_voice_and_speed(db, shot)
    return voice


def _is_url_still_referenced(db: Session, url: str) -> bool:
    if not url:
        return False
    if db.query(LibraryItem).filter((LibraryItem.image_url == url) | (LibraryItem.turnaround_url == url) | (LibraryItem.media_url == url)).first():
        return True
    if db.query(Asset).filter(
        (Asset.image_url == url)
        | (Asset.turnaround_url == url)
        | (Asset.media_url == url)
        | (Asset.image_history_json.contains(url))
    ).first():
        return True
    if db.query(Shot).filter(
        (Shot.image_url == url)
        | (Shot.video_url == url)
        | (Shot.audio_url == url)
        | (Shot.image_history_json.contains(url))
        | (Shot.video_history_json.contains(url))
    ).first():
        return True
    if db.query(Project).filter(Project.bgm_url == url).first():
        return True
    if db.query(CanvasMeta).filter(CanvasMeta.snapshots_json.contains(url)).first():
        return True
    return False


@router.get("/tts/voices")
def list_tts_voices():
    """返回内置的免费中文拟真角色音色列表。"""
    return EDGE_TTS_VOICES


@router.post("/tts/preview")
async def preview_tts(payload: TtsPreviewRequest, db: Session = Depends(get_db)):
    """实时合成角色声音试听样本（支持预设声线、自定义 Neural ID 与 0.7x~1.4x 语速）。"""
    text = (payload.text or "").strip() or "你好，这是星幕工坊的角色声线试听。"
    tts_cfg = _pick_model(db, "tts", payload.model_config_id)
    try:
        url, dur = await generate_tts_with_model(
            text=text,
            model_cfg=tts_cfg,
            fallback_duration=3.0,
            voice_override=(payload.voice_name or "").strip(),
            speed=payload.speed or 1.0,
        )
    except Exception as exc:
        raise HTTPException(status_code=500, detail=f"试听合成失败：{exc}")
    return {"url": url, "duration_sec": round(dur, 2)}


@router.post("/assets/{asset_id}/upload-voice")
async def upload_asset_voice_sample(
    asset_id: int,
    file: UploadFile = File(...),
    db: Session = Depends(get_db),
):
    """上传角色干声样本（.mp3/.wav/.m4a），用于音色复刻参考与在线试听。"""
    a = db.query(Asset).filter(Asset.id == asset_id).first()
    if not a:
        raise HTTPException(status_code=404, detail="资产不存在")
    url, _ = await _save_upload_file(file, "audio", "voice", ALLOWED_AUDIO_EXTS, ".wav")
    old_url = getattr(a, "voice_sample_url", "") or ""
    a.voice_sample_url = url
    db.commit()
    db.refresh(a)
    if old_url and old_url != url:
        _cleanup_unreferenced_urls(db, [old_url])
    return serialize_asset(a)


@router.post("/shots/{shot_id}/upload-audio")
async def upload_shot_audio(
    shot_id: int,
    file: UploadFile = File(...),
    db: Session = Depends(get_db),
):
    """上传本地真人配音并自动测算时长，直接写入分镜音轨。"""
    s = db.query(Shot).filter(Shot.id == shot_id).first()
    if not s:
        raise HTTPException(status_code=404, detail="分镜不存在")
    url, _ = await _save_upload_file(file, "audio", "shot_aud", ALLOWED_AUDIO_EXTS, ".wav")
    dur = get_media_duration(safe_media_path(url)) or s.duration_sec or 3.5
    s.audio_url = url
    s.audio_duration_sec = round(float(dur), 2)
    s.audio_status = "done"
    s.error_message = ""
    db.commit()
    db.refresh(s)
    return serialize_shot(s)


@router.post("/shots/{shot_id}/upload-tail-image")
async def upload_shot_tail_image(
    shot_id: int,
    file: UploadFile = File(...),
    db: Session = Depends(get_db),
):
    """上传分镜尾帧参考图，用于首尾帧精准过渡。"""
    s = db.query(Shot).filter(Shot.id == shot_id).first()
    if not s:
        raise HTTPException(status_code=404, detail="分镜不存在")
    url, _ = await _save_upload_file(file, "images", "tail", ALLOWED_IMAGE_EXTS, ".png")
    s.tail_image_url = url
    db.commit()
    db.refresh(s)
    return serialize_shot(s)


def _cleanup_unreferenced_urls(db: Session, urls: list[str]) -> None:
    to_remove = [u for u in set(urls) if u and not _is_url_still_referenced(db, u)]
    cleanup_media_files(to_remove)


@router.post("/projects/{project_id}/assets")
def create_asset(project_id: int, payload: AssetCreate, db: Session = Depends(get_db)):
    p = db.query(Project).filter(Project.id == project_id).first()
    if not p:
        raise HTTPException(status_code=404, detail="项目不存在")
    variants = payload.variants or ["默认形象"]
    a = Asset(
        project_id=project_id,
        asset_type=payload.asset_type,
        name=payload.name.strip() or "未命名资产",
        badge=payload.badge or f"共{len(variants)}个形象",
        description=payload.description,
        prompt=payload.prompt,
        variants_json=json.dumps(variants, ensure_ascii=False),
        status="idle",
    )
    db.add(a)
    db.commit()
    db.refresh(a)
    return serialize_asset(a)


@router.patch("/assets/{asset_id}")
def update_asset(asset_id: int, payload: AssetUpdate, db: Session = Depends(get_db)):
    a = db.query(Asset).filter(Asset.id == asset_id).first()
    if not a:
        raise HTTPException(status_code=404, detail="资产不存在")
    data = payload.model_dump(exclude_unset=True)
    if "variants" in data:
        a.variants_json = json.dumps(data.pop("variants") or [], ensure_ascii=False)
    if "canvas_x" in data or "canvas_y" in data:
        a.has_custom_pos = True
    for k, v in data.items():
        setattr(a, k, v)
    db.commit()
    db.refresh(a)
    return serialize_asset(a)


@router.delete("/assets/{asset_id}")
def delete_asset(asset_id: int, db: Session = Depends(get_db)):
    a = db.query(Asset).filter(Asset.id == asset_id).first()
    if not a:
        raise HTTPException(status_code=404, detail="资产不存在")
    from .canvas import push_canvas_snapshot

    push_canvas_snapshot(db, a.project_id, f"删除「{a.name or '节点'}」前")
    old_urls = [a.image_url, a.turnaround_url, a.media_url] + _extract_history_urls(getattr(a, "image_history_json", "[]"))
    db.delete(a)
    db.commit()
    _cleanup_unreferenced_urls(db, old_urls)
    return {"ok": True}


@router.post("/projects/{project_id}/upload-image")
async def upload_reference_image(project_id: int, file: UploadFile = File(...), db: Session = Depends(get_db)):
    p = db.query(Project).filter(Project.id == project_id).first()
    if not p:
        raise HTTPException(status_code=404, detail="项目不存在")
    url, orig_name = await _save_upload_file(file, "images", "upload", ALLOWED_IMAGE_EXTS, ".png")
    return {"url": url, "filename": orig_name}


@router.post("/assets/{asset_id}/upload-image")
async def upload_asset_image(asset_id: int, file: UploadFile = File(...), db: Session = Depends(get_db)):
    a = db.query(Asset).filter(Asset.id == asset_id).first()
    if not a:
        raise HTTPException(status_code=404, detail="资产不存在")
    old_url = a.image_url
    url, _ = await _save_upload_file(file, "images", "asset", ALLOWED_IMAGE_EXTS, ".png")
    a.image_history_json = _push_history(getattr(a, "image_history_json", "[]"), url, old_url, label="本地上传")
    a.image_url = url
    a.status = "done"
    a.error_message = ""
    db.commit()
    db.refresh(a)
    return serialize_asset(a)


@router.post("/assets/{asset_id}/select-history")
def select_asset_history(asset_id: int, payload: HistorySelectRequest, db: Session = Depends(get_db)):
    """一键将资产图片回退或切换到某个历史抽卡版本。"""
    a = db.query(Asset).filter(Asset.id == asset_id).first()
    if not a:
        raise HTTPException(status_code=404, detail="资产不存在")
    allowed = set(_extract_history_urls(getattr(a, "image_history_json", "[]")))
    if a.image_url:
        allowed.add(a.image_url)
    if payload.url not in allowed:
        raise HTTPException(status_code=400, detail="该版本不在当前资产的历史记录中")
    a.image_url = payload.url
    a.status = "done"
    db.commit()
    db.refresh(a)
    return serialize_asset(a)


@router.post("/assets/{asset_id}/generate")
async def generate_asset(
    asset_id: int,
    payload: AssetGenerateRequest = AssetGenerateRequest(),
    db: Session = Depends(get_db),
):
    a = db.query(Asset).filter(Asset.id == asset_id).first()
    if not a:
        raise HTTPException(status_code=404, detail="资产不存在")
    p = db.query(Project).filter(Project.id == a.project_id).first()

    prompt = (payload.prompt_override or a.prompt or a.description or a.name).strip()
    mode = payload.mode or ("text_to_video" if a.asset_type == "video" else "text_to_image")
    a.status = "running"
    a.error_message = ""
    db.commit()

    try:
        if mode in ("text_to_video", "image_to_video"):
            vid_cfg = _pick_model(db, "video", payload.model_config_id)
            ref_img = payload.ref_image_url or a.image_url
            url = await generate_video_with_model(
                prompt=prompt,
                image_rel_url=ref_img,
                duration_sec=payload.duration_sec or 4.0,
                style_prompt=p.style_prompt if p else "",
                aspect_ratio=p.aspect_ratio if p else "9:16",
                model_cfg=vid_cfg,
                mode=mode,
                title=a.name,
            )
            a.media_url = url
        else:
            img_cfg = _pick_model(db, "image", payload.model_config_id)
            ref_img = (payload.ref_image_url or a.image_url) if mode == "image_to_image" else ""
            url = await generate_image_with_model(
                prompt=prompt,
                title=a.name,
                subtitle=a.description,
                badge=a.badge or a.asset_type,
                style_name=p.selected_style if p else "",
                style_prompt=p.style_prompt if p else "",
                aspect_ratio=p.aspect_ratio if p else "9:16",
                model_cfg=img_cfg,
                ref_image_rel_url=ref_img,
            )
            a.image_history_json = _push_history(
                getattr(a, "image_history_json", "[]"),
                url,
                a.image_url,
                label="图生图" if mode == "image_to_image" else "AI生成",
            )
            a.image_url = url
        a.prompt = prompt
        a.status = "done"
    except Exception as exc:
        a.status = "failed"
        a.error_message = str(exc)
        db.commit()
        raise HTTPException(status_code=500, detail=f"生成失败：{exc}")

    db.commit()
    db.refresh(a)
    return serialize_asset(a)


@router.post("/assets/{asset_id}/generate-turnaround")
async def generate_asset_turnaround(
    asset_id: int,
    payload: AssetGenerateRequest = AssetGenerateRequest(),
    db: Session = Depends(get_db),
):
    """基于角色正面定妆照一键生成「正/侧/背三视图设定卡」，彻底锁死多角度长相、发型与服装。"""
    a = db.query(Asset).filter(Asset.id == asset_id).first()
    if not a:
        raise HTTPException(status_code=404, detail="资产不存在")
    if not a.image_url:
        raise HTTPException(status_code=400, detail="请先生成或上传该角色的正面定妆照，再生成三视图")
    p = db.query(Project).filter(Project.id == a.project_id).first()

    img_cfg = _pick_model(db, "image", payload.model_config_id)
    a.status = "running"
    a.error_message = ""
    db.commit()

    trait = (payload.prompt_override or a.prompt or a.description or a.name).strip()
    turnaround_prompt = (
        f"专业影视角色三视图设定表（Character Turnaround Sheet），同一人物【{a.name}】的"
        "正面全身、侧面全身、背面全身三个视角从左到右清晰并排展示，严格保持参考图中同一张人脸五官、发型、表情气质、"
        f"服装剪裁材质与配饰完全一致，不要更换人物或服装，自然均匀影棚布光，干净深灰纯色无杂物背景，高清写实细节。角色特征：{trait}"
    )

    try:
        old_turn = a.turnaround_url
        url = await generate_image_with_model(
            prompt=turnaround_prompt,
            title=f"{a.name} · 三视图设定卡",
            subtitle="正面 / 侧面 / 背面 多角度人物锁定",
            badge="三视图锁脸",
            style_name=p.selected_style if p else "",
            style_prompt=p.style_prompt if p else "",
            aspect_ratio="16:9",
            model_cfg=img_cfg,
            ref_image_rel_url=a.image_url,
        )
        a.turnaround_url = url
        a.status = "done"
        db.commit()
        if old_turn and old_turn != url:
            _cleanup_unreferenced_urls(db, [old_turn])
    except Exception as exc:
        a.status = "failed"
        a.error_message = str(exc)
        db.commit()
        raise HTTPException(status_code=500, detail=f"生成角色三视图失败：{exc}")

    db.refresh(a)
    return serialize_asset(a)


@router.post("/projects/{project_id}/shots")
def create_shot(project_id: int, payload: ShotCreate, db: Session = Depends(get_db)):
    p = db.query(Project).filter(Project.id == project_id).first()
    if not p:
        raise HTTPException(status_code=404, detail="项目不存在")
    max_order = db.query(Shot).filter(Shot.project_id == project_id).count()
    s = Shot(
        project_id=project_id,
        order_index=max_order + 1,
        title=payload.title or f"分镜 {max_order + 1:02d}",
        shot_type=payload.shot_type,
        duration_sec=payload.duration_sec,
        dialogue=payload.dialogue,
        visual_prompt=payload.visual_prompt,
        camera_motion=payload.camera_motion,
        linked_asset_ids_json=json.dumps(payload.linked_asset_ids, ensure_ascii=False),
    )
    db.add(s)
    db.commit()
    db.refresh(s)
    return serialize_shot(s)


@router.patch("/shots/{shot_id}")
def update_shot(shot_id: int, payload: ShotUpdate, db: Session = Depends(get_db)):
    s = db.query(Shot).filter(Shot.id == shot_id).first()
    if not s:
        raise HTTPException(status_code=404, detail="分镜不存在")
    data = payload.model_dump(exclude_unset=True)
    if "linked_asset_ids" in data:
        s.linked_asset_ids_json = json.dumps(data.pop("linked_asset_ids") or [], ensure_ascii=False)
    for k, v in data.items():
        setattr(s, k, v)
    db.commit()
    db.refresh(s)
    return serialize_shot(s)


@router.delete("/shots/{shot_id}")
def delete_shot(shot_id: int, db: Session = Depends(get_db)):
    s = db.query(Shot).filter(Shot.id == shot_id).first()
    if not s:
        raise HTTPException(status_code=404, detail="分镜不存在")
    from .canvas import push_canvas_snapshot

    push_canvas_snapshot(db, s.project_id, f"删除「{s.title or '分镜'}」前")
    old_urls = (
        [s.image_url, s.video_url, s.audio_url]
        + _extract_history_urls(getattr(s, "image_history_json", "[]"))
        + _extract_history_urls(getattr(s, "video_history_json", "[]"))
    )
    db.delete(s)
    db.commit()
    _cleanup_unreferenced_urls(db, old_urls)
    return {"ok": True}


@router.post("/shots/{shot_id}/select-history")
def select_shot_history(shot_id: int, payload: HistorySelectRequest, db: Session = Depends(get_db)):
    """一键切换分镜首帧图或动态视频的历史抽卡版本。"""
    s = db.query(Shot).filter(Shot.id == shot_id).first()
    if not s:
        raise HTTPException(status_code=404, detail="分镜不存在")
    if payload.kind == "video":
        allowed = set(_extract_history_urls(getattr(s, "video_history_json", "[]")))
        if s.video_url:
            allowed.add(s.video_url)
        if payload.url not in allowed:
            raise HTTPException(status_code=400, detail="该视频版本不在历史记录中")
        s.video_url = payload.url
        s.video_status = "done"
    else:
        allowed = set(_extract_history_urls(getattr(s, "image_history_json", "[]")))
        if s.image_url:
            allowed.add(s.image_url)
        if payload.url not in allowed:
            raise HTTPException(status_code=400, detail="该首帧版本不在历史记录中")
        s.image_url = payload.url
        s.image_status = "done"
    db.commit()
    db.refresh(s)
    return serialize_shot(s)


@router.post("/shots/{shot_id}/use-prev-tail")
async def use_prev_shot_tail(shot_id: int, db: Session = Depends(get_db)):
    """提取上一镜视频的最后一帧（若无视频则承接上一镜首帧）作为本镜首帧，实现连续镜头无缝衔接。"""
    s = db.query(Shot).filter(Shot.id == shot_id).first()
    if not s:
        raise HTTPException(status_code=404, detail="分镜不存在")
    shots = (
        db.query(Shot)
        .filter(Shot.project_id == s.project_id)
        .order_by(Shot.order_index.asc(), Shot.id.asc())
        .all()
    )
    idx = next((i for i, item in enumerate(shots) if item.id == s.id), -1)
    if idx <= 0:
        raise HTTPException(status_code=400, detail="当前已是第 1 个分镜，没有上一镜可承接")
    prev = shots[idx - 1]

    try:
        if prev.video_url:
            tail_url = await asyncio.to_thread(extract_last_frame, prev.video_url)
            label = f"承接{prev.title or f'镜{idx}'}尾帧"
        elif prev.image_url:
            tail_url = prev.image_url
            label = f"承接{prev.title or f'镜{idx}'}画面"
        else:
            raise HTTPException(status_code=400, detail="上一镜尚未生成视频或首帧图，请先生成上一镜画面")
    except HTTPException:
        raise
    except Exception as exc:
        raise HTTPException(status_code=500, detail=f"提取上一镜尾帧失败：{exc}")

    s.image_history_json = _push_history(
        getattr(s, "image_history_json", "[]"),
        tail_url,
        s.image_url,
        label=label,
    )
    s.image_url = tail_url
    s.image_status = "done"
    s.error_message = ""
    db.commit()
    db.refresh(s)
    return serialize_shot(s)


@router.post("/projects/{project_id}/shots/reorder")
def reorder_shots(project_id: int, payload: ShotReorderRequest, db: Session = Depends(get_db)):
    for idx, sid in enumerate(payload.shot_ids, start=1):
        s = db.query(Shot).filter(Shot.id == sid, Shot.project_id == project_id).first()
        if s:
            s.order_index = idx
    db.commit()
    shots = db.query(Shot).filter(Shot.project_id == project_id).order_by(Shot.order_index.asc()).all()
    return [serialize_shot(sh) for sh in shots]


@router.post("/shots/{shot_id}/generate-image")
async def generate_shot_image(
    shot_id: int,
    payload: AssetGenerateRequest = AssetGenerateRequest(),
    db: Session = Depends(get_db),
):
    s = db.query(Shot).filter(Shot.id == shot_id).first()
    if not s:
        raise HTTPException(status_code=404, detail="分镜不存在")
    p = db.query(Project).filter(Project.id == s.project_id).first()
    img_cfg = _pick_model(db, "image", payload.model_config_id)
    s.image_status = "running"
    s.error_message = ""
    db.commit()

    ref_img = payload.ref_image_url or ""
    ref_imgs: list[str] = []
    char_anchors: list[str] = []
    linked_ids = json.loads(s.linked_asset_ids_json or "[]")
    linked_assets = db.query(Asset).filter(Asset.id.in_(linked_ids)).all() if linked_ids else []
    priority = {"character": 0, "scene": 1, "prop": 2}
    linked_assets.sort(key=lambda a: priority.get(a.asset_type, 3))

    # 自动提取关联角色的外貌与服装锚点词（双保险文字锁脸锁装）
    for a in linked_assets:
        if a.asset_type == "character":
            desc = (a.prompt or a.description or "").strip()[:100]
            if desc:
                char_anchors.append(f"【{a.name}】{desc}")

    # 若分镜启用了 3D 导演台构图参考图，优先纳入构图参考列表并标记来源
    d3d_state = {}
    try:
        d3d_state = json.loads(getattr(s, "director_3d_json", "{}") or "{}")
    except Exception:
        d3d_state = {}
    d3d_source = (getattr(s, "composition_source", "") or "").strip() == "director_3d"
    d3d_ref_url = (getattr(s, "director_3d_ref_url", "") or "").strip()
    d3d_export_mode = str(d3d_state.get("export_mode") or "both")
    d3d_comp_prompt = str(d3d_state.get("composition_prompt") or "").strip()

    # 当选择参考图生图或默认批量生首帧（mode 为空）时，自动携带 3D 导演台构图参考图 + 正面定妆照 + 三视图设定卡 + 场景图
    if payload.mode != "text_to_image" and not ref_img:
        scene_imgs = [a.image_url for a in linked_assets if a.asset_type == "scene" and a.image_url]
        char_imgs: list[str] = []
        for a in linked_assets:
            if a.asset_type == "character":
                if a.image_url:
                    char_imgs.append(a.image_url)
                if getattr(a, "turnaround_url", ""):
                    char_imgs.append(a.turnaround_url)
        other_imgs = [a.image_url for a in linked_assets if a.asset_type not in ("character", "scene") and a.image_url]
        d3d_list = [d3d_ref_url] if (d3d_source and d3d_ref_url and d3d_export_mode in ("both", "ref_only")) else []
        # 最多传 4 张：优先保留 3D 导演台构图参考图 + 角色设定 + 场景空镜
        if d3d_list:
            tail_refs = (char_imgs[:2] + scene_imgs[:1]) if scene_imgs else (char_imgs + other_imgs)[:3]
            ref_imgs = (d3d_list + tail_refs)[:4]
        elif scene_imgs:
            ref_imgs = char_imgs[:3] + [scene_imgs[0]]
        else:
            ref_imgs = (char_imgs + other_imgs)[:4]

    try:
        base_prompt = payload.prompt_override or s.visual_prompt or s.dialogue or s.title
        if d3d_source and d3d_comp_prompt and d3d_export_mode in ("both", "prompt_only") and "【3D导演台构图】" not in base_prompt:
            base_prompt = f"{d3d_comp_prompt} {base_prompt}"
        anchor_prefix = ""
        if d3d_source and d3d_ref_url and d3d_export_mode in ("both", "ref_only") and payload.mode != "text_to_image":
            anchor_prefix += "严格遵循3D导演台构图参考图的机位角度、景别与人物画面站位。"
        if char_anchors:
            anchor_prefix += f"严格保持人物外貌与服装一致（{'；'.join(char_anchors[:3])}）。"
        if ref_imgs:
            anchor_prefix += "严格参考提供的角色正面定妆照、三视图设定卡与场景空镜，切勿换脸或更改发型服装。"
        final_prompt = f"{anchor_prefix}{base_prompt}" if anchor_prefix else base_prompt

        url = await generate_image_with_model(
            prompt=final_prompt,
            title=s.title,
            subtitle=s.dialogue,
            badge=f"{s.shot_type}·3D导演台" if d3d_source else s.shot_type,
            style_name=p.selected_style if p else "",
            style_prompt=p.style_prompt if p else "",
            aspect_ratio=p.aspect_ratio if p else "9:16",
            model_cfg=img_cfg,
            ref_image_rel_url=ref_img,
            ref_image_rel_urls=ref_imgs,
        )
        base_label = "文生首帧" if payload.mode == "text_to_image" else "图生首帧"
        s.image_history_json = _push_history(
            getattr(s, "image_history_json", "[]"),
            url,
            s.image_url,
            label=f"3D导演台·{base_label}" if d3d_source else base_label,
        )
        s.image_url = url
        s.image_status = "done"
    except Exception as exc:
        s.image_status = "failed"
        s.error_message = str(exc)
        db.commit()
        raise HTTPException(status_code=500, detail=f"生成分镜图失败：{exc}")
    db.commit()
    db.refresh(s)
    res = serialize_shot(s)
    res["generation_meta"] = {
        "composition_source": "director_3d" if d3d_source else "text",
        "director_3d_ref_used": bool(d3d_source and d3d_ref_url and d3d_ref_url in ref_imgs),
        "export_mode": d3d_export_mode if d3d_source else "",
        "final_prompt": final_prompt,
    }
    return res


@router.post("/shots/{shot_id}/generate-video")
async def generate_shot_video(
    shot_id: int,
    payload: AssetGenerateRequest = AssetGenerateRequest(),
    db: Session = Depends(get_db),
):
    s = db.query(Shot).filter(Shot.id == shot_id).first()
    if not s:
        raise HTTPException(status_code=404, detail="分镜不存在")
    p = db.query(Project).filter(Project.id == s.project_id).first()
    vid_cfg = _pick_model(db, "video", payload.model_config_id)
    img_cfg = _pick_model(db, "image", None)
    s.video_status = "running"
    s.error_message = ""
    db.commit()

    mode = payload.mode or ("image_to_video" if (payload.ref_image_url or s.image_url) else "text_to_video")
    src_img = payload.ref_image_url or s.image_url

    try:
        if mode == "image_to_video" and not src_img:
            src_img = await generate_image_with_model(
                prompt=s.visual_prompt or s.dialogue or s.title,
                title=s.title,
                subtitle=s.dialogue,
                badge=s.shot_type,
                style_name=p.selected_style if p else "",
                style_prompt=p.style_prompt if p else "",
                aspect_ratio=p.aspect_ratio if p else "9:16",
                model_cfg=img_cfg,
            )
            s.image_history_json = _push_history(
                getattr(s, "image_history_json", "[]"),
                src_img,
                s.image_url,
                label="自动首帧",
            )
            s.image_url = src_img
            s.image_status = "done"

        # 视频提示词自动融合 3D 导演台起落幅运镜、六维运镜、运动强度、尾帧过渡描述、反向提示词与角色外貌锚点
        d3d_state = {}
        try:
            d3d_state = json.loads(getattr(s, "director_3d_json", "{}") or "{}")
        except Exception:
            d3d_state = {}
        d3d_source = (getattr(s, "composition_source", "") or "").strip() == "director_3d"
        d3d_motion_prompt = str(d3d_state.get("motion_prompt") or "").strip()
        if not src_img and d3d_source and getattr(s, "director_3d_ref_url", ""):
            src_img = s.director_3d_ref_url

        vid_prompt = payload.prompt_override or s.visual_prompt or s.dialogue or s.title
        cam_motion = (s.camera_motion or "").strip()
        cam_strength = int(getattr(s, "camera_strength", 5) or 5)
        tail_url = (getattr(s, "tail_image_url", "") or "").strip()
        neg_prompt = (getattr(s, "negative_prompt", "") or "").strip()
        hints_prefix: list[str] = []
        linked_ids = json.loads(s.linked_asset_ids_json or "[]")
        if linked_ids:
            chars = db.query(Asset).filter(Asset.id.in_(linked_ids), Asset.asset_type == "character").all()
            hints = [f"{c.name}({(c.description or c.prompt)[:45]})" for c in chars if (c.description or c.prompt)]
            if hints:
                hints_prefix.append(f"保持人物面部和服装稳定不变（{'、'.join(hints[:2])}）")
        if d3d_source and d3d_motion_prompt:
            hints_prefix.append(f"3D导演台{d3d_motion_prompt}，运动强度：{cam_strength}/10")
        elif cam_motion:
            hints_prefix.append(f"运镜方式：{cam_motion}，运动强度：{cam_strength}/10")
        if tail_url:
            hints_prefix.append("画面平滑过渡衔接至尾帧构图")
        if neg_prompt:
            hints_prefix.append(f"避免出现：{neg_prompt}")
        if hints_prefix:
            vid_prompt = f"{'；'.join(hints_prefix)}。{vid_prompt}"

        url = await generate_video_with_model(
            prompt=vid_prompt,
            image_rel_url=src_img,
            duration_sec=payload.duration_sec or s.duration_sec or 4.0,
            style_prompt=p.style_prompt if p else "",
            aspect_ratio=p.aspect_ratio if p else "9:16",
            model_cfg=vid_cfg,
            mode=mode,
            title=s.title,
        )
        base_vlabel = "图生视频" if mode == "image_to_video" else "文生视频"
        s.video_history_json = _push_history(
            getattr(s, "video_history_json", "[]"),
            url,
            s.video_url,
            label=f"3D导演台·{base_vlabel}" if d3d_source else base_vlabel,
        )
        s.video_url = url
        s.video_status = "done"
    except Exception as exc:
        s.video_status = "failed"
        s.error_message = str(exc)
        db.commit()
        raise HTTPException(status_code=500, detail=f"生成分镜视频失败：{exc}")
    db.commit()
    db.refresh(s)
    res = serialize_shot(s)
    res["generation_meta"] = {
        "composition_source": "director_3d" if d3d_source else "text",
        "motion_prompt": d3d_motion_prompt if d3d_source else cam_motion,
        "final_video_prompt": vid_prompt,
    }
    return res


@router.post("/shots/{shot_id}/generate-audio")
async def generate_shot_audio(
    shot_id: int,
    payload: AssetGenerateRequest = AssetGenerateRequest(),
    db: Session = Depends(get_db),
):
    s = db.query(Shot).filter(Shot.id == shot_id).first()
    if not s:
        raise HTTPException(status_code=404, detail="分镜不存在")
    tts_cfg = _pick_model(db, "tts", payload.model_config_id)
    s.audio_status = "running"
    s.error_message = ""
    db.commit()
    try:
        voice_override, voice_speed = _resolve_shot_voice_and_speed(db, s)
        url, dur = await generate_tts_with_model(
            text=s.dialogue or s.title,
            model_cfg=tts_cfg,
            fallback_duration=s.duration_sec or 3.5,
            voice_override=voice_override,
            speed=voice_speed,
        )
        s.audio_url = url
        s.audio_duration_sec = round(dur, 2)
        s.audio_status = "done"
    except Exception as exc:
        s.audio_status = "failed"
        s.error_message = str(exc)
        db.commit()
        raise HTTPException(status_code=500, detail=f"生成配音失败：{exc}")
    db.commit()
    db.refresh(s)
    return serialize_shot(s)


@router.post("/projects/{project_id}/batch-generate")
async def batch_generate(
    project_id: int,
    payload: BatchGenerateRequest,
    db: Session = Depends(get_db),
):
    p = db.query(Project).filter(Project.id == project_id).first()
    if not p:
        raise HTTPException(status_code=404, detail="项目不存在")

    ok_count = 0
    fail_count = 0
    errors = []

    def _err_text(exc: Exception) -> str:
        return str(exc.detail) if isinstance(exc, HTTPException) else str(exc)

    if payload.target in ("assets", "failed"):
        q = db.query(Asset).filter(
            Asset.project_id == project_id,
            Asset.asset_type.in_(payload.asset_types),
        )
        if payload.target == "failed":
            q = q.filter(Asset.status == "failed")
        elif payload.only_missing:
            q = q.filter(Asset.image_url == "")
        for a in q.all():
            try:
                await generate_asset(a.id, AssetGenerateRequest(model_config_id=payload.model_config_id), db)
                ok_count += 1
            except Exception as exc:
                fail_count += 1
                errors.append(f"{a.name}: {_err_text(exc)}")

    elif payload.target == "shots_image":
        shots = db.query(Shot).filter(Shot.project_id == project_id).order_by(Shot.order_index.asc()).all()
        for s in shots:
            if payload.only_missing and s.image_url:
                continue
            try:
                await generate_shot_image(s.id, AssetGenerateRequest(model_config_id=payload.model_config_id), db)
                ok_count += 1
            except Exception as exc:
                fail_count += 1
                errors.append(f"{s.title}: {_err_text(exc)}")

    elif payload.target == "shots_video":
        shots = db.query(Shot).filter(Shot.project_id == project_id).order_by(Shot.order_index.asc()).all()
        for s in shots:
            if payload.only_missing and s.video_url:
                continue
            try:
                await generate_shot_video(s.id, AssetGenerateRequest(model_config_id=payload.model_config_id), db)
                ok_count += 1
            except Exception as exc:
                fail_count += 1
                errors.append(f"{s.title}: {_err_text(exc)}")

    elif payload.target == "shots_audio":
        shots = db.query(Shot).filter(Shot.project_id == project_id).order_by(Shot.order_index.asc()).all()
        for s in shots:
            if payload.only_missing and s.audio_url:
                continue
            try:
                await generate_shot_audio(s.id, AssetGenerateRequest(model_config_id=payload.model_config_id), db)
                ok_count += 1
            except Exception as exc:
                fail_count += 1
                errors.append(f"{s.title}: {_err_text(exc)}")

    return {"ok_count": ok_count, "fail_count": fail_count, "errors": errors[:5]}


@router.post("/studio/generate")
async def studio_generate(payload: StudioGenerateRequest, db: Session = Depends(get_db)):
    """独立创作台接口：支持任意模型做文生图 / 图生图 / 文生视频 / 图生视频，并一键存入资产库和画布。"""
    p = db.query(Project).filter(Project.id == payload.project_id).first()
    if not p:
        raise HTTPException(status_code=404, detail="项目不存在")

    style_name = p.selected_style if payload.use_project_style else ""
    style_prompt = p.style_prompt if payload.use_project_style else ""

    if payload.mode in ("text_to_video", "image_to_video"):
        vid_cfg = _pick_model(db, "video", payload.model_config_id)
        if payload.mode == "image_to_video" and not payload.ref_image_url:
            raise HTTPException(status_code=400, detail="图生视频模式请先上传或选择一张参考首帧图")
        try:
            url = await generate_video_with_model(
                prompt=payload.prompt,
                image_rel_url=payload.ref_image_url,
                duration_sec=payload.duration_sec or 4.0,
                style_prompt=style_prompt,
                aspect_ratio=payload.aspect_ratio or p.aspect_ratio,
                model_cfg=vid_cfg,
                mode=payload.mode,
                title=payload.title or "自由生成视频",
            )
        except Exception as exc:
            raise HTTPException(status_code=500, detail=f"视频生成失败：{exc}")

        saved_asset = None
        if payload.save_to_assets:
            a = Asset(
                project_id=p.id,
                asset_type="video",
                name=payload.title.strip() or ("图生视频" if payload.mode == "image_to_video" else "文生视频"),
                badge="图生视频" if payload.mode == "image_to_video" else "文生视频",
                description=f"使用模型：{vid_cfg.name if vid_cfg else '演示引擎'}",
                prompt=payload.prompt,
                image_url=payload.ref_image_url,
                media_url=url,
                status="done",
            )
            db.add(a)
            db.commit()
            db.refresh(a)
            saved_asset = serialize_asset(a)

        return {"kind": "video", "url": url, "asset": saved_asset, "model_used": vid_cfg.name if vid_cfg else "演示引擎"}

    img_cfg = _pick_model(db, "image", payload.model_config_id)
    if payload.mode == "image_to_image" and not payload.ref_image_url:
        raise HTTPException(status_code=400, detail="图生图模式请先上传或选择一张参考图")
    try:
        url = await generate_image_with_model(
            prompt=payload.prompt,
            title=payload.title or ("图生图" if payload.mode == "image_to_image" else "文生图"),
            subtitle=payload.prompt[:60],
            badge="图生图" if payload.mode == "image_to_image" else "文生图",
            style_name=style_name,
            style_prompt=style_prompt,
            aspect_ratio=payload.aspect_ratio or p.aspect_ratio,
            model_cfg=img_cfg,
            ref_image_rel_url=payload.ref_image_url if payload.mode == "image_to_image" else "",
        )
    except Exception as exc:
        raise HTTPException(status_code=500, detail=f"图片生成失败：{exc}")

    saved_asset = None
    if payload.save_to_assets:
        a = Asset(
            project_id=p.id,
            asset_type="image",
            name=payload.title.strip() or ("图生图" if payload.mode == "image_to_image" else "文生图"),
            badge="图生图" if payload.mode == "image_to_image" else "文生图",
            description=f"使用模型：{img_cfg.name if img_cfg else '演示引擎'}",
            prompt=payload.prompt,
            image_url=url,
            status="done",
        )
        db.add(a)
        db.commit()
        db.refresh(a)
        saved_asset = serialize_asset(a)

    return {"kind": "image", "url": url, "asset": saved_asset, "model_used": img_cfg.name if img_cfg else "演示引擎"}


@router.get("/musetalk/status")
def musetalk_status(db: Session = Depends(get_db)):
    root_override, _ = _get_musetalk_runtime_config(db)
    return check_musetalk_status(root_override)


@router.post("/projects/{project_id}/upload-audio")
async def upload_audio_file(project_id: int, file: UploadFile = File(...), db: Session = Depends(get_db)):
    p = db.query(Project).filter(Project.id == project_id).first()
    if not p:
        raise HTTPException(status_code=404, detail="项目不存在")
    url, orig_name = await _save_upload_file(file, "audio", "upload_aud", ALLOWED_AUDIO_EXTS, ".mp3")
    return {"url": url, "filename": orig_name}


@router.post("/projects/{project_id}/upload-video")
async def upload_video_file(project_id: int, file: UploadFile = File(...), db: Session = Depends(get_db)):
    p = db.query(Project).filter(Project.id == project_id).first()
    if not p:
        raise HTTPException(status_code=404, detail="项目不存在")
    url, orig_name = await _save_upload_file(file, "videos", "upload_vid", ALLOWED_VIDEO_EXTS, ".mp4")
    return {"url": url, "filename": orig_name}


@router.post("/shots/{shot_id}/lipsync")
async def shot_lipsync(
    shot_id: int,
    payload: ShotLipsyncRequest = ShotLipsyncRequest(),
    db: Session = Depends(get_db),
):
    s = db.query(Shot).filter(Shot.id == shot_id).first()
    if not s:
        raise HTTPException(status_code=404, detail="分镜不存在")
    p = db.query(Project).filter(Project.id == s.project_id).first()

    root_override, mt_extra = _get_musetalk_runtime_config(db)
    fps = int(payload.fps or mt_extra.get("fps") or 25)
    batch_size = int(payload.batch_size or mt_extra.get("batch_size") or 8)
    use_float16 = bool(mt_extra.get("use_float16", True))

    s.video_status = "running"
    s.error_message = ""
    db.commit()

    try:
        visual_url = s.video_url or s.image_url
        if not visual_url:
            img_cfg = _pick_model(db, "image", None)
            visual_url = await generate_image_with_model(
                prompt=s.visual_prompt or s.dialogue or s.title,
                title=s.title,
                subtitle=s.dialogue,
                badge=s.shot_type,
                style_name=p.selected_style if p else "",
                style_prompt=p.style_prompt if p else "",
                aspect_ratio=p.aspect_ratio if p else "9:16",
                model_cfg=img_cfg,
            )
            s.image_url = visual_url
            s.image_status = "done"

        audio_url = s.audio_url
        if not audio_url:
            tts_cfg = _pick_model(db, "tts", payload.tts_model_config_id)
            voice_override = _resolve_shot_voice(db, s)
            audio_url, dur = await generate_tts_with_model(
                text=s.dialogue or s.title,
                model_cfg=tts_cfg,
                fallback_duration=s.duration_sec or 3.5,
                voice_override=voice_override,
            )
            s.audio_url = audio_url
            s.audio_duration_sec = round(dur, 2)
            s.audio_status = "done"

        out_url, _ = await asyncio.to_thread(
            run_musetalk_lipsync,
            visual_url,
            audio_url,
            fps,
            batch_size,
            use_float16,
            root_override,
        )
        s.video_history_json = _push_history(
            getattr(s, "video_history_json", "[]"),
            out_url,
            s.video_url,
            label="对口型",
        )
        s.video_url = out_url
        s.video_status = "done"
    except Exception as exc:
        s.video_status = "failed"
        s.error_message = str(exc)
        db.commit()
        raise HTTPException(status_code=500, detail=f"MuseTalk 对口型失败：{exc}")

    db.commit()
    db.refresh(s)
    return serialize_shot(s)


@router.post("/studio/lipsync")
async def studio_lipsync(payload: StudioLipsyncRequest, db: Session = Depends(get_db)):
    p = db.query(Project).filter(Project.id == payload.project_id).first()
    if not p:
        raise HTTPException(status_code=404, detail="项目不存在")
    if not payload.visual_url:
        raise HTTPException(status_code=400, detail="请先上传或选择一张人物图片或视频")

    root_override, mt_extra = _get_musetalk_runtime_config(db)
    fps = int(payload.fps or mt_extra.get("fps") or 25)
    batch_size = int(payload.batch_size or mt_extra.get("batch_size") or 8)
    use_float16 = bool(mt_extra.get("use_float16", True))

    audio_url = payload.audio_url
    if not audio_url:
        if not payload.dialogue_text.strip():
            raise HTTPException(status_code=400, detail="请上传驱动音频，或输入要合成配音的口播台词")
        tts_cfg = _pick_model(db, "tts", payload.tts_model_config_id)
        audio_url, _ = await generate_tts_with_model(
            text=payload.dialogue_text.strip(),
            model_cfg=tts_cfg,
            fallback_duration=4.0,
        )

    try:
        out_url, log_msg = await asyncio.to_thread(
            run_musetalk_lipsync,
            payload.visual_url,
            audio_url,
            fps,
            batch_size,
            use_float16,
            root_override,
        )
    except Exception as exc:
        raise HTTPException(status_code=500, detail=f"MuseTalk 对口型失败：{exc}")

    saved_asset = None
    if payload.save_to_assets:
        a = Asset(
            project_id=p.id,
            asset_type="video",
            name=payload.title.strip() or "MuseTalk 对口型视频",
            badge="MuseTalk 对口型",
            description=log_msg,
            prompt=payload.dialogue_text or "音频驱动对口型",
            image_url=payload.visual_url if payload.visual_url.endswith((".png", ".jpg", ".jpeg", ".webp")) else "",
            media_url=out_url,
            status="done",
        )
        db.add(a)
        db.commit()
        db.refresh(a)
        saved_asset = serialize_asset(a)

    return {"kind": "video", "url": out_url, "asset": saved_asset, "model_used": "本地 MuseTalk v1.5"}
