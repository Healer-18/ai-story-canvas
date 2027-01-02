from datetime import datetime, timezone
from sqlalchemy import (
    Boolean,
    Column,
    DateTime,
    Float,
    ForeignKey,
    Integer,
    String,
    Text,
    create_engine,
    event,
    inspect,
    text,
)
from sqlalchemy.orm import declarative_base, relationship, sessionmaker

from .config import DATABASE_URL

connect_args = {"check_same_thread": False} if DATABASE_URL.startswith("sqlite") else {}
engine = create_engine(DATABASE_URL, connect_args=connect_args, future=True)

if DATABASE_URL.startswith("sqlite"):
    @event.listens_for(engine, "connect")
    def _set_sqlite_pragma(dbapi_connection, _connection_record):
        cursor = dbapi_connection.cursor()
        cursor.execute("PRAGMA foreign_keys=ON")
        cursor.execute("PRAGMA journal_mode=WAL")
        cursor.execute("PRAGMA busy_timeout=15000")
        cursor.close()

SessionLocal = sessionmaker(autocommit=False, autoflush=False, bind=engine, future=True)
Base = declarative_base()


def now_utc() -> datetime:
    return datetime.now(timezone.utc).replace(tzinfo=None)


class Project(Base):
    __tablename__ = "projects"

    id = Column(Integer, primary_key=True, index=True)
    name = Column(String(200), nullable=False)
    script_title = Column(String(200), default="提词器大字稿")
    raw_script = Column(Text, default="")
    aspect_ratio = Column(String(20), default="9:16")
    selected_style = Column(String(120), default="")
    style_prompt = Column(Text, default="")
    style_options_json = Column(Text, default="[]")
    style_confirmed = Column(Boolean, default=False)
    owner_name = Column(String(100), default="本地用户")
    bgm_url = Column(String(500), default="")
    qc_report_json = Column(Text, default="{}")
    cost_limit_cny = Column(Float, default=20.0)
    created_at = Column(DateTime, default=now_utc)
    updated_at = Column(DateTime, default=now_utc, onupdate=now_utc)

    assets = relationship("Asset", back_populates="project", cascade="all, delete-orphan")
    shots = relationship("Shot", back_populates="project", cascade="all, delete-orphan")
    messages = relationship("ChatMessage", back_populates="project", cascade="all, delete-orphan")
    exports = relationship("ExportJob", back_populates="project", cascade="all, delete-orphan")
    canvas_meta = relationship("CanvasMeta", back_populates="project", uselist=False, cascade="all, delete-orphan")


class Asset(Base):
    __tablename__ = "assets"

    id = Column(Integer, primary_key=True, index=True)
    project_id = Column(Integer, ForeignKey("projects.id", ondelete="CASCADE"), nullable=False, index=True)
    # character | scene | prop | text | image | video | audio | script
    asset_type = Column(String(40), nullable=False, index=True)
    name = Column(String(200), nullable=False)
    badge = Column(String(80), default="")
    description = Column(Text, default="")
    prompt = Column(Text, default="")
    variants_json = Column(Text, default="[]")
    image_url = Column(String(500), default="")
    image_history_json = Column(Text, default="[]")
    turnaround_url = Column(String(500), default="")
    media_url = Column(String(500), default="")
    voice_name = Column(String(120), default="")
    voice_speed = Column(Float, default=1.0)
    voice_sample_url = Column(String(500), default="")
    # idle | pending | running | done | failed
    status = Column(String(30), default="idle")
    error_message = Column(Text, default="")
    canvas_x = Column(Float, default=0.0)
    canvas_y = Column(Float, default=0.0)
    has_custom_pos = Column(Boolean, default=False)
    created_at = Column(DateTime, default=now_utc)
    updated_at = Column(DateTime, default=now_utc, onupdate=now_utc)

    project = relationship("Project", back_populates="assets")


