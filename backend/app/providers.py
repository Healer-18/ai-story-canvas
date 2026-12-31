import asyncio
import base64
import io
import json
import os
import re
import subprocess
import uuid
from pathlib import Path
from typing import Any, Dict, List, Optional, Tuple

import httpx
from PIL import Image, ImageDraw, ImageFont

from .config import CJK_FONT_PATH, FFMPEG_PATH, FFPROBE_PATH, STORAGE_DIR, safe_media_path
from .security import decrypt_secret

DEFAULT_STYLES = [
    {
        "name": "国产都市写实",
        "description": "真人实拍质感，贴近本土都市短剧，适合现实向反差喜剧与商战剧情",
        "prompt": "国产都市写实风格，电影级自然布光，真实皮肤纹理，浅景深，细节丰富，高清摄影质感",
        "palette": ("#1f2937", "#3b82f6", "#f3f4f6"),
    },
    {
        "name": "现实悬疑冷调风",
        "description": "冷调压抑质感，突出冲突与紧张感，画面层次克制而有张力",
        "prompt": "现实悬疑冷调电影风，低饱和青灰冷色调，高对比戏剧侧逆光，轻微胶片颗粒，紧张写实氛围",
        "palette": ("#0f172a", "#06b6d4", "#e2e8f0"),
    },
    {
        "name": "蓝橙色调影视风格",
        "description": "蓝色夜景配暖色人物光，反差强烈、情绪饱满，适合爽感反转短剧",
        "prompt": "蓝橙冷暖对比影视调色，蓝色环境光与暖橙人物轮廓光，电影镜头感，高锐度，光影立体",
        "palette": ("#0c1a2e", "#f97316", "#f8fafc"),
    },
    {
        "name": "冷色调电影风格",
        "description": "高级冷灰电影质感，统一克制，适合黑色幽默、悬疑与知识IP反转",
        "prompt": "冷色调电影画面，青蓝暗部与柔和肤色高光，宽容度高，大师级构图，质感统一",
        "palette": ("#111827", "#6366f1", "#e5e7eb"),
    },
]


def _get_font(size: int) -> ImageFont.ImageFont:
    if CJK_FONT_PATH and Path(CJK_FONT_PATH).exists():
        try:
            return ImageFont.truetype(CJK_FONT_PATH, size=size)
        except Exception:
            pass
    return ImageFont.load_default()


def _aspect_to_size(aspect_ratio: str, high_res: bool = False) -> Tuple[int, int]:
    ratio = (aspect_ratio or "9:16").strip()
    if ratio == "16:9":
        return (1280, 720) if high_res else (1024, 576)
    if ratio == "1:1":
        return (1024, 1024) if high_res else (768, 768)
    if ratio == "3:4":
        return (768, 1024) if high_res else (648, 864)
    return (720, 1280) if high_res else (576, 1024)


def _palette_for_style(style_name: str) -> Tuple[str, str, str]:
    for s in DEFAULT_STYLES:
        if s["name"] in (style_name or ""):
            return s["palette"]
    return ("#111827", "#38bdf8", "#f3f4f6")


def _wrap_text(draw: ImageDraw.ImageDraw, text: str, font: ImageFont.ImageFont, max_width: int) -> List[str]:
    lines: List[str] = []
    cur = ""
    for ch in text.replace("\r", ""):
        if ch == "\n":
            lines.append(cur)
            cur = ""
            continue
        test = cur + ch
        bbox = draw.textbbox((0, 0), test, font=font)
        if bbox[2] - bbox[0] > max_width and cur:
            lines.append(cur)
            cur = ch
        else:
            cur = test
    if cur:
        lines.append(cur)
    return lines


def render_demo_image(
    title: str,
    subtitle: str,
    badge: str,
    style_name: str,
    aspect_ratio: str,
    prompt: str = "",
) -> str:
    """演示模式下用 Pillow 生成高质感深色概念卡片图，确保画布与剪辑链路可直接运行。"""
    w, h = _aspect_to_size(aspect_ratio, high_res=True)
    bg_hex, accent_hex, text_hex = _palette_for_style(style_name)

    img = Image.new("RGB", (w, h), bg_hex)
    draw = ImageDraw.Draw(img)

    # 背景柔和渐变
    r1, g1, b1 = int(bg_hex[1:3], 16), int(bg_hex[3:5], 16), int(bg_hex[5:7], 16)
    r2, g2, b2 = int(accent_hex[1:3], 16), int(accent_hex[3:5], 16), int(accent_hex[5:7], 16)
    for y in range(h):
        t = y / max(1, h - 1)
        mix = 0.06 + 0.24 * (1 - abs(t - 0.35))
        cr = int(r1 * (1 - mix) + r2 * mix)
        cg = int(g1 * (1 - mix) + g2 * mix)
        cb = int(b1 * (1 - mix) + b2 * mix)
        draw.line([(0, y), (w, y)], fill=(cr, cg, cb))

    # 装饰圆与细网格线
    pad = int(w * 0.07)
    draw.rounded_rectangle(
        [pad, pad, w - pad, h - pad],
        radius=28,
        outline=(255, 255, 255),
        width=2,
    )
    cx, cy = w // 2, int(h * 0.38)
    rad = int(min(w, h) * 0.16)
    draw.ellipse([cx - rad, cy - rad, cx + rad, cy + rad], fill=(r2, g2, b2), outline=(255, 255, 255), width=3)

    # 首字大图标
    f_big = _get_font(int(rad * 0.9))
    glyph = (title or "资")[0]
    gb = draw.textbbox((0, 0), glyph, font=f_big)
    draw.text((cx - (gb[2] - gb[0]) / 2, cy - (gb[3] - gb[1]) / 2 - 8), glyph, fill=text_hex, font=f_big)

    # 角标
    f_badge = _get_font(max(20, int(w * 0.032)))
    badge_text = f"演示 · {badge}" if badge and "演示" not in badge else (badge or "演示模式 · 非真实生成")
    bb = draw.textbbox((0, 0), badge_text, font=f_badge)
    bw = bb[2] - bb[0] + 32
    bh = bb[3] - bb[1] + 18
    draw.rounded_rectangle([pad + 26, pad + 26, pad + 26 + bw, pad + 26 + bh], radius=10, fill=(r2, g2, b2))
    draw.text((pad + 42, pad + 33), badge_text, fill="#ffffff", font=f_badge)

    # 右上角画风与比例
    f_meta = _get_font(max(18, int(w * 0.026)))
    meta_text = f"{style_name or '默认画风'} · {aspect_ratio}"
    mb = draw.textbbox((0, 0), meta_text, font=f_meta)
    draw.text((w - pad - 28 - (mb[2] - mb[0]), pad + 36), meta_text, fill="#d1d5db", font=f_meta)

    # 主标题
    f_title = _get_font(max(34, int(w * 0.064)))
    title_lines = _wrap_text(draw, title, f_title, w - pad * 2 - 56)[:2]
    ty = int(h * 0.60)
    for line in title_lines:
        lb = draw.textbbox((0, 0), line, font=f_title)
        draw.text((cx - (lb[2] - lb[0]) / 2, ty), line, fill="#ffffff", font=f_title)
        ty += lb[3] - lb[1] + 16

    # 副标题 / 台词
    f_sub = _get_font(max(22, int(w * 0.034)))
    sub_text = (subtitle or prompt or "").strip()
    if len(sub_text) > 72:
        sub_text = sub_text[:70] + "..."
    sub_lines = _wrap_text(draw, sub_text, f_sub, w - pad * 2 - 64)[:4]
    sy = ty + 18
    for line in sub_lines:
        sb = draw.textbbox((0, 0), line, font=f_sub)
        draw.text((cx - (sb[2] - sb[0]) / 2, sy), line, fill="#e5e7eb", font=f_sub)
        sy += sb[3] - sb[1] + 10

    # 底部提示
    f_foot = _get_font(max(16, int(w * 0.022)))
    foot = "星幕工坊 · 演示渲染图（配置生图模型后将自动出真实画面）"
    fb = draw.textbbox((0, 0), foot, font=f_foot)
    draw.text((cx - (fb[2] - fb[0]) / 2, h - pad - 48), foot, fill="#9ca3af", font=f_foot)

    filename = f"img_{uuid.uuid4().hex[:12]}.png"
    out_path = STORAGE_DIR / "images" / filename
    img.save(out_path, format="PNG")
    return f"/media/images/{filename}"


