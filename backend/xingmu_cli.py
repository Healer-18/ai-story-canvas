#!/usr/bin/env python3
"""星幕工坊原生 CLI 与标准 MCP Server（JSON-RPC 2.0 over stdio）。"""
import argparse
import json
import os
import sys
from pathlib import Path
from typing import Any, Dict, List
from urllib.parse import urlparse

import httpx

BASE_URL = os.getenv("XINGMU_API_URL", "http://127.0.0.1:8000").rstrip("/")
API_TOKEN = os.getenv("XINGMU_API_TOKEN", "").strip()


def _read_version() -> str:
    vf = Path(__file__).resolve().parent.parent / "VERSION"
    if vf.is_file():
        txt = vf.read_text(encoding="utf-8", errors="ignore").strip().lstrip("vV")
        if txt:
            return txt
    return "3.5.0"


APP_VERSION = _read_version()


def _is_local_url(url: str) -> bool:
    host = (urlparse(url).hostname or "").lower()
    return host in ("127.0.0.1", "localhost", "::1")


def _api(method: str, path: str, body: Any = None, params: Any = None, timeout: float = 180.0) -> Any:
    url = f"{BASE_URL}{path}"
    headers = {"X-XingMu-Token": API_TOKEN} if API_TOKEN else {}
    # 关键修复：连接本地服务时强制绕过系统代理环境变量（trust_env=False），避免代理开着时 CLI 崩溃
    with httpx.Client(timeout=timeout, trust_env=not _is_local_url(url)) as client:
        resp = client.request(method, url, json=body, params=params, headers=headers)
        resp.raise_for_status()
        return resp.json()


