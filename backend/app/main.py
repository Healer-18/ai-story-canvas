from contextlib import asynccontextmanager
import io
import json
import os
import re
import zipfile
from pathlib import Path

from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import FileResponse, JSONResponse, StreamingResponse
from fastapi.staticfiles import StaticFiles

import logging
from .config import APP_VERSION, BASE_DIR, CORS_ORIGINS, FFMPEG_PATH, MUSETALK_ROOT, PROJECT_ROOT, STARTER_ASSETS_DIR, STORAGE_DIR
from .db import Asset, ChatMessage, CostRecord, ExportJob, JobRun, LibraryItem, ModelConfig, Project, SessionLocal, Shot, init_db
from .musetalk_runner import check_musetalk_status
from .providers import DEFAULT_STYLES
from .routers import agent, assets, canvas, director3d, export, jobs, library, models, projects, tools, updater
from .security import get_api_token, is_lan_allowed, is_local_token_required, is_loopback_host
from .starter_pack import seed_starter_library, seed_starter_templates

_LOG_DIR = BASE_DIR / "data" / "logs"
_LOG_DIR.mkdir(parents=True, exist_ok=True)
_APP_LOG_PATH = _LOG_DIR / "app.log"
logging.basicConfig(
    level=logging.INFO,
    format="%(asctime)s [%(levelname)s] %(name)s: %(message)s",
    handlers=[logging.FileHandler(_APP_LOG_PATH, encoding="utf-8")],
)
_logger = logging.getLogger("xingmu.main")


def _reset_stale_running_jobs():
    """启动时清理因异常中断遗留在 running 状态的任务，避免界面按钮永久卡死。"""
    db = SessionLocal()
    try:
        interrupted_msg = "上次生成因程序关闭而中断，可重新点击生成"
        db.query(Asset).filter(Asset.status == "running").update(
            {"status": "failed", "error_message": interrupted_msg}, synchronize_session=False
        )
        db.query(Shot).filter(Shot.image_status == "running").update(
            {"image_status": "failed", "error_message": interrupted_msg}, synchronize_session=False
        )
        db.query(Shot).filter(Shot.video_status == "running").update(
            {"video_status": "failed", "error_message": interrupted_msg}, synchronize_session=False
        )
        db.query(Shot).filter(Shot.audio_status == "running").update(
            {"audio_status": "failed", "error_message": interrupted_msg}, synchronize_session=False
        )
        db.query(ExportJob).filter(ExportJob.status == "running").update(
            {"status": "failed", "error_message": interrupted_msg}, synchronize_session=False
        )
        # 统一任务表：中断的 running 任务改为 paused，保留进度支持重启后继续续跑
        db.query(JobRun).filter(JobRun.status == "running").update(
            {"status": "paused", "current_step": "服务重启中断，可点击续跑继续完成剩余项"}, synchronize_session=False
        )
        db.commit()
    finally:
        db.close()


