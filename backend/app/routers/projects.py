import io
import json
import re
import uuid
from pathlib import Path
from typing import Optional

from fastapi import APIRouter, Depends, File, HTTPException, UploadFile
from sqlalchemy.orm import Session

from ..config import (
    ALLOWED_AUDIO_EXTS,
    ALLOWED_SCRIPT_EXTS,
    MAX_UPLOAD_MB,
    STORAGE_DIR,
    cleanup_media_files,
)
from ..db import Asset, ChatMessage, ExportJob, LibraryItem, ModelConfig, Project, Shot, WorkflowTemplate, get_db
from ..providers import DEFAULT_STYLES, generate_chat_reply, parse_script_with_model
from ..schemas import (
    BatchGenerateRequest,
    ChatSendRequest,
    GridGenerateRequest,
    ProjectCreate,
    ProjectUpdate,
    ScriptParseRequest,
    StyleConfirmRequest,
)
from ..serializers import (
    serialize_asset,
    serialize_export,
    serialize_message,
    serialize_project,
    serialize_shot,
)

router = APIRouter(prefix="/api/projects", tags=["projects"])


def _get_default_model(db: Session, capability: str, model_config_id: Optional[int] = None) -> Optional[ModelConfig]:
    if model_config_id:
        cfg = db.query(ModelConfig).filter(ModelConfig.id == model_config_id).first()
        if cfg:
            return cfg
    cfg = (
        db.query(ModelConfig)
        .filter(ModelConfig.capability == capability, ModelConfig.is_default.is_(True))
        .first()
    )
    if cfg:
        return cfg
    return db.query(ModelConfig).filter(ModelConfig.capability == capability).first()


def _extract_uploaded_text(filename: str, content: bytes) -> str:
    ext = Path(filename or "").suffix.lower()
    if ext == ".docx":
        from docx import Document

        doc = Document(io.BytesIO(content))
        return "\n".join(p.text for p in doc.paragraphs if p.text.strip())
    for enc in ("utf-8-sig", "utf-8", "gb18030", "gbk"):
        try:
            return content.decode(enc)
        except Exception:
            continue
    return content.decode("utf-8", errors="ignore")


@router.get("")
def list_projects(db: Session = Depends(get_db)):
    items = db.query(Project).order_by(Project.updated_at.desc()).all()
    return [serialize_project(p) for p in items]


@router.post("")
def create_project(payload: ProjectCreate, db: Session = Depends(get_db)):
    p = Project(
        name=payload.name.strip() or "未命名画布",
        script_title=payload.script_title.strip() or "提词器大字稿",
        aspect_ratio=payload.aspect_ratio or "9:16",
        raw_script=payload.raw_script or "",
        style_options_json=json.dumps(DEFAULT_STYLES, ensure_ascii=False),
    )
    db.add(p)
    db.commit()
    db.refresh(p)

    db.add(
        ChatMessage(
            project_id=p.id,
            role="assistant",
            content="欢迎使用独立 AI 短剧画布！请在右侧上传提词器文案（支持 .txt / .md / .docx / .srt），或直接粘贴大字稿，我会自动为你拆分角色、场景、道具和分镜，并同步到完整画布。",
            message_type="text",
        )
    )
    db.commit()
    return serialize_project(p)


@router.get("/{project_id}")
def get_project_detail(project_id: int, db: Session = Depends(get_db)):
    p = db.query(Project).filter(Project.id == project_id).first()
    if not p:
        raise HTTPException(status_code=404, detail="项目不存在")
    assets = db.query(Asset).filter(Asset.project_id == project_id).order_by(Asset.id.asc()).all()
    shots = db.query(Shot).filter(Shot.project_id == project_id).order_by(Shot.order_index.asc(), Shot.id.asc()).all()
    messages = db.query(ChatMessage).filter(ChatMessage.project_id == project_id).order_by(ChatMessage.id.asc()).all()
    exports = db.query(ExportJob).filter(ExportJob.project_id == project_id).order_by(ExportJob.id.desc()).all()
    return {
        "project": serialize_project(p),
        "assets": [serialize_asset(a) for a in assets],
        "shots": [serialize_shot(s) for s in shots],
        "messages": [serialize_message(m) for m in messages],
        "exports": [serialize_export(e) for e in exports],
    }


