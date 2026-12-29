import json
import uuid
from pathlib import Path
from typing import Optional

from fastapi import APIRouter, Depends, File, Form, HTTPException, UploadFile
from sqlalchemy.orm import Session

from ..config import (
    ALLOWED_AUDIO_EXTS,
    ALLOWED_IMAGE_EXTS,
    ALLOWED_VIDEO_EXTS,
    MAX_UPLOAD_MB,
    STORAGE_DIR,
    cleanup_media_files,
)
from ..db import Asset, LibraryItem, Project, Shot, get_db
from ..schemas import LibraryItemCreate, LibraryItemUpdate
from ..serializers import serialize_asset, serialize_library_item
from ..starter_pack import seed_starter_library, seed_starter_templates

router = APIRouter(prefix="/api/library", tags=["library"])


def _is_media_still_used(db: Session, url: str) -> bool:
    if not url:
        return False
    if db.query(LibraryItem).filter((LibraryItem.image_url == url) | (LibraryItem.turnaround_url == url) | (LibraryItem.media_url == url)).first():
        return True
    if db.query(Asset).filter((Asset.image_url == url) | (Asset.turnaround_url == url) | (Asset.media_url == url)).first():
        return True
    if db.query(Shot).filter((Shot.image_url == url) | (Shot.video_url == url) | (Shot.audio_url == url)).first():
        return True
    if db.query(Project).filter(Project.bgm_url == url).first():
        return True
    return False


@router.get("")
def list_library(asset_type: Optional[str] = None, db: Session = Depends(get_db)):
    q = db.query(LibraryItem)
    if asset_type and asset_type != "all":
        q = q.filter(LibraryItem.asset_type == asset_type)
    items = q.order_by(LibraryItem.updated_at.desc(), LibraryItem.id.desc()).all()
    return [serialize_library_item(i) for i in items]


@router.post("/seed-starter")
def seed_starter_pack_endpoint(db: Session = Depends(get_db)):
    """一键补充内置开源预置素材与工作流模板（按名称去重，绝不覆盖用户数据）。"""
    added_lib = seed_starter_library(db)
    added_tpl = seed_starter_templates(db)
    total_lib = db.query(LibraryItem).count()
    return {
        "ok": True,
        "added_library": added_lib,
        "added_templates": added_tpl,
        "total_library": total_lib,
    }


@router.post("")
def create_library_item(payload: LibraryItemCreate, db: Session = Depends(get_db)):
    variants = payload.variants or ["默认形象"]
    item = LibraryItem(
        asset_type=payload.asset_type or "character",
        name=payload.name.strip() or "未命名公共素材",
        badge=payload.badge.strip() or f"共{len(variants)}个形象",
        tags=payload.tags.strip(),
        description=payload.description.strip(),
        prompt=payload.prompt.strip(),
        variants_json=json.dumps(variants, ensure_ascii=False),
        image_url=payload.image_url.strip(),
        media_url=payload.media_url.strip(),
        voice_name=payload.voice_name.strip(),
    )
    db.add(item)
    db.commit()
    db.refresh(item)
    return serialize_library_item(item)


@router.post("/upload")
async def upload_library_file(
    file: UploadFile = File(...),
    asset_type: str = Form("image"),
    name: str = Form(""),
    tags: str = Form(""),
    description: str = Form(""),
    prompt: str = Form(""),
    db: Session = Depends(get_db),
):
    ext = Path(file.filename or ".png").suffix.lower()
    if ext in ALLOWED_IMAGE_EXTS:
        subdir, kind = "images", "image"
    elif ext in ALLOWED_VIDEO_EXTS:
        subdir, kind = "videos", "video"
    elif ext in ALLOWED_AUDIO_EXTS:
        subdir, kind = "audio", "audio"
    else:
        raise HTTPException(status_code=400, detail=f"不支持的素材格式「{ext}」，仅支持常见图片、视频或音频文件")

    filename = f"lib_{uuid.uuid4().hex[:12]}{ext}"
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
    final_type = asset_type if asset_type in ("character", "scene", "prop", "image", "video", "audio") else kind
    if kind in ("video", "audio") and final_type in ("character", "scene", "prop", "image"):
        final_type = kind

    title = name.strip() or Path(file.filename or "本地素材").stem
    item = LibraryItem(
        asset_type=final_type,
        name=title,
        badge="本地上传",
        tags=tags.strip(),
        description=description.strip() or f"上传自本地文件：{file.filename}",
        prompt=prompt.strip() or title,
        variants_json=json.dumps(["默认素材"], ensure_ascii=False),
        image_url=rel_url if kind == "image" else "",
        media_url=rel_url if kind in ("video", "audio") else "",
    )
    db.add(item)
    db.commit()
    db.refresh(item)
    return serialize_library_item(item)