def render_demo_grid_image(
    title: str,
    prompt: str,
    style_name: str,
    aspect_ratio: str,
    grid_size: int = 4,
) -> str:
    """演示模式下生成 2x2（四宫格）或 3x3（九宫格）分镜推演图，供用户点击裁切选镜。"""
    cols = 3 if grid_size == 9 else 2
    cell_w, cell_h = (480, 640) if aspect_ratio == "9:16" else (640, 360) if aspect_ratio == "16:9" else (512, 512)
    w, h = cell_w * cols, cell_h * cols
    bg_hex, accent_hex, _ = _palette_for_style(style_name)
    img = Image.new("RGB", (w, h), bg_hex)
    draw = ImageDraw.Draw(img)

    beats_4 = ["远景建立", "中景冲突", "近景情绪特写", "3秒后反转推进"]
    beats_9 = [
        "全景环境", "人物入画", "中景对话",
        "过肩反打", "表情特写", "道具聚焦",
        "节奏急切", "3秒后动作", "悬念定格",
    ]
    beats = beats_9 if cols == 3 else beats_4
    r1, g1, b1 = int(bg_hex[1:3], 16), int(bg_hex[3:5], 16), int(bg_hex[5:7], 16)
    r2, g2, b2 = int(accent_hex[1:3], 16), int(accent_hex[3:5], 16), int(accent_hex[5:7], 16)

    f_num = _get_font(max(22, int(cell_w * 0.065)))
    f_beat = _get_font(max(20, int(cell_w * 0.052)))
    f_txt = _get_font(max(16, int(cell_w * 0.036)))

    for idx in range(cols * cols):
        cx, cy = idx % cols, idx // cols
        x0, y0 = cx * cell_w, cy * cell_h
        x1, y1 = x0 + cell_w, y0 + cell_h
        mix = 0.14 + (idx % 4) * 0.08
        fill_c = (
            int(r1 * (1 - mix) + r2 * mix),
            int(g1 * (1 - mix) + g2 * mix),
            int(b1 * (1 - mix) + b2 * mix),
        )
        draw.rectangle([x0 + 4, y0 + 4, x1 - 4, y1 - 4], fill=fill_c, outline=(255, 255, 255), width=2)
        draw.rounded_rectangle([x0 + 18, y0 + 18, x0 + 96, y0 + 58], radius=10, fill=(r2, g2, b2))
        draw.text((x0 + 34, y0 + 24), f"#{idx + 1}", fill="#ffffff", font=f_num)
        draw.text((x0 + 24, y0 + int(cell_h * 0.42)), beats[idx], fill="#ffffff", font=f_beat)
        snippet = (prompt or title or "分镜推演画面").strip()[:28]
        for li, line in enumerate(_wrap_text(draw, snippet, f_txt, cell_w - 48)[:2]):
            draw.text((x0 + 24, y0 + int(cell_h * 0.56) + li * 28), line, fill="#e5e7eb", font=f_txt)

    filename = f"grid_{uuid.uuid4().hex[:12]}.png"
    out_path = STORAGE_DIR / "images" / filename
    img.save(out_path, format="PNG")
    return f"/media/images/{filename}"


def split_grid_cell_image(image_rel_url: str, grid_size: int = 4, cell_index: int = 0) -> str:
    """用 Pillow 无损裁切四宫格/九宫格中的指定分镜格，并平滑放大保存为独立高清首帧图。"""
    src = safe_media_path(image_rel_url)
    if not src.exists():
        raise FileNotFoundError("找不到宫格原图文件")
    cols = 3 if grid_size == 9 else 2
    idx = max(0, min(cols * cols - 1, int(cell_index)))
    cx, cy = idx % cols, idx // cols

    with Image.open(src) as im:
        im = im.convert("RGB")
        w, h = im.size
        cw, ch = w / cols, h / cols
        # 略微内缩 1.5% 避开宫格分隔白线/黑线
        mx, my = cw * 0.015, ch * 0.015
        box = (
            int(round(cx * cw + mx)),
            int(round(cy * ch + my)),
            int(round((cx + 1) * cw - mx)),
            int(round((cy + 1) * ch - my)),
        )
        cropped = im.crop(box)
        if cropped.width < 720 and cropped.height < 720:
            scale = 960 / max(cropped.width, cropped.height)
            cropped = cropped.resize(
                (int(cropped.width * scale), int(cropped.height * scale)),
                Image.Resampling.LANCZOS,
            )
        filename = f"crop_{uuid.uuid4().hex[:12]}.png"
        out_path = STORAGE_DIR / "images" / filename
        cropped.save(out_path, format="PNG")
    return f"/media/images/{filename}"


def get_media_duration(file_path: Path) -> float:
    try:
        res = subprocess.run(
            [
                FFPROBE_PATH,
                "-v",
                "error",
                "-show_entries",
                "format=duration",
                "-of",
                "default=noprint_wrappers=1:nokey=1",
                str(file_path),
            ],
            capture_output=True,
            text=True, encoding="utf-8", errors="replace",
            timeout=15,
        )
        if res.returncode == 0 and res.stdout.strip():
            return max(0.5, float(res.stdout.strip()))
    except Exception:
        pass
    return 0.0


def render_demo_video_from_image(
    image_rel_url: str,
    duration_sec: float,
    aspect_ratio: str,
) -> str:
    """用 FFmpeg 把分镜静态图转为带缓慢推进动态效果的 MP4 视频片段。"""
    src = safe_media_path(image_rel_url)
    if not src.exists():
        raise FileNotFoundError(f"找不到分镜图片文件：{src.name}")

    w, h = _aspect_to_size(aspect_ratio, high_res=True)
    dur = max(1.5, min(20.0, float(duration_sec or 4.0)))
    frames = int(dur * 25)
    filename = f"vid_{uuid.uuid4().hex[:12]}.mp4"
    out_path = STORAGE_DIR / "videos" / filename

    vf = (
        f"scale={w * 2}:{h * 2}:force_original_aspect_ratio=increase,"
        f"crop={w * 2}:{h * 2},"
        f"zoompan=z='min(zoom+0.0008,1.12)':x='iw/2-(iw/zoom/2)':y='ih/2-(ih/zoom/2)':"
        f"d={frames}:s={w}x{h}:fps=25,format=yuv420p"
    )
    cmd = [
        FFMPEG_PATH,
        "-y",
        "-loop",
        "1",
        "-i",
        str(src),
        "-vf",
        vf,
        "-t",
        f"{dur:.2f}",
        "-c:v",
        "libx264",
        "-preset",
        "veryfast",
        "-crf",
        "23",
        "-movflags",
        "+faststart",
        str(out_path),
    ]
    proc = subprocess.run(cmd, capture_output=True, text=True, encoding="utf-8", errors="replace", timeout=90)
    if proc.returncode != 0:
        raise RuntimeError(f"FFmpeg 生成演示视频失败：{proc.stderr[-500:]}")
    return f"/media/videos/{filename}"


def _generate_silent_audio(duration_sec: float = 3.0) -> Tuple[str, float]:
    dur = max(1.0, float(duration_sec or 3.0))
    filename = f"aud_{uuid.uuid4().hex[:12]}.mp3"
    out_path = STORAGE_DIR / "audio" / filename
    cmd = [
        FFMPEG_PATH,
        "-y",
        "-f",
        "lavfi",
        "-i",
        "anullsrc=r=24000:cl=mono",
        "-t",
        f"{dur:.2f}",
        "-q:a",
        "9",
        str(out_path),
    ]
    proc = subprocess.run(cmd, capture_output=True, text=True, encoding="utf-8", errors="replace", timeout=30)
    if proc.returncode != 0:
        raise RuntimeError(f"生成占位音轨失败：{proc.stderr[-300:]}")
    return f"/media/audio/{filename}", dur


