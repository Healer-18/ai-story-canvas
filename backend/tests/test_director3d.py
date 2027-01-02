"""3D 导演台全链路自动化测试：覆盖验收标准 2~6（导出回填、重启恢复与快照复制、MCP 与一句话调构图、横竖屏比例、运镜轨迹注入）。"""

import io
from pathlib import Path

from fastapi.testclient import TestClient
from PIL import Image

from app.config import STORAGE_DIR
from app.db import ModelConfig, SessionLocal
from app.main import app


def _ensure_demo_models():
    db = SessionLocal()
    try:
        for cap, name in (("llm", "Demo LLM"), ("image", "Demo IMG"), ("video", "Demo VID"), ("tts", "Demo TTS")):
            if not db.query(ModelConfig).filter(ModelConfig.capability == cap, ModelConfig.provider_type == "demo").first():
                db.add(ModelConfig(name=name, capability=cap, provider_type="demo", model_name=f"demo-{cap}", is_default=False))
        db.query(ModelConfig).update({"is_default": False})
        for cap in ("llm", "image", "video", "tts"):
            m = db.query(ModelConfig).filter(ModelConfig.capability == cap, ModelConfig.provider_type == "demo").first()
            if m:
                m.is_default = True
        db.commit()
    finally:
        db.close()


def _create_project_with_shots(client: TestClient, ratio: str = "9:16"):
    resp = client.post(
        "/api/agent/build-flow",
        json={"prompt": "【场景：雨夜街头】\n陈默：你终于来了。\n林晚：信在我手里。", "project_name": f"3D测试-{ratio}", "aspect_ratio": ratio},
    )
    assert resp.status_code == 200, resp.text
    pid = resp.json()["project"]["id"]
    detail = client.get(f"/api/projects/{pid}").json()
    return pid, detail["shots"]


def test_director3d_export_backfill_and_generation_channel():
    """验收标准 2 & 5：调整机位站位后导出回填分镜，横竖屏参考图比例严格一致，首帧生成标注来源为 3D 导演台。"""
    with TestClient(app) as client:
        _ensure_demo_models()
        _, shots = _create_project_with_shots(client, ratio="16:9")
        shot_id = shots[0]["id"]

        # 1. 读取初始化场景并检查模板列表
        tpls = client.get("/api/director3d/templates").json()
        assert len(tpls["builtin"]) >= 4

        init_data = client.get(f"/api/director3d/shots/{shot_id}").json()
        state = init_data["state"]
        assert state["aspect_ratio"] == "16:9"

        # 2. 调整机位与站位并按 both 模式导出
        state["camera"]["shot_size"] = "近景"
        state["camera"]["focal"] = 68
        state["camera"]["pitch"] = -10
        export_res = client.post(
            f"/api/director3d/shots/{shot_id}/export",
            json={"state": state, "mode": "both"},
        )
        assert export_res.status_code == 200, export_res.text
        body = export_res.json()
        assert body["composition_source"] == "director_3d"
        assert "【3D导演台构图】" in body["shot"]["visual_prompt"]
        assert body["ref_image_url"].startswith("/media/director3d/")

        # 验证横屏 16:9 导出图实际像素比例
        rel_path = body["ref_image_url"].replace("/media/", "")
        img_path = STORAGE_DIR / rel_path
        assert img_path.is_file()
        with Image.open(img_path) as im:
            assert im.size == (1280, 720), f"期望 16:9 (1280x720)，实际 {im.size}"

        # 验证竖屏 9:16 导出图实际像素比例
        state["aspect_ratio"] = "9:16"
        export_v = client.post(
            f"/api/director3d/shots/{shot_id}/export",
            json={"state": state, "mode": "both"},
        ).json()
        rel_v = export_v["ref_image_url"].replace("/media/", "")
        with Image.open(STORAGE_DIR / rel_v) as im_v:
            assert im_v.size == (720, 1280), f"期望 9:16 (720x1280)，实际 {im_v.size}"

        # 验证三种导出模式：prompt_only 清除参考图但保留提示词
        export_p = client.post(
            f"/api/director3d/shots/{shot_id}/export",
            json={"state": state, "mode": "prompt_only"},
        ).json()
        assert export_p["export_mode"] == "prompt_only"
        assert export_p["ref_image_url"] == ""
        assert "【3D导演台构图】" in export_p["shot"]["visual_prompt"]

        # 重新切回 both 并触发分镜首帧生成，确认标注构图来源为 director_3d 且携带构图参考图
        client.post(f"/api/director3d/shots/{shot_id}/export", json={"state": state, "mode": "both"})
        gen_res = client.post(f"/api/shots/{shot_id}/generate-image", json={})
        assert gen_res.status_code == 200, gen_res.text
        gen_body = gen_res.json()
        assert gen_body["generation_meta"]["composition_source"] == "director_3d"
        assert gen_body["generation_meta"]["director_3d_ref_used"] is True