@router.patch("/{project_id}")
def update_project(project_id: int, payload: ProjectUpdate, db: Session = Depends(get_db)):
    p = db.query(Project).filter(Project.id == project_id).first()
    if not p:
        raise HTTPException(status_code=404, detail="项目不存在")
    data = payload.model_dump(exclude_unset=True)
    for k, v in data.items():
        setattr(p, k, v)
    db.commit()
    db.refresh(p)
    return serialize_project(p)


@router.delete("/{project_id}")
def delete_project(project_id: int, db: Session = Depends(get_db)):
    p = db.query(Project).filter(Project.id == project_id).first()
    if not p:
        raise HTTPException(status_code=404, detail="项目不存在")

    # 收集该项目关联的所有本地媒体文件，删除项目后自动清理磁盘空间
    media_urls = [p.bgm_url]
    for a in db.query(Asset).filter(Asset.project_id == project_id).all():
        media_urls.extend([a.image_url, a.turnaround_url, a.media_url])
    for s in db.query(Shot).filter(Shot.project_id == project_id).all():
        media_urls.extend([s.image_url, s.video_url, s.audio_url])
    for e in db.query(ExportJob).filter(ExportJob.project_id == project_id).all():
        media_urls.extend([e.output_url, e.srt_url])

    db.delete(p)
    db.commit()
    # 跳过仍被全局公共素材库或其他项目引用的本地文件，避免误删
    safe_to_delete = []
    for u in set(u for u in media_urls if u):
        in_lib = db.query(LibraryItem).filter((LibraryItem.image_url == u) | (LibraryItem.media_url == u)).first()
        in_asset = db.query(Asset).filter((Asset.image_url == u) | (Asset.media_url == u)).first()
        if not in_lib and not in_asset:
            safe_to_delete.append(u)
    cleanup_media_files(safe_to_delete)
    return {"ok": True}


@router.post("/{project_id}/upload-script")
async def upload_script(
    project_id: int,
    file: UploadFile = File(...),
    db: Session = Depends(get_db),
):
    p = db.query(Project).filter(Project.id == project_id).first()
    if not p:
        raise HTTPException(status_code=404, detail="项目不存在")
    ext = Path(file.filename or ".txt").suffix.lower() or ".txt"
    if ext not in ALLOWED_SCRIPT_EXTS:
        raise HTTPException(status_code=400, detail="不支持的文案格式，请上传 .txt / .md / .docx / .srt 文件")

    raw = await file.read(10 * 1024 * 1024 + 1)
    if len(raw) > 10 * 1024 * 1024:
        raise HTTPException(status_code=413, detail="文案文件不能超过 10 MB")
    text = _extract_uploaded_text(file.filename or "script.txt", raw).strip()
    if not text:
        raise HTTPException(status_code=400, detail="文件内容为空，无法读取文案")

    safe_name = f"script_{uuid.uuid4().hex[:10]}{ext}"
    (STORAGE_DIR / "uploads" / safe_name).write_bytes(raw)

    p.raw_script = text
    p.script_title = Path(file.filename or "提词器大字稿").stem
    db.add(
        ChatMessage(
            project_id=p.id,
            role="user",
            content=f"已上传提词器文案《{file.filename}》（共 {len(text)} 字）",
            message_type="text",
        )
    )
    db.commit()
    db.refresh(p)
    return {"project": serialize_project(p), "char_count": len(text)}


@router.post("/{project_id}/upload-bgm")
async def upload_bgm(
    project_id: int,
    file: UploadFile = File(...),
    db: Session = Depends(get_db),
):
    p = db.query(Project).filter(Project.id == project_id).first()
    if not p:
        raise HTTPException(status_code=404, detail="项目不存在")
    ext = Path(file.filename or ".mp3").suffix.lower() or ".mp3"
    if ext not in ALLOWED_AUDIO_EXTS:
        raise HTTPException(status_code=400, detail="背景音乐仅支持常见音频格式（mp3 / wav / m4a / aac / ogg / flac）")

    filename = f"bgm_{uuid.uuid4().hex[:10]}{ext}"
    out_path = STORAGE_DIR / "bgm" / filename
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
                    raise HTTPException(status_code=413, detail=f"音频文件超过大小限制（最大 {MAX_UPLOAD_MB} MB）")
                fp.write(chunk)
    except HTTPException:
        out_path.unlink(missing_ok=True)
        raise

    old_bgm = p.bgm_url
    p.bgm_url = f"/media/bgm/{filename}"
    db.commit()
    db.refresh(p)
    if old_bgm and old_bgm != p.bgm_url:
        cleanup_media_files([old_bgm])
    return {"bgm_url": p.bgm_url, "project": serialize_project(p)}


