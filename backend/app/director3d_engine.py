"""星幕工坊 3D 导演台核心引擎：场景模板、相机数学、结构化提示词与后端同源构图参考图渲染。"""

from copy import deepcopy
from datetime import datetime, timezone
import io
import math
from typing import Any, Dict, List, Optional, Tuple

from PIL import Image, ImageDraw, ImageFont

# 5 档标准景别预设（与前端 3D 导演台完全同源）
SHOT_SIZE_PRESETS: Dict[str, Dict[str, float]] = {
    "远景": {"dist": 9.6, "focal": 24.0, "pitch": 12.0, "target_y": 1.05},
    "全景": {"dist": 6.4, "focal": 35.0, "pitch": 8.0, "target_y": 0.98},
    "中景": {"dist": 3.8, "focal": 50.0, "pitch": 6.0, "target_y": 1.24},
    "近景": {"dist": 2.35, "focal": 68.0, "pitch": 4.0, "target_y": 1.46},
    "特写": {"dist": 1.48, "focal": 85.0, "pitch": 2.0, "target_y": 1.60},
}

MOTION_TYPES = ("静止", "推", "拉", "摇", "移", "跟", "环绕")

ACTOR_COLORS = ("#38bdf8", "#f59e0b", "#34d399", "#f472b6", "#a78bfa", "#fb7185")

# 4 套内置场景模板（室内、街道、舞台、产品台）
BUILTIN_SCENE_TEMPLATES: List[Dict[str, Any]] = [
    {
        "id": "indoor",
        "name": "室内片场",
        "category": "室内",
        "description": "房间后墙、窗光位、长桌与双人对话站位，适合室内剧情与办公室/审讯/家居戏。",
        "camera": {"shot_size": "中景", "yaw": 16.0, "pitch": 8.0, "dist": 4.6, "focal": 50.0, "target_x": 0.0, "target_y": 1.18, "target_z": 0.0},
        "elements": [
            {"id": "char-1", "kind": "character", "name": "主角 A", "asset_id": 0, "color": "#38bdf8", "x": -0.75, "y": 0.0, "z": 0.15, "yaw": 24.0, "scale": 1.0, "shape": "mannequin"},
            {"id": "char-2", "kind": "character", "name": "角色 B", "asset_id": 0, "color": "#f59e0b", "x": 0.85, "y": 0.0, "z": -0.25, "yaw": -28.0, "scale": 1.0, "shape": "mannequin"},
            {"id": "prop-table", "kind": "prop", "name": "长桌", "asset_id": 0, "color": "#94a3b8", "x": 0.05, "y": 0.0, "z": 0.85, "yaw": 0.0, "scale": 1.0, "shape": "table"},
            {"id": "scene-wall", "kind": "scenery", "name": "室内后墙", "asset_id": 0, "color": "#475569", "x": 0.0, "y": 0.0, "z": -2.8, "yaw": 0.0, "scale": 1.2, "shape": "wall"},
            {"id": "prop-lamp", "kind": "prop", "name": "落地窗灯", "asset_id": 0, "color": "#fde68a", "x": -2.2, "y": 0.0, "z": -1.4, "yaw": 35.0, "scale": 1.0, "shape": "lamp"},
        ],
    },
    {
        "id": "street",
        "name": "都市街道",
        "category": "街道",
        "description": "街角立面、路灯与停靠车辆，适合雨夜悬疑、追逐对峙与街景偶遇戏。",
        "camera": {"shot_size": "全景", "yaw": -18.0, "pitch": 7.0, "dist": 6.4, "focal": 35.0, "target_x": 0.0, "target_y": 1.05, "target_z": 0.0},
        "elements": [
            {"id": "char-1", "kind": "character", "name": "主角 A", "asset_id": 0, "color": "#38bdf8", "x": -0.55, "y": 0.0, "z": 0.4, "yaw": 12.0, "scale": 1.0, "shape": "mannequin"},
            {"id": "char-2", "kind": "character", "name": "对手 B", "asset_id": 0, "color": "#f59e0b", "x": 1.1, "y": 0.0, "z": -0.95, "yaw": -160.0, "scale": 1.0, "shape": "mannequin"},
            {"id": "prop-lamp", "kind": "prop", "name": "街角路灯", "asset_id": 0, "color": "#fde047", "x": -2.1, "y": 0.0, "z": -0.5, "yaw": 0.0, "scale": 1.35, "shape": "lamp"},
            {"id": "prop-car", "kind": "prop", "name": "街边车辆", "asset_id": 0, "color": "#64748b", "x": 2.35, "y": 0.0, "z": -1.8, "yaw": -15.0, "scale": 1.1, "shape": "car"},
            {"id": "scene-wall", "kind": "scenery", "name": "霓虹楼立面", "asset_id": 0, "color": "#334155", "x": -3.1, "y": 0.0, "z": -2.6, "yaw": 22.0, "scale": 1.3, "shape": "pillar"},
        ],
    },
    {
        "id": "stage",
        "name": "演播舞台",
        "category": "舞台",
        "description": "主讲台、双侧立柱与聚光灯位，适合演讲口播、发布会、脱口秀与演出镜头。",
        "camera": {"shot_size": "中景", "yaw": 0.0, "pitch": 4.0, "dist": 4.2, "focal": 50.0, "target_x": 0.0, "target_y": 1.25, "target_z": 0.0},
        "elements": [
            {"id": "char-1", "kind": "character", "name": "主讲人", "asset_id": 0, "color": "#38bdf8", "x": 0.0, "y": 0.0, "z": 0.0, "yaw": 0.0, "scale": 1.0, "shape": "mannequin"},
            {"id": "scene-podium", "kind": "scenery", "name": "舞台地台", "asset_id": 0, "color": "#6366f1", "x": 0.0, "y": 0.0, "z": 0.0, "yaw": 0.0, "scale": 1.4, "shape": "podium"},
            {"id": "scene-p1", "kind": "scenery", "name": "左光柱", "asset_id": 0, "color": "#475569", "x": -2.4, "y": 0.0, "z": -1.8, "yaw": 0.0, "scale": 1.2, "shape": "pillar"},
            {"id": "scene-p2", "kind": "scenery", "name": "右光柱", "asset_id": 0, "color": "#475569", "x": 2.4, "y": 0.0, "z": -1.8, "yaw": 0.0, "scale": 1.2, "shape": "pillar"},
            {"id": "prop-lamp", "kind": "prop", "name": "顶光架", "asset_id": 0, "color": "#fcd34d", "x": 0.0, "y": 0.0, "z": -2.5, "yaw": 0.0, "scale": 1.2, "shape": "wall"},
        ],
    },
    {
        "id": "product",
        "name": "产品展示台",
        "category": "产品台",
        "description": "居中产品展台与两侧补光反光板，适合电商好物特写、开箱与商业广告镜头。",
        "camera": {"shot_size": "近景", "yaw": 22.0, "pitch": 14.0, "dist": 2.6, "focal": 65.0, "target_x": 0.0, "target_y": 0.85, "target_z": 0.0},
        "elements": [
            {"id": "prop-main", "kind": "prop", "name": "主展示产品", "asset_id": 0, "color": "#38bdf8", "x": 0.0, "y": 0.0, "z": 0.0, "yaw": 15.0, "scale": 1.0, "shape": "product"},
            {"id": "scene-podium", "kind": "scenery", "name": "展示底座", "asset_id": 0, "color": "#94a3b8", "x": 0.0, "y": 0.0, "z": 0.0, "yaw": 0.0, "scale": 0.9, "shape": "podium"},
            {"id": "prop-light-l", "kind": "prop", "name": "左柔光板", "asset_id": 0, "color": "#fef08a", "x": -1.65, "y": 0.0, "z": 0.35, "yaw": 55.0, "scale": 0.85, "shape": "lamp"},
            {"id": "prop-light-r", "kind": "prop", "name": "右轮廓灯", "asset_id": 0, "color": "#bae6fd", "x": 1.65, "y": 0.0, "z": -0.55, "yaw": -45.0, "scale": 0.85, "shape": "lamp"},
        ],
    },
]