def _seed_defaults():
    db = SessionLocal()
    try:
        if db.query(ModelConfig).count() == 0:
            db.add_all(
                [
                    ModelConfig(
                        name="内置智能拆解（演示模式）",
                        capability="llm",
                        provider_type="demo",
                        model_name="demo-parser",
                        is_default=True,
                    ),
                    ModelConfig(
                        name="内置概念渲染（演示模式）",
                        capability="image",
                        provider_type="demo",
                        model_name="demo-image",
                        is_default=True,
                    ),
                    ModelConfig(
                        name="内置运镜合成（演示模式）",
                        capability="video",
                        provider_type="demo",
                        model_name="demo-video",
                        is_default=True,
                    ),
                    ModelConfig(
                        name="Edge 免费中文配音（云希）",
                        capability="tts",
                        provider_type="edge_tts",
                        model_name="zh-CN-YunxiNeural",
                        is_default=True,
                    ),
                ]
            )
            db.commit()

        if db.query(ModelConfig).filter(ModelConfig.provider_type == "musetalk_local").count() == 0:
            db.add(
                ModelConfig(
                    name="本地 MuseTalk v1.5（对口型）",
                    capability="video",
                    provider_type="musetalk_local",
                    base_url=MUSETALK_ROOT,
                    model_name="musetalk-v1.5",
                    extra_json=json.dumps({"fps": 25, "batch_size": 8, "use_float16": True}, ensure_ascii=False),
                    is_default=False,
                )
            )
            db.commit()

        if db.query(Project).count() == 0:
            sample_script = (
                "【场景：雨夜霓虹街角】\n"
                "陈默（独白）：雨停之前，这封信已经迟到了三年。\n"
                "陈默（低声）：火漆还是热的，寄信人就在这条街上。\n"
                "神秘人（画外）：今晚的雨，才刚刚开始。"
            )
            p = Project(
                name="雨夜霓虹（示例项目）",
                script_title="雨夜来信",
                raw_script=sample_script,
                aspect_ratio="9:16",
                selected_style="现实悬疑冷调风",
                style_prompt=DEFAULT_STYLES[1]["prompt"],
                style_options_json=json.dumps(DEFAULT_STYLES, ensure_ascii=False),
                style_confirmed=True,
            )
            db.add(p)
            db.flush()

            a_detective = Asset(
                project_id=p.id,
                asset_type="character",
                name="陈默",
                badge="主角·共2个形象",
                description="三十岁左右私家侦探，身穿深色湿透长风衣，眼神冷静克制。",
                prompt="人物角色定妆照，三十岁中国男性私家侦探，深色湿透长风衣，短发微湿，神情冷静锐利，半身正面，电影悬疑冷光",
                variants_json=json.dumps(["风衣雨夜造型", "室内调查造型"], ensure_ascii=False),
            )
            a_scene = Asset(
                project_id=p.id,
                asset_type="scene",
                name="雨夜霓虹街角",
                badge="共1个形象",
                description="深夜潮湿柏油路面，青蓝与琥珀霓虹倒映在水洼里，路灯朦胧。",
                prompt="电影级空镜，深夜雨雾中的中国都市霓虹街角，潮湿柏油路面反射青蓝与琥珀霓虹灯光，水雾弥漫，冷调悬疑电影氛围，无人",
                variants_json=json.dumps(["主视角"], ensure_ascii=False),
            )
            a_dossier = Asset(
                project_id=p.id,
                asset_type="prop",
                name="火漆旧信封",
                badge="共1个形象",
                description="封口盖着暗红色火漆印章的旧牛皮纸信封，边角被雨水打湿。",
                prompt="微距特写，被雨水浸湿边角的旧牛皮纸信封，暗红色火漆印章清晰立体，冷色调街灯反光，写实电影质感",
            )
            a_script = Asset(
                project_id=p.id,
                asset_type="script",
                name="雨夜来信",
                badge="原文",
                description=f"共 {len(sample_script)} 字",
                prompt=sample_script,
                status="done",
            )
            db.add_all([a_detective, a_scene, a_dossier, a_script])
            db.flush()

            db.add_all(
                [
                    Shot(
                        project_id=p.id,
                        order_index=1,
                        title="分镜 01",
                        shot_type="全景建立",
                        duration_sec=4.0,
                        dialogue="雨停之前，这封信已经迟到了三年",
                        visual_prompt="电影感竖屏构图，9:16，深夜雨雾都市霓虹街角，男侦探陈默撑黑伞独自站在路灯下，冷调悬疑氛围，浅景深",
                        camera_motion="缓慢推近",
                        linked_asset_ids_json=json.dumps([a_detective.id, a_scene.id, a_dossier.id]),
                    ),
                    Shot(
                        project_id=p.id,
                        order_index=2,
                        title="分镜 02",
                        shot_type="特写聚焦",
                        duration_sec=3.5,
                        dialogue="火漆还是热的，寄信人就在这条街上",
                        visual_prompt="深夜街角霓虹冷光下，戴黑色皮手套的双手拆开旧牛皮纸信封，暗红火漆印章醒目，雨滴滑落纸面",
                        camera_motion="缓慢推近",
                        linked_asset_ids_json=json.dumps([a_detective.id, a_scene.id, a_dossier.id]),
                    ),
                    Shot(
                        project_id=p.id,
                        order_index=3,
                        title="分镜 03",
                        shot_type="近景悬念",
                        duration_sec=3.5,
                        dialogue="今晚的雨，才刚刚开始",
                        visual_prompt="男侦探猛然回头望向霓虹街角深处，远处红色车尾灯在雨雾中虚化，冷暖光影强烈对撞，电影悬疑定格",
                        camera_motion="轻微横移",
                        linked_asset_ids_json=json.dumps([a_detective.id, a_scene.id]),
                    ),
                ]
            )

            db.add_all(
                [
                    ChatMessage(
                        project_id=p.id,
                        role="assistant",
                        content="已为你预置示例项目《雨夜霓虹（示例项目）》。你可以直接点击「一键批量生成」→ 在「画布」自由编排与四宫格选镜 → 进入「剪辑成片」一键导出 MP4！也可以随时粘贴自己的剧本。",
                        message_type="style_picker",
                        meta_json=json.dumps({"style_options": DEFAULT_STYLES}, ensure_ascii=False),
                    ),
                    ChatMessage(
                        project_id=p.id,
                        role="user",
                        content="我已确认以上信息",
                        message_type="text",
                    ),
                    ChatMessage(
                        project_id=p.id,
                        role="assistant",
                        content="画风已保存：现实悬疑冷调风，画面比例 9:16。之后所有基于本剧本的角色、场景、故事板都会统一按这个风格出图。",
                        message_type="style_confirmed",
                    ),
                ]
            )
            db.commit()

        # 幂等补充 8 套开源预置工作流模板（绝不覆盖用户自建模板）
        seed_starter_templates(db)
        # 仅当公共素材库为空时自动填充 14 项开源预置素材
        if db.query(LibraryItem).count() == 0:
            seed_starter_library(db)
    finally:
        db.close()