@router.post("/{project_id}/parse-script")
async def parse_script(
    project_id: int,
    payload: ScriptParseRequest,
    db: Session = Depends(get_db),
):
    p = db.query(Project).filter(Project.id == project_id).first()
    if not p:
        raise HTTPException(status_code=404, detail="项目不存在")

    script_text = (payload.script_text if payload.script_text is not None else p.raw_script).strip()
    if not script_text:
        raise HTTPException(status_code=400, detail="请先上传或输入提词器文案")

    if payload.script_title:
        p.script_title = payload.script_title.strip()
    p.raw_script = script_text

    llm_cfg = _get_default_model(db, "llm", payload.model_config_id)
    try:
        parsed = await parse_script_with_model(script_text, p.script_title, llm_cfg)
    except Exception as exc:
        raise HTTPException(status_code=500, detail=f"拆解文案失败：{exc}")

    if payload.clear_existing:
        db.query(Asset).filter(
            Asset.project_id == p.id,
            Asset.asset_type.in_(["character", "scene", "prop", "script"]),
        ).delete(synchronize_session=False)
        db.query(Shot).filter(Shot.project_id == p.id).delete(synchronize_session=False)

    script_asset = Asset(
        project_id=p.id,
        asset_type="script",
        name=p.script_title or "提词器大字稿",
        badge="原文",
        description=f"共 {len(script_text)} 字",
        prompt=script_text[:2000],
        status="done",
    )
    db.add(script_asset)

    name_to_asset_id = {}

    def _add_group(items, asset_type):
        for item in items or []:
            nm = str(item.get("name", "")).strip()
            if not nm:
                continue
            variants = item.get("variants") or ["默认形象"]
            badge = item.get("badge") or f"共{len(variants)}个形象"
            a = Asset(
                project_id=p.id,
                asset_type=asset_type,
                name=nm,
                badge=badge,
                description=str(item.get("description", "")),
                prompt=str(item.get("prompt", "")),
                variants_json=json.dumps(variants, ensure_ascii=False),
                status="idle",
            )
            db.add(a)
            db.flush()
            name_to_asset_id[nm] = a.id

    _add_group(parsed.get("characters"), "character")
    _add_group(parsed.get("scenes"), "scene")
    _add_group(parsed.get("props"), "prop")

    for idx, sh in enumerate(parsed.get("shots") or [], start=1):
        linked_ids = []
        for nm in list(sh.get("character_names") or []) + [sh.get("scene_name")] + list(sh.get("prop_names") or []):
            if nm and nm in name_to_asset_id and name_to_asset_id[nm] not in linked_ids:
                linked_ids.append(name_to_asset_id[nm])
        shot = Shot(
            project_id=p.id,
            order_index=idx,
            title=str(sh.get("title") or f"分镜 {idx:02d}"),
            shot_type=str(sh.get("shot_type") or "中景"),
            duration_sec=float(sh.get("duration_sec") or 4.0),
            dialogue=str(sh.get("dialogue") or ""),
            visual_prompt=str(sh.get("visual_prompt") or ""),
            camera_motion=str(sh.get("camera_motion") or "缓慢推近"),
            linked_asset_ids_json=json.dumps(linked_ids, ensure_ascii=False),
        )
        db.add(shot)

    styles = parsed.get("style_options") or DEFAULT_STYLES
    p.style_options_json = json.dumps(styles, ensure_ascii=False)
    p.style_confirmed = False

    summary = parsed.get("summary") or "已完成提词器文案拆解，请选择画风后确认。"
    db.add(
        ChatMessage(
            project_id=p.id,
            role="assistant",
            content=summary,
            message_type="style_picker",
            meta_json=json.dumps({"style_options": styles}, ensure_ascii=False),
        )
    )
    db.commit()
    return get_project_detail(p.id, db)


