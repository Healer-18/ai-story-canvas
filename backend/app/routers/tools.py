import asyncio
import base64
import io
import json
import uuid
from pathlib import Path
from typing import Any, Dict, List, Optional

import httpx
from fastapi import APIRouter, Depends, File, HTTPException, UploadFile
from PIL import Image
from pydantic import BaseModel, Field
from sqlalchemy.orm import Session

from ..config import (
    ALLOWED_IMAGE_EXTS,
    ALLOWED_VIDEO_EXTS,
    STORAGE_DIR,
    safe_media_path,
)
from ..db import Asset, ModelConfig, Project, Shot, ToolRecord, get_db
from ..ffmpeg_engine import extract_video_keyframes, get_video_info
from ..providers import _extract_json_block, _gateway_v1, _is_demo, _is_unified_gateway, _normalize_base_url

router = APIRouter(prefix="/api/tools", tags=["tools"])


class RemakeAnalyzeRequest(BaseModel):
    video_url: str
    mode: str = "structure"  # structure | replace | advanced
    product_name: str = ""
    selling_points: str = ""
    product_image_url: str = ""
    model_config_id: Optional[int] = None


class RemakeShotInput(BaseModel):
    order_index: int = 1
    time_range: str = ""
    frame_url: str = ""
    shot_type: str = "中景"
    duration_sec: float = 4.0
    camera_motion: str = "推近"
    visual_prompt: str = ""
    dialogue: str = ""


class RemakeApplyRequest(BaseModel):
    project_id: int = 0  # 0 表示新建项目
    new_project_name: str = ""
    product_name: str = ""
    product_image_url: str = ""
    shots: List[RemakeShotInput] = Field(default_factory=list)


class ReversePromptRequest(BaseModel):
    media_url: str
    media_kind: str = "image"  # image | video
    language: str = "zh"  # zh | en | both
    focus: str = ""
    model_config_id: Optional[int] = None


class ViralBreakdownRequest(BaseModel):
    video_url: str = ""
    script_text: str = ""
    model_config_id: Optional[int] = None


class ProductScriptRequest(BaseModel):
    product_name: str
    target_audience: str = ""
    selling_points: str = ""
    style: str = "痛点反转"
    duration_sec: int = 30
    language: str = "zh"
    model_config_id: Optional[int] = None


def _pick_llm(db: Session, model_config_id: Optional[int] = None) -> Optional[ModelConfig]:
    if model_config_id:
        cfg = db.query(ModelConfig).filter(ModelConfig.id == model_config_id).first()
        if cfg:
            return cfg
    cfg = db.query(ModelConfig).filter(ModelConfig.capability == "llm", ModelConfig.is_default.is_(True)).first()
    return cfg or db.query(ModelConfig).filter(ModelConfig.capability == "llm").first()


def _serialize_record(r: ToolRecord) -> Dict[str, Any]:
    return {
        "id": r.id,
        "tool_type": r.tool_type,
        "title": r.title,
        "media_url": r.media_url,
        "input": json.loads(r.input_json or "{}"),
        "output": json.loads(r.output_json or "{}"),
        "created_at": r.created_at.isoformat() if r.created_at else "",
    }


def _describe_image_local(rel_url: str) -> Dict[str, Any]:
    """本地读取图片基础信息与主色调（离线与降级兜底用）。"""
    meta = {"width": 0, "height": 0, "orientation": "竖屏 9:16", "tone": "中性映画"}
    if not rel_url:
        return meta
    try:
        fp = safe_media_path(rel_url)
        if not fp.is_file():
            return meta
        with Image.open(fp) as im:
            w, h = im.size
            meta["width"], meta["height"] = w, h
            if w > h * 1.15:
                meta["orientation"] = "横屏 16:9"
            elif abs(w - h) <= min(w, h) * 0.15:
                meta["orientation"] = "方形 1:1"
            else:
                meta["orientation"] = "竖屏 9:16"
            small = im.convert("RGB").resize((24, 24))
            px = list(small.getdata())
            r_avg = sum(p[0] for p in px) / len(px)
            g_avg = sum(p[1] for p in px) / len(px)
            b_avg = sum(p[2] for p in px) / len(px)
            lum = 0.299 * r_avg + 0.587 * g_avg + 0.114 * b_avg
            if lum < 82:
                tone = "暗调电影感"
            elif lum > 178:
                tone = "明亮通透风"
            else:
                tone = "均衡自然光"
            if b_avg > r_avg + 14:
                tone += " · 冷青蓝调"
            elif r_avg > b_avg + 18:
                tone += " · 暖金氛围"
            meta["tone"] = tone
    except Exception:
        pass
    return meta