def _clamp(v: float, lo: float, hi: float) -> float:
    return max(lo, min(hi, float(v)))


def get_builtin_template(template_id: str) -> Dict[str, Any]:
    for tpl in BUILTIN_SCENE_TEMPLATES:
        if tpl["id"] == template_id:
            return deepcopy(tpl)
    return deepcopy(BUILTIN_SCENE_TEMPLATES[0])


def default_scene_state(
    aspect_ratio: str = "9:16",
    template_id: str = "indoor",
    characters: Optional[List[Dict[str, Any]]] = None,
) -> Dict[str, Any]:
    tpl = get_builtin_template(template_id)
    ratio = "16:9" if str(aspect_ratio).strip() == "16:9" else "9:16"
    cam = deepcopy(tpl["camera"])
    elements = deepcopy(tpl["elements"])

    # 自动把项目资产库里的角色绑定到模板人物占位体
    if characters:
        char_els = [el for el in elements if el.get("kind") == "character"]
        for idx, ch in enumerate(characters[:4]):
            cname = str(ch.get("name") or f"角色 {idx + 1}")
            cid = int(ch.get("id") or 0)
            if idx < len(char_els):
                char_els[idx]["name"] = cname
                char_els[idx]["asset_id"] = cid
            else:
                elements.append(
                    {
                        "id": f"char-{idx + 1}",
                        "kind": "character",
                        "name": cname,
                        "asset_id": cid,
                        "color": ACTOR_COLORS[idx % len(ACTOR_COLORS)],
                        "x": round((idx - 1.5) * 0.95, 2),
                        "y": 0.0,
                        "z": round(-0.4 * (idx % 2), 2),
                        "yaw": 0.0,
                        "scale": 1.0,
                        "shape": "mannequin",
                    }
                )

    end_cam = deepcopy(cam)
    end_cam["dist"] = round(max(1.4, cam["dist"] - 1.1), 2)
    return {
        "version": 2,
        "template": tpl["id"],
        "aspect_ratio": ratio,
        "elements": elements,
        "camera": cam,
        "motion_track": {
            "enabled": False,
            "motion_type": "推",
            "start_camera": deepcopy(cam),
            "end_camera": end_cam,
        },
        "export_mode": "both",
        "composition_prompt": "",
        "motion_prompt": "",
        "updated_at": datetime.now(timezone.utc).isoformat(),
    }