@router.post("/{project_id}/confirm-style")
def confirm_style(project_id: int, payload: StyleConfirmRequest, db: Session = Depends(get_db)):
    p = db.query(Project).filter(Project.id == project_id).first()
    if not p:
        raise HTTPException(status_code=404, detail="项目不存在")
    p.selected_style = payload.style_name.strip()
    if payload.style_prompt:
        p.style_prompt = payload.style_prompt.strip()
    else:
        for s in json.loads(p.style_options_json or "[]"):
            if s.get("name") == p.selected_style:
                p.style_prompt = s.get("prompt", "")
                break
    if payload.aspect_ratio:
        p.aspect_ratio = payload.aspect_ratio.strip()
    p.style_confirmed = True

    db.add(
        ChatMessage(
            project_id=p.id,
            role="user",
            content="我已确认以上信息",
            message_type="text",
        )
    )
    db.add(
        ChatMessage(
            project_id=p.id,
            role="assistant",
            content=f"画风已保存：{p.selected_style}，画面比例 {p.aspect_ratio}。之后所有基于本剧本的角色、场景、故事板都会统一按这个风格出图。",
            message_type="style_confirmed",
        )
    )
    db.commit()
    return get_project_detail(p.id, db)


async def _try_execute_canvas_agent_command(project: Project, content: str, db: Session) -> Optional[str]:
    """AI 导演智能体画布直操引擎：识别自然语言导演指令并直接修改画布、分镜、连线与生成任务。"""
    text = content.strip()
    assets = db.query(Asset).filter(Asset.project_id == project.id).all()
    shots = db.query(Shot).filter(Shot.project_id == project.id).order_by(Shot.order_index.asc(), Shot.id.asc()).all()

    # 1. 创建四宫格 / 九宫格选镜节点
    if any(k in text for k in ("四宫格", "九宫格", "4宫格", "9宫格", "选镜板")):
        from .canvas import generate_canvas_grid

        grid_size = 9 if ("九宫格" in text or "9宫格" in text) else 4
        # 自动挑选提到的角色或场景参考图
        ref_urls = [a.image_url for a in assets if a.name and a.name in text and a.image_url][:3]
        res = await generate_canvas_grid(
            project.id,
            GridGenerateRequest(
                prompt=text,
                title=f"AI 导演·{'九' if grid_size == 9 else '四'}宫格选镜",
                grid_size=grid_size,
                ref_image_urls=ref_urls,
            ),
            db,
        )
        return f"✅ 已直接在画布为你生成「{res['asset']['name']}」节点！切换到「画布」点开该节点，即可点击任意一格免费无损切出高清首帧。"

    # 2. 拆镜 / 新增分镜（支持同时拆成远景+特写等多镜，并自动关联提到的资产）
    if any(k in text for k in ("加一镜", "加一个", "新增分镜", "增加分镜", "拆成", "拆为")):
        if "分镜" in text or "镜" in text or "特写" in text or "远景" in text or "中景" in text:
            mentioned_ids = [a.id for a in assets if a.name and a.name in text and a.asset_type in ("character", "scene", "prop")]
            if not mentioned_ids:
                mentioned_ids = [a.id for a in assets if a.asset_type in ("character", "scene")][:2]
            shot_types = [st for st in ("远景", "全景", "中景", "近景", "特写", "过肩反打") if st in text]
            if not shot_types:
                shot_types = ["特写" if "特写" in text else "中景"]

            created_names = []
            base_idx = len(shots)
            for i, st in enumerate(shot_types[:3], start=1):
                s = Shot(
                    project_id=project.id,
                    order_index=base_idx + i,
                    title=f"分镜 {base_idx + i:02d} ({st})",
                    shot_type=st,
                    duration_sec=3.5 if st == "特写" else 4.5,
                    dialogue=re.sub(r"^(请|帮我)?(新增|加一个|加一镜|增加)?(分镜|镜头)?[：:\s]*", "", text)[:80],
                    visual_prompt=f"{st}镜头，{text}，电影级构图与光影",
                    camera_motion="缓慢推近" if st in ("特写", "近景") else "轻微横移",
                    linked_asset_ids_json=json.dumps(mentioned_ids, ensure_ascii=False),
                )
                db.add(s)
                created_names.append(s.title)
            db.commit()
            linked_names = [a.name for a in assets if a.id in mentioned_ids]
            return (
                f"✅ 已直接为你操作画布与分镜板：新增 {len(created_names)} 个分镜（{'、'.join(created_names)}）"
                + (f"，并自动连线关联资产：{'、'.join(linked_names)}" if linked_names else "")
                + "。"
            )

    # 3. 关联 / 连线资产到指定分镜
    if any(k in text for k in ("关联到", "连线到", "连到第", "绑定到第")) and shots:
        m = re.search(r"第\s*(\d+)\s*镜", text)
        target_idx = (int(m.group(1)) - 1) if m else 0
        target_shot = shots[max(0, min(len(shots) - 1, target_idx))]
        if any(k in text for k in ("全员", "所有角色", "全部角色")):
            add_ids = [a.id for a in assets if a.asset_type == "character"]
        elif any(k in text for k in ("全部资产", "所有资产")):
            add_ids = [a.id for a in assets if a.asset_type in ("character", "scene", "prop")]
        else:
            add_ids = [a.id for a in assets if a.name and a.name in text]
        if add_ids:
            cur = json.loads(target_shot.linked_asset_ids_json or "[]")
            for aid in add_ids:
                if aid not in cur:
                    cur.append(aid)
            target_shot.linked_asset_ids_json = json.dumps(cur, ensure_ascii=False)
            db.commit()
            names = [a.name for a in assets if a.id in add_ids]
            return f"✅ 已直接为你拉线关联：将「{'、'.join(names)}」连入「{target_shot.title}」，画布与分镜板已实时同步！"

    # 4. 一键套用工作流模板
    if any(k in text for k in ("套用模板", "应用模板", "加载模板", "工作流模板")):
        from .canvas import apply_workflow_template

        tpls = db.query(WorkflowTemplate).order_by(WorkflowTemplate.id.asc()).all()
        if tpls:
            chosen = next((t for t in tpls if t.name in text), tpls[0])
            res = apply_workflow_template(project.id, chosen.id, db)
            return f"✅ 已在画布上为你展开模板「{chosen.name}」（新增 {res['created_count']} 个打组节点与连线），切到「画布」即可查看并一键连跑！"

    # 4.5 一句话操控 3D 导演台构图与机位（例如：「镜 3 推到近景、人物移到画面左侧」「把镜1的3D站位复制到镜2」）
    if shots:
        d3d_copy_m = re.search(r"(?:把|将)?(?:第|分镜|镜)\s*(\d+)\s*.*?(?:3D|三维|站位|快照).*?(?:复制到|同步到|套用到)(?:第|分镜|镜)\s*(\d+)", text, re.IGNORECASE)
        if d3d_copy_m:
            from .director3d import CopySnapshotRequest, copy_snapshot_to_shot

            s_idx = max(0, min(len(shots) - 1, int(d3d_copy_m.group(1)) - 1))
            t_idx = max(0, min(len(shots) - 1, int(d3d_copy_m.group(2)) - 1))
            keep_cam = "连同机位" not in text and "机位也" not in text
            res = copy_snapshot_to_shot(shots[s_idx].id, shots[t_idx].id, CopySnapshotRequest(keep_target_camera=keep_cam), db)
            return (
                f"✅ 已将「{shots[s_idx].title}」的 3D 场景快照复制到「{shots[t_idx].title}」"
                f"（{'仅复制站位与场景，保留目标独立机位' if keep_cam else '连同机位一并复制'}），可在 3D 导演台中继续微调。"
            )

        d3d_shot_m = re.search(r"(?:第|分镜|镜)\s*(\d+)", text)
        d3d_size = next((sz for sz in ("远景", "全景", "中景", "近景", "特写") if sz in text), None)
        d3d_pos = (
            "left" if any(k in text for k in ("画面左侧", "画面左边", "移到左", "靠左", "左移"))
            else ("right" if any(k in text for k in ("画面右侧", "画面右边", "移到右", "靠右", "右移"))
                  else ("center" if any(k in text for k in ("画面中央", "画面中间", "居中", "移到中间")) else None))
        )
        d3d_pitch = -12.0 if "仰拍" in text else (22.0 if "俯拍" in text else (6.0 if "平视" in text else None))
        d3d_motion = next((mv for mv in ("环绕", "推", "拉", "摇", "移", "跟") if (f"{mv}镜" in text or f"运镜{mv}" in text or (mv == "推" and "推到" in text))), None)
        is_d3d_intent = bool(
            (d3d_shot_m or "3D" in text.upper() or "构图" in text or "机位" in text)
            and (d3d_size or d3d_pos or d3d_pitch is not None or "导出3D" in text.upper() or "3D导演台" in text.upper())
        )
        if is_d3d_intent and not any(k in text for k in ("新增", "加一个", "加一镜", "增加分镜", "增加镜头")):
            from .director3d import AdjustDirector3DRequest, adjust_shot_director3d

            target_idx = max(0, min(len(shots) - 1, int(d3d_shot_m.group(1)) - 1)) if d3d_shot_m else 0
            target_shot = shots[target_idx]
            char_name = next((a.name for a in assets if a.asset_type == "character" and a.name and a.name in text), None)
            adj = AdjustDirector3DRequest(
                shot_size=d3d_size,
                pitch=d3d_pitch,
                character_name=char_name,
                screen_position=d3d_pos,
                motion_type=d3d_motion,
                enable_motion_track=True if d3d_motion else None,
                auto_export=True,
            )
            res = adjust_shot_director3d(target_shot.id, adj, db)
            cam = res["state"]["camera"]
            char_layout = [r for r in res.get("layout", []) if r.get("kind") == "character"]
            pos_txt = "、".join(f"{c['name']}({c['screen_position']}/{c['facing']})" for c in char_layout[:3]) or "无角色"
            return (
                f"✅ 已通过 3D 导演台调整「{target_shot.title}」并回填分镜：\n"
                f"- 景别与机位：{cam['shot_size']} · {int(round(cam['focal']))}mm · 环绕 {cam['yaw']}° / 俯仰 {cam['pitch']}°\n"
                f"- 人物站位回读：{pos_txt}\n"
                f"- 构图来源：已标注为 `3D 导演台`（模式：{res['export_mode']}），首帧与视频生成均可直接引用。"
            )

    # 5. 一键批量生成
    if any(k in text for k in ("批量生成资产", "批量生图", "批量生首帧", "批量配音")):
        from .assets import batch_generate

        target = "shots_audio" if "配音" in text else ("shots_image" if "首帧" in text else "assets")
        res = await batch_generate(project.id, BatchGenerateRequest(target=target, only_missing=True), db)
        return f"✅ 已直接执行批量任务：成功 {res['ok_count']} 项，失败 {res['fail_count']} 项，结果已同步画布。"

    return None