@asynccontextmanager
async def lifespan(_app: FastAPI):
    from .network_helper import detect_and_apply_proxy

    detect_and_apply_proxy(force_probe=False)
    init_db()
    _seed_defaults()
    _reset_stale_running_jobs()
    yield


app = FastAPI(title="星幕工坊 API", version=APP_VERSION, lifespan=lifespan)

allow_wildcard = not CORS_ORIGINS or "*" in CORS_ORIGINS
if allow_wildcard:
    _logger.warning("安全警告：CORS_ORIGINS 当前为全开放（*），局域网部署时请务必设置 XINGMU_API_TOKEN 并收紧 CORS_ORIGINS！")
app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"] if allow_wildcard else CORS_ORIGINS,
    allow_credentials=not allow_wildcard,
    allow_methods=["*"],
    allow_headers=["*"],
)


class TokenAuthMiddleware:
    """局域网访问开关与可选本地令牌校验（本机桌面端默认免登，非回环请求强校验令牌）。"""

    def __init__(self, asgi_app):
        self.app = asgi_app

    async def __call__(self, scope, receive, send):
        if scope["type"] != "http":
            return await self.app(scope, receive, send)
        path = scope.get("path", "")
        if not path.startswith("/api/") or path == "/api/health":
            return await self.app(scope, receive, send)

        client_host = (scope.get("client") or ("", 0))[0]
        is_local = is_loopback_host(client_host)
        token = get_api_token()

        # 非本机请求默认拒绝，除非显式开启 XINGMU_ALLOW_LAN=1 且携带正确令牌
        if not is_local:
            if not is_lan_allowed():
                resp = JSONResponse({"detail": "默认仅允许本机访问；如需局域网访问，请设置 XINGMU_ALLOW_LAN=1 和 XINGMU_API_TOKEN"}, status_code=403)
                return await resp(scope, receive, send)
            if not token:
                resp = JSONResponse({"detail": "局域网模式必须配置 XINGMU_API_TOKEN 才能调用接口"}, status_code=403)
                return await resp(scope, receive, send)

        if token and (not is_local or is_local_token_required()):
            hdrs = {k.decode("latin1").lower(): v.decode("latin1") for k, v in (scope.get("headers") or [])}
            provided = hdrs.get("x-xingmu-token", "")
            auth = hdrs.get("authorization", "")
            if not provided and auth.lower().startswith("bearer "):
                provided = auth[7:].strip()
            if provided != token:
                resp = JSONResponse({"detail": "未授权：缺少或错误的访问令牌（X-XingMu-Token）"}, status_code=401)
                return await resp(scope, receive, send)

        return await self.app(scope, receive, send)