def _normalize_camera(raw: Any, fallback: Dict[str, Any]) -> Dict[str, Any]:
    src = raw if isinstance(raw, dict) else {}
    shot_size = str(src.get("shot_size") or fallback.get("shot_size") or "中景")
    if shot_size not in SHOT_SIZE_PRESETS:
        shot_size = "中景"
    return {
        "shot_size": shot_size,
        "yaw": round(_clamp(src.get("yaw", fallback.get("yaw", 16.0)), -180.0, 180.0), 2),
        "pitch": round(_clamp(src.get("pitch", fallback.get("pitch", 8.0)), -45.0, 65.0), 2),
        "dist": round(_clamp(src.get("dist", fallback.get("dist", 4.5)), 1.0, 18.0), 2),
        "focal": round(_clamp(src.get("focal", fallback.get("focal", 50.0)), 16.0, 135.0), 1),
        "target_x": round(_clamp(src.get("target_x", fallback.get("target_x", 0.0)), -8.0, 8.0), 2),
        "target_y": round(_clamp(src.get("target_y", fallback.get("target_y", 1.2)), 0.1, 4.0), 2),
        "target_z": round(_clamp(src.get("target_z", fallback.get("target_z", 0.0)), -8.0, 8.0), 2),
    }


def normalize_scene_state(raw: Any, aspect_ratio: str = "9:16") -> Dict[str, Any]:
    base = default_scene_state(aspect_ratio=aspect_ratio)
    if not isinstance(raw, dict) or not raw:
        return base

    ratio = "16:9" if str(raw.get("aspect_ratio") or aspect_ratio).strip() == "16:9" else "9:16"
    elements_out: List[Dict[str, Any]] = []
    raw_els = raw.get("elements")
    if isinstance(raw_els, list):
        for idx, item in enumerate(raw_els[:24]):
            if not isinstance(item, dict):
                continue
            kind = str(item.get("kind") or "prop")
            if kind not in ("character", "prop", "scenery"):
                kind = "prop"
            shape = str(item.get("shape") or ("mannequin" if kind == "character" else "box"))
            elements_out.append(
                {
                    "id": str(item.get("id") or f"el-{idx + 1}"),
                    "kind": kind,
                    "name": str(item.get("name") or f"元素 {idx + 1}")[:40],
                    "asset_id": int(item.get("asset_id") or 0),
                    "color": str(item.get("color") or ACTOR_COLORS[idx % len(ACTOR_COLORS)]),
                    "x": round(_clamp(item.get("x", 0.0), -6.0, 6.0), 2),
                    "y": round(_clamp(item.get("y", 0.0), 0.0, 3.0), 2),
                    "z": round(_clamp(item.get("z", 0.0), -6.0, 6.0), 2),
                    "yaw": round(_clamp(item.get("yaw", 0.0), -180.0, 180.0), 1),
                    "scale": round(_clamp(item.get("scale", 1.0), 0.35, 2.5), 2),
                    "shape": shape,
                }
            )
    else:
        elements_out = base["elements"]

    cam = _normalize_camera(raw.get("camera"), base["camera"])
    mt_raw = raw.get("motion_track") if isinstance(raw.get("motion_track"), dict) else {}
    mtype = str(mt_raw.get("motion_type") or "推")
    if mtype not in MOTION_TYPES:
        mtype = "推"
    start_cam = _normalize_camera(mt_raw.get("start_camera"), cam)
    end_fallback = deepcopy(cam)
    end_fallback["dist"] = round(max(1.2, cam["dist"] - 1.0), 2)
    end_cam = _normalize_camera(mt_raw.get("end_camera"), end_fallback)

    export_mode = str(raw.get("export_mode") or "both")
    if export_mode not in ("both", "prompt_only", "ref_only"):
        export_mode = "both"

    return {
        "version": 2,
        "template": str(raw.get("template") or base["template"]),
        "aspect_ratio": ratio,
        "elements": elements_out,
        "camera": cam,
        "motion_track": {
            "enabled": bool(mt_raw.get("enabled", False)),
            "motion_type": mtype,
            "start_camera": start_cam,
            "end_camera": end_cam,
        },
        "export_mode": export_mode,
        "composition_prompt": str(raw.get("composition_prompt") or ""),
        "motion_prompt": str(raw.get("motion_prompt") or ""),
        "updated_at": datetime.now(timezone.utc).isoformat(),
    }