def _image_to_data_url(rel_url: str) -> Optional[str]:
    """将图片压缩至 <=768px JPEG data URL 供多模态大模型分析。"""
    try:
        fp = safe_media_path(rel_url)
        if not fp.is_file():
            return None
        with Image.open(fp) as im:
            im = im.convert("RGB")
            im.thumbnail((768, 768))
            buf = io.BytesIO()
            im.save(buf, format="JPEG", quality=80)
            b64 = base64.b64encode(buf.getvalue()).decode("ascii")
            return f"data:image/jpeg;base64,{b64}"
    except Exception:
        return None


async def _call_vision_or_text_llm(
    db: Session,
    system_prompt: str,
    user_text: str,
    image_rel_urls: List[str],
    model_config_id: Optional[int] = None,
) -> Optional[Dict[str, Any]]:
    """调用真实大模型（优先多模态视觉；若接口不支持图像输入则自动无感降级为纯文本）。演示模式返回 None。"""
    cfg = _pick_llm(db, model_config_id)
    try:
        if _is_demo(cfg):
            return None
    except Exception:
        return None

    base_url = _gateway_v1(cfg.base_url) if _is_unified_gateway(cfg.base_url) else _normalize_base_url(cfg.base_url)
    endpoint = base_url if base_url.endswith("/chat/completions") else f"{base_url}/chat/completions"
    headers = {
        "Authorization": f"Bearer {cfg.api_key or 'none'}",
        "Content-Type": "application/json",
    }

    data_urls = [u for u in (_image_to_data_url(r) for r in image_rel_urls[:4]) if u]

    async def _post(messages: List[Dict[str, Any]]) -> httpx.Response:
        payload = {
            "model": cfg.model_name or "gpt-4o-mini",
            "messages": messages,
            "temperature": 0.4,
        }
        async with httpx.AsyncClient(timeout=90.0) as client:
            return await client.post(endpoint, json=payload, headers=headers)

    try:
        if data_urls:
            user_content: List[Dict[str, Any]] = [{"type": "text", "text": user_text}]
            for du in data_urls:
                user_content.append({"type": "image_url", "image_url": {"url": du}})
            resp = await _post([
                {"role": "system", "content": system_prompt},
                {"role": "user", "content": user_content},
            ])
            if resp.status_code in (400, 404, 415, 422):
                # 自动降级纯文本
                resp = await _post([
                    {"role": "system", "content": system_prompt},
                    {"role": "user", "content": user_text},
                ])
        else:
            resp = await _post([
                {"role": "system", "content": system_prompt},
                {"role": "user", "content": user_text},
            ])
        resp.raise_for_status()
        content = resp.json()["choices"][0]["message"]["content"]
        return _extract_json_block(content)
    except Exception:
        return None


@router.get("/records")
def list_tool_records(tool_type: Optional[str] = None, db: Session = Depends(get_db)):
    q = db.query(ToolRecord)
    if tool_type:
        q = q.filter(ToolRecord.tool_type == tool_type)
    rows = q.order_by(ToolRecord.id.desc()).limit(30).all()
    return [_serialize_record(r) for r in rows]