def _extract_json_block(text: str) -> Dict[str, Any]:
    raw = (text or "").strip()
    m = re.search(r"```(?:json)?\s*(\{.*?\})\s*```", raw, re.S)
    if m:
        raw = m.group(1)
    else:
        start = raw.find("{")
        end = raw.rfind("}")
        if start != -1 and end > start:
            raw = raw[start : end + 1]
    return json.loads(raw)


def smart_demo_parse_script(script_text: str, script_title: str = "提词器大字稿") -> Dict[str, Any]:
    """无需 API Key 也能真实解析提词器文案，自动拆出角色、场景、道具、分镜与画风建议。"""
    text = (script_text or "").strip()
    if not text:
        text = "【场景：夜色办公室】\n旁白：你以为发跨境货只需要订舱？其实真正决定利润的是最后一公里。\n货代：老板，这批货查验了，清关单据差一份。\n老板：别慌，立刻把箱单和授权书补齐！"

    # 识别对话角色（行首 "角色名：..." 或 "角色名:..."）
    role_counts: Dict[str, int] = {}
    scene_set: List[str] = []
    prop_keywords = [
        "手机", "合同", "发票", "箱单", "集装箱", "卡车", "货轮", "电脑", "笔记本",
        "提单", "印章", "文件", "钥匙", "行李箱", "钱包", "现金", "绳子", "胶带",
        "椅子", "桌子", "咖啡", "杯子", "麦克风", "镜头", "灯光", "包裹", "快递盒",
        "护照", "机票", "报纸", "档案袋", "耳机", "手表", "名片", "看板", "白板",
    ]
    ignore_roles = {"场景", "地点", "时间", "画面", "旁白", "画外音", "字幕", "注", "标题", "备注", "镜头"}

    for line in text.splitlines():
        s = line.strip()
        if not s:
            continue
        # 【场景：xxx】 或 [场景: xxx]
        for sm in re.findall(r"[【\[]\s*(?:场景|地点|环境)[：:]\s*([^】\]]+)[】\]]", s):
            sc = sm.strip()
            if sc and sc not in scene_set:
                scene_set.append(sc)
        # 角色：台词
        rm = re.match(r"^([\u4e00-\u9fa5A-Za-z0-9]{1,8})[：:]\s*(.+)$", s)
        if rm:
            rname = rm.group(1).strip()
            if rname not in ignore_roles:
                role_counts[rname] = role_counts.get(rname, 0) + 1

    # 如果没检测到冒号对话，用常见人物称呼兜底
    if not role_counts:
        for kw in ["主角", "老板", "主播", "货代", "绑匪", "网红", "专家", "经理", "客户", "员工", "医生", "老师"]:
            if kw in text:
                role_counts[kw] = text.count(kw)
    if not role_counts:
        role_counts = {"主讲人": 2, "对话角色": 1}

    sorted_roles = sorted(role_counts.items(), key=lambda x: x[1], reverse=True)[:6]
    characters = []
    for idx, (rname, cnt) in enumerate(sorted_roles):
        is_lead = idx == 0
        variants = ["默认常服造型", "情绪冲突特写造型"] if is_lead else ["默认造型"]
        characters.append(
            {
                "name": rname,
                "badge": f"主角·共{len(variants)}个形象" if is_lead else f"共{len(variants)}个形象",
                "description": f"从提词器文案中自动识别的角色，共出现约 {cnt} 次。",
                "prompt": f"人物角色定妆照，{rname}，清晰面部特征，五官立体，半身正面与自然表情，背景干净便于分镜复用",
                "variants": variants,
            }
        )

    if not scene_set:
        scene_keywords = [
            ("办公室", "现代都市办公室"),
            ("仓库", "跨境物流仓库"),
            ("码头", "夜晚集装箱码头"),
            ("关押", "密闭旧工业关押室"),
            ("地下室", "昏暗压抑地下室"),
            ("会议室", "商务玻璃会议室"),
            ("直播间", "补光灯直播间"),
            ("街头", "霓虹城市街头"),
            ("咖啡", "街角咖啡馆"),
            ("工厂", "现代化制造车间"),
            ("机场", "国际机场货运区"),
        ]
        for kw, full_name in scene_keywords:
            if kw in text and full_name not in scene_set:
                scene_set.append(full_name)
    if not scene_set:
        scene_set = ["主叙事核心场景"]

    scenes = [
        {
            "name": sc,
            "badge": "共1个形象",
            "description": "从提词器文案提取的核心场景空间，建议保持光线和陈设一致。",
            "prompt": f"影视级空镜场景概念图，{sc}，无人物，构图层次清晰，真实环境细节与氛围光",
            "variants": ["主视角"],
        }
        for sc in scene_set[:5]
    ]

    found_props = [p for p in prop_keywords if p in text]
    if not found_props:
        found_props = ["核心文件/单据", "智能手机", "关键道具箱"]
    props = [
        {
            "name": p,
            "badge": "共1个形象",
            "description": f"脚本提及的关键道具：{p}，用于强化镜头细节。",
            "prompt": f"高清静物道具特写，{p}，质感真实，光影锐利，深色干净背景",
            "variants": ["标准外观"],
        }
        for p in found_props[:6]
    ]

    # 按段落或句子拆分为分镜
    raw_lines = [ln.strip() for ln in re.split(r"[\n。！？!?]+", text) if len(ln.strip()) >= 4]
    raw_lines = [ln for ln in raw_lines if not re.match(r"^[【\[]\s*场景", ln)]
    if not raw_lines:
        raw_lines = [text[:60]]

    shot_types = ["远景建立", "中景对话", "近景特写", "过肩反打", "特写强调"]
    motions = ["缓慢推近", "轻微横移", "固定机位", "拉远揭示", "手持微晃"]
    shots = []
    for i, line in enumerate(raw_lines[:12]):
        clean_dialogue = re.sub(r"^[\u4e00-\u9fa5A-Za-z0-9]{1,8}[：:]\s*", "", line).strip()
        ref_chars = [c["name"] for c in characters if c["name"] in line]
        if not ref_chars:
            ref_chars = [characters[0]["name"]]
        ref_scene = scenes[0]["name"]
        ref_props = [p["name"] for p in props if p["name"] in line][:2]
        dur = max(2.5, min(7.0, round(len(clean_dialogue) / 4.2, 1)))
        shots.append(
            {
                "title": f"分镜 {i + 1:02d}",
                "shot_type": shot_types[i % len(shot_types)],
                "duration_sec": dur,
                "dialogue": clean_dialogue,
                "visual_prompt": f"{shot_types[i % len(shot_types)]}，在{ref_scene}中，{'、'.join(ref_chars)}，表现：{clean_dialogue}，电影感布光与清晰构图",
                "camera_motion": motions[i % len(motions)],
                "character_names": ref_chars,
                "scene_name": ref_scene,
                "prop_names": ref_props,
            }
        )

    return {
        "summary": f"已完成《{script_title}》智能拆解（演示引擎）：识别出 {len(characters)} 个角色、{len(scenes)} 个场景、{len(props)} 个道具和 {len(shots)} 个分镜镜头。请先确认下方画风与比例，再批量生成资产。",
        "style_options": DEFAULT_STYLES,
        "characters": characters,
        "scenes": scenes,
        "props": props,
        "shots": shots,
    }


def _normalize_base_url(base_url: str) -> str:
    url = (base_url or "").strip().rstrip("/")
    if not url:
        return ""
    return url


def _is_unified_gateway(base_url: str) -> bool:
    """识别采用统一 /v1/tasks/{task_id} 异步任务协议的聚合中转站。"""
    return "token6688.com" in (base_url or "").lower()


