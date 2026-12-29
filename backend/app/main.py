from contextlib import asynccontextmanager
import io
import json
import os
import zipfile
from pathlib import Path

from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import FileResponse, JSONResponse, StreamingResponse
from fastapi.staticfiles import StaticFiles

from .config import APP_VERSION, BASE_DIR, CORS_ORIGINS, FFMPEG_PATH, STORAGE_DIR
from .db import Asset, ChatMessage, ExportJob, ModelConfig, Project, SessionLocal, Shot, WorkflowTemplate, init_db
from .musetalk_runner import check_musetalk_status
from .providers import DEFAULT_STYLES
from .routers import assets, canvas, export, library, models, projects, updater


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
                    base_url=r"D:\MuseTalk",
                    model_name="musetalk-v1.5",
                    extra_json=json.dumps({"fps": 25, "batch_size": 8, "use_float16": True}, ensure_ascii=False),
                    is_default=False,
                )
            )
            db.commit()

        if db.query(Project).count() == 0:
            sample_script = (
                "【场景：绑架关押室】\n"
                "绑匪：别动！把手机和那份箱单交出来，你以为发跨境货只需要订舱？\n"
                "货代：大哥别激动，我这批货卡在清关查验，提单和发票都在电脑里。\n"
                "网红：家人们谁懂啊，今天来探班跨境物流反转现场！\n"
                "专家：其实真正决定利润的不是运费，而是合规单据和最后一公里履约。"
            )
            p = Project(
                name="跨境货代版-提词器示例",
                script_title="跨境货代版-提词器大字稿",
                raw_script=sample_script,
                aspect_ratio="9:16",
                selected_style="现实悬疑冷调风",
                style_prompt=DEFAULT_STYLES[1]["prompt"],
                style_options_json=json.dumps(DEFAULT_STYLES, ensure_ascii=False),
                style_confirmed=True,
            )
            db.add(p)
            db.flush()

            a_kidnapper = Asset(
                project_id=p.id,
                asset_type="character",
                name="绑匪",
                badge="主角·共2个形象",
                description="身穿深色夹克的紧张反派角色，自带反差喜剧张力。",
                prompt="人物角色定妆照，中年男子绑匪，深色连帽夹克，冷峻眼神，面部轮廓分明，半身正面",
                variants_json=json.dumps(["常服造型", "惊慌反转造型"], ensure_ascii=False),
            )
            a_forwarder = Asset(
                project_id=p.id,
                asset_type="character",
                name="货代",
                badge="共1个形象",
                description="冷静机智的跨境货代顾问，手里总拿着报关单据。",
                prompt="人物角色定妆照，年轻男货代，干练衬衫西装，神态沉着专业，半身正面",
                variants_json=json.dumps(["职业装"], ensure_ascii=False),
            )
            a_influencer = Asset(
                project_id=p.id,
                asset_type="character",
                name="网红",
                badge="共1个形象",
                description="举着手机现场解说的短视频博主。",
                prompt="人物角色定妆照，年轻女网红博主，时尚休闲穿搭，表情生动，手持直播手机支架",
                variants_json=json.dumps(["直播造型"], ensure_ascii=False),
            )
            a_expert = Asset(
                project_id=p.id,
                asset_type="character",
                name="专家",
                badge="共1个形象",
                description="戴眼镜的行业专家，负责点题反转。",
                prompt="人物角色定妆照，行业专家，金丝眼镜，深灰西装，睿智自信表情",
                variants_json=json.dumps(["讲解造型"], ensure_ascii=False),
            )
            a_scene = Asset(
                project_id=p.id,
                asset_type="scene",
                name="绑架关押室",
                badge="共1个形象",
                description="冷色调工业仓库改造的密闭空间，顶部单盏悬吊冷灯。",
                prompt="电影级空镜，密闭旧工业关押室，斑驳水泥墙，单盏冷光吊灯投下强烈阴影，无人",
                variants_json=json.dumps(["主视角"], ensure_ascii=False),
            )
            a_props = [
                Asset(project_id=p.id, asset_type="prop", name="箱单", badge="共1个形象", description="折叠皱褶的跨境货物箱单", prompt="纸质跨境物流箱单特写，高清印章文字"),
                Asset(project_id=p.id, asset_type="prop", name="手机", badge="共1个形象", description="用于直播与联系货主的智能手机", prompt="智能手机特写，屏幕微亮，冷色调反光"),
                Asset(project_id=p.id, asset_type="prop", name="提单", badge="共1个形象", description="关键清关提单文件", prompt="国际海运提单文件特写，写实质感"),
                Asset(project_id=p.id, asset_type="prop", name="电脑", badge="共1个形象", description="查看查验状态的笔记本电脑", prompt="深色笔记本电脑特写，屏幕显示物流跟踪图表"),
            ]
            a_script = Asset(
                project_id=p.id,
                asset_type="script",
                name="跨境货代版-提词器大字稿",
                badge="原文",
                description=f"共 {len(sample_script)} 字",
                prompt=sample_script,
                status="done",
            )
            db.add_all([a_kidnapper, a_forwarder, a_influencer, a_expert, a_scene, a_script, *a_props])
            db.flush()

            db.add_all(
                [
                    Shot(
                        project_id=p.id,
                        order_index=1,
                        title="分镜 01",
                        shot_type="远景建立",
                        duration_sec=4.5,
                        dialogue="别动！把手机和那份箱单交出来，你以为发跨境货只需要订舱？",
                        visual_prompt="冷色调密闭工业关押室，顶部吊灯打下冷光，绑匪对货代挥手质问，电影悬疑构图",
                        camera_motion="缓慢推近",
                        linked_asset_ids_json=json.dumps([a_kidnapper.id, a_forwarder.id, a_scene.id, a_props[0].id, a_props[1].id]),
                    ),
                    Shot(
                        project_id=p.id,
                        order_index=2,
                        title="分镜 02",
                        shot_type="中景对话",
                        duration_sec=4.0,
                        dialogue="大哥别激动，我这批货卡在清关查验，提单和发票都在电脑里。",
                        visual_prompt="货代冷静举手示意并指向身旁打开的笔记本电脑，冷暖光影反差",
                        camera_motion="轻微横移",
                        linked_asset_ids_json=json.dumps([a_forwarder.id, a_scene.id, a_props[2].id, a_props[3].id]),
                    ),
                    Shot(
                        project_id=p.id,
                        order_index=3,
                        title="分镜 03",
                        shot_type="近景特写",
                        duration_sec=3.5,
                        dialogue="家人们谁懂啊，今天来探班跨境物流反转现场！",
                        visual_prompt="女网红举着手机镜头凑近现场惊叹反差，背景虚化",
                        camera_motion="手持微晃",
                        linked_asset_ids_json=json.dumps([a_influencer.id, a_scene.id, a_props[1].id]),
                    ),
                    Shot(
                        project_id=p.id,
                        order_index=4,
                        title="分镜 04",
                        shot_type="特写强调",
                        duration_sec=4.5,
                        dialogue="其实真正决定利润的不是运费，而是合规单据和最后一公里履约。",
                        visual_prompt="戴眼镜专家冷静面对镜头点题，电影级侧逆光轮廓",
                        camera_motion="缓慢推近",
                        linked_asset_ids_json=json.dumps([a_expert.id, a_scene.id]),
                    ),
                ]
            )

            db.add_all(
                [
                    ChatMessage(
                        project_id=p.id,
                        role="assistant",
                        content="已为你预置一个示例项目《跨境货代版-提词器示例》。你可以直接点击「批量生成资产」→ 切换到「画布」查看自动连线 → 进入「剪辑成片」一键导出 MP4！也可以随时上传自己的提词器文案。",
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

        if db.query(WorkflowTemplate).count() == 0:
            db.add_all(
                [
                    WorkflowTemplate(
                        name="短剧锁脸 + 四宫格选镜流水线",
                        description="标准 AI 短剧产线：剧情提示词 → 四宫格低成本一次选镜 → 分镜首帧与动态视频，支持整组一键连跑。",
                        category="短剧流水线",
                        nodes_json=json.dumps(
                            [
                                {"key": "n1", "kind": "text", "title": "冲突剧情提示词", "badge": "文本积木", "prompt": "高对比冷暖光影，两位主角在狭窄空间激烈对峙，电影质感", "dx": 0, "dy": 0},
                                {"key": "n2", "kind": "storyboard_grid", "title": "四宫格低价选镜", "badge": "四宫格选镜", "prompt": "从远景建立到特写反转的 4 格连续构图", "dx": 320, "dy": 0},
                                {"key": "n3", "kind": "shot", "title": "精选正式分镜", "shot_type": "近景特写", "dialogue": "别动，把最后一张底牌亮出来！", "prompt": "电影近景特写，眼神锐利，浅景深", "dx": 660, "dy": 0},
                            ],
                            ensure_ascii=False,
                        ),
                        edges_json=json.dumps(
                            [
                                {"source": "n1", "target": "n2"},
                                {"source": "n2", "target": "n3"},
                            ],
                            ensure_ascii=False,
                        ),
                    ),
                    WorkflowTemplate(
                        name="3D 机位控图 + 反转口播流水线",
                        description="用 3D 导演取景器先定机位构图，再驱动角色口播首帧与图生视频，告别镜头跑偏。",
                        category="口播爆款",
                        nodes_json=json.dumps(
                            [
                                {"key": "m1", "kind": "camera3d", "title": "3D 过肩机位取景", "badge": "3D机位取景", "prompt": "仰拍微斜机位，35mm 电影焦段，主体偏右留白", "dx": 0, "dy": 0},
                                {"key": "m2", "kind": "text", "title": "爆款钩子文案", "badge": "文本积木", "prompt": "开场 3 秒强反差抛出痛点问题，节奏明快", "dx": 0, "dy": 220},
                                {"key": "m3", "kind": "shot", "title": "口播开场分镜", "shot_type": "中景对话", "dialogue": "你以为做短剧最贵的是算力？其实最值钱的是不换脸！", "prompt": "电影中景口播，自然布光，清晰面部特写", "dx": 340, "dy": 80},
                            ],
                            ensure_ascii=False,
                        ),
                        edges_json=json.dumps(
                            [
                                {"source": "m1", "target": "m3"},
                                {"source": "m2", "target": "m3"},
                            ],
                            ensure_ascii=False,
                        ),
                    ),
                ]
            )
            db.commit()
    finally:
        db.close()


@asynccontextmanager
async def lifespan(_app: FastAPI):
    init_db()
    _seed_defaults()
    _reset_stale_running_jobs()
    yield


app = FastAPI(title="星幕工坊 API", version=APP_VERSION, lifespan=lifespan)

allow_wildcard = not CORS_ORIGINS or "*" in CORS_ORIGINS
app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"] if allow_wildcard else CORS_ORIGINS,
    allow_credentials=not allow_wildcard,
    allow_methods=["*"],
    allow_headers=["*"],
)


class NoDuplicateJobs:
    """同一项正在生成时拒绝再次提交，避免重复扣费。"""

    def __init__(self, asgi_app):
        self.app = asgi_app
        self.running: set[str] = set()

    async def __call__(self, scope, receive, send):
        path = scope.get("path", "")
        slow = (
            scope["type"] == "http"
            and scope["method"] == "POST"
            and any(k in path for k in ("generate", "lipsync", "export"))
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

app.mount("/media", StaticFiles(directory=str(STORAGE_DIR)), name="media")

app.include_router(projects.router)
app.include_router(assets.router)
app.include_router(library.router)
app.include_router(models.router)
app.include_router(canvas.router)
app.include_router(export.router)
app.include_router(updater.router)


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


def _build_opensource_zip_bytes() -> io.BytesIO:
    """在内存中即时打包开箱即用的完整项目包（内置编译好的前端界面与一键启动脚本，排除个人密钥与本地素材）。"""
    project_root = BASE_DIR.parent if (BASE_DIR.parent / "frontend").is_dir() else BASE_DIR
    skip_dirs = {".venv", "venv", "node_modules", "__pycache__", ".git", "data"}
    keep_ext = {
        ".py", ".ts", ".tsx", ".js", ".jsx", ".css", ".html", ".json", ".md", ".txt",
        ".bat", ".yml", ".yaml", ".toml", ".conf", ".svg", ".ico", ".png",
    }
    keep_names = {"Dockerfile", "LICENSE", "VERSION", ".gitignore", ".gitattributes", ".env.example"}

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
                zf.write(fp, arcname=f"xingmu-studio/{fp.relative_to(project_root).as_posix()}")
    buf.seek(0)
    return buf


@app.get("/api/download/source")
def download_source():
    """打包下载星幕工坊开箱即用包（含已编译前端、一键启动脚本，自动排除个人密钥与本地素材）。"""
    buf = _build_opensource_zip_bytes()
    return StreamingResponse(
        buf,
        media_type="application/zip",
        headers={"Content-Disposition": 'attachment; filename="xingmu-studio-win-ready.zip"'},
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