@router.delete("/records/{record_id}")
def delete_tool_record(record_id: int, db: Session = Depends(get_db)):
    row = db.query(ToolRecord).filter(ToolRecord.id == record_id).first()
    if not row:
        raise HTTPException(status_code=404, detail="记录不存在")
    db.delete(row)
    db.commit()
    return {"ok": True}


@router.post("/upload-media")
async def upload_tool_media(file: UploadFile = File(...)):
    """上传图片（<=20MB）或视频（<=100MB），视频自动抽取关键帧供拆解与反推。"""
    ext = Path(file.filename or ".png").suffix.lower()
    if ext in ALLOWED_IMAGE_EXTS:
        kind, subdir, max_mb = "image", "images", 20
    elif ext in ALLOWED_VIDEO_EXTS:
        kind, subdir, max_mb = "video", "videos", 100
    else:
        raise HTTPException(status_code=400, detail=f"不支持的格式「{ext}」，请上传常见图片或视频文件")

    filename = f"tool_{uuid.uuid4().hex[:12]}{ext}"
    out_path = STORAGE_DIR / subdir / filename
    max_bytes = max_mb * 1024 * 1024
    total = 0
    try:
        with out_path.open("wb") as fp:
            while True:
                chunk = await file.read(1024 * 1024)
                if not chunk:
                    break
                total += len(chunk)
                if total > max_bytes:
                    raise HTTPException(status_code=413, detail=f"{'图片' if kind == 'image' else '视频'}不能超过 {max_mb} MB")
                fp.write(chunk)
    except HTTPException:
        out_path.unlink(missing_ok=True)
        raise

    rel_url = f"/media/{subdir}/{filename}"
    result: Dict[str, Any] = {
        "url": rel_url,
        "kind": kind,
        "filename": file.filename or filename,
        "duration_sec": 0.0,
        "width": 0,
        "height": 0,
        "frames": [],
    }
    if kind == "video":
        info = await asyncio.to_thread(get_video_info, out_path)
        frames = await asyncio.to_thread(extract_video_keyframes, rel_url, 5)
        result.update(info)
        result["frames"] = frames
    else:
        meta = await asyncio.to_thread(_describe_image_local, rel_url)
        result["width"] = meta["width"]
        result["height"] = meta["height"]
    return result