MCP_TOOLS: List[Dict[str, Any]] = [
    {
        "name": "project_list",
        "description": "列出本地全部短剧项目。示例：{}。失败返回 isError=true 及中文原因。",
        "inputSchema": {"type": "object", "properties": {}},
    },
    {
        "name": "project_detail",
        "description": "读取指定项目的资产库、分镜与消息。示例：{\"project_id\": 1}",
        "inputSchema": {
            "type": "object",
            "properties": {"project_id": {"type": "integer", "description": "项目 ID"}},
            "required": ["project_id"],
        },
    },
    {
        "name": "project_summary",
        "description": "汇总项目进度、最新任务、每镜状态、失败原因、验收结果与费用。示例：{\"project_id\": 1}",
        "inputSchema": {
            "type": "object",
            "properties": {"project_id": {"type": "integer"}},
            "required": ["project_id"],
        },
    },
    {
        "name": "script_parse",
        "description": "按剧本拆解角色、场景、道具与分镜。示例：{\"project_id\": 1, \"script_text\": \"...\"}",
        "inputSchema": {
            "type": "object",
            "properties": {
                "project_id": {"type": "integer"},
                "script_text": {"type": "string"},
                "script_title": {"type": "string"},
            },
            "required": ["project_id", "script_text"],
        },
    },
    {
        "name": "asset_generate",
        "description": "为指定资产 ID 生成高清定妆图。示例：{\"asset_id\": 1}",
        "inputSchema": {
            "type": "object",
            "properties": {"asset_id": {"type": "integer"}, "prompt_override": {"type": "string"}},
            "required": ["asset_id"],
        },
    },
    {
        "name": "asset_lock_views",
        "description": "为角色生成正/侧/背三视图锁定多角度一致性。示例：{\"asset_id\": 1}",
        "inputSchema": {"type": "object", "properties": {"asset_id": {"type": "integer"}}, "required": ["asset_id"]},
    },
    {
        "name": "voice_synthesize",
        "description": "按角色音色与语速实时合成配音试听。示例：{\"text\": \"你好\", \"speed\": 1.0}",
        "inputSchema": {
            "type": "object",
            "properties": {"text": {"type": "string"}, "voice_name": {"type": "string"}, "speed": {"type": "number"}},
            "required": ["text"],
        },
    },
    {
        "name": "canvas_grid_generate",
        "description": "生成四宫格或九宫格低成本选镜图。示例：{\"project_id\": 1, \"grid_size\": 4, \"prompt\": \"...\"}",
        "inputSchema": {
            "type": "object",
            "properties": {
                "project_id": {"type": "integer"},
                "grid_size": {"type": "integer", "enum": [4, 9]},
                "prompt": {"type": "string"},
            },
            "required": ["project_id"],
        },
    },
    {
        "name": "shot_render",
        "description": "生成指定分镜首帧图或动态视频。示例：{\"shot_id\": 1, \"kind\": \"video\"}",
        "inputSchema": {
            "type": "object",
            "properties": {"shot_id": {"type": "integer"}, "kind": {"type": "string", "enum": ["image", "video"]}},
            "required": ["shot_id"],
        },
    },
    {
        "name": "shot_rerun",
        "description": "单镜重跑（首帧/视频/两者）。示例：{\"shot_id\": 1, \"kind\": \"both\"}",
        "inputSchema": {
            "type": "object",
            "properties": {"shot_id": {"type": "integer"}, "kind": {"type": "string", "enum": ["image", "video", "both"]}},
            "required": ["shot_id"],
        },
    },
    {
        "name": "export_mp4",
        "description": "合成配音、字幕并导出 MP4 成片。示例：{\"project_id\": 1, \"resolution\": \"1080x1920\"}",
        "inputSchema": {
            "type": "object",
            "properties": {
                "project_id": {"type": "integer"},
                "resolution": {"type": "string"},
                "burn_subtitles": {"type": "boolean"},
            },
            "required": ["project_id"],
        },
    },
    # 新增编排层与单节点操控（v3.5.0）
    {
        "name": "agent_build_flow",
        "description": "一句话建流：建项目→拆剧本→建节点→连线→防重叠排版。示例：{\"prompt\": \"雨夜反转悬疑短剧\"}",
        "inputSchema": {
            "type": "object",
            "properties": {
                "prompt": {"type": "string"},
                "project_name": {"type": "string"},
                "aspect_ratio": {"type": "string"},
                "style_name": {"type": "string"},
            },
            "required": ["prompt"],
        },
    },
    {
        "name": "agent_schedule",
        "description": "批量调度生成（高消耗操作，需 confirm=true）。示例：{\"project_id\": 1, \"target\": \"all\", \"confirm\": true}",
        "inputSchema": {
            "type": "object",
            "properties": {
                "project_id": {"type": "integer"},
                "target": {"type": "string", "enum": ["all", "assets", "shots_image", "shots_video", "shots_audio", "redo_qc"]},
                "confirm": {"type": "boolean", "description": "二次确认消耗额度"},
                "confirm_over_limit": {"type": "boolean"},
            },
            "required": ["project_id", "confirm"],
        },
    },
    {
        "name": "agent_verify",
        "description": "逐镜抽帧与成片自动质检，输出接触表。示例：{\"project_id\": 1, \"static_threshold\": 1.5}",
        "inputSchema": {
            "type": "object",
            "properties": {"project_id": {"type": "integer"}, "static_threshold": {"type": "number"}},
            "required": ["project_id"],
        },
    },
    {
        "name": "agent_autopilot",
        "description": "一句话全自动：建流→生成→导出→抽帧验收（需 confirm=true）。示例：{\"prompt\": \"职场逆袭短剧\", \"confirm\": true}",
        "inputSchema": {
            "type": "object",
            "properties": {
                "prompt": {"type": "string"},
                "project_name": {"type": "string"},
                "resolution": {"type": "string"},
                "confirm": {"type": "boolean", "description": "二次确认执行全自动生成"},
                "confirm_over_limit": {"type": "boolean"},
            },
            "required": ["prompt", "confirm"],
        },
    },
    {
        "name": "job_status",
        "description": "查询任务列表或指定 job_id 的实时进度。示例：{\"job_id\": \"job-xxx\"} 或 {\"project_id\": 1}",
        "inputSchema": {
            "type": "object",
            "properties": {"job_id": {"type": "string"}, "project_id": {"type": "integer"}},
        },
    },
    {
        "name": "job_control",
        "description": "取消、暂停或续跑指定任务。示例：{\"job_id\": \"job-xxx\", \"action\": \"resume\"}",
        "inputSchema": {
            "type": "object",
            "properties": {
                "job_id": {"type": "string"},
                "action": {"type": "string", "enum": ["cancel", "pause", "resume"]},
                "confirm_over_limit": {"type": "boolean"},
            },
            "required": ["job_id", "action"],
        },
    },
    {
        "name": "canvas_node_create",
        "description": "在画布新建单个节点。示例：{\"project_id\": 1, \"asset_type\": \"text\", \"name\": \"剧情备注\", \"prompt\": \"...\"}",
        "inputSchema": {
            "type": "object",
            "properties": {
                "project_id": {"type": "integer"},
                "asset_type": {"type": "string"},
                "name": {"type": "string"},
                "prompt": {"type": "string"},
                "x": {"type": "number"},
                "y": {"type": "number"},
            },
            "required": ["project_id"],
        },
    },
    {
        "name": "canvas_node_update",
        "description": "修改单个画布节点的标题、画面提示词或台词。示例：{\"project_id\": 1, \"node_id\": \"shot-img-1\", \"prompt\": \"...\"}",
        "inputSchema": {
            "type": "object",
            "properties": {
                "project_id": {"type": "integer"},
                "node_id": {"type": "string"},
                "title": {"type": "string"},
                "prompt": {"type": "string"},
                "dialogue": {"type": "string"},
            },
            "required": ["project_id", "node_id"],
        },
    },
    {
        "name": "canvas_node_delete",
        "description": "永久删除单个节点（高风险操作，必须传 confirm=true）。示例：{\"project_id\": 1, \"node_id\": \"asset-3\", \"confirm\": true}",
        "inputSchema": {
            "type": "object",
            "properties": {
                "project_id": {"type": "integer"},
                "node_id": {"type": "string"},
                "confirm": {"type": "boolean"},
            },
            "required": ["project_id", "node_id", "confirm"],
        },
    },
    {
        "name": "canvas_edge_connect",
        "description": "连接两个画布节点建立上下游参考关联。示例：{\"project_id\": 1, \"source\": \"asset-1\", \"target\": \"shot-img-2\"}",
        "inputSchema": {
            "type": "object",
            "properties": {"project_id": {"type": "integer"}, "source": {"type": "string"}, "target": {"type": "string"}},
            "required": ["project_id", "source", "target"],
        },
    },
    # 新增 3D 导演台机位与构图读写工具（v3.6.0）
    {
        "name": "director3d_get_scene",
        "description": "读取指定分镜的 3D 导演台场景快照、机位参数、人物屏幕位置与推荐导出模式。示例：{\"shot_id\": 1}",
        "inputSchema": {
            "type": "object",
            "properties": {"shot_id": {"type": "integer", "description": "分镜 ID"}},
            "required": ["shot_id"],
        },
    },
    {
        "name": "director3d_set_camera",
        "description": "设置分镜 3D 景别（远景/全景/中景/近景/特写）、机位角度/焦距或运镜轨迹（推/拉/摇/移/跟/环绕）。示例：{\"shot_id\": 3, \"shot_size\": \"近景\", \"pitch\": -10, \"auto_export\": true}",
        "inputSchema": {
            "type": "object",
            "properties": {
                "shot_id": {"type": "integer"},
                "shot_size": {"type": "string", "enum": ["远景", "全景", "中景", "近景", "特写"]},
                "yaw": {"type": "number"},
                "pitch": {"type": "number"},
                "dist": {"type": "number"},
                "focal": {"type": "number"},
                "aspect_ratio": {"type": "string", "enum": ["16:9", "9:16"]},
                "template_id": {"type": "string", "enum": ["indoor", "street", "stage", "product"]},
                "motion_type": {"type": "string", "enum": ["静止", "推", "拉", "摇", "移", "跟", "环绕"]},
                "enable_motion_track": {"type": "boolean"},
                "end_shot_size": {"type": "string", "enum": ["远景", "全景", "中景", "近景", "特写"]},
                "auto_export": {"type": "boolean"},
                "export_mode": {"type": "string", "enum": ["both", "prompt_only", "ref_only"]},
            },
            "required": ["shot_id"],
        },
    },
    {
        "name": "director3d_move_character",
        "description": "移动或旋转 3D 场景中的人物/元素站位（支持 screen_position=left/center/right 或坐标 x/z/element_yaw/scale）。示例：{\"shot_id\": 3, \"character_name\": \"陈默\", \"screen_position\": \"left\", \"auto_export\": true}",
        "inputSchema": {
            "type": "object",
            "properties": {
                "shot_id": {"type": "integer"},
                "character_name": {"type": "string"},
                "element_id": {"type": "string"},
                "screen_position": {"type": "string", "enum": ["left", "center", "right"]},
                "x": {"type": "number"},
                "y": {"type": "number"},
                "z": {"type": "number"},
                "element_yaw": {"type": "number"},
                "scale": {"type": "number"},
                "auto_export": {"type": "boolean"},
                "export_mode": {"type": "string", "enum": ["both", "prompt_only", "ref_only"]},
            },
            "required": ["shot_id"],
        },
    },
    {
        "name": "director3d_export",
        "description": "将指定分镜的 3D 场景导出为构图参考图与结构化提示词并回填分镜（支持 both / prompt_only / ref_only）。示例：{\"shot_id\": 3, \"mode\": \"both\"}",
        "inputSchema": {
            "type": "object",
            "properties": {
                "shot_id": {"type": "integer"},
                "mode": {"type": "string", "enum": ["both", "prompt_only", "ref_only"]},
            },
            "required": ["shot_id"],
        },
    },
    {
        "name": "director3d_copy_snapshot",
        "description": "复制源分镜的 3D 场景快照到目标分镜（默认 keep_target_camera=true 只换机位不换站位，保证连续性）。示例：{\"shot_id\": 1, \"target_shot_id\": 2, \"keep_target_camera\": true}",
        "inputSchema": {
            "type": "object",
            "properties": {
                "shot_id": {"type": "integer"},
                "target_shot_id": {"type": "integer"},
                "keep_target_camera": {"type": "boolean"},
            },
            "required": ["shot_id", "target_shot_id"],
        },
    },
]