def _camera_basis(cam: Dict[str, Any]) -> Tuple[Tuple[float, float, float], Tuple[float, float, float], Tuple[float, float, float], Tuple[float, float, float]]:
    yaw_rad = math.radians(float(cam.get("yaw", 0.0)))
    pitch_rad = math.radians(float(cam.get("pitch", 8.0)))
    dist = float(cam.get("dist", 4.5))
    tx = float(cam.get("target_x", 0.0))
    ty = float(cam.get("target_y", 1.2))
    tz = float(cam.get("target_z", 0.0))

    cam_x = tx + dist * math.cos(pitch_rad) * math.sin(yaw_rad)
    cam_y = max(0.2, ty + dist * math.sin(pitch_rad))
    cam_z = tz + dist * math.cos(pitch_rad) * math.cos(yaw_rad)

    fx, fy, fz = tx - cam_x, ty - cam_y, tz - cam_z
    flen = math.sqrt(fx * fx + fy * fy + fz * fz) or 1.0
    fwd = (fx / flen, fy / flen, fz / flen)

    # right = normalize(cross(fwd, up0))
    rx, ry, rz = -fwd[2], 0.0, fwd[0]
    rlen = math.sqrt(rx * rx + ry * ry + rz * rz)
    if rlen < 1e-6:
        right = (1.0, 0.0, 0.0)
    else:
        right = (rx / rlen, ry / rlen, rz / rlen)

    # up = cross(right, fwd)
    up = (
        right[1] * fwd[2] - right[2] * fwd[1],
        right[2] * fwd[0] - right[0] * fwd[2],
        right[0] * fwd[1] - right[1] * fwd[0],
    )
    return (cam_x, cam_y, cam_z), right, up, fwd


def project_point(
    pt: Tuple[float, float, float],
    cam: Dict[str, Any],
    width: int,
    height: int,
) -> Optional[Tuple[float, float, float]]:
    cam_pos, right, up, fwd = _camera_basis(cam)
    dx = pt[0] - cam_pos[0]
    dy = pt[1] - cam_pos[1]
    dz = pt[2] - cam_pos[2]
    cx = dx * right[0] + dy * right[1] + dz * right[2]
    cy = dx * up[0] + dy * up[1] + dz * up[2]
    cz = dx * fwd[0] + dy * fwd[1] + dz * fwd[2]
    if cz <= 0.2:
        return None
    focal = float(cam.get("focal", 50.0))
    scale = (focal / 36.0) * min(width, height) * 0.92
    sx = width / 2.0 + (cx / cz) * scale
    sy = height / 2.0 - (cy / cz) * scale
    return sx, sy, cz


def apply_shot_size(state: Dict[str, Any], shot_size: str, focus_element_id: Optional[str] = None) -> Dict[str, Any]:
    """按景别预设自动调整机位距离、焦距并自动对准主体。"""
    st = deepcopy(state)
    preset = SHOT_SIZE_PRESETS.get(shot_size)
    if not preset:
        return st
    target_el = None
    if focus_element_id:
        target_el = next((e for e in st["elements"] if e["id"] == focus_element_id), None)
    if not target_el:
        target_el = next((e for e in st["elements"] if e.get("kind") == "character"), None)
    if not target_el and st["elements"]:
        target_el = st["elements"][0]

    cam = st["camera"]
    cam["shot_size"] = shot_size
    cam["dist"] = preset["dist"]
    cam["focal"] = preset["focal"]
    cam["pitch"] = preset["pitch"]
    if target_el:
        sc = float(target_el.get("scale", 1.0))
        cam["target_x"] = round(float(target_el.get("x", 0.0)), 2)
        cam["target_z"] = round(float(target_el.get("z", 0.0)), 2)
        cam["target_y"] = round(preset["target_y"] * sc, 2)
    else:
        cam["target_y"] = preset["target_y"]
    return st


def move_element_to_screen_slot(
    state: Dict[str, Any],
    element: Dict[str, Any],
    slot: str,
) -> None:
    """将指定元素按当前相机右向量移动到画面左侧/中央/右侧，确保回读与画面一致。"""
    cam = state["camera"]
    _, right, _, _ = _camera_basis(cam)
    dist = float(cam.get("dist", 4.2))
    focal = float(cam.get("focal", 50.0))
    ratio = state.get("aspect_ratio", "9:16")
    # 估算当前距离下可见半宽（米）
    w_px = 1280 if ratio == "16:9" else 720
    h_px = 720 if ratio == "16:9" else 1280
    scale_px = (focal / 36.0) * min(w_px, h_px) * 0.92
    half_w_m = (w_px * 0.5 * dist) / max(scale_px, 1.0)
    offset_ratio = {"left": -0.52, "center": 0.0, "right": 0.52}.get(slot, 0.0)
    offset_m = half_w_m * offset_ratio

    tx = float(cam.get("target_x", 0.0))
    tz = float(cam.get("target_z", 0.0))
    element["x"] = round(_clamp(tx + right[0] * offset_m, -5.5, 5.5), 2)
    element["z"] = round(_clamp(tz + right[2] * offset_m, -5.5, 5.5), 2)


def _describe_angle(pitch: float) -> str:
    if pitch <= -12:
        return "极低机位强仰拍"
    if pitch <= -5:
        return "低机位仰拍"
    if pitch >= 28:
        return "高机位大俯拍"
    if pitch >= 14:
        return "高角度俯拍"
    return "标准平视机位"


def _describe_focal(focal: float) -> str:
    if focal <= 26:
        return f"{int(round(focal))}mm超广角（空间透视强烈）"
    if focal <= 38:
        return f"{int(round(focal))}mm广角镜头"
    if focal <= 60:
        return f"{int(round(focal))}mm标准人眼焦段"
    if focal <= 90:
        return f"{int(round(focal))}mm中长焦（背景自然虚化）"
    return f"{int(round(focal))}mm长焦压缩透视"