class Shot(Base):
    __tablename__ = "shots"

    id = Column(Integer, primary_key=True, index=True)
    project_id = Column(Integer, ForeignKey("projects.id", ondelete="CASCADE"), nullable=False, index=True)
    order_index = Column(Integer, default=1, index=True)
    title = Column(String(200), default="")
    shot_type = Column(String(60), default="中景")
    duration_sec = Column(Float, default=4.0)
    dialogue = Column(Text, default="")
    visual_prompt = Column(Text, default="")
    camera_motion = Column(String(120), default="缓慢推近")
    camera_strength = Column(Integer, default=5)
    negative_prompt = Column(Text, default="")
    linked_asset_ids_json = Column(Text, default="[]")
    speaker_asset_id = Column(Integer, default=0)
    image_url = Column(String(500), default="")
    tail_image_url = Column(String(500), default="")
    image_history_json = Column(Text, default="[]")
    image_status = Column(String(30), default="idle")
    video_url = Column(String(500), default="")
    video_history_json = Column(Text, default="[]")
    video_status = Column(String(30), default="idle")
    audio_url = Column(String(500), default="")
    audio_status = Column(String(30), default="idle")
    audio_duration_sec = Column(Float, default=0.0)
    needs_redo = Column(Boolean, default=False)
    qc_status = Column(String(30), default="unchecked")
    qc_summary = Column(Text, default="")
    director_3d_json = Column(Text, default="{}")
    director_3d_ref_url = Column(String(500), default="")
    composition_source = Column(String(40), default="")
    error_message = Column(Text, default="")
    canvas_x = Column(Float, default=0.0)
    canvas_y = Column(Float, default=0.0)
    has_custom_pos = Column(Boolean, default=False)
    created_at = Column(DateTime, default=now_utc)
    updated_at = Column(DateTime, default=now_utc, onupdate=now_utc)

    project = relationship("Project", back_populates="shots")


class ModelConfig(Base):
    __tablename__ = "model_configs"

    id = Column(Integer, primary_key=True, index=True)
    name = Column(String(120), nullable=False)
    # llm | image | video | tts
    capability = Column(String(30), nullable=False, index=True)
    # demo | openai_compatible | edge_tts | musetalk_local
    provider_type = Column(String(40), default="openai_compatible")
    base_url = Column(String(400), default="")
    api_key = Column(String(400), default="")
    model_name = Column(String(160), default="")
    extra_json = Column(Text, default="{}")
    is_default = Column(Boolean, default=False)
    created_at = Column(DateTime, default=now_utc)
    updated_at = Column(DateTime, default=now_utc, onupdate=now_utc)


class ChatMessage(Base):
    __tablename__ = "chat_messages"

    id = Column(Integer, primary_key=True, index=True)
    project_id = Column(Integer, ForeignKey("projects.id", ondelete="CASCADE"), nullable=False, index=True)
    role = Column(String(20), default="assistant")
    content = Column(Text, default="")
    message_type = Column(String(40), default="text")
    meta_json = Column(Text, default="{}")
    created_at = Column(DateTime, default=now_utc)

    project = relationship("Project", back_populates="messages")


class ExportJob(Base):
    __tablename__ = "export_jobs"

    id = Column(Integer, primary_key=True, index=True)
    project_id = Column(Integer, ForeignKey("projects.id", ondelete="CASCADE"), nullable=False, index=True)
    status = Column(String(30), default="pending")
    output_url = Column(String(500), default="")
    srt_url = Column(String(500), default="")
    resolution = Column(String(30), default="1080x1920")
    burn_subtitles = Column(Boolean, default=True)
    subtitle_style = Column(String(40), default="classic_white")
    transition = Column(String(30), default="none")
    bgm_volume = Column(Float, default=0.18)
    duration_sec = Column(Float, default=0.0)
    log = Column(Text, default="")
    error_message = Column(Text, default="")
    created_at = Column(DateTime, default=now_utc)

    project = relationship("Project", back_populates="exports")


class CanvasMeta(Base):
    __tablename__ = "canvas_meta"

    id = Column(Integer, primary_key=True, index=True)
    project_id = Column(Integer, ForeignKey("projects.id", ondelete="CASCADE"), unique=True, nullable=False)
    node_positions_json = Column(Text, default="{}")
    custom_edges_json = Column(Text, default="[]")
    groups_json = Column(Text, default="[]")
    free_canvas_json = Column(Text, default="{}")
    snapshots_json = Column(Text, default="[]")
    updated_at = Column(DateTime, default=now_utc, onupdate=now_utc)

    project = relationship("Project", back_populates="canvas_meta")


class WorkflowTemplate(Base):
    """可跨项目复用的画布节点工作流模板（支持打组保存与一键套用）。"""

    __tablename__ = "workflow_templates"

    id = Column(Integer, primary_key=True, index=True)
    name = Column(String(200), nullable=False)
    description = Column(Text, default="")
    category = Column(String(60), default="短剧流水线")
    nodes_json = Column(Text, default="[]")
    edges_json = Column(Text, default="[]")
    created_at = Column(DateTime, default=now_utc)