def _require_confirm(args: Dict[str, Any], action_desc: str) -> None:
    if not args.get("confirm"):
        raise ValueError(f"「{action_desc}」需要二次确认，请在参数中显式传入 confirm=true")


def _call_mcp_tool(name: str, args: Dict[str, Any]) -> Any:
    if name == "project_list":
        return _api("GET", "/api/projects")
    if name == "project_detail":
        return _api("GET", f"/api/projects/{int(args['project_id'])}")
    if name == "project_summary":
        return _api("GET", f"/api/agent/projects/{int(args['project_id'])}/summary")
    if name == "script_parse":
        return _api("POST", f"/api/projects/{int(args['project_id'])}/parse-script", {"script_text": args["script_text"], "script_title": args.get("script_title", "MCP 剧本")})
    if name == "asset_generate":
        return _api("POST", f"/api/assets/{int(args['asset_id'])}/generate", {"prompt_override": args.get("prompt_override")})
    if name == "asset_lock_views":
        return _api("POST", f"/api/assets/{int(args['asset_id'])}/generate-turnaround", {})
    if name == "voice_synthesize":
        return _api("POST", "/api/tts/preview", {"text": args["text"], "voice_name": args.get("voice_name", ""), "speed": float(args.get("speed", 1.0))})
    if name == "canvas_grid_generate":
        return _api("POST", f"/api/projects/{int(args['project_id'])}/canvas/grid-generate", {"grid_size": int(args.get("grid_size", 4)), "prompt": args.get("prompt", "电影级四宫格连续镜头")})
    if name == "shot_render":
        ep = "generate-video" if args.get("kind", "image") == "video" else "generate-image"
        return _api("POST", f"/api/shots/{int(args['shot_id'])}/{ep}", {})
    if name == "shot_rerun":
        return _api("POST", f"/api/agent/shots/{int(args['shot_id'])}/rerun", params={"kind": args.get("kind", "both")})
    if name == "export_mp4":
        return _api("POST", f"/api/projects/{int(args['project_id'])}/export", {"resolution": args.get("resolution", "1080x1920"), "burn_subtitles": bool(args.get("burn_subtitles", True))})
    if name == "agent_build_flow":
        return _api("POST", "/api/agent/build-flow", args)
    if name == "agent_schedule":
        _require_confirm(args, "批量调度生成")
        return _api("POST", "/api/agent/schedule", args)
    if name == "agent_verify":
        return _api("POST", "/api/agent/verify", params={"project_id": int(args["project_id"]), "static_threshold": float(args.get("static_threshold", 1.5))})
    if name == "agent_autopilot":
        _require_confirm(args, "一句话全自动出片")
        return _api("POST", "/api/agent/autopilot", args)
    if name == "job_status":
        if args.get("job_id"):
            return _api("GET", f"/api/jobs/{args['job_id']}")
        return _api("GET", "/api/jobs", params={"project_id": args.get("project_id")})
    if name == "job_control":
        return _api("POST", f"/api/jobs/{args['job_id']}/{args['action']}", {"confirm_over_limit": bool(args.get("confirm_over_limit", False))})
    if name == "canvas_node_create":
        return _api("POST", "/api/agent/nodes/create", args)
    if name == "canvas_node_update":
        return _api("PATCH", f"/api/agent/nodes/{args['node_id']}", args)
    if name == "canvas_node_delete":
        _require_confirm(args, "永久删除画布节点")
        return _api("DELETE", f"/api/agent/nodes/{args['node_id']}", params={"project_id": int(args["project_id"]), "confirm": "true"})
    if name == "canvas_edge_connect":
        return _api("POST", "/api/agent/nodes/connect", args)
    if name == "director3d_get_scene":
        return _api("GET", f"/api/director3d/shots/{int(args['shot_id'])}")
    if name == "director3d_set_camera":
        sid = int(args["shot_id"])
        body = {k: v for k, v in args.items() if k != "shot_id"}
        return _api("POST", f"/api/director3d/shots/{sid}/adjust", body)
    if name == "director3d_move_character":
        sid = int(args["shot_id"])
        body = {k: v for k, v in args.items() if k != "shot_id"}
        return _api("POST", f"/api/director3d/shots/{sid}/adjust", body)
    if name == "director3d_export":
        sid = int(args["shot_id"])
        body = {"mode": args.get("mode")} if args.get("mode") else {}
        return _api("POST", f"/api/director3d/shots/{sid}/export", body)
    if name == "director3d_copy_snapshot":
        sid = int(args["shot_id"])
        tid = int(args["target_shot_id"])
        return _api(
            "POST",
            f"/api/director3d/shots/{sid}/copy-to/{tid}",
            {"keep_target_camera": bool(args.get("keep_target_camera", True))},
        )
    raise ValueError(f"未知 MCP 工具：{name}")