def _describe_screen_x(u: float) -> str:
    if u < 0.34:
        return "画面左侧"
    if u < 0.44:
        return "画面中左"
    if u <= 0.56:
        return "画面中央"
    if u <= 0.66:
        return "画面中右"
    return "画面右侧"


def _describe_facing(el_yaw: float, cam_pos: Tuple[float, float, float], el_pos: Tuple[float, float, float]) -> str:
    # 元素面向向量 (sin(yaw), cos(yaw))，指向相机的向量 (cam_x - ex, cam_z - ez)
    to_cam_x = cam_pos[0] - el_pos[0]
    to_cam_z = cam_pos[2] - el_pos[2]
    tlen = math.hypot(to_cam_x, to_cam_z) or 1.0
    to_cam_x /= tlen
    to_cam_z /= tlen
    fyaw = math.radians(el_yaw)
    fx, fz = math.sin(fyaw), math.cos(fyaw)
    dot = fx * to_cam_x + fz * to_cam_z
    cross_y = fx * to_cam_z - fz * to_cam_x
    if dot > 0.68:
        return "正面朝向镜头"
    if dot < -0.68:
        return "背对镜头"
    return "侧身面向画面右侧" if cross_y > 0 else "侧身面向画面左侧"


def inspect_screen_layout(state: Dict[str, Any]) -> List[Dict[str, Any]]:
    """计算所有角色/关键元素在当前取景框内的屏幕位置与朝向（用于提示词与 MCP 回读）。"""
    ratio = state.get("aspect_ratio", "9:16")
    w = 1280 if ratio == "16:9" else 720
    h = 720 if ratio == "16:9" else 1280
    cam = state["camera"]
    cam_pos, _, _, _ = _camera_basis(cam)
    rows: List[Dict[str, Any]] = []
    for el in state.get("elements") or []:
        ey = float(el.get("y", 0.0)) + (1.15 if el.get("kind") == "character" else 0.5) * float(el.get("scale", 1.0))
        proj = project_point((float(el.get("x", 0.0)), ey, float(el.get("z", 0.0))), cam, w, h)
        if proj:
            sx, sy, cz = proj
            u = sx / w
            v = sy / h
            in_frame = -0.05 <= u <= 1.05 and -0.05 <= v <= 1.05
            pos_label = _describe_screen_x(u) if in_frame else ("画面左外侧" if u < 0 else "画面右外侧")
        else:
            u, v, cz, in_frame, pos_label = 0.5, 0.5, 99.0, False, "相机后方"
        facing = _describe_facing(float(el.get("yaw", 0.0)), cam_pos, (float(el.get("x", 0.0)), ey, float(el.get("z", 0.0))))
        rows.append(
            {
                "id": el.get("id"),
                "kind": el.get("kind"),
                "name": el.get("name"),
                "asset_id": int(el.get("asset_id") or 0),
                "screen_u": round(u, 3),
                "screen_v": round(v, 3),
                "depth": round(cz, 2),
                "in_frame": in_frame,
                "screen_position": pos_label,
                "facing": facing,
            }
        )
    return rows


def build_structured_prompts(state: Dict[str, Any]) -> Dict[str, Any]:
    """生成结构化构图提示词与起落幅运镜描述。"""
    cam = state["camera"]
    ratio = state.get("aspect_ratio", "9:16")
    ratio_desc = "横屏 16:9 电影宽画幅" if ratio == "16:9" else "竖屏 9:16 构图"
    shot_size = cam.get("shot_size", "中景")
    angle_desc = _describe_angle(float(cam.get("pitch", 8.0)))
    focal_desc = _describe_focal(float(cam.get("focal", 50.0)))

    layout = inspect_screen_layout(state)
    chars = [r for r in layout if r["kind"] == "character"]
    props = [r for r in layout if r["kind"] == "prop" and r["in_frame"]]

    parts: List[str] = [
        f"{ratio_desc}，{shot_size}，{angle_desc}，{focal_desc}（机位环绕{int(round(float(cam.get('yaw', 0))))}°、俯仰{int(round(float(cam.get('pitch', 0))))}°）"
    ]

    if chars:
        char_descs = [f"「{c['name']}」位于{c['screen_position']}且{c['facing']}" for c in chars]
        parts.append("人物站位：" + "，".join(char_descs))
        if len(chars) >= 2:
            c1, c2 = chars[0], chars[1]
            lr = f"「{c1['name']}」在「{c2['name']}」左侧" if c1["screen_u"] < c2["screen_u"] else f"「{c1['name']}」在「{c2['name']}」右侧"
            depth_rel = ""
            if abs(c1["depth"] - c2["depth"]) > 0.65:
                front = c1["name"] if c1["depth"] < c2["depth"] else c2["name"]
                back = c2["name"] if c1["depth"] < c2["depth"] else c1["name"]
                depth_rel = f"，「{front}」靠前为前景，「{back}」靠后形成纵深关系"
            parts.append(f"人物关系：{lr}{depth_rel}")
    elif props:
        prop_descs = [f"「{p['name']}」位于{p['screen_position']}" for p in props[:3]]
        parts.append("主体摆放：" + "，".join(prop_descs))

    mt = state.get("motion_track") or {}
    motion_prompt = ""
    if mt.get("enabled"):
        mtype = str(mt.get("motion_type") or "推")
        sc = mt.get("start_camera") or cam
        ec = mt.get("end_camera") or cam
        s_desc = f"起幅{sc.get('shot_size', shot_size)}（{_describe_angle(float(sc.get('pitch', 0)))}，{int(round(float(sc.get('focal', 50))))}mm）"
        e_desc = f"落幅{ec.get('shot_size', shot_size)}（{_describe_angle(float(ec.get('pitch', 0)))}，{int(round(float(ec.get('focal', 50))))}mm）"
        motion_verb = {
            "静止": "固定机位稳定拍摄",
            "推": "镜头平滑前推（Push-in）",
            "拉": "镜头缓慢后拉（Pull-out）",
            "摇": "机位定点平稳摇镜（Pan/Tilt）",
            "移": "机位横向轨道平移（Truck/Dolly）",
            "跟": "镜头跟随主体同步运动（Follow）",
            "环绕": "机位围绕主体弧形环绕（Orbit）",
        }.get(mtype, f"运镜方式：{mtype}")
        motion_prompt = f"运镜轨迹：{motion_verb}，{s_desc}平滑过渡至{e_desc}"
        parts.append(motion_prompt)

    composition_prompt = "【3D导演台构图】" + "；".join(parts) + "。"
    return {
        "composition_prompt": composition_prompt,
        "motion_prompt": motion_prompt,
        "layout": layout,
    }