def _gateway_v1(base_url: str) -> str:
    u = _normalize_base_url(base_url)
    for suffix in ("/chat/completions", "/images/generations", "/videos/generations"):
        if u.endswith(suffix):
            u = u[: -len(suffix)]
    return u if u.endswith("/v1") else f"{u}/v1"


def _is_demo(cfg: Any) -> bool:
    """只有明确选了演示模型才出占位结果；真实模型配置不全时直接报错。"""
    if not cfg or cfg.provider_type == "demo":
        return True
    if cfg.provider_type == "musetalk_local":
        raise RuntimeError("MuseTalk 只用于对口型，请点「对口型」按钮，或换一个视频模型")
    if not cfg.base_url:
        raise RuntimeError(f"模型「{cfg.name}」还没填接口地址，请到「模型配置」补全")
    return False


async def parse_script_with_model(
    script_text: str,
    script_title: str,
    model_cfg: Optional[Any],
) -> Dict[str, Any]:
    if _is_demo(model_cfg):
        return smart_demo_parse_script(script_text, script_title)

    base_url = _gateway_v1(model_cfg.base_url) if _is_unified_gateway(model_cfg.base_url) else _normalize_base_url(model_cfg.base_url)
    endpoint = base_url if base_url.endswith("/chat/completions") else f"{base_url}/chat/completions"

    system_prompt = (
        "你是专业的AI短剧与分镜资产总监。请将用户上传的提词器文案/剧本拆解为严格的 JSON 对象，"
        "不要输出任何多余解释或 Markdown。JSON 字段必须包含：\n"
        "- summary: 简短中文总结\n"
        "- style_options: 4个推荐画风数组，每项包含 name, description, prompt\n"
        "- characters: 角色数组，每项包含 name, badge(如'主角·共2个形象'), description, prompt, variants(数组)\n"
        "- scenes: 场景数组，每项包含 name, badge, description, prompt, variants\n"
        "- props: 道具数组，每项包含 name, badge, description, prompt, variants\n"
        "- shots: 分镜数组，每项包含 title, shot_type, duration_sec(数字), dialogue, visual_prompt, "
        "camera_motion, character_names(数组), scene_name(字符串), prop_names(数组)\n"
        "所有内容使用简体中文，prompt 要具体、适合 AI 绘图与生视频。"
    )

    payload = {
        "model": model_cfg.model_name or "gpt-4o-mini",
        "messages": [
            {"role": "system", "content": system_prompt},
            {"role": "user", "content": f"标题：{script_title}\n\n文案内容：\n{script_text}"},
        ],
        "temperature": 0.4,
    }
    headers = {
        "Authorization": f"Bearer {decrypt_secret(model_cfg.api_key) or 'none'}",
        "Content-Type": "application/json",
    }

    async with httpx.AsyncClient(timeout=120.0) as client:
        resp = _check(await client.post(endpoint, json=payload, headers=headers))
        data = resp.json()
        content = data["choices"][0]["message"]["content"]
        parsed = _extract_json_block(content)
        if not parsed.get("style_options"):
            parsed["style_options"] = DEFAULT_STYLES
        return parsed


async def generate_chat_reply(
    user_message: str,
    context_summary: str,
    model_cfg: Optional[Any],
) -> str:
    if _is_demo(model_cfg):
        return (
            f"已收到你的指令：「{user_message}」。\n"
            f"当前项目概览：{context_summary}\n"
            "提示：当前处于内置演示模式。你可以点击顶部「模型配置」填入任意兼容接口（如 DeepSeek、Gemini、中转站），"
            "或直接粘贴提词器长文案让我自动重新拆解资产。"
        )

    base_url = _gateway_v1(model_cfg.base_url) if _is_unified_gateway(model_cfg.base_url) else _normalize_base_url(model_cfg.base_url)
    endpoint = base_url if base_url.endswith("/chat/completions") else f"{base_url}/chat/completions"
    headers = {
        "Authorization": f"Bearer {decrypt_secret(model_cfg.api_key) or 'none'}",
        "Content-Type": "application/json",
    }
    payload = {
        "model": model_cfg.model_name or "gpt-4o-mini",
        "messages": [
            {
                "role": "system",
                "content": f"你是星幕工坊 AI 导演助手，用简洁中文回答用户并协助优化剧本、提示词与分镜。当前项目状态：{context_summary}",
            },
            {"role": "user", "content": user_message},
        ],
        "temperature": 0.6,
    }
    async with httpx.AsyncClient(timeout=90.0) as client:
        resp = _check(await client.post(endpoint, json=payload, headers=headers))
        data = resp.json()
        return data["choices"][0]["message"]["content"]


def _is_meta(base_url: str) -> bool:
    return "api.meta.ai" in base_url


def _save_png(raw: bytes, out_path: Path) -> None:
    """接口可能返回 webp/jpg，统一转成真正的 PNG，避免 FFmpeg 读不了。"""
    Image.open(io.BytesIO(raw)).save(out_path, "PNG")


def _check(resp: httpx.Response) -> httpx.Response:
    if resp.status_code >= 400:
        detail = ""
        try:
            body = resp.json()
            if isinstance(body, dict):
                err = body.get("error")
                if isinstance(err, dict):
                    detail = str(err.get("message") or err.get("status") or "")
                elif isinstance(err, str):
                    detail = err
                elif body.get("message"):
                    detail = str(body.get("message"))
            elif isinstance(body, list) and body and isinstance(body[0], dict):
                err = body[0].get("error")
                if isinstance(err, dict):
                    detail = str(err.get("message") or "")
        except Exception:
            pass
        detail = (detail or resp.text or "").strip()[:260]
        from .network_helper import humanize_http_error

        raise RuntimeError(humanize_http_error(resp.status_code, detail))
    return resp


async def _meta_video(base_url: str, headers: Dict[str, str], body: Dict[str, Any]) -> bytes:
    """Meta Muse Video：提交任务 → 轮询 → 下载。"""
    async with httpx.AsyncClient(timeout=120.0) as client:
        job = _check(await client.post(f"{base_url}/videos", json=body, headers=headers)).json()
        url = f"{base_url}/videos/{job['id']}"
        for _ in range(60):
            if job.get("status") not in ("queued", "in_progress"):
                break
            await asyncio.sleep(10)
            job = _check(await client.get(url, headers=headers)).json()
        if job.get("status") != "completed":
            reason = (job.get("error") or {}).get("message") or f"状态 {job.get('status')}（超时请稍后重试）"
            raise RuntimeError(f"Muse 视频生成失败：{reason}")
        return _check(await client.get(f"{url}/content", headers=headers)).content


def _is_ark(base_url: str) -> bool:
    return "volces.com" in base_url


ARK_IMAGE_SIZES = {"9:16": "1600x2848", "16:9": "2848x1600", "1:1": "2048x2048", "3:4": "1728x2304", "4:3": "2304x1728"}


async def _ark_video(base_url: str, headers: Dict[str, str], model: str, prompt: str,
                     duration: float, ratio: str, ref: Optional[str]) -> bytes:
    """豆包 Seedance：提交任务 → 轮询 → 下载。"""
    content: list = [{"type": "text", "text": prompt}]
    if ref:
        content.append({"type": "image_url", "image_url": {"url": ref}, "role": "first_frame"})
    body = {"model": model, "content": content, "resolution": "720p",
            "ratio": "adaptive" if ref else ratio,
            "duration": max(4, min(15, int(round(duration or 5))))}
    async with httpx.AsyncClient(timeout=120.0) as client:
        tasks = f"{base_url}/contents/generations/tasks"
        job = _check(await client.post(tasks, json=body, headers=headers)).json()
        url = f"{tasks}/{job['id']}"
        for _ in range(90):
            await asyncio.sleep(10)
            job = _check(await client.get(url, headers=headers)).json()
            if job.get("status") not in ("queued", "running"):
                break
        if job.get("status") != "succeeded":
            reason = (job.get("error") or {}).get("message") or f"状态 {job.get('status')}"
            raise RuntimeError(f"豆包视频生成失败：{reason}")
        return _check(await client.get(job["content"]["video_url"])).content


