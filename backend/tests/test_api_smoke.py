"""后端核心接口、密钥加密、预检、日志导出与安全约束冒烟测试。"""

import pytest
from fastapi.testclient import TestClient

from app.config import APP_VERSION
from app.db import ModelConfig, SessionLocal
from app.main import app
from app.security import decrypt_secret, encrypt_secret, is_encrypted_secret


def test_version_and_health():
    with TestClient(app) as client:
        resp = client.get("/api/health")
        assert resp.status_code == 200
        data = resp.json()
        assert data["status"] == "ok"
        assert data["version"] == APP_VERSION


def test_secret_encryption_roundtrip():
    plain = "sk-test-secret-123456789"
    enc = encrypt_secret(plain)
    assert is_encrypted_secret(enc)
    assert plain not in enc
    assert decrypt_secret(enc) == plain


def test_model_preflight_and_encrypted_storage():
    with TestClient(app) as client:
        r = client.post(
            "/api/models",
            json={
                "name": "测试加密模型",
                "capability": "image",
                "provider_type": "openai_compatible",
                "base_url": "https://example.com/v1",
                "api_key": "sk-encrypt-verify-9999",
                "model_name": "test-img",
                "is_default": False,
            },
        )
        assert r.status_code == 200, r.text
        body = r.json()
        assert body["api_key_encrypted"] is True
        mid = body["id"]

        db = SessionLocal()
        try:
            row = db.query(ModelConfig).filter(ModelConfig.id == mid).first()
            assert row is not None
            assert row.api_key.startswith("enc:v1:")
            assert decrypt_secret(row.api_key) == "sk-encrypt-verify-9999"
        finally:
            db.close()

        # 错误任务类型预检应拦截
        pf_bad = client.post(f"/api/models/{mid}/preflight", params={"task_mode": "image_to_video"}).json()
        assert pf_bad["ok"] is False

        pf_ok = client.post(f"/api/models/{mid}/preflight", params={"task_mode": "text_to_image"}).json()
        assert pf_ok["ok"] is True

        client.delete(f"/api/models/{mid}")


def test_diagnostics_and_logs_export_no_secret_leak():
    with TestClient(app) as client:
        d = client.get("/api/system/diagnostics")
        assert d.status_code == 200
        assert "sk-" not in d.json()["text"]

        lg = client.get("/api/system/logs/export")
        assert lg.status_code == 200
        assert lg.json()["version"] == APP_VERSION
        assert "model_failure_stats" in lg.json()