@router.post("/remake/analyze")
async def analyze_remake(payload: RemakeAnalyzeRequest, db: Session = Depends(get_db)):
    """爆款视频复刻拆解：抽取关键帧、还原节奏与镜头表，并按目标商品生成可直接投产的新分镜。"""
    if not payload.video_url.strip():
        raise HTTPException(status_code=400, detail="请先上传或选择一段参考爆款视频")

    src_path: Optional[Path] = None
    try:
        src_path = safe_media_path(payload.video_url)
    except ValueError:
        src_path = None

    info = await asyncio.to_thread(get_video_info, src_path) if (src_path and src_path.is_file()) else {"duration_sec": 15.0, "width": 720, "height": 1280}
    frames = await asyncio.to_thread(extract_video_keyframes, payload.video_url, 4)
    total_dur = max(6.0, float(info.get("duration_sec") or 16.0))
    product = (payload.product_name or "").strip() or "我的主推商品"
    points = [ln.strip() for ln in (payload.selling_points or "").splitlines() if ln.strip()]
    points_text = "、".join(points) if points else "高质感细节、立竿见影的效果与高性价比"
    mode_map = {
        "structure": "结构复刻（保留原片镜头节奏与景别，替换画面与台词为我的商品）",
        "replace": "元素替换（保留场景构图与动作逻辑，重点替换主体商品与文案）",
        "advanced": "高级重构（升级情绪钩子、运镜张力与收口转化话术）",
    }
    mode_label = mode_map.get(payload.mode, mode_map["structure"])

    llm_data = await _call_vision_or_text_llm(
        db=db,
        system_prompt=(
            "你是资深短视频爆款导演与电商编导。请根据原片关键帧与目标商品信息，输出严格 JSON 对象："
            '{"summary":"...","hook_analysis":"...","pacing":"...","shots":[{"order_index":1,"time_range":"00:00-00:03","original_desc":"...","shot_type":"近景特写","duration_sec":3.5,"camera_motion":"推近","visual_prompt":"...","dialogue":"..."}]}'
            "。输出 4~5 个可落地中文分镜，不要输出多余说明或 Markdown。"
        ),
        user_text=(
            f"复刻方式：{mode_label}\n"
            f"原片时长：{total_dur:.1f}s，分辨率：{info.get('width',0)}x{info.get('height',0)}\n"
            f"我的商品：{product}\n"
            f"核心卖点：{points_text}"
        ),
        image_rel_urls=[f["url"] for f in frames[:4]],
        model_config_id=payload.model_config_id,
    )

    if llm_data and isinstance(llm_data.get("shots"), list) and llm_data["shots"]:
        shots = []
        for idx, sh in enumerate(llm_data["shots"], start=1):
            frame_url = frames[min(idx - 1, len(frames) - 1)]["url"] if frames else ""
            shots.append({
                "order_index": idx,
                "time_range": sh.get("time_range") or f"{int((idx-1)*total_dur/len(llm_data['shots'])):02d}s-{int(idx*total_dur/len(llm_data['shots'])):02d}s",
                "frame_url": frame_url,
                "original_desc": sh.get("original_desc") or "参考原片对应镜头构图与节奏",
                "shot_type": sh.get("shot_type") or "中景",
                "duration_sec": float(sh.get("duration_sec") or 3.5),
                "camera_motion": sh.get("camera_motion") or "推近",
                "visual_prompt": sh.get("visual_prompt") or f"电影质感展示{product}",
                "dialogue": sh.get("dialogue") or f"来看看这款{product}的真实效果。",
            })
        out = {
            "summary": llm_data.get("summary") or f"已完成《{product}》{mode_label.split('（')[0]}镜头拆解。",
            "hook_analysis": llm_data.get("hook_analysis") or "前 3 秒采用强对比近景钩子直接锁住注意力。",
            "pacing": llm_data.get("pacing") or f"全片约 {total_dur:.1f}s，平均每镜 3~4s，节奏紧凑明快。",
            "duration_sec": total_dur,
            "frames": frames,
            "shots": shots,
        }
    else:
        seg = round(total_dur / 4, 1)
        p1 = points[0] if len(points) >= 1 else "一眼惊艳的高级质感"
        p2 = points[1] if len(points) >= 2 else "肉眼可见的细节升级"
        p3 = points[2] if len(points) >= 3 else "上手简单效果出众"
        templates = [
            ("近景特写", "推近", "前 3 秒抛出痛点或强反差视觉焦点", f"竖屏电影近景特写，{product}置于光影对比桌面，水光/质感清晰，浅景深缓缓推近", f"别再踩坑了！真正好用的{product}，第一眼就不一样。"),
            ("中景对话", "横移", "快速展示主角使用或对比动作", f"自然柔光中景，人物手持展示{product}核心结构，重点突出：{p1}，镜头轻盈横移", f"你看这个{p1}，上手体验跟普通款完全不是一个量级。"),
            ("特写强调", "固定", "细节微距佐证卖点真实性", f"影棚微距特写，精准呈现{product}的材质纹理与{p2}，高锐度侧逆光", f"放大细节看这里，{p2}、{p3}，用过就回不去了。"),
            ("中景收口", "拉远", "完整场景定格强化记忆与行动引导", f"干净高级的场景定格构图，{product}与礼盒完整入镜，暖调余韵缓缓拉远", f"想一步到位的朋友，这款{product}真的值得直接入。"),
        ]
        shots = []
        for idx, (st, mv, orig_d, vp, dlg) in enumerate(templates, start=1):
            t0 = round((idx - 1) * seg, 1)
            t1 = round(min(total_dur, idx * seg), 1)
            shots.append({
                "order_index": idx,
                "time_range": f"{int(t0):02d}s - {int(t1):02d}s",
                "frame_url": frames[min(idx - 1, len(frames) - 1)]["url"] if frames else "",
                "original_desc": orig_d,
                "shot_type": st,
                "duration_sec": max(2.5, round(t1 - t0, 1)),
                "camera_motion": mv,
                "visual_prompt": vp,
                "dialogue": dlg,
            })
        out = {
            "summary": f"已按「{mode_label.split('（')[0]}」完成原片拆解，并结合「{product}」卖点生成 {len(shots)} 个可直接投产的复刻分镜（内置智能导演引擎）。",
            "hook_analysis": "黄金前 3 秒采用近景视觉冲击 + 反常识开场句式，快速建立停驻理由。",
            "pacing": f"参考原片时长 {total_dur:.1f}s，采用「痛点钩子 → 展示验证 → 微距证据 → 转化收口」四段快节奏。",
            "duration_sec": total_dur,
            "frames": frames,
            "shots": shots,
        }

    rec = ToolRecord(
        tool_type="remake",
        title=f"爆款复刻 · {product}",
        media_url=payload.video_url,
        input_json=json.dumps(payload.model_dump(), ensure_ascii=False),
        output_json=json.dumps(out, ensure_ascii=False),
    )
    db.add(rec)
    db.commit()
    db.refresh(rec)
    return {"record_id": rec.id, **out}


