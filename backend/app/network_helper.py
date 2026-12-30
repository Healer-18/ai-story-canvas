"""网络代理自动探测、大白话中文报错翻译与无密钥脱敏诊断。"""

import os
import platform
import socket
from typing import Any, Dict, List

import httpx

from .config import APP_VERSION
from .musetalk_runner import check_musetalk_status

# 仅探测常见代理端口，避免误伤 8080 等常规本机服务及纯 SOCKS 端口 1080
COMMON_PROXY_PORTS = [7890, 7897, 10809, 10808, 7891]


def _port_open(host: str, port: int, timeout: float = 0.12) -> bool:
    try:
        with socket.create_connection((host, port), timeout=timeout):
            return True
    except OSError:
        return False


def _is_http_proxy(host: str, port: int, timeout: float = 0.35) -> bool:
    """发送极轻量 HTTP 代理探测请求，避免把普通本机 Web 服务误判为代理。"""
    try:
        with socket.create_connection((host, port), timeout=timeout) as sock:
            sock.settimeout(timeout)
            sock.sendall(b"CONNECT example.com:443 HTTP/1.1\r\nHost: example.com:443\r\n\r\n")
            head = sock.recv(64)
            return head.startswith(b"HTTP/1.")
    except OSError:
        return False


def _ensure_no_proxy() -> None:
    """确保本机回环地址不走代理，避免影响本地 Ollama 与内网服务。"""
    defaults = ("127.0.0.1", "localhost", "::1")
    raw = os.environ.get("NO_PROXY") or os.environ.get("no_proxy") or ""
    items = [x.strip() for x in raw.split(",") if x.strip()]
    for host in defaults:
        if host not in items:
            items.append(host)
    merged = ",".join(items)
    os.environ["NO_PROXY"] = merged
    os.environ["no_proxy"] = merged


def detect_and_apply_proxy(force_probe: bool = False) -> Dict[str, Any]:
    """自动检测本机常用代理端口，找到后写入 HTTP_PROXY / HTTPS_PROXY 与 NO_PROXY 环境变量。"""
    existing = (
        os.environ.get("HTTPS_PROXY")
        or os.environ.get("https_proxy")
        or os.environ.get("HTTP_PROXY")
        or os.environ.get("http_proxy")
        or ""
    ).strip()
    if existing and not force_probe:
        _ensure_no_proxy()
        return {
            "detected": True,
            "proxy_url": existing,
            "source": "env",
            "message": f"正在使用已有代理：{existing}",
        }

    for port in COMMON_PROXY_PORTS:
        if _port_open("127.0.0.1", port) and _is_http_proxy("127.0.0.1", port):
            proxy_url = f"http://127.0.0.1:{port}"
            os.environ["HTTP_PROXY"] = proxy_url
            os.environ["HTTPS_PROXY"] = proxy_url
            _ensure_no_proxy()
            return {
                "detected": True,
                "proxy_url": proxy_url,
                "source": "auto_probe",
                "message": f"已自动连通本地代理：{proxy_url}",
            }

    return {
        "detected": False,
        "proxy_url": "",
        "source": "direct",
        "message": "当前为直连网络（未检测到本机代理端口）",
    }


def humanize_http_error(status_code: int, detail: str = "") -> str:
    """把 HTTP 状态码翻译成大白话原因 + 下一步怎么办。"""
    d = (detail or "").strip()[:200]
    tail = f"（原始信息：{d}）" if d else ""
    if status_code == 401:
        return f"密钥无效或已过期：请点右上角「模型」，重新核对并粘贴正确的 API Key 后再试。{tail}"
    if status_code == 402:
        return f"账户余额不足：接口平台提示欠费或额度用光，充值后再重新生成。{tail}"
    if status_code == 403:
        return f"没有权限访问这个模型：请确认你的 API Key 是否已开通该模型权限，或换一个模型重试。{tail}"
    if status_code == 404:
        return f"找不到模型或接口地址：通常是「模型名」填错/已下线，或「接口地址」少了 /v1，请到「模型」检查一下。{tail}"
    if status_code == 429:
        return f"请求太快或额度受限：稍等 10 秒再点生成，或先切到其他可用模型。{tail}"
    if status_code in (500, 502, 503, 504):
        return f"对方模型服务器临时拥堵或故障：不是你这边的问题，等半分钟重试一下通常就好了。{tail}"
    return f"接口返回异常（状态码 {status_code}）：{d or '请稍后重试或检查模型配置'}"


def humanize_exception(exc: Exception) -> str:
    """把常见网络异常翻译成通俗中文与排查建议。"""
    msg = str(exc or "").strip()
    low = msg.lower()
    if isinstance(exc, httpx.ConnectTimeout) or "connect timeout" in low:
        return "连接模型服务器超时：请检查网络或代理是否开着，点「模型 → 自动测代理」试一下。"
    if isinstance(exc, httpx.ReadTimeout) or "read timeout" in low or "timed out" in low:
        return "等待模型回复超时：这次任务比较忙或生成较慢，可以稍等一下再点重试。"
    if isinstance(exc, httpx.ProxyError) or "proxy" in low:
        return "本地代理连接失败：请确认你的代理软件正在运行，然后点「模型 → 自动测代理」重新识别。"
    if isinstance(exc, httpx.ConnectError) or "connection refused" in low or "name or service not known" in low or "getaddrinfo" in low:
        return "连不上模型服务器：可能是断网、网址填错，或需要开启代理。请先检查网络并点「自动测代理」。"
    if "ssl" in low or "certificate" in low:
        return "安全证书校验未通过：可能是杀毒软件或代理软件开启了 HTTPS 扫描，建议关闭扫描或换个代理节点重试。"
    return msg or "操作失败，请稍后重试"


def build_diagnostics(db: Any, ffmpeg_path: str = "") -> Dict[str, Any]:
    """生成不包含任何密钥与隐私的纯文本诊断报告，方便排查问题。"""
    from .db import ModelConfig

    proxy_info = detect_and_apply_proxy(force_probe=False)
    mt = check_musetalk_status()
    rows: List[Any] = db.query(ModelConfig).order_by(ModelConfig.capability.asc(), ModelConfig.id.asc()).all()
    model_summary = [
        {
            "name": m.name,
            "capability": m.capability,
            "provider_type": m.provider_type,
            "has_key": bool((m.api_key or "").strip()),
            "is_default": bool(m.is_default),
        }
        for m in rows
    ]

    lines = [
        f"星幕工坊版本：v{APP_VERSION}",
        f"系统平台：{platform.system()} {platform.release()} ({platform.machine()})",
        f"网络代理：{proxy_info['message']}",
        f"FFmpeg 状态：{'已就绪 (' + ffmpeg_path + ')' if ffmpeg_path else '未检测到'}",
        f"MuseTalk 本地口型：{'已就绪' if mt.get('ready') else '未就绪'}",
        f"已配置模型数：{len(model_summary)}",
    ]
    for m in model_summary:
        key_tag = "已填密钥" if m["has_key"] else ("无需密钥" if m["provider_type"] in ("demo", "edge_tts", "musetalk_local") else "未填密钥")
        def_tag = " [默认]" if m["is_default"] else ""
        lines.append(f"  - [{m['capability']}] {m['name']} ({m['provider_type']}, {key_tag}){def_tag}")

    return {
        "version": APP_VERSION,
        "platform": f"{platform.system()} {platform.release()}",
        "proxy": proxy_info,
        "ffmpeg_ready": bool(ffmpeg_path),
        "musetalk_ready": bool(mt.get("ready")),
        "models": model_summary,
        "text": "\n".join(lines),
    }
