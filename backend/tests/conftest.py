"""pytest 公共配置：自动注入后端搜索路径并隔离临时数据库与存储目录。"""

import atexit
import os
import shutil
import sys
import tempfile
from pathlib import Path

BACKEND_DIR = Path(__file__).resolve().parent.parent
if str(BACKEND_DIR) not in sys.path:
    sys.path.insert(0, str(BACKEND_DIR))

_TMP_ROOT = None
if not os.environ.get("DATABASE_URL") or not os.environ.get("STORAGE_DIR"):
    _TMP_ROOT = tempfile.mkdtemp(prefix="xingmu_pytest_")
    if not os.environ.get("DATABASE_URL"):
        db_path = (Path(_TMP_ROOT) / "test.db").as_posix()
        os.environ["DATABASE_URL"] = f"sqlite:///{db_path}"
    if not os.environ.get("STORAGE_DIR"):
        storage_dir = Path(_TMP_ROOT) / "storage"
        storage_dir.mkdir(parents=True, exist_ok=True)
        os.environ["STORAGE_DIR"] = str(storage_dir)

    def _cleanup_tmp_root() -> None:
        shutil.rmtree(_TMP_ROOT, ignore_errors=True)

    atexit.register(_cleanup_tmp_root)