@router.post("/remake/apply-to-project")
def apply_remake_to_project(payload: RemakeApplyRequest, db: Session = Depends(get_db)):
    """将复刻镜头表一键导入到现有项目或新建项目分镜台。"""
    if not payload.shots:
        raise HTTPException(status_code=400, detail="没有可导入的分镜数据")

    if payload.project_id > 0:
        proj = db.query(Project).filter(Project.id == payload.project_id).first()
        if not proj:
            raise HTTPException(status_code=404, detail="目标项目不存在")
    else:
        pname = (payload.new_project_name or "").strip() or f"复刻·{(payload.product_name or '新短剧').strip()}"
        proj = Project(
            name=pname,
            script_title=pname,
            aspect_ratio="9:16",
            selected_style="国产都市写实",
            style_confirmed=True,
        )
        db.add(proj)
        db.flush()

    linked_ids: List[int] = []
    if payload.product_name.strip() or payload.product_image_url.strip():
        prod_asset = Asset(
            project_id=proj.id,
            asset_type="prop",
            name=(payload.product_name or "主推商品").strip(),
            badge="复刻商品",
            description="来自爆款复刻工作台的目标商品参考",
            prompt=f"高清商业静物摄影，{(payload.product_name or '商品').strip()}，干净高级背景",
            image_url=payload.product_image_url.strip(),
            status="done" if payload.product_image_url.strip() else "idle",
        )
        db.add(prod_asset)
        db.flush()
        linked_ids.append(prod_asset.id)

    base_idx = db.query(Shot).filter(Shot.project_id == proj.id).count()
    for i, sh in enumerate(payload.shots, start=1):
        shot = Shot(
            project_id=proj.id,
            order_index=base_idx + i,
            title=f"复刻 {base_idx + i:02d}",
            shot_type=sh.shot_type or "中景",
            duration_sec=max(2.0, float(sh.duration_sec or 3.5)),
            dialogue=sh.dialogue or "",
            visual_prompt=sh.visual_prompt or "",
            camera_motion=sh.camera_motion or "推近",
            linked_asset_ids_json=json.dumps(linked_ids, ensure_ascii=False),
            image_url=sh.frame_url or "",
            image_status="done" if sh.frame_url else "idle",
        )
        db.add(shot)

    db.commit()
    return {"ok": True, "project_id": proj.id, "project_name": proj.name, "shot_count": len(payload.shots)}