app.add_middleware(TokenAuthMiddleware)


class NoDuplicateJobs:
    """仅对同一具体资产/分镜/导出任务防重复提交，放行自由生成台与画布并发创作。"""

    _ENTITY_SLOW_PATTERN = re.compile(
        r"^/api/(assets/\d+/generate(?:-[\w-]+)?|shots/\d+/(?:generate(?:-[\w-]+)?|lipsync)|projects/\d+/(?:export|batch-generate))$"
    )

    def __init__(self, asgi_app):
        self.app = asgi_app
        self.running: set[str] = set()

    async def __call__(self, scope, receive, send):
        path = scope.get("path", "")
        slow = (
            scope["type"] == "http"
            and scope["method"] == "POST"
            and bool(self._ENTITY_SLOW_PATTERN.match(path))
        )
        if not slow:
            return await self.app(scope, receive, send)
        if path in self.running:
            busy = JSONResponse({"detail": "这一项还在生成中，请等它完成，不要重复点击"}, status_code=409)
            return await busy(scope, receive, send)
        self.running.add(path)
        try:
            await self.app(scope, receive, send)
        finally:
            self.running.discard(path)


app.add_middleware(NoDuplicateJobs)


class ImmutableMediaCache:
    """为随机 UUID 命名的生成媒体与预置素材添加长缓存头，消除切页时的重复 304 协商。"""

    def __init__(self, asgi_app):
        self.app = asgi_app

    async def __call__(self, scope, receive, send):
        if scope["type"] != "http" or scope.get("method") not in ("GET", "HEAD"):
            return await self.app(scope, receive, send)
        path = scope.get("path", "")
        if not (path.startswith("/media/") or path.startswith("/starter-assets/")):
            return await self.app(scope, receive, send)

        async def _send(message):
            if message.get("type") == "http.response.start" and message.get("status") == 200:
                headers = [(k, v) for (k, v) in (message.get("headers") or []) if k.lower() != b"cache-control"]
                headers.append((b"cache-control", b"public, max-age=604800, immutable"))
                message = {**message, "headers": headers}
            await send(message)

        return await self.app(scope, receive, _send)


app.add_middleware(ImmutableMediaCache)

app.mount("/media", StaticFiles(directory=str(STORAGE_DIR)), name="media")
app.mount("/starter-assets", StaticFiles(directory=str(STARTER_ASSETS_DIR)), name="starter-assets")

app.include_router(projects.router)
app.include_router(assets.router)
app.include_router(library.router)
app.include_router(models.router)
app.include_router(canvas.router)
app.include_router(export.router)
app.include_router(updater.router)
app.include_router(tools.router)
app.include_router(jobs.router)
app.include_router(agent.router)
app.include_router(director3d.router)


@app.get("/api/health")
def health():
    db = SessionLocal()
    try:
        mt_cfg = db.query(ModelConfig).filter(ModelConfig.provider_type == "musetalk_local").first()
        root_override = mt_cfg.base_url if mt_cfg and mt_cfg.base_url else ""
    finally:
        db.close()
    return {
        "status": "ok",
        "version": APP_VERSION,
        "ffmpeg": FFMPEG_PATH,
        "musetalk": check_musetalk_status(root_override),
    }