def _run_mcp_server() -> None:
    """运行标准 JSON-RPC 2.0 over stdio 的 MCP 服务。"""
    for raw in sys.stdin:
        line = raw.strip()
        if not line:
            continue
        try:
            msg = json.loads(line)
        except Exception:
            continue
        mid = msg.get("id")
        method = msg.get("method", "")
        params = msg.get("params") or {}

        if method == "notifications/initialized":
            continue
        try:
            if method == "initialize":
                result = {
                    "protocolVersion": "2024-11-05",
                    "capabilities": {"tools": {}},
                    "serverInfo": {"name": "xingmu-studio", "version": APP_VERSION},
                }
            elif method == "tools/list":
                result = {"tools": MCP_TOOLS}
            elif method == "tools/call":
                data = _call_mcp_tool(params.get("name", ""), params.get("arguments") or {})
                result = {"content": [{"type": "text", "text": json.dumps(data, ensure_ascii=False, indent=2)}], "isError": False}
            elif method == "ping":
                result = {}
            else:
                if mid is None:
                    continue
                sys.stdout.write(json.dumps({"jsonrpc": "2.0", "id": mid, "error": {"code": -32601, "message": f"未知方法: {method}"}}, ensure_ascii=False) + "\n")
                sys.stdout.flush()
                continue
            if mid is not None:
                sys.stdout.write(json.dumps({"jsonrpc": "2.0", "id": mid, "result": result}, ensure_ascii=False) + "\n")
                sys.stdout.flush()
        except Exception as exc:
            if mid is not None:
                sys.stdout.write(json.dumps({"jsonrpc": "2.0", "id": mid, "result": {"content": [{"type": "text", "text": f"调用失败：{exc}"}], "isError": True}}, ensure_ascii=False) + "\n")
                sys.stdout.flush()


