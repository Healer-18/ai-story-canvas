"""数据库版本化平滑迁移：升级永不丢老数据，记录每一步已应用的迁移版本。"""

from datetime import datetime, timezone
import logging
from typing import Callable, List, Tuple

from sqlalchemy import inspect, text
from sqlalchemy.engine import Engine

from .security import encrypt_secret, is_encrypted_secret

logger = logging.getLogger("xingmu.migrations")


def _ensure_column(engine: Engine, table_name: str, col_name: str, col_ddl: str) -> None:
    inspector = inspect(engine)
    if table_name not in inspector.get_table_names():
        return
    cols = {c["name"] for c in inspector.get_columns(table_name)}
    if col_name not in cols:
        with engine.begin() as conn:
            conn.execute(text(f"ALTER TABLE {table_name} ADD COLUMN {col_name} {col_ddl}"))


def _mig_v1_baseline(engine: Engine) -> None:
    """v1 基线字段补齐（兼容历史 v1/v2/v3 旧数据库）。"""
    _ensure_column(engine, "assets", "turnaround_url", "VARCHAR(500) DEFAULT ''")
    _ensure_column(engine, "assets", "image_history_json", "TEXT DEFAULT '[]'")
    _ensure_column(engine, "assets", "voice_name", "VARCHAR(120) DEFAULT ''")
    _ensure_column(engine, "assets", "voice_speed", "REAL DEFAULT 1.0")
    _ensure_column(engine, "assets", "voice_sample_url", "VARCHAR(500) DEFAULT ''")
    _ensure_column(engine, "shots", "speaker_asset_id", "INTEGER DEFAULT 0")
    _ensure_column(engine, "shots", "image_history_json", "TEXT DEFAULT '[]'")
    _ensure_column(engine, "shots", "video_history_json", "TEXT DEFAULT '[]'")
    _ensure_column(engine, "shots", "tail_image_url", "VARCHAR(500) DEFAULT ''")
    _ensure_column(engine, "shots", "camera_strength", "INTEGER DEFAULT 5")
    _ensure_column(engine, "shots", "negative_prompt", "TEXT DEFAULT ''")
    _ensure_column(engine, "export_jobs", "subtitle_style", "VARCHAR(40) DEFAULT 'classic_white'")
    _ensure_column(engine, "library_items", "turnaround_url", "VARCHAR(500) DEFAULT ''")
    _ensure_column(engine, "library_items", "voice_name", "VARCHAR(120) DEFAULT ''")
    _ensure_column(engine, "canvas_meta", "custom_edges_json", "TEXT DEFAULT '[]'")
    _ensure_column(engine, "canvas_meta", "groups_json", "TEXT DEFAULT '[]'")
    _ensure_column(engine, "canvas_meta", "free_canvas_json", "TEXT DEFAULT '{}'")
    _ensure_column(engine, "canvas_meta", "snapshots_json", "TEXT DEFAULT '[]'")


def _mig_v2_qc_and_jobs(engine: Engine) -> None:
    """v2 补充质量验收标记字段与任务/成本表（表结构由 create_all 确保存在）。"""
    _ensure_column(engine, "shots", "needs_redo", "BOOLEAN DEFAULT 0")
    _ensure_column(engine, "shots", "qc_status", "VARCHAR(30) DEFAULT 'unchecked'")
    _ensure_column(engine, "shots", "qc_summary", "TEXT DEFAULT ''")
    _ensure_column(engine, "projects", "qc_report_json", "TEXT DEFAULT '{}'")
    _ensure_column(engine, "projects", "cost_limit_cny", "REAL DEFAULT 20.0")


def _mig_v3_encrypt_api_keys(engine: Engine) -> None:
    """v3 将数据库中历史明文 API Key 自动升级为本机主密钥加密存储。"""
    inspector = inspect(engine)
    if "model_configs" not in inspector.get_table_names():
        return
    with engine.begin() as conn:
        rows = conn.execute(text("SELECT id, api_key FROM model_configs")).fetchall()
        for row_id, api_key in rows:
            if api_key and not is_encrypted_secret(api_key):
                enc = encrypt_secret(str(api_key))
                conn.execute(
                    text("UPDATE model_configs SET api_key = :k WHERE id = :id"),
                    {"k": enc, "id": row_id},
                )


def _mig_v4_director_3d(engine: Engine) -> None:
    """v4 为分镜补充 3D 导演台场景快照、构图参考图与构图来源字段。"""
    _ensure_column(engine, "shots", "director_3d_json", "TEXT DEFAULT '{}'")
    _ensure_column(engine, "shots", "director_3d_ref_url", "VARCHAR(500) DEFAULT ''")
    _ensure_column(engine, "shots", "composition_source", "VARCHAR(40) DEFAULT ''")


MIGRATIONS: List[Tuple[str, str, Callable[[Engine], None]]] = [
    ("v1", "历史基础字段平滑补齐", _mig_v1_baseline),
    ("v2", "新增质量验收标记与任务成本字段", _mig_v2_qc_and_jobs),
    ("v3", "历史明文模型密钥升级为加密存储", _mig_v3_encrypt_api_keys),
    ("v4", "新增分镜 3D 导演台快照与构图通道字段", _mig_v4_director_3d),
]


def run_migrations(engine: Engine) -> List[str]:
    """幂等执行尚未应用的数据库迁移，并返回本次新应用的版本列表。"""
    with engine.begin() as conn:
        conn.execute(
            text(
                "CREATE TABLE IF NOT EXISTS schema_versions ("
                "version VARCHAR(32) PRIMARY KEY, "
                "description VARCHAR(255) DEFAULT '', "
                "applied_at DATETIME)"
            )
        )
        applied_rows = conn.execute(text("SELECT version FROM schema_versions")).fetchall()
        applied = {r[0] for r in applied_rows}

    newly_applied: List[str] = []
    for ver, desc, fn in MIGRATIONS:
        if ver in applied:
            continue
        fn(engine)
        now = datetime.now(timezone.utc).replace(tzinfo=None)
        with engine.begin() as conn:
            conn.execute(
                text(
                    "INSERT OR IGNORE INTO schema_versions (version, description, applied_at) "
                    "VALUES (:v, :d, :t)"
                ),
                {"v": ver, "d": desc, "t": now},
            )
        newly_applied.append(ver)
        logger.info("已应用数据库迁移 %s：%s", ver, desc)
    return newly_applied