def merge_composition_into_prompt(existing_prompt: str, composition_prompt: str) -> str:
    """将 3D 构图提示词合并到分镜描述中：若已有旧的【3D导演台构图】段落则原地替换，绝不重复叠加。"""
    import re

    cleaned = re.sub(r"【3D导演台构图】[^。]*。?\s*", "", existing_prompt or "").strip()
    if not composition_prompt:
        return cleaned
    if not cleaned:
        return composition_prompt
    return f"{composition_prompt} {cleaned}"


def recommend_export_mode(model_cfg: Any) -> Dict[str, str]:
    """根据当前默认生图模型能力自动推荐最合适的导出模式。"""
    if not model_cfg:
        return {"mode": "both", "reason": "默认推荐同时导出构图参考图与结构化提示词，构图命中率最高。"}
    ptype = str(getattr(model_cfg, "provider_type", "") or "").lower()
    mname = str(getattr(model_cfg, "model_name", "") or "").lower()
    if ptype == "demo":
        return {"mode": "both", "reason": "当前为内置演示模式，推荐同时导出构图参考图与提示词以便全链路预览。"}
    if ptype == "comfyui_local":
        return {"mode": "both", "reason": "本地 ComfyUI 支持参考图/ControlNet 与提示词双控，强烈推荐同时导出。"}
    if any(k in mname for k in ("dall-e-3", "dalle-3", "imagen-3", "imagen-4", "t2i", "text-to-image")):
        return {"mode": "prompt_only", "reason": f"检测到当前模型（{mname}）偏向纯文生图，推荐「仅导出提示词」避免参考图被忽略。"}
    return {"mode": "both", "reason": f"当前模型（{mname or '兼容接口'}）支持图文参考，推荐同时导出构图参考图与结构化提示词。"}


def _load_font(size: int) -> ImageFont.ImageFont:
    candidates = [
        "C:/Windows/Fonts/msyhbd.ttc",
        "C:/Windows/Fonts/msyh.ttc",
        "/System/Library/Fonts/PingFang.ttc",
        "/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf",
        "/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf",
    ]
    for fp in candidates:
        try:
            return ImageFont.truetype(fp, size)
        except Exception:
            continue
    return ImageFont.load_default()


def _hex_to_rgb(hex_color: str, fallback: Tuple[int, int, int] = (56, 189, 248)) -> Tuple[int, int, int]:
    h = (hex_color or "").strip().lstrip("#")
    if len(h) == 6:
        try:
            return int(h[0:2], 16), int(h[2:4], 16), int(h[4:6], 16)
        except ValueError:
            pass
    return fallback