@router.post("/{project_id}/chat")
async def send_chat(project_id: int, payload: ChatSendRequest, db: Session = Depends(get_db)):
    p = db.query(Project).filter(Project.id == project_id).first()
    if not p:
        raise HTTPException(status_code=404, detail="项目不存在")
    content = (payload.content or "").strip()
    if not content:
        raise HTTPException(status_code=400, detail="输入内容不能为空")

    db.add(ChatMessage(project_id=p.id, role="user", content=content, message_type="text"))
    db.commit()

    # 优先识别 AI 导演直操画布指令（人机双入口）
    agent_reply = await _try_execute_canvas_agent_command(p, content, db)
    if agent_reply:
        db.add(ChatMessage(project_id=p.id, role="assistant", content=agent_reply, message_type="text"))
        db.commit()
        return get_project_detail(p.id, db)

    if payload.auto_parse_if_long and len(content) >= 60 and ("：" in content or ":" in content or "场景" in content or "\n" in content):
        return await parse_script(
            project_id=p.id,
            payload=ScriptParseRequest(
                script_text=content,
                script_title=p.script_title,
                model_config_id=payload.model_config_id,
                clear_existing=True,
            ),
            db=db,
        )

    asset_count = db.query(Asset).filter(Asset.project_id == p.id).count()
    shot_count = db.query(Shot).filter(Shot.project_id == p.id).count()
    ctx = f"画风={p.selected_style or '未确认'}，比例={p.aspect_ratio}，资产数={asset_count}，分镜数={shot_count}"
    llm_cfg = _get_default_model(db, "llm", payload.model_config_id)
    try:
        reply = await generate_chat_reply(content, ctx, llm_cfg)
    except Exception as exc:
        reply = f"调用大模型失败：{exc}。请检查「模型配置」中的接口地址与密钥。"

    db.add(ChatMessage(project_id=p.id, role="assistant", content=reply, message_type="text"))
    db.commit()
    return get_project_detail(p.id, db)