async def _happywan_video(base_url: str, headers: Dict[str, str], model: str, prompt: str,
                          duration: float, ratio: str, ref: Optional[str]) -> bytes:
    """阿里云百炼 HappyWan：提交任务 → 轮询 → 下载。"""
    if "你的" in base_url:
        raise RuntimeError("请把接口地址里的「你的业务空间ID」换成百炼控制台里的真实 ID")
    inp: Dict[str, Any] = {"prompt": prompt}
    if ref:
        inp["media"] = [{"type": "first_frame", "url": ref}]
    body: Dict[str, Any] = {"model": model, "input": inp, "parameters": {
        "resolution": "720P", "ratio": "adaptive" if ref else ratio,
        "duration": max(2, min(45, int(round(duration or 5))))}}
    async with httpx.AsyncClient(timeout=120.0) as client:
        if model.lower().startswith("happywan"):
            body["parameters"]["audio"] = True
        submit = f"{base_url}/services/aigc/video-generation/video-synthesis"
        job = _check(await client.post(submit, json=body,
                     headers={**headers, "X-DashScope-Async": "enable"})).json()["output"]
        url = f"{base_url}/tasks/{job['task_id']}"
        for _ in range(90):
            await asyncio.sleep(15)
            job = _check(await client.get(url, headers=headers)).json()["output"]
            if job.get("task_status") not in ("PENDING", "RUNNING"):
                break
        if job.get("task_status") != "SUCCEEDED":
            raise RuntimeError(f"HappyWan 生成失败：{job.get('message') or job.get('task_status')}")
        return _check(await client.get(job["video_url"])).content


async def _kling_video(base_url: str, headers: Dict[str, str], model: str, prompt: str,
                       duration: float, ratio: str, ref: Optional[str]) -> bytes:
    """可灵官方接口：提交任务 → 轮询 → 下载。"""
    settings: Dict[str, Any] = {"resolution": "720p", "duration": max(3, min(15, int(round(duration or 5))))}
    if ref:
        path = f"image-to-video/{model}"
        body = {"contents": [{"type": "prompt", "text": prompt},
                             {"type": "first_frame", "url": ref.split(",", 1)[-1]}], "settings": settings}
    else:
        path = f"text-to-video/{model}"
        settings["aspect_ratio"] = ratio if ratio in ("16:9", "9:16", "1:1") else "9:16"
        body = {"prompt": prompt, "settings": settings}
    async with httpx.AsyncClient(timeout=120.0) as client:
        res = _check(await client.post(f"{base_url}/{path}", json=body, headers=headers)).json()
        if res.get("code") != 0:
            raise RuntimeError(f"可灵接口报错：{res.get('message')}")
        url = f"{base_url}/tasks?task_ids={res['data']['id']}"
        for _ in range(90):
            await asyncio.sleep(10)
            job = _check(await client.get(url, headers=headers)).json()["data"][0]
            if job.get("status") not in ("submitted", "processing"):
                break
        if job.get("status") != "succeeded":
            raise RuntimeError(f"可灵生成失败：{job.get('message') or job.get('status')}")
        return _check(await client.get(job["outputs"][0]["url"])).content


async def _gateway_poll_task(client: httpx.AsyncClient, v1_base: str, headers: Dict[str, str], task_id: str,
                             max_wait_sec: int = 2700) -> Dict[str, Any]:
    """统一异步任务轮询：GET /v1/tasks/{task_id}，支持逐步退避。"""
    status_url = f"{v1_base}/tasks/{task_id}"
    elapsed = 0.0
    interval = 5.0
    while elapsed < max_wait_sec:
        await asyncio.sleep(interval)
        elapsed += interval
        interval = min(20.0, interval * 1.35)
        resp = await client.get(status_url, headers=headers)
        if resp.status_code >= 500:
            continue
        job = _check(resp).json()
        status = str(job.get("status") or job.get("state") or "").lower()
        is_final = bool(job.get("is_final"))
        if is_final or status in ("completed", "succeeded", "done", "failed", "error", "cancelled"):
            if status in ("failed", "error", "cancelled"):
                err = job.get("error")
                msg = err.get("message") if isinstance(err, dict) else (err or status)
                raise RuntimeError(f"异步生成任务失败：{msg}")
            return job
    raise RuntimeError(f"任务等待超时（任务号：{task_id}），请稍后到接口平台控制台查看")


async def _gateway_video(base_url: str, headers: Dict[str, str], model: str, prompt: str,
                         duration: float, ratio: str, ref: Optional[str], extra: Dict[str, Any]) -> bytes:
    """统一异步视频接口：POST /v1/videos/generations → 轮询 GET /v1/tasks/{task_id} → 下载成品。"""
    v1 = _gateway_v1(base_url)
    body: Dict[str, Any] = {
        "model": model or "seedance-2-0-manju-special",
        "prompt": prompt,
        "mode": "image-to-video" if ref else "text-to-video",
        "duration": max(2, min(15, int(round(duration or 5)))),
        "resolution": "720p",
        "aspect_ratio": ratio if ratio in ("16:9", "9:16", "1:1", "4:3", "3:4") else "9:16",
        "client_request_id": f"canvas-{uuid.uuid4().hex[:16]}",
    }
    if ref:
        body["images"] = [ref]
    for k, v in (extra or {}).items():
        if k not in ("image_field", "ref_image_field"):
            body[k] = v

    async with httpx.AsyncClient(timeout=180.0) as client:
        res = _check(await client.post(f"{v1}/videos/generations", json=body, headers=headers)).json()
        if res.get("error"):
            err = res["error"]
            msg = err.get("message") if isinstance(err, dict) else str(err)
            raise RuntimeError(f"提交视频任务失败：{msg}")
        task_id = res.get("task_id") or res.get("id") or (res.get("data") or {}).get("task_id")
        if not task_id:
            raise RuntimeError(f"视频接口未返回任务编号（task_id）：{str(res)[:240]}")

        job = await _gateway_poll_task(client, v1, headers, str(task_id))
        video_url = job.get("output_url") or job.get("result_url") or job.get("url")
        if not video_url and isinstance(job.get("data"), list) and job["data"]:
            video_url = job["data"][0].get("url")
        if not video_url and isinstance(job.get("result"), dict):
            vids = job["result"].get("videos")
            if isinstance(vids, list) and vids:
                video_url = vids[0].get("url")
        if not video_url:
            raise RuntimeError(f"任务已完成但未返回视频地址：{str(job)[:240]}")
        return _check(await client.get(video_url)).content


async def _minimax_video(base_url: str, headers: Dict[str, str], model: str, prompt: str,
                         duration: float, ratio: str, ref: Optional[str]) -> bytes:
    """海螺（MiniMax H3）官方接口：提交任务 → 轮询 → 下载。"""
    base = base_url[:-3] if base_url.endswith("/v1") else base_url
    content: list = [{"type": "text", "text": prompt}]
    if ref:
        content.append({"type": "image_url", "image_url": {"url": ref}, "role": "first_frame"})
    body = {"model": model, "content": content, "resolution": "768P",
            "ratio": "adaptive" if ref else ratio,
            "duration": max(4, min(15, int(round(duration or 5))))}
    async with httpx.AsyncClient(timeout=120.0) as client:
        res = _check(await client.post(f"{base}/v2/video_generation", json=body, headers=headers)).json()
        if not res.get("task_id"):
            raise RuntimeError(f"海螺接口报错：{str(res)[:300]}")
        url = f"{base}/v2/query/video_generation/{res['task_id']}"
        for _ in range(90):
            await asyncio.sleep(10)
            job = _check(await client.get(url, headers=headers)).json()["task"]
            if job.get("status") not in ("queued", "running"):
                break
        if job.get("status") != "succeeded":
            raise RuntimeError(f"海螺生成失败：{job.get('error') or job.get('status')}")
        return _check(await client.get(job["content"]["url"])).content