@router.post("/prompt/reverse")
async def reverse_prompt(payload: ReversePromptRequest, db: Session = Depends(get_db)):
    """图片 / 视频反推提示词（支持中文 / English / 中英双语 + 5 维拆解）。"""
    if not payload.media_url.strip():
        raise HTTPException(status_code=400, detail="请先上传或选择一张图片或一段视频")

    frames: List[Dict[str, Any]] = []
    if payload.media_kind == "video":
        frames = await asyncio.to_thread(extract_video_keyframes, payload.media_url, 3)
        img_urls = [f["url"] for f in frames]
        meta = await asyncio.to_thread(_describe_image_local, img_urls[0]) if img_urls else {"orientation": "竖屏 9:16", "tone": "电影质感"}
    else:
        img_urls = [payload.media_url]
        meta = await asyncio.to_thread(_describe_image_local, payload.media_url)

    lang = payload.language or "zh"
    lang_desc = {"zh": "简体中文", "en": "English", "both": "中英双语对照"}.get(lang, "简体中文")

    llm_data = await _call_vision_or_text_llm(
        db=db,
        system_prompt=(
            "你是专业 AI 视觉导演与提示词工程师。请反推参考素材的完整可复用提示词，返回严格 JSON："
            '{"prompt":"...","negative_prompt":"...","dimensions":{"subject":"...","composition":"...","lighting":"...","style":"...","motion":"..."}}'
            f"。提示词语言：{lang_desc}。不要输出多余解释。"
        ),
        user_text=(
            f"素材类型：{'视频' if payload.media_kind == 'video' else '图片'}\n"
            f"画幅与色调：{meta.get('orientation','9:16')}，{meta.get('tone','自然光')}\n"
            f"用户重点关注：{payload.focus or '主体、构图、光影、材质与整体电影风格'}"
        ),
        image_rel_urls=img_urls,
        model_config_id=payload.model_config_id,
    )

    if llm_data and llm_data.get("prompt"):
        out = {
            "prompt": llm_data["prompt"],
            "negative_prompt": llm_data.get("negative_prompt") or "模糊, 低画质, 手指畸形, 水印文字, 过曝失真",
            "dimensions": llm_data.get("dimensions") or {},
            "meta": meta,
            "frames": frames,
        }
    else:
        orient = meta.get("orientation", "竖屏 9:16")
        tone = meta.get("tone", "均衡自然光")
        is_vid = payload.media_kind == "video"
        zh_prompt = (
            f"电影级写实画面，{orient}构图，主体居于视觉黄金焦点，细节锐利丰富，{tone}，柔和浅景深虚化背景，胶片级光影层次与真实材质纹理"
            + ("，摄影机缓慢稳定推近，人物与环境运动自然连贯" if is_vid else "")
            + (f"，重点突出：{payload.focus}" if payload.focus.strip() else "")
        )
        en_prompt = (
            f"cinematic photorealistic {'shot' if is_vid else 'still'}, {orient.split(' ')[-1]} composition, sharp subject in golden-ratio focus, "
            "refined film lighting, shallow depth of field, natural skin and surface texture, subtle film grain"
            + (", smooth slow dolly-in camera movement, coherent natural motion" if is_vid else "")
        )
        final_prompt = en_prompt if lang == "en" else (f"{zh_prompt}\n\n{en_prompt}" if lang == "both" else zh_prompt)
        out = {
            "prompt": final_prompt,
            "negative_prompt": "blurry, low quality, deformed hands, watermark, text artifact" if lang == "en" else "模糊, 低画质, 畸形手指, 画面闪烁, 水印文字",
            "dimensions": {
                "subject": payload.focus.strip() or "清晰核心主体，轮廓分明，细节完整",
                "composition": f"{orient} · 黄金分割主体构图，背景柔和留白",
                "lighting": f"{tone} · 层次细腻，主体边缘微光勾勒",
                "style": "写实电影剧照质感，高宽容度调色，轻微胶片颗粒",
                "motion": "缓慢稳定推近，微弱环境光影流动" if is_vid else "静态高清定帧，适合作为图生视频首帧",
            },
            "meta": meta,
            "frames": frames,
        }

    rec = ToolRecord(
        tool_type="reverse_prompt",
        title=f"提示词反推 · {'视频' if payload.media_kind == 'video' else '图片'}",
        media_url=payload.media_url,
        input_json=json.dumps(payload.model_dump(), ensure_ascii=False),
        output_json=json.dumps(out, ensure_ascii=False),
    )
    db.add(rec)
    db.commit()
    db.refresh(rec)
    return {"record_id": rec.id, **out}