def render_scene_reference_png(state: Dict[str, Any]) -> bytes:
    """后端同源 3D 透视构图参考图渲染器（严格匹配 16:9 / 9:16 比例与前端取景框）。"""
    ratio = state.get("aspect_ratio", "9:16")
    w, h = (1280, 720) if ratio == "16:9" else (720, 1280)
    cam = state["camera"]
    cam_pos, _, _, _ = _camera_basis(cam)

    img = Image.new("RGB", (w, h), (13, 18, 30))
    draw = ImageDraw.Draw(img, "RGBA")

    # 影棚深蓝渐变背景
    for row in range(0, h, 4):
        t = row / max(h - 1, 1)
        r = int(11 + 10 * math.sin(t * math.pi))
        g = int(17 + 14 * math.sin(t * math.pi))
        b = int(30 + 22 * math.sin(t * math.pi))
        draw.rectangle([0, row, w, row + 4], fill=(r, g, b))

    def seg(p1: Tuple[float, float, float], p2: Tuple[float, float, float], color: Tuple[int, int, int, int], width: int = 2) -> None:
        a = project_point(p1, cam, w, h)
        b = project_point(p2, cam, w, h)
        if not a or not b:
            return
        draw.line([(a[0], a[1]), (b[0], b[1])], fill=color, width=width)

    def draw_box(cx: float, cy: float, cz: float, sx: float, sy: float, sz: float, yaw_deg: float, fill_rgb: Tuple[int, int, int], label: str = "") -> None:
        rad = math.radians(yaw_deg)
        c, s = math.cos(rad), math.sin(rad)
        hx, hz = sx / 2.0, sz / 2.0
        corners_local = [
            (-hx, 0, -hz), (hx, 0, -hz), (hx, 0, hz), (-hx, 0, hz),
            (-hx, sy, -hz), (hx, sy, -hz), (hx, sy, hz), (-hx, sy, hz),
        ]
        pts: List[Optional[Tuple[float, float, float]]] = []
        for lx, ly, lz in corners_local:
            wx = cx + lx * c + lz * s
            wy = cy + ly
            wz = cz - lx * s + lz * c
            pts.append(project_point((wx, wy, wz), cam, w, h))
        if any(p is None for p in pts):
            return
        faces = [
            (0, 1, 2, 3, 0.55),
            (4, 5, 6, 7, 1.05),
            (0, 1, 5, 4, 0.78),
            (2, 3, 7, 6, 0.88),
            (1, 2, 6, 5, 0.72),
            (3, 0, 4, 7, 0.82),
        ]
        ordered = []
        for f in faces:
            avg_z = sum(pts[idx][2] for idx in f[:4]) / 4.0  # type: ignore[index]
            ordered.append((avg_z, f))
        ordered.sort(key=lambda x: x[0], reverse=True)
        for _, f in ordered:
            poly = [(pts[idx][0], pts[idx][1]) for idx in f[:4]]  # type: ignore[index]
            shade = f[4]
            col = (
                min(255, int(fill_rgb[0] * shade)),
                min(255, int(fill_rgb[1] * shade)),
                min(255, int(fill_rgb[2] * shade)),
                215,
            )
            draw.polygon(poly, fill=col, outline=(226, 232, 240, 130))
        if label:
            top_pt = project_point((cx, cy + sy + 0.16, cz), cam, w, h)
            if top_pt:
                draw.text((top_pt[0], top_pt[1]), label, fill=(226, 232, 240, 230), font=font_sm, anchor="mm")

    font_lg = _load_font(22 if ratio == "16:9" else 20)
    font_sm = _load_font(16)

    # 地面透视网格
    for i in range(-6, 7):
        col = (56, 189, 248, 120) if i == 0 else (148, 163, 184, 52)
        seg((i, 0.0, -6.0), (i, 0.0, 6.0), col, 2 if i == 0 else 1)
        seg((-6.0, 0.0, i), (6.0, 0.0, i), col, 2 if i == 0 else 1)

    # 按到相机距离从远到近排序渲染所有元素
    els = list(state.get("elements") or [])
    els.sort(
        key=lambda e: math.hypot(float(e.get("x", 0)) - cam_pos[0], float(e.get("z", 0)) - cam_pos[2]),
        reverse=True,
    )

    for el in els:
        ex, ey, ez = float(el.get("x", 0.0)), float(el.get("y", 0.0)), float(el.get("z", 0.0))
        sc = float(el.get("scale", 1.0))
        eyaw = float(el.get("yaw", 0.0))
        rgb = _hex_to_rgb(str(el.get("color") or "#38bdf8"))
        kind = str(el.get("kind") or "prop")
        shape = str(el.get("shape") or "box")
        name = str(el.get("name") or "")

        if kind == "character":
            base_p = project_point((ex, ey, ez), cam, w, h)
            head_p = project_point((ex, ey + 1.66 * sc, ez), cam, w, h)
            if not base_p or not head_p:
                continue
            focal = float(cam.get("focal", 50.0))
            scale_px = (focal / 36.0) * min(w, h) * 0.92
            r_sc = max(8.0, min(95.0, (0.27 * sc / max(head_p[2], 0.3)) * scale_px))

            # 脚底站位环 + 朝向箭头
            draw.ellipse(
                [base_p[0] - r_sc * 1.4, base_p[1] - r_sc * 0.42, base_p[0] + r_sc * 1.4, base_p[1] + r_sc * 0.42],
                fill=(0, 0, 0, 120),
                outline=(*rgb, 230),
                width=2,
            )
            rad = math.radians(eyaw)
            arrow_tip = project_point((ex + math.sin(rad) * 0.65 * sc, ey + 0.03, ez + math.cos(rad) * 0.65 * sc), cam, w, h)
            if arrow_tip:
                draw.line([(base_p[0], base_p[1]), (arrow_tip[0], arrow_tip[1])], fill=(255, 255, 255, 220), width=3)

            # 躯干与四肢（带朝向肩宽投影）
            sh_x, sh_z = math.cos(rad) * 0.28 * sc, -math.sin(rad) * 0.28 * sc
            hip_x, hip_z = math.cos(rad) * 0.13 * sc, -math.sin(rad) * 0.13 * sc
            bw = max(6, int(r_sc * 1.05))
            seg((ex - hip_x, ey, ez - hip_z), (ex - hip_x * 0.9, ey + 0.9 * sc, ez - hip_z * 0.9), (*rgb, 240), max(5, bw // 2))
            seg((ex + hip_x, ey, ez + hip_z), (ex + hip_x * 0.9, ey + 0.9 * sc, ez + hip_z * 0.9), (*rgb, 240), max(5, bw // 2))
            seg((ex, ey + 0.9 * sc, ez), (ex, ey + 1.46 * sc, ez), (*rgb, 250), max(10, int(bw * 1.15)))
            seg((ex - sh_x, ey + 1.38 * sc, ez - sh_z), (ex + sh_x, ey + 1.38 * sc, ez + sh_z), (*rgb, 245), max(6, bw // 2))
            seg((ex - sh_x, ey + 1.38 * sc, ez - sh_z), (ex - sh_x * 1.15, ey + 0.88 * sc, ez - sh_z * 1.15), (*rgb, 220), max(4, bw // 3))
            seg((ex + sh_x, ey + 1.38 * sc, ez + sh_z), (ex + sh_x * 1.15, ey + 0.88 * sc, ez + sh_z * 1.15), (*rgb, 220), max(4, bw // 3))

            # 头部球体 + 面部朝向标记点
            hr = r_sc * 0.68
            draw.ellipse([head_p[0] - hr, head_p[1] - hr, head_p[0] + hr, head_p[1] + hr], fill=(*rgb, 255), outline=(255, 255, 255, 220), width=2)
            nose_p = project_point((ex + math.sin(rad) * 0.24 * sc, ey + 1.66 * sc, ez + math.cos(rad) * 0.24 * sc), cam, w, h)
            if nose_p:
                nr = max(3.0, hr * 0.22)
                draw.ellipse([nose_p[0] - nr, nose_p[1] - nr, nose_p[0] + nr, nose_p[1] + nr], fill=(255, 255, 255, 245))

            # 角色名牌
            tag_y = max(58.0, head_p[1] - hr - 20)
            bbox = draw.textbbox((head_p[0], tag_y), name, font=font_lg, anchor="mm")
            draw.rounded_rectangle([bbox[0] - 10, bbox[1] - 4, bbox[2] + 10, bbox[3] + 4], radius=8, fill=(8, 13, 24, 210), outline=(*rgb, 220), width=2)
            draw.text((head_p[0], tag_y), name, fill=(255, 255, 255, 255), font=font_lg, anchor="mm")
        else:
            dims = {
                "table": (1.6, 0.78, 0.8),
                "wall": (4.6, 2.7, 0.22),
                "lamp": (0.28, 2.1, 0.28),
                "car": (1.8, 1.25, 3.4),
                "podium": (2.2, 0.35, 2.0),
                "pillar": (0.55, 2.9, 0.55),
                "product": (0.55, 0.82, 0.55),
                "chair": (0.55, 0.9, 0.55),
            }.get(shape, (0.85, 0.85, 0.85))
            draw_box(ex, ey, ez, dims[0] * sc, dims[1] * sc, dims[2] * sc, eyaw, rgb, name)

    # 三分构图辅助线
    for frac in (1 / 3, 2 / 3):
        draw.line([(w * frac, 0), (w * frac, h)], fill=(255, 255, 255, 38), width=1)
        draw.line([(0, h * frac), (w, h * frac)], fill=(255, 255, 255, 38), width=1)

    # 目标画幅安全框（外框 90% 动作安全区 + 内框 80% 标题安全区）
    m_act_x, m_act_y = int(w * 0.05), int(h * 0.05)
    m_tit_x, m_tit_y = int(w * 0.10), int(h * 0.10)
    draw.rectangle([m_act_x, m_act_y, w - m_act_x, h - m_act_y], outline=(56, 189, 248, 115), width=2)
    draw.rectangle([m_tit_x, m_tit_y, w - m_tit_x, h - m_tit_y], outline=(255, 255, 255, 65), width=1)

    # 顶部参数条
    draw.rounded_rectangle([16, 14, w - 16, 54], radius=10, fill=(6, 10, 20, 195), outline=(148, 163, 184, 70), width=1)
    mt = state.get("motion_track") or {}
    mt_tag = f" · 运镜:{mt.get('motion_type')}" if mt.get("enabled") else ""
    hud = (
        f"3D 导演台构图参考 · {ratio} · {cam.get('shot_size', '中景')} · "
        f"{_describe_angle(float(cam.get('pitch', 0)))} · {int(round(float(cam.get('focal', 50))))}mm{mt_tag}"
    )
    draw.text((28, 34), hud, fill=(226, 232, 240, 245), font=font_sm, anchor="lm")

    buf = io.BytesIO()
    img.save(buf, format="PNG", optimize=True)
    return buf.getvalue()