class LibraryItem(Base):
    """跨项目全局公共资产库（角色/场景/道具/图片/视频/音频永久复用）。"""

    __tablename__ = "library_items"

    id = Column(Integer, primary_key=True, index=True)
    # character | scene | prop | image | video | audio
    asset_type = Column(String(40), nullable=False, index=True, default="character")
    name = Column(String(200), nullable=False)
    badge = Column(String(80), default="")
    tags = Column(String(200), default="")
    description = Column(Text, default="")
    prompt = Column(Text, default="")
    variants_json = Column(Text, default="[]")
    image_url = Column(String(500), default="")
    turnaround_url = Column(String(500), default="")
    media_url = Column(String(500), default="")
    voice_name = Column(String(120), default="")
    created_at = Column(DateTime, default=now_utc)
    updated_at = Column(DateTime, default=now_utc, onupdate=now_utc)


class ToolRecord(Base):
    """爆款复刻与提示词生成器历史记录（本地持久化）。"""

    __tablename__ = "tool_records"

    id = Column(Integer, primary_key=True, index=True)
    # remake | reverse_prompt | viral_breakdown | product_script
    tool_type = Column(String(40), nullable=False, index=True)
    title = Column(String(200), default="")
    media_url = Column(String(500), default="")
    input_json = Column(Text, default="{}")
    output_json = Column(Text, default="{}")
    created_at = Column(DateTime, default=now_utc)


class JobRun(Base):
    """统一异步任务表：贯穿批量生成、导出、验收与一句话全自动流水线，重启不丢。"""

    __tablename__ = "job_runs"

    id = Column(String(64), primary_key=True, index=True)
    project_id = Column(Integer, ForeignKey("projects.id", ondelete="CASCADE"), nullable=True, index=True)
    # batch | export | qc | autopilot | schedule
    job_type = Column(String(40), nullable=False, index=True)
    title = Column(String(200), default="")
    # queued | running | paused | completed | failed | cancelled | awaiting_confirm
    status = Column(String(30), default="queued", index=True)
    current_step = Column(String(200), default="")
    progress_pct = Column(Integer, default=0)
    total_items = Column(Integer, default=0)
    done_items = Column(Integer, default=0)
    failed_items = Column(Integer, default=0)
    retry_count = Column(Integer, default=0)
    max_retries = Column(Integer, default=2)
    estimated_calls = Column(Integer, default=0)
    estimated_cost_cny = Column(Float, default=0.0)
    cost_limit_cny = Column(Float, default=20.0)
    model_name = Column(String(160), default="")
    duration_ms = Column(Integer, default=0)
    payload_json = Column(Text, default="{}")
    items_json = Column(Text, default="[]")
    result_json = Column(Text, default="{}")
    error_message = Column(Text, default="")
    created_at = Column(DateTime, default=now_utc)
    updated_at = Column(DateTime, default=now_utc, onupdate=now_utc)


class CostRecord(Base):
    """每次模型调用的成本与耗时明细记录。"""

    __tablename__ = "cost_records"

    id = Column(Integer, primary_key=True, index=True)
    project_id = Column(Integer, ForeignKey("projects.id", ondelete="CASCADE"), nullable=True, index=True)
    job_id = Column(String(64), default="", index=True)
    capability = Column(String(30), default="image", index=True)
    model_name = Column(String(160), default="")
    provider_type = Column(String(40), default="")
    duration_ms = Column(Integer, default=0)
    success = Column(Boolean, default=True)
    estimated_cost_cny = Column(Float, default=0.0)
    error_message = Column(Text, default="")
    created_at = Column(DateTime, default=now_utc)


class SchemaVersion(Base):
    """数据库版本化迁移记录。"""

    __tablename__ = "schema_versions"

    version = Column(String(32), primary_key=True)
    description = Column(String(255), default="")
    applied_at = Column(DateTime, default=now_utc)


def _ensure_column(table_name: str, col_name: str, col_ddl: str) -> None:
    """平滑给已有旧数据库表补充新字段，零数据丢失。"""
    inspector = inspect(engine)
    if table_name not in inspector.get_table_names():
        return
    cols = {c["name"] for c in inspector.get_columns(table_name)}
    if col_name not in cols:
        with engine.begin() as conn:
            conn.execute(text(f"ALTER TABLE {table_name} ADD COLUMN {col_name} {col_ddl}"))


def get_db():
    db = SessionLocal()
    try:
        yield db
    finally:
        db.close()


def init_db():
    Base.metadata.create_all(bind=engine)
    from .migrations import run_migrations

    run_migrations(engine)