async def generate_image_with_model(
    prompt: str,
    title: str,
    subtitle: str,
    badge: str,
    style_name: str,
    style_prompt: str,
    aspect_ratio: str,
    model_cfg: Optional[Any],
    ref_image_rel_url: str = "",
    ref_image_rel_urls: Optional[List[str]] = None,
) -> str:
    ref_urls: List[str] = []
    for u in ([ref_image_rel_url] if ref_image_rel_url else []) + list(ref_image_rel_urls or []):
        if u and u not in ref_urls:
            ref_urls.append(u)

    full_prompt = f"{prompt}。{style_prompt}" if style_prompt else prompt
    mode_label = "图生图" if ref_urls else "文生图"

    if _is_demo(model_cfg):
        return render_demo_image(
            title=title,
            subtitle=subtitle or prompt,
            badge=f"{badge} · {mode_label}" if badge else mode_label,
            style_name=style_name,
            aspect_ratio=aspect_ratio,
            prompt=full_prompt,
        )

    base_url = _gateway_v1(model_cfg.base_url) if _is_unified_gateway(model_cfg.base_url) else _normalize_base_url(model_cfg.base_url)
    w, h = _aspect_to_size(aspect_ratio, high_res=True)
    extra = json.loads(model_cfg.extra_json or "{}")
    if not isinstance(extra, dict):
        extra = {}

    ref_data_uris: List[str] = []
    for ru in ref_urls[:4]:
        ref_path = safe_media_path(ru)
        if ref_path.exists():
            mime = "image/jpeg" if ref_path.suffix.lower() in (".jpg", ".jpeg") else "image/png"
            b64 = base64.b64encode(ref_path.read_bytes()).decode("ascii")
            ref_data_uris.append(f"data:{mime};base64,{b64}")

    endpoint = base_url if base_url.endswith("/images/generations") else f"{base_url}/images/generations"
    headers = {
        "Authorization": f"Bearer {decrypt_secret(model_cfg.api_key) or 'none'}",
        "Content-Type": "application/json",
    }
    payload: Dict[str, Any] = {
        "model": model_cfg.model_name or "dall-e-3",
        "prompt": full_prompt,
        "n": 1,
        "size": f"{w}x{h}",
    }
    if ref_data_uris:
        if _is_unified_gateway(base_url) and "ref_image_field" not in extra:
            payload["reference_images"] = ref_data_uris
        else:
            ref_field = str(extra.pop("ref_image_field", "image"))
            payload[ref_field] = ref_data_uris[0]
    if _is_unified_gateway(base_url):
        payload["aspect_ratio"] = aspect_ratio if aspect_ratio in ("16:9", "9:16", "1:1", "4:3", "3:4") else "9:16"
    payload.update(extra)
    if _is_ark(base_url):
        payload["size"] = ARK_IMAGE_SIZES.get(aspect_ratio, "2K")
        payload.pop("n", None)
    if _is_meta(base_url) and ref_data_uris:
        meta_root = base_url[:-len("/images/generations")] if base_url.endswith("/images/generations") else base_url
        endpoint = f"{meta_root}/images/edits"
        payload.pop("image", None)
        payload["images"] = [{"image_url": u} for u in ref_data_uris]

    async with httpx.AsyncClient(timeout=300.0) as client:
        resp = _check(await client.post(endpoint, json=payload, headers=headers))
        data = resp.json()
        # 兼容保活返回 HTTP 200 但在 JSON 内返回 error 的聚合平台
        if isinstance(data, dict) and data.get("error"):
            err = data["error"]
            err_code = err.get("code") if isinstance(err, dict) else ""
            bg_task_id = data.get("task_id") or (err.get("task_id") if isinstance(err, dict) else None)
            if _is_unified_gateway(base_url) and err_code == "generation_continues_in_background" and bg_task_id:
                job = await _gateway_poll_task(client, _gateway_v1(base_url), headers, str(bg_task_id), max_wait_sec=900)
                img_url = job.get("output_url") or job.get("result_url") or job.get("url")
                if not img_url and isinstance(job.get("data"), list) and job["data"]:
                    img_url = job["data"][0].get("url")
                if not img_url:
                    raise RuntimeError("后台生图已完成但未返回图片地址")
                filename = f"img_{uuid.uuid4().hex[:12]}.png"
                out_path = STORAGE_DIR / "images" / filename
                _save_png(_check(await client.get(img_url)).content, out_path)
                return f"/media/images/{filename}"
            msg = err.get("message") if isinstance(err, dict) else str(err)
            raise RuntimeError(f"生图失败：{msg}")

        items = data.get("data") if isinstance(data, dict) else None
        if not items:
            raise RuntimeError(f"生图接口未返回图片数据：{str(data)[:220]}")
        item = items[0]
        filename = f"img_{uuid.uuid4().hex[:12]}.png"
        out_path = STORAGE_DIR / "images" / filename
        if item.get("b64_json"):
            _save_png(base64.b64decode(item["b64_json"]), out_path)
            return f"/media/images/{filename}"
        if item.get("url"):
            img_resp = await client.get(item["url"])
            img_resp.raise_for_status()
            _save_png(img_resp.content, out_path)
            return f"/media/images/{filename}"
        raise RuntimeError("生图接口未返回 url 或 b64_json 字段")


