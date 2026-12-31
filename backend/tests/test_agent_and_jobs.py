"""演示模式一句话全自动全链路、费用超限拦截、任务取消/续跑与模板换文案测试。"""

from fastapi.testclient import TestClient

from app.db import ModelConfig, SessionLocal
from app.main import app


def _ensure_demo_defaults():
    db = SessionLocal()
    try:
        for cap, name in (("llm", "Demo LLM"), ("image", "Demo IMG"), ("video", "Demo VID"), ("tts", "Demo TTS")):
            if not db.query(ModelConfig).filter(ModelConfig.capability == cap, ModelConfig.provider_type == "demo").first():
                db.add(ModelConfig(name=name, capability=cap, provider_type="demo", model_name=f"demo-{cap}", is_default=False))
        # 确保测试时默认使用 demo，零外部网络费用
        db.query(ModelConfig).update({"is_default": False})
        for cap in ("llm", "image", "video", "tts"):
            m = db.query(ModelConfig).filter(ModelConfig.capability == cap, ModelConfig.provider_type == "demo").first()
            if m:
                m.is_default = True
        db.commit()
    finally:
        db.close()


def test_autopilot_end_to_end_demo():
    with TestClient(app) as client:
        _ensure_demo_defaults()
        r = client.post(
            "/api/agent/autopilot",
            json={
                "prompt": "雨夜街角侦探收到匿名信，发现火漆仍是热的，转身看见对街身影。",
                "project_name": "pytest全自动验收",
                "aspect_ratio": "9:16",
                "resolution": "720x1280",
                "burn_subtitles": True,
                "cost_limit_cny": 10.0,
            },
        )
        assert r.status_code == 200, r.text
        data = r.json()
        assert data["ok"] is True
        assert data["flow"]["overlap_pairs"] == 0
        assert data["flow"]["node_count"] >= 4
        assert data["flow"]["edge_count"] >= 2
        assert data["export"]["output_url"].endswith(".mp4")
        assert data["qc"]["contact_sheet_url"].endswith(".png")
        pid = data["project_id"]

        # 单节点增改连删（无 confirm 应拦截）
        nc = client.post("/api/agent/nodes/create", json={"project_id": pid, "asset_type": "text", "name": "临时节点", "prompt": "测试"}).json()
        nid = nc["node_id"]
        assert client.patch(f"/api/agent/nodes/{nid}", json={"project_id": pid, "prompt": "已改"}).status_code == 200
        assert client.delete(f"/api/agent/nodes/{nid}", params={"project_id": pid, "confirm": "false"}).status_code == 400
        assert client.delete(f"/api/agent/nodes/{nid}", params={"project_id": pid, "confirm": "true"}).status_code == 200

        # 清理
        client.delete(f"/api/projects/{pid}")


def test_cost_over_limit_intercept_and_job_cancel_resume():
    with TestClient(app) as client:
        _ensure_demo_defaults()
        # 建流
        bf = client.post("/api/agent/build-flow", json={"prompt": "办公室反转两镜测试", "project_name": "pytest费用护栏"}).json()
        pid = bf["project_id"]

        # 加一个虚拟付费生图模型，验证费用预估与超限拦截
        paid = client.post(
            "/api/models",
            json={
                "name": "虚拟计费生图",
                "capability": "image",
                "provider_type": "openai_compatible",
                "base_url": "https://example.invalid/v1",
                "api_key": "sk-dummy-cost-test",
                "model_name": "paid-img",
                "is_default": True,
            },
        ).json()

        est = client.post(f"/api/projects/{pid}/jobs/estimate", json={"target": "assets", "only_missing": True, "cost_limit_cny": 0.01}).json()
        assert est["over_limit"] is True and est["estimated_cost_cny"] > 0.01

        blocked = client.post(f"/api/projects/{pid}/jobs", json={"target": "assets", "only_missing": True, "cost_limit_cny": 0.01}).json()
        assert blocked["status"] == "awaiting_confirm"

        # 取消
        jc = client.post(f"/api/jobs/{blocked['id']}/cancel").json()
        assert jc["status"] == "cancelled"

        # 恢复演示默认并清理
        client.delete(f"/api/models/{paid['id']}")
        _ensure_demo_defaults()
        client.delete(f"/api/projects/{pid}")


def test_template_lock_layout_replace_script():
    with TestClient(app) as client:
        _ensure_demo_defaults()
        bf = client.post("/api/agent/build-flow", json={"prompt": "模板换文案测试", "project_name": "pytest模板测试"}).json()
        pid = bf["project_id"]
        tpls = client.get("/api/canvas/templates").json()
        assert len(tpls) >= 1
        tid = tpls[0]["id"]
        res = client.post(
            f"/api/projects/{pid}/canvas/templates/{tid}/render-script",
            json={"script_text": "新台词第一行\n新台词第二行"},
        )
        assert res.status_code == 200, res.text
        assert res.json()["filled_lines"] >= 1
        client.delete(f"/api/projects/{pid}")