@app.get("/api/extensions/info")
def extensions_info():
    """返回本机路径、9 项标准 MCP 工具列表与可直接复制的 mcp_config.json。"""
    cli_path = str((PROJECT_ROOT / ("xingmu.cmd" if os.name == "nt" else "xingmu")).resolve())
    py_script = str((BASE_DIR / "xingmu_cli.py").resolve())
    tools = [
        {"name": "project_list", "desc": "列出本地全部短剧项目与基本信息"},
        {"name": "project_detail", "desc": "读取指定项目的角色、场景、道具与分镜详情"},
        {"name": "project_summary", "desc": "汇总进度、任务、验收结果与费用"},
        {"name": "script_parse", "desc": "按剧本或大纲一键拆解出完整资产库与分镜"},
        {"name": "asset_generate", "desc": "为指定角色、场景或道具生成高清定妆图"},
        {"name": "asset_lock_views", "desc": "为角色生成正/侧/背三视图以锁定多角度一致性"},
        {"name": "voice_synthesize", "desc": "按角色专属音色与语速实时合成配音"},
        {"name": "canvas_grid_generate", "desc": "在画布生成四/九宫格低成本多视角选镜图"},
        {"name": "shot_render", "desc": "生成指定分镜的首帧图或动态运镜视频"},
        {"name": "shot_rerun", "desc": "单镜重跑（首帧/视频/两者）"},
        {"name": "export_mp4", "desc": "合成配音、字幕与转场并导出 MP4 成片"},
        {"name": "agent_build_flow", "desc": "一句话建流（建项目→拆分镜→建节点→连线→防重叠排版）"},
        {"name": "agent_schedule", "desc": "按统一任务系统批量调度生成（需 confirm=true）"},
        {"name": "agent_verify", "desc": "逐镜抽帧与成片自动质检并生成接触表"},
        {"name": "agent_autopilot", "desc": "一句话全自动出片（建流→生成→导出→验收，需 confirm=true）"},
        {"name": "job_status", "desc": "查询任务列表或单个 job_id 进度"},
        {"name": "job_control", "desc": "取消、暂停或断点续跑任务"},
        {"name": "canvas_node_create", "desc": "在画布新增单个节点"},
        {"name": "canvas_node_update", "desc": "修改单个节点的标题、提示词或台词"},
        {"name": "canvas_node_delete", "desc": "永久删除单个节点（需 confirm=true）"},
        {"name": "canvas_edge_connect", "desc": "连接两个节点建立上下游关联"},
        {"name": "director3d_get_scene", "desc": "读取分镜的 3D 导演台场景、机位、站位与画面位置"},
        {"name": "director3d_set_camera", "desc": "设置分镜 3D 景别、机位角度、焦距与运镜轨迹"},
        {"name": "director3d_move_character", "desc": "移动或旋转 3D 场景中的人物/元素站位"},
        {"name": "director3d_export", "desc": "导出 3D 构图参考图与结构化提示词并回填分镜"},
        {"name": "director3d_copy_snapshot", "desc": "复制分镜 3D 场景快照到同场景另一分镜"},
    ]
    mcp_config = {
        "mcpServers": {
            "xingmu-studio": {
                "command": "python" if os.name == "nt" else "python3",
                "args": [py_script, "mcp"],
            }
        }
    }
    return {
        "version": APP_VERSION,
        "project_root": str(PROJECT_ROOT.resolve()),
        "cli_entry": cli_path,
        "tools": tools,
        "mcp_config": mcp_config,
        "mcp_config_json": json.dumps(mcp_config, ensure_ascii=False, indent=2),
    }


def _build_opensource_zip_bytes() -> io.BytesIO:
    """在内存中即时打包双平台（Windows + macOS）开箱即用成品包（含预编译前端、无黑框启动器与开源预置素材）。"""
    project_root = BASE_DIR.parent if (BASE_DIR.parent / "frontend").is_dir() else BASE_DIR
    skip_dirs = {".venv", "venv", "node_modules", "__pycache__", ".git", "data"}
    keep_ext = {
        ".py", ".ts", ".tsx", ".js", ".jsx", ".css", ".html", ".json", ".md", ".txt",
        ".bat", ".cmd", ".vbs", ".ps1", ".command", ".sh",
        ".yml", ".yaml", ".toml", ".conf", ".svg", ".ico", ".png",
    }
    keep_names = {"Dockerfile", "LICENSE", "VERSION", ".gitignore", ".gitattributes", ".env.example", "xingmu"}

    buf = io.BytesIO()
    with zipfile.ZipFile(buf, "w", zipfile.ZIP_DEFLATED) as zf:
        for folder, dirs, files in os.walk(project_root):
            dirs[:] = [d for d in dirs if d not in skip_dirs]
            for name in files:
                fp = Path(folder) / name
                if name == ".env" or fp.suffix.lower() == ".tsbuildinfo":
                    continue
                if name not in keep_names and fp.suffix.lower() not in keep_ext:
                    continue
                arcname = f"xingmu-studio/{fp.relative_to(project_root).as_posix()}"
                raw = fp.read_bytes()
                if fp.suffix.lower() in (".command", ".sh") or name == "xingmu":
                    raw = raw.replace(b"\r\n", b"\n")
                    zi = zipfile.ZipInfo(arcname)
                    zi.external_attr = 0o755 << 16
                    zi.compress_type = zipfile.ZIP_DEFLATED
                    zf.writestr(zi, raw)
                else:
                    zf.writestr(arcname, raw)
    buf.seek(0)
    return buf


