"""MCP 工具清单、版本单一来源、二次确认拦截与 CLI 代理绕过测试。"""

import os
import sys
from pathlib import Path
from unittest.mock import patch

import pytest

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))
import xingmu_cli  # noqa: E402
from app.config import APP_VERSION  # noqa: E402


def test_mcp_version_matches_single_source():
    assert xingmu_cli.APP_VERSION == APP_VERSION


def test_mcp_tool_list_complete():
    names = {t["name"] for t in xingmu_cli.MCP_TOOLS}
    expected = {
        "project_list",
        "project_detail",
        "project_summary",
        "script_parse",
        "asset_generate",
        "asset_lock_views",
        "voice_synthesize",
        "canvas_grid_generate",
        "shot_render",
        "shot_rerun",
        "export_mp4",
        "agent_build_flow",
        "agent_schedule",
        "agent_verify",
        "agent_autopilot",
        "job_status",
        "job_control",
        "canvas_node_create",
        "canvas_node_update",
        "canvas_node_delete",
        "canvas_edge_connect",
        "director3d_get_scene",
        "director3d_set_camera",
        "director3d_move_character",
        "director3d_export",
        "director3d_copy_snapshot",
    }
    assert expected.issubset(names)
    for t in xingmu_cli.MCP_TOOLS:
        assert t["description"]
        assert t["inputSchema"]["type"] == "object"


def test_mcp_high_risk_ops_require_confirm():
    with pytest.raises(ValueError, match="confirm=true"):
        xingmu_cli._call_mcp_tool("canvas_node_delete", {"project_id": 1, "node_id": "asset-1"})
    with pytest.raises(ValueError, match="confirm=true"):
        xingmu_cli._call_mcp_tool("agent_schedule", {"project_id": 1, "target": "all"})
    with pytest.raises(ValueError, match="confirm=true"):
        xingmu_cli._call_mcp_tool("agent_autopilot", {"prompt": "test"})


def test_cli_bypasses_proxy_for_local_url():
    assert xingmu_cli._is_local_url("http://127.0.0.1:8000/api/health") is True
    assert xingmu_cli._is_local_url("http://localhost:8000/api/health") is True
    assert xingmu_cli._is_local_url("https://api.example.com/v1") is False

    # 即使环境变量设了死代理，trust_env 仍须为 False
    captured = {}

    class DummyResp:
        def raise_for_status(self):
            return None

        def json(self):
            return {"status": "ok"}

    class DummyClient:
        def __init__(self, timeout, trust_env):
            captured["trust_env"] = trust_env

        def __enter__(self):
            return self

        def __exit__(self, *a):
            return False

        def request(self, *a, **kw):
            return DummyResp()

    with patch.dict(os.environ, {"HTTP_PROXY": "http://127.0.0.1:19999", "HTTPS_PROXY": "http://127.0.0.1:19999"}):
        with patch.object(xingmu_cli.httpx, "Client", DummyClient):
            res = xingmu_cli._api("GET", "/api/health")
            assert res["status"] == "ok"
            assert captured["trust_env"] is False