@router.post("/prompt/viral-breakdown")
async def breakdown_viral(payload: ViralBreakdownRequest, db: Session = Depends(get_db)):
    """爆款拆解：提取黄金 3 秒钩子、结构公式、情绪曲线与逐段可复用脚本。"""
    if not payload.video_url.strip() and not payload.script_text.strip():
        raise HTTPException(status_code=400, detail="请上传爆款视频，或粘贴爆款文案内容")

    frames = await asyncio.to_thread(extract_video_keyframes, payload.video_url, 4) if payload.video_url.strip() else []
    llm_data = await _call_vision_or_text_llm(
        db=db,
        system_prompt=(
            "你是爆款短视频拆解专家。请输出严格 JSON："
            '{"hook_3s":"...","formula":"...","emotion_curve":"...","reusable_script":"...","segments":[{"stage":"开场钩子","timing":"0-3s","purpose":"...","prompt":"..."}]}'
            "。全部使用简体中文，不要多余说明。"
        ),
        user_text=f"参考文案：\n{payload.script_text or '（用户仅上传了视频，请结合关键帧分析结构）'}",
        image_rel_urls=[f["url"] for f in frames[:4]],
        model_config_id=payload.model_config_id,
    )

    if llm_data and llm_data.get("hook_3s"):
        out = {**llm_data, "frames": frames}
    else:
        snippet = (payload.script_text or "").strip().splitlines()
        first_line = snippet[0][:40] if snippet else "反常识结论 + 近景强烈视觉冲突"
        out = {
            "hook_3s": f"前 3 秒抓手：{first_line} —— 用明确痛点或结果倒置迫使观众停驻。",
            "formula": "强反差钩子（0-3s） → 痛点场景共鸣（3-10s） → 核心反转/证据展示（10-22s） → 价值收口引导（22-30s）",
            "emotion_curve": "好奇拉满 → 轻微焦虑/共鸣 → 豁然开朗/爽感释放 → 信任与收藏行动",
            "reusable_script": (
                "【0-3s 钩子】你以为真正决定结果的只是预算？其实 90% 的人都忽略了这个关键细节。\n"
                "【3-10s 共鸣】之前我也一样反复返工，直到把流程换成这套结构。\n"
                "【10-22s 反转】直接看前后对比——第一步定调，第二步锁定主体，第三步精准节奏。\n"
                "【22-30s 收口】点赞收藏这套公式，下次创作直接套用。"
            ),
            "segments": [
                {"stage": "黄金 3s 钩子", "timing": "0-3s", "purpose": "阻断划走、建立好奇", "prompt": "近景特写强对比光影，人物眼神直视镜头迅速推近"},
                {"stage": "痛点场景", "timing": "3-10s", "purpose": "引发共鸣", "prompt": "中景快切展示常见困惑瞬间，冷色调情绪"},
                {"stage": "核心证据", "timing": "10-22s", "purpose": "建立信任与爽感", "prompt": "明亮清晰特写与对比构图，微距呈现细节"},
                {"stage": "记忆收口", "timing": "22-30s", "purpose": "引导点赞收藏", "prompt": "干净高级定格画面，缓缓拉远留出字幕空间"},
            ],
            "frames": frames,
        }

    rec = ToolRecord(
        tool_type="viral_breakdown",
        title="爆款结构拆解",
        media_url=payload.video_url,
        input_json=json.dumps(payload.model_dump(), ensure_ascii=False),
        output_json=json.dumps(out, ensure_ascii=False),
    )
    db.add(rec)
    db.commit()
    db.refresh(rec)
    return {"record_id": rec.id, **out}