@app.get("/api/system/diagnostics")
def system_diagnostics():
    """返回不含任何密钥与隐私的纯文本诊断报告，方便排查网络与环境问题。"""
    from .network_helper import build_diagnostics

    db = SessionLocal()
    try:
        return build_diagnostics(db, ffmpeg_path=FFMPEG_PATH)
    finally:
        db.close()


@app.post("/api/system/detect-proxy")
def system_detect_proxy():
    """一键重新探测本机常用代理端口（7890/7897/10808 等）并立即应用。"""
    from .network_helper import detect_and_apply_proxy

    return detect_and_apply_proxy(force_probe=True)


@app.get("/api/system/logs/export")
def export_system_logs():
    """导出脱敏本地运行日志与各模型失败率统计（自动抹除 sk-/Bearer 类密钥）。"""
    db = SessionLocal()
    try:
        rows = db.query(CostRecord).order_by(CostRecord.id.desc()).limit(200).all()
        stats = {}
        for r in rows:
            k = r.model_name or r.provider_type or "unknown"
            d = stats.setdefault(k, {"calls": 0, "failed": 0, "last_error": ""})
            d["calls"] += 1
            if not r.success:
                d["failed"] += 1
                if not d["last_error"] and r.error_message:
                    d["last_error"] = r.error_message[:140]
    finally:
        db.close()

    raw_log = ""
    if _APP_LOG_PATH.is_file():
        lines = _APP_LOG_PATH.read_text(encoding="utf-8", errors="ignore").splitlines()[-120:]
        raw_log = "\n".join(lines)
    # 脱敏密钥
    raw_log = re.sub(r"(sk-[A-Za-z0-9_-]{8,}|Bearer\s+[A-Za-z0-9._-]{10,})", "[REDACTED]", raw_log)
    return {
        "version": APP_VERSION,
        "cors_wildcard_warning": allow_wildcard,
        "model_failure_stats": stats,
        "recent_log": raw_log,
    }


@app.get("/api/download/source")
def download_source():
    """打包下载星幕工坊双平台开箱即用包（含已编译前端、Win/Mac 无黑框启动器与开源预置素材）。"""
    buf = _build_opensource_zip_bytes()
    return StreamingResponse(
        buf,
        media_type="application/zip",
        headers={"Content-Disposition": 'attachment; filename="xingmu-studio-win-mac-ready.zip"'},
    )


# 若存在前端生产构建产物 dist，支持单端口 (8000) 直接访问桌面版/Web 版
FRONTEND_DIST = BASE_DIR.parent / "frontend" / "dist"
if FRONTEND_DIST.exists():
    if (FRONTEND_DIST / "assets").exists():
        app.mount("/assets", StaticFiles(directory=str(FRONTEND_DIST / "assets")), name="frontend-assets")

    @app.get("/{full_path:path}")
    def serve_spa(full_path: str):
        candidate = (FRONTEND_DIST / full_path).resolve()
        no_cache_headers = {
            "Cache-Control": "no-store, no-cache, must-revalidate",
            "Pragma": "no-cache",
        }
        # 只允许读 dist 里面的文件，防止用 ../ 读到密钥和数据库
        if full_path and candidate.is_relative_to(FRONTEND_DIST.resolve()) and candidate.is_file():
            if candidate.name in ("index.html", "favicon.svg"):
                return FileResponse(str(candidate), headers=no_cache_headers)
            return FileResponse(str(candidate))
        return FileResponse(str(FRONTEND_DIST / "index.html"), headers=no_cache_headers)