def test_director3d_snapshot_persistence_copy_and_library_template():
    """验收标准 3：重开恢复完整快照；复制到另一分镜站位一致且机位独立；模板可存进跨项目资产库。"""
    with TestClient(app) as client:
        _ensure_demo_models()
        pid, shots = _create_project_with_shots(client, ratio="9:16")
        assert len(shots) >= 2
        s1, s2 = shots[0]["id"], shots[1]["id"]

        st1 = client.get(f"/api/director3d/shots/{s1}").json()["state"]
        st1["elements"][0]["x"] = -1.42
        st1["elements"][0]["z"] = 0.77
        st1["camera"]["yaw"] = 45.0
        st1["camera"]["focal"] = 75.0
        assert client.put(f"/api/director3d/shots/{s1}", json={"state": st1}).status_code == 200

        # 模拟关闭重开项目重新读取：位置与机位完整恢复
        reloaded = client.get(f"/api/director3d/shots/{s1}").json()["state"]
        assert reloaded["elements"][0]["x"] == -1.42
        assert reloaded["elements"][0]["z"] == 0.77
        assert reloaded["camera"]["yaw"] == 45.0

        # 先给镜 2 设置一个独立机位，然后把镜 1 快照复制到镜 2（keep_target_camera=True）
        st2_init = client.get(f"/api/director3d/shots/{s2}").json()["state"]
        st2_init["camera"]["yaw"] = -30.0
        client.put(f"/api/director3d/shots/{s2}", json={"state": st2_init})

        cp = client.post(f"/api/director3d/shots/{s1}/copy-to/{s2}", json={"keep_target_camera": True})
        assert cp.status_code == 200
        st2_after = client.get(f"/api/director3d/shots/{s2}").json()["state"]
        assert st2_after["elements"][0]["x"] == -1.42
        assert st2_after["elements"][0]["z"] == 0.77
        assert st2_after["camera"]["yaw"] == -30.0  # 站位一致，机位保持独立

        # 修改镜 2 机位不影响镜 1
        st2_after["camera"]["yaw"] = 12.0
        client.put(f"/api/director3d/shots/{s2}", json={"state": st2_after})
        assert client.get(f"/api/director3d/shots/{s1}").json()["state"]["camera"]["yaw"] == 45.0

        # 存为跨项目资产库模板并能读出与删除
        tpl_res = client.post(
            "/api/director3d/templates",
            json={"name": "审讯室双人对峙模板", "description": "跨项目测试模板", "state": reloaded},
        )
        assert tpl_res.status_code == 200
        lib_id = tpl_res.json()["template"]["id"]
        all_tpls = client.get("/api/director3d/templates").json()
        assert any(t["library_item_id"] == lib_id for t in all_tpls["custom"])
        assert client.delete(f"/api/director3d/templates/{lib_id}").status_code == 200


def test_director3d_mcp_flow_one_sentence_and_video_motion_track():
    """验收标准 4 & 6：MCP/API 调机位、改景别、移人物回读一致；一句话操控生效；运镜轨迹注入视频提示词。"""
    with TestClient(app) as client:
        _ensure_demo_models()
        pid, shots = _create_project_with_shots(client, ratio="9:16")
        s1 = shots[0]["id"]
        s2 = shots[1]["id"] if len(shots) > 1 else s1

        # 1. 模拟 MCP：读机位 -> 改景别+移人物到画面左侧+启用环绕运镜轨迹+自动导出
        adj = client.post(
            f"/api/director3d/shots/{s1}/adjust",
            json={
                "shot_size": "近景",
                "screen_position": "left",
                "motion_type": "环绕",
                "enable_motion_track": True,
                "end_shot_size": "特写",
                "auto_export": True,
            },
        )
        assert adj.status_code == 200, adj.text
        adj_data = adj.json()
        assert adj_data["state"]["camera"]["shot_size"] == "近景"
        char_layout = [r for r in adj_data["layout"] if r["kind"] == "character"]
        assert char_layout and "左" in char_layout[0]["screen_position"], f"期望画面左侧，实际 {char_layout}"
        assert "环绕" in adj_data["motion_prompt"]
        assert "起幅" in adj_data["motion_prompt"] and "落幅" in adj_data["motion_prompt"]

        # 回读参数与画面一致
        readback = client.get(f"/api/director3d/shots/{s1}").json()
        assert readback["state"]["camera"]["shot_size"] == "近景"
        rb_chars = [r for r in readback["layout"] if r["kind"] == "character"]
        assert rb_chars and "左" in rb_chars[0]["screen_position"]

        # 2. 验收标准 6：触发视频生成，验证视频提示词包含起落幅与运动方式描述
        vid_res = client.post(f"/api/shots/{s1}/generate-video", json={})
        assert vid_res.status_code == 200, vid_res.text
        vid_meta = vid_res.json()["generation_meta"]
        assert vid_meta["composition_source"] == "director_3d"
        assert "起幅" in vid_meta["final_video_prompt"]
        assert "落幅" in vid_meta["final_video_prompt"]
        assert "环绕" in vid_meta["final_video_prompt"]

        # 3. 一句话智能体调构图：在对话接口直接说「镜 2 推到近景、人物移到画面左侧」
        chat_res = client.post(
            f"/api/projects/{pid}/chat",
            json={"content": "镜 2 推到近景、人物移到画面左侧", "auto_parse_if_long": False},
        )
        assert chat_res.status_code == 200, chat_res.text
        msgs = chat_res.json()["messages"]
        assert "3D 导演台" in msgs[-1]["content"]
        s2_after = client.get(f"/api/director3d/shots/{s2}").json()
        assert s2_after["state"]["camera"]["shot_size"] == "近景"
        assert s2_after["composition_source"] == "director_3d"
        s2_chars = [r for r in s2_after["layout"] if r["kind"] == "character"]
        assert s2_chars and "左" in s2_chars[0]["screen_position"]