async def generate_video_with_model(
    prompt: str,
    image_rel_url: str,
    duration_sec: float,
    style_prompt: str,
    aspect_ratio: str,
    model_cfg: Optional[Any],
    mode: str = "auto",  # auto | text_to_video | image_to_video
    title: str = "视频画面",
) -> str:
    use_i2v = mode == "image_to_video" or (mode == "auto" and bool(image_rel_url))

    if _is_demo(model_cfg):
        src_img = image_rel_url
        if not src_img or not use_i2v:
            src_img = render_demo_image(
                title=title or "文生视频",
                subtitle=prompt,
                badge="图生视频" if use_i2v else "文生视频",
                style_name="冷色调电影风格",
                aspect_ratio=aspect_ratio,
                prompt=prompt,
            )
        return await asyncio.to_thread(
            render_demo_video_from_image,
            src_img,
            duration_sec,
            aspect_ratio,
        )

    base_url = _normalize_base_url(model_cfg.base_url)
    endpoint = base_url if "/video" in base_url else f"{base_url}/videos/generations"
    headers = {
        "Authorization": f"Bearer {decrypt_secret(model_cfg.api_key) or 'none'}",
        "Content-Type": "application/json",
    }
    full_prompt = f"{prompt}。{style_prompt}" if style_prompt else prompt
    payload: Dict[str, Any] = {
        "model": model_cfg.model_name or "sora-2",
        "prompt": full_prompt,
        "duration": int(round(duration_sec or 4)),
        "aspect_ratio": aspect_ratio or "9:16",
    }
    extra = json.loads(model_cfg.extra_json or "{}")
    if not isinstance(extra, dict):
        extra = {}

    ref_data_uri: Optional[str] = None
    if use_i2v and image_rel_url:
        img_path = safe_media_path(image_rel_url)
        if img_path.exists():
            mime = "image/jpeg" if img_path.suffix.lower() in (".jpg", ".jpeg") else "image/png"
            b64 = base64.b64encode(img_path.read_bytes()).decode("ascii")
            ref_data_uri = f"data:{mime};base64,{b64}"
            img_field = str(extra.pop("image_field", "image"))
            payload[img_field] = ref_data_uri

    payload.update(extra)

    # 优先匹配统一 /v1/tasks/{task_id} 协议的聚合中转站，避免托管的同名模型被误判为单一官方端点
    if _is_unified_gateway(base_url):
        data = await _gateway_video(base_url, headers, model_cfg.model_name, full_prompt,
                                    duration_sec, aspect_ratio, ref_data_uri, extra)
        filename = f"vid_{uuid.uuid4().hex[:12]}.mp4"
        (STORAGE_DIR / "videos" / filename).write_bytes(data)
        return f"/media/videos/{filename}"

    if (model_cfg.model_name or "").lower().startswith(("happywan", "wan3")):
        data = await _happywan_video(base_url, headers, model_cfg.model_name, full_prompt,
                                     duration_sec, aspect_ratio, ref_data_uri)
        filename = f"vid_{uuid.uuid4().hex[:12]}.mp4"
        (STORAGE_DIR / "videos" / filename).write_bytes(data)
        return f"/media/videos/{filename}"

    other = _kling_video if "klingai.com" in base_url else _minimax_video if "minimax" in base_url else None
    if other:
        data = await other(base_url, headers, model_cfg.model_name, full_prompt,
                           duration_sec, aspect_ratio, ref_data_uri)
        filename = f"vid_{uuid.uuid4().hex[:12]}.mp4"
        (STORAGE_DIR / "videos" / filename).write_bytes(data)
        return f"/media/videos/{filename}"

    if _is_ark(base_url):
        data = await _ark_video(base_url, headers, model_cfg.model_name, full_prompt,
                                duration_sec, aspect_ratio, ref_data_uri)
        filename = f"vid_{uuid.uuid4().hex[:12]}.mp4"
        (STORAGE_DIR / "videos" / filename).write_bytes(data)
        return f"/media/videos/{filename}"

    if _is_meta(base_url):
        body: Dict[str, Any] = {
            "model": model_cfg.model_name or "muse-video-2.0",
            "prompt": full_prompt,
            "duration": max(4, min(30, int(round(duration_sec or 4)))),
            "ratio": aspect_ratio if aspect_ratio in ("16:9", "9:16", "4:3", "3:4", "1:1", "21:9") else "9:16",
        }
        if ref_data_uri:
            body["reference_images"] = [{"image_url": ref_data_uri}]
            body["prompt"] = f"Use @Image1 as the first frame. {full_prompt}"
        filename = f"vid_{uuid.uuid4().hex[:12]}.mp4"
        (STORAGE_DIR / "videos" / filename).write_bytes(await _meta_video(base_url, headers, body))
        return f"/media/videos/{filename}"

    async with httpx.AsyncClient(timeout=240.0) as client:
        resp = await client.post(endpoint, json=payload, headers=headers)
        resp.raise_for_status()
        data = resp.json()

        # 兼容直接返回 video_url / data[0].url
        video_url = data.get("video_url") or data.get("url")
        if not video_url and isinstance(data.get("data"), list) and data["data"]:
            video_url = data["data"][0].get("url")

        # 兼容异步任务轮询
        task_id = data.get("task_id") or data.get("id")
        if not video_url and task_id:
            status_url = f"{endpoint.rstrip('/')}/{task_id}"
            for _ in range(60):
                await asyncio.sleep(3)
                pr = await client.get(status_url, headers=headers)
                if pr.status_code != 200:
                    continue
                pd = pr.json()
                status = str(pd.get("status", "")).lower()
                if status in ("succeeded", "completed", "done", "success"):
                    video_url = (
                        pd.get("video_url")
                        or pd.get("url")
                        or (pd.get("output", {}) or {}).get("video_url")
                    )
                    break
                if status in ("failed", "error"):
                    raise RuntimeError(f"视频生成任务失败：{pd}")

        if not video_url:
            raise RuntimeError("视频接口未返回可用视频地址（请检查接口路径与参数）")

        filename = f"vid_{uuid.uuid4().hex[:12]}.mp4"
        out_path = STORAGE_DIR / "videos" / filename
        vr = await client.get(video_url)
        vr.raise_for_status()
        out_path.write_bytes(vr.content)
        return f"/media/videos/{filename}"


# 内置精选中文拟真免费配音音色库（微软 Edge 神经网络语音，支持角色独立绑定）
EDGE_TTS_VOICES = [
    {"id": "zh-CN-YunxiNeural", "name": "云希（青年男声）", "desc": "自然流畅，适合男主/旁白"},
    {"id": "zh-CN-YunjianNeural", "name": "云健（沉稳硬汉）", "desc": "低沉有力，适合反派/大佬/解说"},
    {"id": "zh-CN-YunyangNeural", "name": "云扬（专业播音）", "desc": "大气清晰，适合旁白/新闻/专家"},
    {"id": "zh-CN-YunxiaNeural", "name": "云夏（少年清朗）", "desc": "年轻有活力，适合青年配角"},
    {"id": "zh-CN-XiaoxiaoNeural", "name": "晓晓（温暖女声）", "desc": "自然细腻，适合女主/情感独白"},
    {"id": "zh-CN-XiaoyiNeural", "name": "晓伊（活泼灵动）", "desc": "俏皮明快，适合网红/年轻女生"},
    {"id": "zh-CN-XiaohanNeural", "name": "晓涵（知性温柔）", "desc": "大方沉静，适合职场女性/顾问"},
    {"id": "zh-CN-XiaomengNeural", "name": "晓梦（甜美女声）", "desc": "温柔甜美，适合轻快剧情女角"},
]


async def generate_tts_with_model(
    text: str,
    model_cfg: Optional[Any],
    fallback_duration: float = 3.5,
    voice_override: str = "",
    speed: float = 1.0,
) -> Tuple[str, float]:
    content = (text or "").strip()
    if not content:
        return await asyncio.to_thread(_generate_silent_audio, fallback_duration)

    override = (voice_override or "").strip()
    safe_speed = max(0.7, min(1.4, float(speed or 1.0)))

    # 1. OpenAI 兼容语音接口
    if model_cfg and model_cfg.provider_type == "openai_compatible" and model_cfg.base_url:
        base_url = _normalize_base_url(model_cfg.base_url)
        endpoint = base_url if base_url.endswith("/audio/speech") else f"{base_url}/audio/speech"
        extra = json.loads(model_cfg.extra_json or "{}")
        voice = override or (extra.get("voice", "alloy") if isinstance(extra, dict) else "alloy")
        headers = {
            "Authorization": f"Bearer {decrypt_secret(model_cfg.api_key) or 'none'}",
            "Content-Type": "application/json",
        }
        payload = {
            "model": model_cfg.model_name or "tts-1",
            "input": content,
            "voice": voice,
            "speed": safe_speed,
        }
        async with httpx.AsyncClient(timeout=90.0) as client:
            resp = await client.post(endpoint, json=payload, headers=headers)
            resp.raise_for_status()
            filename = f"aud_{uuid.uuid4().hex[:12]}.mp3"
            out_path = STORAGE_DIR / "audio" / filename
            out_path.write_bytes(resp.content)
            dur = get_media_duration(out_path) or fallback_duration
            return f"/media/audio/{filename}", dur

    # 1.5 本地 TTS 配音接口位（离线可用，兼容 {text, voice, speed} JSON -> 音频流）
    if model_cfg and model_cfg.provider_type == "local_tts":
        endpoint = (model_cfg.base_url or "").strip().rstrip("/")
        if not endpoint.startswith("http"):
            raise RuntimeError("本地 TTS 接口地址未配置，请到右上角「模型」填写如 http://127.0.0.1:9880")
        if not endpoint.endswith(("/tts", "/audio/speech", "/synthesize")):
            endpoint = f"{endpoint}/tts"
        try:
            async with httpx.AsyncClient(timeout=90.0, trust_env=False) as client:
                resp = await client.post(
                    endpoint,
                    json={"text": content, "voice": override or model_cfg.model_name or "default", "speed": safe_speed},
                )
                resp.raise_for_status()
                filename = f"aud_{uuid.uuid4().hex[:12]}.wav"
                out_path = STORAGE_DIR / "audio" / filename
                out_path.write_bytes(resp.content)
                dur = get_media_duration(out_path) or fallback_duration
                return f"/media/audio/{filename}", dur
        except Exception as exc:
            raise RuntimeError(f"本地 TTS 服务连接失败（{endpoint}）：{exc}。请确认本地配音服务已启动，或切换回 Edge 配音。")

    # 2. 演示模式直接返回静音占位音轨
    if model_cfg and model_cfg.provider_type == "demo":
        return await asyncio.to_thread(_generate_silent_audio, fallback_duration)

    # 3. 免费 Edge TTS 中文拟真配音（断网或失败时明确报错，绝不返回静音片冒充成片）
    try:
        import edge_tts

        voice_name = "zh-CN-YunxiNeural"
        if override and (override.startswith("zh-") or "Neural" in override):
            voice_name = override
        elif model_cfg and model_cfg.model_name and (model_cfg.model_name.startswith("zh-") or "Neural" in model_cfg.model_name):
            voice_name = model_cfg.model_name
        pct = int(round((safe_speed - 1.0) * 100))
        rate_str = f"{pct:+d}%"
        filename = f"aud_{uuid.uuid4().hex[:12]}.mp3"
        out_path = STORAGE_DIR / "audio" / filename
        communicate = edge_tts.Communicate(content, voice=voice_name, rate=rate_str)
        await communicate.save(str(out_path))
        dur = get_media_duration(out_path) or fallback_duration
        return f"/media/audio/{filename}", dur
    except Exception as exc:
        raise RuntimeError(
            f"Edge 免费中文配音失败（可能是断网或网络波动）：{exc}。未生成静音片冒充成片，请在「模型」中切换本地 TTS 接口或检查网络后重试。"
        )