@router.post("/from-asset/{asset_id}")
def save_asset_to_library(asset_id: int, db: Session = Depends(get_db)):
    """将当前项目中的资产一键收藏到跨项目全局公共资产库。"""
    a = db.query(Asset).filter(Asset.id == asset_id).first()
    if not a:
        raise HTTPException(status_code=404, detail="项目资产不存在")

    # 若公共库已有同名且同类型条目，直接更新其最新图片与提示词，避免重复堆积
    existing = (
        db.query(LibraryItem)
        .filter(LibraryItem.name == a.name, LibraryItem.asset_type == a.asset_type)
        .first()
    )
    if existing:
        existing.badge = a.badge
        existing.description = a.description
        existing.prompt = a.prompt
        existing.variants_json = a.variants_json
        if a.image_url:
            existing.image_url = a.image_url
        if a.turnaround_url:
            existing.turnaround_url = a.turnaround_url
        if a.media_url:
            existing.media_url = a.media_url
        if getattr(a, "voice_name", ""):
            existing.voice_name = a.voice_name
        db.commit()
        db.refresh(existing)
        return {"updated": True, "item": serialize_library_item(existing)}

    item = LibraryItem(
        asset_type=a.asset_type if a.asset_type in ("character", "scene", "prop", "image", "video", "audio") else "image",
        name=a.name,
        badge=a.badge,
        tags="",
        description=a.description,
        prompt=a.prompt,
        variants_json=a.variants_json or "[]",
        image_url=a.image_url or "",
        turnaround_url=a.turnaround_url or "",
        media_url=a.media_url or "",
        voice_name=getattr(a, "voice_name", "") or "",
    )
    db.add(item)
    db.commit()
    db.refresh(item)
    return {"updated": False, "item": serialize_library_item(item)}


@router.post("/{item_id}/import-to/{project_id}")
def import_library_to_project(item_id: int, project_id: int, db: Session = Depends(get_db)):
    """将公共资产库中的角色/场景/道具一键导入到指定项目并同步到画布。"""
    item = db.query(LibraryItem).filter(LibraryItem.id == item_id).first()
    if not item:
        raise HTTPException(status_code=404, detail="公共素材不存在")
    p = db.query(Project).filter(Project.id == project_id).first()
    if not p:
        raise HTTPException(status_code=404, detail="目标项目不存在")

    a = Asset(
        project_id=p.id,
        asset_type=item.asset_type,
        name=item.name,
        badge=item.badge or "公共库导入",
        description=item.description,
        prompt=item.prompt,
        variants_json=item.variants_json or "[]",
        image_url=item.image_url or "",
        turnaround_url=item.turnaround_url or "",
        media_url=item.media_url or "",
        voice_name=getattr(item, "voice_name", "") or "",
        status="done" if (item.image_url or item.media_url) else "idle",
    )
    db.add(a)
    db.commit()
    db.refresh(a)
    return serialize_asset(a)


@router.patch("/{item_id}")
def update_library_item(item_id: int, payload: LibraryItemUpdate, db: Session = Depends(get_db)):
    item = db.query(LibraryItem).filter(LibraryItem.id == item_id).first()
    if not item:
        raise HTTPException(status_code=404, detail="公共素材不存在")
    data = payload.model_dump(exclude_unset=True)
    if "variants" in data:
        item.variants_json = json.dumps(data.pop("variants") or [], ensure_ascii=False)
    for k, v in data.items():
        setattr(item, k, v)
    db.commit()
    db.refresh(item)
    return serialize_library_item(item)


@router.post("/{item_id}/upload-image")
async def upload_library_item_image(item_id: int, file: UploadFile = File(...), db: Session = Depends(get_db)):
    item = db.query(LibraryItem).filter(LibraryItem.id == item_id).first()
    if not item:
        raise HTTPException(status_code=404, detail="公共素材不存在")
    ext = Path(file.filename or ".png").suffix.lower() or ".png"
    if ext not in ALLOWED_IMAGE_EXTS:
        raise HTTPException(status_code=400, detail="请上传常见图片格式（png / jpg / webp）")

    filename = f"lib_img_{uuid.uuid4().hex[:12]}{ext}"
    out_path = STORAGE_DIR / "images" / filename
    data = await file.read(MAX_UPLOAD_MB * 1024 * 1024 + 1)
    if len(data) > MAX_UPLOAD_MB * 1024 * 1024:
        raise HTTPException(status_code=413, detail=f"图片不能超过 {MAX_UPLOAD_MB} MB")
    out_path.write_bytes(data)

    old_url = item.image_url
    item.image_url = f"/media/images/{filename}"
    db.commit()
    db.refresh(item)
    if old_url and old_url != item.image_url and not _is_media_still_used(db, old_url):
        cleanup_media_files([old_url])
    return serialize_library_item(item)


@router.delete("/{item_id}")
def delete_library_item(item_id: int, db: Session = Depends(get_db)):
    item = db.query(LibraryItem).filter(LibraryItem.id == item_id).first()
    if not item:
        raise HTTPException(status_code=404, detail="公共素材不存在")
    old_urls = [item.image_url, item.turnaround_url, item.media_url]
    db.delete(item)
    db.commit()
    to_remove = [u for u in set(old_urls) if u and not _is_media_still_used(db, u)]
    cleanup_media_files(to_remove)
    return {"ok": True}