@router.post("/prompt/product-script")
async def generate_product_script(payload: ProductScriptRequest, db: Session = Depends(get_db)):
    """商品生成脚本：输入商品名与卖点，一键生成带货完整口播脚本与逐镜画面提示词。"""
    product = payload.product_name.strip()
    if not product:
        raise HTTPException(status_code=400, detail="请输入商品或主题名称")

    audience = payload.target_audience.strip() or "追求品质与效率的年轻消费群体"
    points = [ln.strip() for ln in (payload.selling_points or "").splitlines() if ln.strip()]
    points_str = "、".join(points) if points else "质感出众、上手轻松、体验明显升级"

    llm_data = await _call_vision_or_text_llm(
        db=db,
        system_prompt=(
            "你是金牌带货短视频编导。请为商品创作高转化脚本，输出严格 JSON："
            '{"title":"...","cover_idea":"...","full_script":"...","shots":[{"title":"镜 01","duration_sec":4,"dialogue":"...","visual_prompt":"..."}]}'
            "。输出 4~6 个清晰分镜，不要多余解释。"
        ),
        user_text=(
            f"商品名：{product}\n"
            f"目标人群：{audience}\n"
            f"核心卖点：{points_str}\n"
            f"脚本风格：{payload.style}\n"
            f"目标时长：{payload.duration_sec}s"
        ),
        image_rel_urls=[],
        model_config_id=payload.model_config_id,
    )

    if llm_data and llm_data.get("full_script"):
        out = llm_data
    else:
        seg = max(3.0, round(float(payload.duration_sec or 30) / 4.0, 1))
        p1 = points[0] if len(points) >= 1 else "一眼高级的细节做工"
        p2 = points[1] if len(points) >= 2 else "直观对比的实用体验"
        shots = [
            {
                "title": "分镜 01 · 开场钩子",
                "duration_sec": seg,
                "dialogue": f"如果你也是{audience}，一定先别划走——看看这款{product}到底凭什么出圈！",
                "visual_prompt": f"竖屏近景特写，{product}在电影感侧逆光中缓缓推近，高级浅景深",
            },
            {
                "title": "分镜 02 · 核心卖点",
                "duration_sec": seg,
                "dialogue": f"首先最打动我的是它的{p1}，细节质感肉眼可见。",
                "visual_prompt": f"微距特写展示{product}核心工艺与材质光泽，镜头平稳横移",
            },
            {
                "title": "分镜 03 · 场景实测",
                "duration_sec": seg,
                "dialogue": f"实际用下来，{p2}这一点真的省心太多了，每天都在用。",
                "visual_prompt": f"暖阳生活化场景中景，自然使用{product}的真实动作画面，清新通透",
            },
            {
                "title": "分镜 04 · 信任收口",
                "duration_sec": seg,
                "dialogue": f"想给自己或朋友挑一份不踩雷的好物，这款{product}闭眼冲就对了。",
                "visual_prompt": f"高定影棚定格构图，{product}完整居中留白，柔和光斑缓慢拉远",
            },
        ]
        out = {
            "title": f"{payload.style} · {product}种草脚本（{payload.duration_sec}s）",
            "cover_idea": f"高对比微距特写{product} + 6 字内醒目短标题：「终于找到它了」",
            "full_script": "\n".join(f"【{s['title']}】{s['dialogue']}" for s in shots),
            "shots": shots,
        }

    rec = ToolRecord(
        tool_type="product_script",
        title=f"商品脚本 · {product}",
        media_url="",
        input_json=json.dumps(payload.model_dump(), ensure_ascii=False),
        output_json=json.dumps(out, ensure_ascii=False),
    )
    db.add(rec)
    db.commit()
    db.refresh(rec)
    return {"record_id": rec.id, **out}