def _comfyui_vram_advice(vram_gb: float) -> Dict[str, Any]:
    if vram_gb < 8:
        return {"tier": "<8GB", "can_run": ["SD1.5 / 轻量化 512px 生图"], "cannot_run": ["Flux 高清生图", "Wan/视频生成"]}
    if vram_gb < 12:
        return {"tier": "8-12GB", "can_run": ["SDXL 1024px 生图", "轻量化 Flux Q4"], "cannot_run": ["720P 以上长视频生成"]}
    if vram_gb < 24:
        return {"tier": "12-24GB", "can_run": ["Flux 满血/FP8 生图", "480P 图生视频"], "cannot_run": ["1080P 长时长视频"]}
    return {"tier": "24GB+", "can_run": ["Flux 高清生图", "720P 图生视频", "多角色 LoRA"], "cannot_run": []}


def preflight_check_model(model_cfg: Any, task_mode: str = "text_to_image") -> Dict[str, Any]:
    """生成前能力预检：提前拦截不支持的任务类型或缺失的密钥/地址。"""
    if not model_cfg:
        return {"ok": False, "reason": "未找到可用模型，请先在右上角「模型」中添加配置"}
    ptype = (model_cfg.provider_type or "openai_compatible").lower()
    cap = (model_cfg.capability or "").lower()
    mode = (task_mode or "").lower()

    if ptype == "demo":
        return {"ok": True, "is_demo": True, "message": "演示模式就绪（将生成明确标注的演示占位产物）"}
    if ptype == "musetalk_local" and mode not in ("lipsync", "musetalk"):
        return {"ok": False, "reason": "MuseTalk 本地模型仅支持对口型任务，不能用于普通文生图或文生视频"}
    if mode in ("image_to_video", "text_to_video") and cap != "video":
        return {"ok": False, "reason": f"所选模型「{model_cfg.name}」是 {cap} 类型，不支持视频生成，请切换到视频模型"}
    if mode in ("text_to_image", "image_to_image") and cap != "image":
        return {"ok": False, "reason": f"所选模型「{model_cfg.name}」是 {cap} 类型，不支持生图，请切换到生图模型"}
    if ptype in ("openai_compatible", "comfyui_local", "local_tts") and not (model_cfg.base_url or "").strip():
        return {"ok": False, "reason": f"模型「{model_cfg.name}」缺少接口地址（Base URL）"}
    if ptype == "openai_compatible" and not decrypt_secret(model_cfg.api_key):
        if "127.0.0.1" not in (model_cfg.base_url or "") and "localhost" not in (model_cfg.base_url or ""):
            return {"ok": False, "reason": f"模型「{model_cfg.name}」缺少 API 密钥，请先在「模型」中填写密钥"}
    return {"ok": True, "is_demo": False, "message": f"预检通过：{model_cfg.name}"}


async def test_model_connection(model_cfg: Any) -> Dict[str, Any]:
    if model_cfg.provider_type == "demo":
        return {"ok": True, "message": "内置演示引擎就绪，无需密钥即可运行（产物标注演示）"}
    if model_cfg.provider_type == "musetalk_local":
        from .musetalk_runner import check_musetalk_status

        st = check_musetalk_status(model_cfg.base_url or "")
        return {"ok": bool(st["ready"]), "message": str(st["message"])}
    if model_cfg.provider_type == "comfyui_local":
        base = (model_cfg.base_url or "http://127.0.0.1:8188").strip().rstrip("/")
        try:
            async with httpx.AsyncClient(timeout=8.0, trust_env=False) as client:
                resp = await client.get(f"{base}/system_stats")
                resp.raise_for_status()
                stats = resp.json()
            devs = stats.get("devices") or []
            vram_gb = round(float((devs[0].get("vram_total") or 0) / (1024 ** 3)), 1) if devs else 0.0
            advice = _comfyui_vram_advice(vram_gb)
            return {
                "ok": True,
                "vram_gb": vram_gb,
                "advice": advice,
                "message": f"ComfyUI 已连通（显存 {vram_gb}GB · {advice['tier']}）。可跑：{'/'.join(advice['can_run'])}"
                + (f"；不建议：{'/'.join(advice['cannot_run'])}" if advice["cannot_run"] else ""),
            }
        except Exception as exc:
            return {"ok": False, "message": f"未连上本地 ComfyUI（{base}）：{exc}。请先启动 ComfyUI（默认端口 8188），再重试（未进行真机显卡联调时可先用演示模式）。"}
    if model_cfg.provider_type == "local_tts":
        base = (model_cfg.base_url or "").strip().rstrip("/")
        if not base:
            return {"ok": False, "message": "请先填写本地 TTS 服务地址（如 http://127.0.0.1:9880）"}
        try:
            async with httpx.AsyncClient(timeout=6.0, trust_env=False) as client:
                r = await client.get(base)
            return {"ok": r.status_code < 500, "message": f"本地 TTS 端口可连通（HTTP {r.status_code}）"}
        except Exception as exc:
            return {"ok": False, "message": f"未连上本地 TTS（{base}）：{exc}。确认服务已启动后再试。"}
    if model_cfg.provider_type == "edge_tts":
        try:
            import edge_tts  # noqa: F401
            return {"ok": True, "message": "Edge 免费中文配音插件已就绪（需联网使用；断网可切本地 TTS）"}
        except Exception as exc:
            return {"ok": False, "message": f"未安装 edge-tts：{exc}"}

    if not model_cfg.base_url:
        return {"ok": False, "message": "请先填写接口地址（Base URL）"}

    base_url = _gateway_v1(model_cfg.base_url) if _is_unified_gateway(model_cfg.base_url) else _normalize_base_url(model_cfg.base_url)
    models_url = f"{base_url}/models"
    headers = {"Authorization": f"Bearer {decrypt_secret(model_cfg.api_key) or 'none'}"}
    try:
        async with httpx.AsyncClient(timeout=20.0) as client:
            resp = await client.get(models_url, headers=headers)
            if resp.status_code == 200:
                return {"ok": True, "message": "连接成功（HTTP 200），接口可正常通信"}
            from .network_helper import humanize_http_error

            if resp.status_code == 404:
                return {"ok": False, "message": "该平台未提供测试列表接口，直接试生成一次就知道能不能用"}
            return {"ok": False, "message": humanize_http_error(resp.status_code, resp.text[:160])}
    except Exception as exc:
        from .network_helper import humanize_exception

        return {"ok": False, "message": humanize_exception(exc)}