def main() -> None:
    parser = argparse.ArgumentParser(prog="xingmu", description=f"星幕工坊 v{APP_VERSION} 命令行与 MCP 工具")
    sub = parser.add_subparsers(dest="cmd")

    sub.add_parser("health", help="检查本地服务健康状态")
    sub.add_parser("projects", help="列出全部短剧项目")

    p_parse = sub.add_parser("parse", help="导入剧本并拆解（必须显式指定 --project 或 --new）")
    p_parse.add_argument("file", help="剧本文本文件路径")
    g_p = p_parse.add_mutually_exclusive_group(required=True)
    g_p.add_argument("--project", type=int, help="目标项目 ID")
    g_p.add_argument("--new", dest="new_name", help="新建项目名称")

    p_build = sub.add_parser("build", help="一句话建流（建项目→拆分镜→建节点→连线→防重叠排版）")
    p_build.add_argument("prompt")
    p_build.add_argument("--name", default="")

    p_auto = sub.add_parser("autopilot", help="一句话全自动（建流→生成→导出→抽帧验收）")
    p_auto.add_argument("prompt")
    p_auto.add_argument("--name", default="")
    p_auto.add_argument("--yes", action="store_true", help="确认执行全自动生成")

    p_sched = sub.add_parser("schedule", help="统一任务系统调度生成")
    p_sched.add_argument("project_id", type=int)
    p_sched.add_argument("target", nargs="?", default="all")

    p_ver = sub.add_parser("verify", help="逐镜抽帧与成片自动质检")
    p_ver.add_argument("project_id", type=int)

    p_stat = sub.add_parser("status", help="查看项目进度、验收与费用汇总")
    p_stat.add_argument("project_id", type=int)

    p_jobs = sub.add_parser("jobs", help="列出任务列表")
    p_jobs.add_argument("--project", type=int, default=0)

    p_job = sub.add_parser("job", help="查看单个任务进度")
    p_job.add_argument("job_id")

    p_jc = sub.add_parser("job-cancel", help="取消任务")
    p_jc.add_argument("job_id")

    p_jr = sub.add_parser("job-resume", help="断点续跑未完成任务")
    p_jr.add_argument("job_id")

    p_rerun = sub.add_parser("rerun", help="单镜重跑")
    p_rerun.add_argument("shot_id", type=int)
    p_rerun.add_argument("--kind", default="both", choices=["image", "video", "both"])

    p_batch = sub.add_parser("batch", help="批量生成资产/首帧/视频/配音")
    p_batch.add_argument("project_id", type=int)
    p_batch.add_argument("target", nargs="?", default="assets", choices=["assets", "shots_image", "shots_video", "shots_audio"])

    p_grid = sub.add_parser("grid", help="生成四/九宫格选镜图")
    p_grid.add_argument("project_id", type=int)
    p_grid.add_argument("size", nargs="?", type=int, default=4, choices=[4, 9])

    p_exp = sub.add_parser("export", help="一键导出 MP4 成片")
    p_exp.add_argument("project_id", type=int)

    p_upd = sub.add_parser("update", help="检查或执行纯覆盖更新")
    p_upd.add_argument("--apply", action="store_true")

    p_d3g = sub.add_parser("director3d-get", help="读取分镜 3D 导演台场景与机位参数")
    p_d3g.add_argument("shot_id", type=int)

    p_d3c = sub.add_parser("director3d-camera", help="调整分镜 3D 景别、机位或运镜轨迹")
    p_d3c.add_argument("shot_id", type=int)
    p_d3c.add_argument("--size", dest="shot_size", default=None)
    p_d3c.add_argument("--yaw", type=float, default=None)
    p_d3c.add_argument("--pitch", type=float, default=None)
    p_d3c.add_argument("--focal", type=float, default=None)
    p_d3c.add_argument("--motion", dest="motion_type", default=None)

    p_d3m = sub.add_parser("director3d-move", help="移动 3D 场景中的人物站位")
    p_d3m.add_argument("shot_id", type=int)
    p_d3m.add_argument("--name", dest="character_name", default=None)
    p_d3m.add_argument("--pos", dest="screen_position", choices=["left", "center", "right"], default=None)
    p_d3m.add_argument("--x", type=float, default=None)
    p_d3m.add_argument("--z", type=float, default=None)

    p_d3e = sub.add_parser("director3d-export", help="导出分镜 3D 构图参考图与结构化提示词")
    p_d3e.add_argument("shot_id", type=int)
    p_d3e.add_argument("--mode", choices=["both", "prompt_only", "ref_only"], default=None)

    p_d3cp = sub.add_parser("director3d-copy", help="复制分镜 3D 快照到目标分镜")
    p_d3cp.add_argument("shot_id", type=int)
    p_d3cp.add_argument("target_shot_id", type=int)
    p_d3cp.add_argument("--copy-camera", action="store_true", help="连同机位一起复制（默认只复制站位）")

    sub.add_parser("mcp", help="以标准 stdio 模式启动 MCP Server")
    args = parser.parse_args()

    if args.cmd == "mcp":
        _run_mcp_server()
        return

    if not args.cmd or args.cmd == "health":
        out = _api("GET", "/api/health")
    elif args.cmd == "projects":
        out = _api("GET", "/api/projects")
    elif args.cmd == "parse":
        text = Path(args.file).read_text(encoding="utf-8", errors="ignore")
        if args.new_name:
            out = _api("POST", "/api/agent/build-flow", {"prompt": text, "project_name": args.new_name})
        else:
            out = _api("POST", f"/api/projects/{args.project}/parse-script", {"script_text": text, "script_title": Path(args.file).stem})
    elif args.cmd == "build":
        out = _api("POST", "/api/agent/build-flow", {"prompt": args.prompt, "project_name": args.name})
    elif args.cmd == "autopilot":
        if not args.yes:
            print(json.dumps({"ok": False, "message": "全自动出片会触发生成任务，请加 --yes 参数确认"}, ensure_ascii=False, indent=2))
            return
        out = _api("POST", "/api/agent/autopilot", {"prompt": args.prompt, "project_name": args.name})
    elif args.cmd == "schedule":
        out = _api("POST", "/api/agent/schedule", {"project_id": args.project_id, "target": args.target})
    elif args.cmd == "verify":
        out = _api("POST", "/api/agent/verify", params={"project_id": args.project_id})
    elif args.cmd == "status":
        out = _api("GET", f"/api/agent/projects/{args.project_id}/summary")
    elif args.cmd == "jobs":
        out = _api("GET", "/api/jobs", params={"project_id": args.project or None})
    elif args.cmd == "job":
        out = _api("GET", f"/api/jobs/{args.job_id}")
    elif args.cmd == "job-cancel":
        out = _api("POST", f"/api/jobs/{args.job_id}/cancel")
    elif args.cmd == "job-resume":
        out = _api("POST", f"/api/jobs/{args.job_id}/resume", {})
    elif args.cmd == "rerun":
        out = _api("POST", f"/api/agent/shots/{args.shot_id}/rerun", params={"kind": args.kind})
    elif args.cmd == "batch":
        out = _api("POST", f"/api/projects/{args.project_id}/jobs", {"target": args.target})
    elif args.cmd == "grid":
        out = _api("POST", f"/api/projects/{args.project_id}/canvas/grid-generate", {"grid_size": args.size})
    elif args.cmd == "export":
        out = _api("POST", f"/api/projects/{args.project_id}/export", {})
    elif args.cmd == "update":
        out = _api("POST", "/api/updater/apply", {}) if args.apply else _api("GET", "/api/updater/check")
    elif args.cmd == "director3d-get":
        out = _api("GET", f"/api/director3d/shots/{args.shot_id}")
    elif args.cmd == "director3d-camera":
        body = {k: v for k, v in vars(args).items() if k in ("shot_size", "yaw", "pitch", "focal", "motion_type") and v is not None}
        out = _api("POST", f"/api/director3d/shots/{args.shot_id}/adjust", body)
    elif args.cmd == "director3d-move":
        body = {k: v for k, v in vars(args).items() if k in ("character_name", "screen_position", "x", "z") and v is not None}
        out = _api("POST", f"/api/director3d/shots/{args.shot_id}/adjust", body)
    elif args.cmd == "director3d-export":
        out = _api("POST", f"/api/director3d/shots/{args.shot_id}/export", {"mode": args.mode} if args.mode else {})
    elif args.cmd == "director3d-copy":
        out = _api("POST", f"/api/director3d/shots/{args.shot_id}/copy-to/{args.target_shot_id}", {"keep_target_camera": not args.copy_camera})
    else:
        parser.print_help()
        return

    print(json.dumps(out, ensure_ascii=False, indent=2))


if __name__ == "__main__":
    main()
