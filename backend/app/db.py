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
    _ensure_column("assets", "turnaround_url", "VARCHAR(500) DEFAULT ''")
    _ensure_column("assets", "image_history_json", "TEXT DEFAULT '[]'")
    _ensure_column("assets", "voice_name", "VARCHAR(120) DEFAULT ''")
    _ensure_column("shots", "speaker_asset_id", "INTEGER DEFAULT 0")
    _ensure_column("shots", "image_history_json", "TEXT DEFAULT '[]'")
    _ensure_column("shots", "video_history_json", "TEXT DEFAULT '[]'")
    _ensure_column("export_jobs", "subtitle_style", "VARCHAR(40) DEFAULT 'classic_white'")
    _ensure_column("library_items", "turnaround_url", "VARCHAR(500) DEFAULT ''")
    _ensure_column("library_items", "voice_name", "VARCHAR(120) DEFAULT ''")
    _ensure_column("canvas_meta", "custom_edges_json", "TEXT DEFAULT '[]'")
    _ensure_column("canvas_meta", "groups_json", "TEXT DEFAULT '[]'")
    _ensure_column("assets", "voice_speed", "REAL DEFAULT 1.0")
    _ensure_column("assets", "voice_sample_url", "VARCHAR(500) DEFAULT ''")
    _ensure_column("shots", "tail_image_url", "VARCHAR(500) DEFAULT ''")
    _ensure_column("shots", "camera_strength", "INTEGER DEFAULT 5")
    _ensure_column("shots", "negative_prompt", "TEXT DEFAULT ''")
    _ensure_column("canvas_meta", "free_canvas_json", "TEXT DEFAULT '{}'")
    _ensure_column("canvas_meta", "snapshots_json", "TEXT DEFAULT '[]'")
