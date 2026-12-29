#!/usr/bin/env python3
"""星幕工坊原生 CLI 与标准 MCP Server（JSON-RPC 2.0 over stdio）。"""
import argparse
import json
import os
import sys
from pathlib import Path
from typing import Any, Dict, List

import httpx

BASE_URL = os.getenv("XINGMU_API_URL", "http://127.0.0.1:8000").rstrip("/")


def _api(method: str, path: str, body: Any = None, timeout: float = 180.0) -> Any:
    url = f"{BASE_URL}{path}"
    with httpx.Client(timeout=timeout) as client:
        resp = client.request(method, url, json=body)
        resp.raise_for_status()
        return resp.json()


MCP_TOOLS: List[Dict[str, Any]] = [
    {
        "name": "project_list",
        "description": "列出星幕工坊本地全部短剧项目",
        "inputSchema": {"type": "object", "properties": {}},
    },
    {
        "name": "project_detail",
        "description": "读取指定项目的资产库、分镜与消息详情",
        "inputSchema": {
            "type": "object",
            "properties": {"project_id": {"type": "integer", "description": "项目 ID"}},
            "required": ["project_id"],
        },
    },
    {
        "name": "script_parse",
        "description": "按剧本或大纲一键拆解角色、场景、道具与分镜",
        "inputSchema": {
            "type": "object",
            "properties": {
                "project_id": {"type": "integer", "description": "目标项目 ID"},
                "script_text": {"type": "string", "description": "剧本文本内容"},
                "script_title": {"type": "string", "description": "剧本标题"},
            },
            "required": ["project_id", "script_text"],
        },
    },
    {
        "name": "asset_generate",
        "description": "为指定资产 ID 生成高清定妆图",
        "inputSchema": {
            "type": "object",
            "properties": {
                "asset_id": {"type": "integer"},
                "prompt_override": {"type": "string"},
            },
            "required": ["asset_id"],
        },
    },
    {
        "name": "asset_lock_views",
        "description": "为指定角色生成正/侧/背三视图锁定多角度一致性",
        "inputSchema": {
            "type": "object",
            "properties": {"asset_id": {"type": "integer"}},
            "required": ["asset_id"],
        },
    },
    {
        "name": "voice_synthesize",
        "description": "按角色音色与语速实时合成配音试听",
        "inputSchema": {
            "type": "object",
            "properties": {
                "text": {"type": "string"},
                "voice_name": {"type": "string"},
                "speed": {"type": "number"},
            },
            "required": ["text"],
        },
    },
    {
        "name": "canvas_grid_generate",
        "description": "生成四宫格或九宫格低成本多视角选镜图",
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
        "description": "生成指定分镜首帧图或动态视频",
        "inputSchema": {
            "type": "object",
            "properties": {
                "shot_id": {"type": "integer"},
                "kind": {"type": "string", "enum": ["image", "video"]},
            },
            "required": ["shot_id"],
        },
    },
    {
        "name": "export_mp4",
        "description": "合成配音、字幕并导出 MP4 成片",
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
]


def _call_mcp_tool(name: str, args: Dict[str, Any]) -> Any:
    if name == "project_list":
        return _api("GET", "/api/projects")
    if name == "project_detail":
        return _api("GET", f"/api/projects/{int(args['project_id'])}")
    if name == "script_parse":
        return _api(
            "POST",
            f"/api/projects/{int(args['project_id'])}/parse-script",
            {"script_text": args["script_text"], "script_title": args.get("script_title", "MCP 剧本")},
        )
    if name == "asset_generate":
        return _api(
            "POST",
            f"/api/assets/{int(args['asset_id'])}/generate",
            {"prompt_override": args.get("prompt_override")},
        )
    if name == "asset_lock_views":
        return _api("POST", f"/api/assets/{int(args['asset_id'])}/generate-turnaround", {})
    if name == "voice_synthesize":
        return _api(
            "POST",
            "/api/tts/preview",
            {"text": args["text"], "voice_name": args.get("voice_name", ""), "speed": float(args.get("speed", 1.0))},
        )
    if name == "canvas_grid_generate":
        return _api(
            "POST",
            f"/api/projects/{int(args['project_id'])}/canvas/grid-generate",
            {"grid_size": int(args.get("grid_size", 4)), "prompt": args.get("prompt", "电影级四宫格连续镜头")},
        )
    if name == "shot_render":
        sid = int(args["shot_id"])
        kind = args.get("kind", "image")
        ep = "generate-video" if kind == "video" else "generate-image"
        return _api("POST", f"/api/shots/{sid}/{ep}", {})
    if name == "export_mp4":
        return _api(
            "POST",
            f"/api/projects/{int(args['project_id'])}/export",
            {
                "resolution": args.get("resolution", "1080x1920"),
                "burn_subtitles": bool(args.get("burn_subtitles", True)),
            },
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
                    "serverInfo": {"name": "xingmu-studio", "version": "3.0.0"},
                }
            elif method == "tools/list":
                result = {"tools": MCP_TOOLS}
            elif method == "tools/call":
                data = _call_mcp_tool(params.get("name", ""), params.get("arguments") or {})
                result = {
                    "content": [{"type": "text", "text": json.dumps(data, ensure_ascii=False, indent=2)}],
                    "isError": False,
                }
            elif method == "ping":
                result = {}
            else:
                if mid is None:
                    continue
                sys.stdout.write(
                    json.dumps({"jsonrpc": "2.0", "id": mid, "error": {"code": -32601, "message": f"未知方法: {method}"}}, ensure_ascii=False)
                    + "\n"
                )
                sys.stdout.flush()
                continue
            if mid is not None:
                sys.stdout.write(json.dumps({"jsonrpc": "2.0", "id": mid, "result": result}, ensure_ascii=False) + "\n")
                sys.stdout.flush()
        except Exception as exc:
            if mid is not None:
                sys.stdout.write(
                    json.dumps(
                        {
                            "jsonrpc": "2.0",
                            "id": mid,
                            "result": {
                                "content": [{"type": "text", "text": f"调用失败：{exc}"}],
                                "isError": True,
                            },
                        },
                        ensure_ascii=False,
                    )
                    + "\n"
                )
                sys.stdout.flush()


def main() -> None:
    parser = argparse.ArgumentParser(prog="xingmu", description="星幕工坊命令行与 MCP 工具")
    sub = parser.add_subparsers(dest="cmd")

    sub.add_parser("health", help="检查本地服务健康状态")
    sub.add_parser("projects", help="列出全部短剧项目")

    p_parse = sub.add_parser("parse", help="导入剧本并一键拆解资产库")
    p_parse.add_argument("file", help="剧本文本文件路径")
    p_parse.add_argument("--project", type=int, default=0, help="目标项目 ID（默认首个项目）")

    p_batch = sub.add_parser("batch", help="批量生成资产/首帧/视频/配音")
    p_batch.add_argument("project_id", type=int)
    p_batch.add_argument("target", nargs="?", default="assets", choices=["assets", "shots_image", "shots_video", "shots_audio"])

    p_grid = sub.add_parser("grid", help="生成四/九宫格选镜图")
    p_grid.add_argument("project_id", type=int)
    p_grid.add_argument("size", nargs="?", type=int, default=4, choices=[4, 9])

    p_exp = sub.add_parser("export", help="一键导出 MP4 成片")
    p_exp.add_argument("project_id", type=int)

    p_upd = sub.add_parser("update", help="检查或执行纯覆盖更新")
    p_upd.add_argument("--apply", action="store_true", help="直接下载并覆盖更新")

    sub.add_parser("mcp", help="启动标准 MCP stdio 服务")

    args = parser.parse_args()
    if not args.cmd:
        parser.print_help()
        return

    if args.cmd == "mcp":
        _run_mcp_server()
        return
    if args.cmd == "health":
        print(json.dumps(_api("GET", "/api/health"), ensure_ascii=False, indent=2))
    elif args.cmd == "projects":
        print(json.dumps(_api("GET", "/api/projects"), ensure_ascii=False, indent=2))
    elif args.cmd == "parse":
        fp = Path(args.file)
        if not fp.is_file():
            sys.exit(f"找不到剧本文件：{fp}")
        pid = args.project
        if not pid:
            plist = _api("GET", "/api/projects")
            if not plist:
                sys.exit("本地尚无项目，请先在界面新建项目")
            pid = int(plist[0]["id"])
        txt = fp.read_text(encoding="utf-8", errors="ignore")
        res = _api("POST", f"/api/projects/{pid}/parse-script", {"script_text": txt, "script_title": fp.stem})
        print(f"已拆解《{fp.stem}》：资产 {len(res.get('assets', []))} 项，分镜 {len(res.get('shots', []))} 镜")
    elif args.cmd == "batch":
        res = _api("POST", f"/api/projects/{args.project_id}/batch-generate", {"target": args.target})
        print(json.dumps(res, ensure_ascii=False, indent=2))
    elif args.cmd == "grid":
        res = _api("POST", f"/api/projects/{args.project_id}/canvas/grid-generate", {"grid_size": args.size})
        print(json.dumps(res, ensure_ascii=False, indent=2))
    elif args.cmd == "export":
        res = _api("POST", f"/api/projects/{args.project_id}/export", {"resolution": "1080x1920", "burn_subtitles": True})
        print(json.dumps(res, ensure_ascii=False, indent=2))
    elif args.cmd == "update":
        if args.apply:
            print(json.dumps(_api("POST", "/api/updater/apply", {"auto_restart": True}), ensure_ascii=False, indent=2))
        else:
            print(json.dumps(_api("GET", "/api/updater/check?force=true"), ensure_ascii=False, indent=2))


if __name__ == "__main__":
    main()
