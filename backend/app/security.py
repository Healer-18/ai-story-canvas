"""本地密钥加密与接口安全令牌工具（零新增第三方依赖）。"""

import base64
import hashlib
import hmac
import os
import secrets
from pathlib import Path
from typing import Optional

from .config import BASE_DIR

_KEY_FILE = BASE_DIR / "data" / ".secret_key"
_ENC_PREFIX = "enc:v1:"


def _load_or_create_master_key() -> bytes:
    """获取持久化本机主密钥；优先读环境变量 XINGMU_MASTER_KEY，否则落盘于 data/.secret_key。"""
    env_key = os.getenv("XINGMU_MASTER_KEY", "").strip()
    if env_key:
        return hashlib.sha256(env_key.encode("utf-8")).digest()
    _KEY_FILE.parent.mkdir(parents=True, exist_ok=True)
    if _KEY_FILE.is_file():
        raw = _KEY_FILE.read_text(encoding="utf-8", errors="ignore").strip()
        if raw:
            try:
                decoded = bytes.fromhex(raw)
                if len(decoded) == 32:
                    return decoded
            except ValueError:
                pass
            return hashlib.sha256(raw.encode("utf-8")).digest()
    new_key = secrets.token_bytes(32)
    _KEY_FILE.write_text(new_key.hex(), encoding="utf-8")
    try:
        os.chmod(_KEY_FILE, 0o600)
    except OSError:
        pass
    return new_key


def _keystream(master_key: bytes, nonce: bytes, length: int) -> bytes:
    out = bytearray()
    counter = 0
    while len(out) < length:
        block = hmac.new(master_key, nonce + counter.to_bytes(4, "big"), hashlib.sha256).digest()
        out.extend(block)
        counter += 1
    return bytes(out[:length])


def is_encrypted_secret(value: Optional[str]) -> bool:
    return bool(value) and str(value).startswith(_ENC_PREFIX)


def encrypt_secret(plaintext: Optional[str]) -> str:
    """使用本机主密钥进行认证流加密（HMAC-SHA256 校验完整性），避免密钥明文落库。"""
    text = (plaintext or "").strip()
    if not text:
        return ""
    if text.startswith(_ENC_PREFIX):
        return text
    master = _load_or_create_master_key()
    nonce = secrets.token_bytes(16)
    pt_bytes = text.encode("utf-8")
    stream = _keystream(master, nonce, len(pt_bytes))
    ct = bytes(a ^ b for a, b in zip(pt_bytes, stream))
    tag = hmac.new(master, nonce + ct, hashlib.sha256).digest()[:16]
    token = base64.urlsafe_b64encode(nonce + tag + ct).decode("ascii")
    return f"{_ENC_PREFIX}{token}"


def decrypt_secret(value: Optional[str]) -> str:
    """解密密钥；兼容旧数据库里的明文密钥平滑读取。"""
    raw = (value or "").strip()
    if not raw:
        return ""
    if not raw.startswith(_ENC_PREFIX):
        return raw
    try:
        blob = base64.urlsafe_b64decode(raw[len(_ENC_PREFIX) :].encode("ascii"))
        if len(blob) < 32:
            return ""
        nonce, tag, ct = blob[:16], blob[16:32], blob[32:]
        master = _load_or_create_master_key()
        expected = hmac.new(master, nonce + ct, hashlib.sha256).digest()[:16]
        if not hmac.compare_digest(tag, expected):
            return ""
        stream = _keystream(master, nonce, len(ct))
        pt = bytes(a ^ b for a, b in zip(ct, stream))
        return pt.decode("utf-8")
    except Exception:
        return ""


def get_api_token() -> str:
    """读取配置的访问令牌（支持局域网访问保护与可选本地令牌）。"""
    return os.getenv("XINGMU_API_TOKEN", "").strip()


def is_lan_allowed() -> bool:
    return os.getenv("XINGMU_ALLOW_LAN", "0").strip().lower() in ("1", "true", "yes", "on")


def is_local_token_required() -> bool:
    return os.getenv("XINGMU_REQUIRE_LOCAL_TOKEN", "0").strip().lower() in ("1", "true", "yes", "on")


def is_loopback_host(host: str) -> bool:
    h = (host or "").strip().lower()
    return h in ("127.0.0.1", "::1", "localhost", "testclient", "")
