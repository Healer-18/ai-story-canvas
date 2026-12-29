import json
from pathlib import Path
from typing import Any, Dict, List, Tuple

from PIL import Image, ImageDraw, ImageFont
from sqlalchemy.orm import Session

from .config import CJK_FONT_PATH, STARTER_ASSETS_DIR
from .db import LibraryItem, WorkflowTemplate


def _load_font(size: int) -> ImageFont.ImageFont:
    if CJK_FONT_PATH and Path(CJK_FONT_PATH).exists():
        try:
            return ImageFont.truetype(CJK_FONT_PATH, size=size)
        except Exception:
            pass
    return ImageFont.load_default()


# 8 套版权清晰、开箱即用的工作流模板（零外部依赖、零竞品名称）
STARTER_WORKFLOW_TEMPLATES: List[Dict[str, Any]] = [
    {
        "name": "短剧锁脸 + 四宫格选镜流水线",
        "description": "标准 AI 短剧产线：剧情提示词 → 四宫格低成本一次选镜 → 分镜首帧与动态视频，支持整组一键连跑。",
        "category": "短剧流水线",
        "nodes": [
            {"key": "n1", "kind": "text", "title": "冲突剧情提示词", "badge": "文本积木", "prompt": "高对比冷暖光影，两位主角在狭窄空间激烈对峙，电影质感", "dx": 0, "dy": 0},
            {"key": "n2", "kind": "storyboard_grid", "title": "四宫格低价选镜", "badge": "四宫格选镜", "prompt": "从远景建立到特写反转的 4 格连续构图", "dx": 320, "dy": 0},
            {"key": "n3", "kind": "shot", "title": "精选正式分镜", "shot_type": "近景特写", "dialogue": "别动，把最后一张底牌亮出来！", "prompt": "电影近景特写，眼神锐利，浅景深", "dx": 660, "dy": 0},
        ],
        "edges": [
            {"source": "n1", "target": "n2"},
            {"source": "n2", "target": "n3"},
        ],
    },
    {
        "name": "3D 机位控图 + 反转口播流水线",
        "description": "用 3D 导演取景器先定机位构图，再驱动角色口播首帧与图生视频，告别镜头跑偏。",
        "category": "口播爆款",
        "nodes": [
            {"key": "m1", "kind": "camera3d", "title": "3D 过肩机位取景", "badge": "3D机位取景", "prompt": "仰拍微斜机位，35mm 电影焦段，主体偏右留白", "dx": 0, "dy": 0},
            {"key": "m2", "kind": "text", "title": "爆款钩子文案", "badge": "文本积木", "prompt": "开场 3 秒强反差抛出痛点问题，节奏明快", "dx": 0, "dy": 220},
            {"key": "m3", "kind": "shot", "title": "口播开场分镜", "shot_type": "中景对话", "dialogue": "你以为做短剧最贵的是算力？其实最值钱的是不换脸！", "prompt": "电影中景口播，自然布光，清晰面部特写", "dx": 340, "dy": 80},
        ],
        "edges": [
            {"source": "m1", "target": "m3"},
            {"source": "m2", "target": "m3"},
        ],
    },
    {
        "name": "都市悬疑雨夜反转三镜流",
        "description": "悬疑短剧黄金三镜：远景雨夜定调 → 近景物证特写 → 反打眼神反转，适合 15 秒高留存开篇。",
        "category": "悬疑短剧",
        "nodes": [
            {"key": "s1", "kind": "text", "title": "雨夜氛围设定", "badge": "文本积木", "prompt": "潮湿沥青路霓虹倒影，低饱和冷青灰电影色调，细雨逆光", "dx": 0, "dy": 0},
            {"key": "s2", "kind": "shot", "title": "悬疑 01 · 远景建立", "shot_type": "远景建立", "dialogue": "午夜十一点，那封本该销毁的档案袋出现在街角。", "prompt": "雨夜霓虹街角远景，孤影走近路灯下，冷峻电影感", "dx": 320, "dy": 0},
            {"key": "s3", "kind": "shot", "title": "悬疑 02 · 物证特写", "shot_type": "特写强调", "dialogue": "封口印章还留着昨夜的潮气。", "prompt": "牛皮纸机密档案袋微距特写，雨滴反光，浅景深", "dx": 650, "dy": 0},
            {"key": "s4", "kind": "shot", "title": "悬疑 03 · 眼神反转", "shot_type": "近景特写", "dialogue": "你终于来了，等你好久了。", "prompt": "过肩反打近景特写，冷暖对比轮廓光，悬疑张力", "dx": 980, "dy": 0},
        ],
        "edges": [
            {"source": "s1", "target": "s2"},
            {"source": "s2", "target": "s3"},
            {"source": "s3", "target": "s4"},
        ],
    },
    {
        "name": "古风仙侠双人武打分镜流",
        "description": "云海竹林双人定妆与动作衔接：远景起势 + 3D 对峙机位 + 高速交锋特写。",
        "category": "古风短剧",
        "nodes": [
            {"key": "w1", "kind": "text", "title": "水墨武侠画风词", "badge": "文本积木", "prompt": "东方古风电影质感，云海竹林薄雾，衣袂飘逸，侧逆金光", "dx": 0, "dy": 0},
            {"key": "w2", "kind": "camera3d", "title": "3D 双人对峙机位", "badge": "3D机位取景", "prompt": "低机位仰拍 28mm 广角，两人对立留出拔剑张力空间", "dx": 0, "dy": 220},
            {"key": "w3", "kind": "shot", "title": "武侠 01 · 拔剑起势", "shot_type": "全景", "dialogue": "今日之战，不问恩怨，只论剑心。", "prompt": "云海竹林古亭全景，白衣剑客按剑而立，雾气流动", "dx": 340, "dy": 80},
            {"key": "w4", "kind": "shot", "title": "武侠 02 · 剑锋特写", "shot_type": "近景特写", "dialogue": "小心了！", "prompt": "长剑出鞘寒光划过镜头，竹叶纷飞慢动作", "dx": 670, "dy": 80},
        ],
        "edges": [
            {"source": "w1", "target": "w3"},
            {"source": "w2", "target": "w3"},
            {"source": "w3", "target": "w4"},
        ],
    },
    {
        "name": "赛博霓虹追逐首尾帧运镜流",
        "description": "适合高燃科幻大片：霓虹街景提示词 → 四宫格多视角 → 高速推近与首尾帧过渡镜头。",
        "category": "科幻大片",
        "nodes": [
            {"key": "c1", "kind": "text", "title": "霓虹光影提示词", "badge": "文本积木", "prompt": "未来都市高密度霓虹夜景，湿润反光地面，青蓝与洋红光影交错", "dx": 0, "dy": 0},
            {"key": "c2", "kind": "storyboard_grid", "title": "追逐四宫格构图", "badge": "四宫格选镜", "prompt": "俯拍追踪、侧向跟拍、回头特写、跃过天桥 4 格构图", "dx": 320, "dy": 0},
            {"key": "c3", "kind": "shot", "title": "科幻 01 · 疾速追击", "shot_type": "跟拍中景", "dialogue": "系统已封锁东区，只剩最后十秒！", "prompt": "黑客穿过全息雨幕，镜头高速向前跟拍，光轨拉丝", "dx": 660, "dy": 0},
        ],
        "edges": [
            {"source": "c1", "target": "c2"},
            {"source": "c2", "target": "c3"},
        ],
    },
    {
        "name": "电商好物三视图 + 场景种草流",
        "description": "商业带货快速出片：产品质感锚定 → 暖阳场景融合 → 主播口播种草收口。",
        "category": "商业带货",
        "nodes": [
            {"key": "e1", "kind": "text", "title": "高定质感摄影词", "badge": "文本积木", "prompt": "影棚柔光箱级产品摄影，高定包装纹理清晰，浅暖米白背景", "dx": 0, "dy": 0},
            {"key": "e2", "kind": "image", "title": "产品精修场景图", "badge": "图片生成", "prompt": "暖阳木质桌面上的高定礼盒与玻璃香水瓶，通透折射光影", "dx": 320, "dy": 0},
            {"key": "e3", "kind": "shot", "title": "种草 01 · 开箱特写", "shot_type": "特写强调", "dialogue": "第一次闻到这个前调，整个办公室都安静了。", "prompt": "暖阳窗边双手轻启礼盒，柔焦光斑，极简高级感", "dx": 650, "dy": 0},
        ],
        "edges": [
            {"source": "e1", "target": "e2"},
            {"source": "e2", "target": "e3"},
        ],
    },
    {
        "name": "治愈系绘本故事九宫格分镜流",
        "description": "一次出图 9 格连环插画，零额外算力裁切后串联成温暖治愈短视频。",
        "category": "动漫绘本",
        "nodes": [
            {"key": "h1", "kind": "text", "title": "绘本水彩画风词", "badge": "文本积木", "prompt": "手绘水彩温暖绘本风，柔和米黄纸纹，治愈系晨光，细腻笔触", "dx": 0, "dy": 0},
            {"key": "h2", "kind": "storyboard_grid", "title": "九宫格绘本故事板", "badge": "九宫格选镜", "prompt": "从清晨泡咖啡到夕阳散步的 9 格连续治愈小日常", "dx": 320, "dy": 0},
            {"key": "h3", "kind": "shot", "title": "绘本 01 · 晨光序曲", "shot_type": "中景", "dialogue": "慢一点也没关系，风会先替你拥抱今天。", "prompt": "暖阳木质书房窗边，热咖啡冒着轻烟，柔和景深", "dx": 660, "dy": 0},
        ],
        "edges": [
            {"source": "h1", "target": "h2"},
            {"source": "h2", "target": "h3"},
        ],
    },
    {
        "name": "知识 IP 口播对口型快速出片流",
        "description": "专为干货博主设计：金句文案 → 人物定妆半身镜 → 配音合成与对口型成片。",
        "category": "知识博主",
        "nodes": [
            {"key": "k1", "kind": "text", "title": "三段式干货脚本", "badge": "文本积木", "prompt": "开头抛出反常识结论，中段拆解 2 个关键方法，结尾号召收藏", "dx": 0, "dy": 0},
            {"key": "k2", "kind": "shot", "title": "口播 01 · 核心金句", "shot_type": "中景对话", "dialogue": "真正拉开差距的不是工具本身，而是你沉淀下的工作流。", "prompt": "高质感书房办公室半身口播，眼神专注，自然电影打光", "dx": 340, "dy": 0},
        ],
        "edges": [
            {"source": "k1", "target": "k2"},
        ],
    },
]


# 14 项 CC0 / 开源自研预置公共素材（配离线电影概念 PNG 封面）
STARTER_LIBRARY_ITEMS: List[Dict[str, Any]] = [
    # 5 位角色
    {
        "file": "char_detective.png",
        "asset_type": "character",
        "name": "冷峻侦探 · 林深",
        "badge": "主角 · 预置角色",
        "tags": "悬疑,侦探,男主,都市",
        "description": "风衣领口微立的冷静刑侦顾问，擅长雨夜推理与高压审讯戏。",
        "prompt": "人物角色定妆照，35岁东方男性侦探，深炭灰长风衣，眼神沉静锐利，冷色调戏剧侧逆光，电影级写实皮肤质感，半身正面",
        "variants": ["风衣常服", "雨夜 wet look"],
        "voice_name": "zh-CN-YunjianNeural",
        "palette": ("#0E1720", "#38BDF8", "#1F2937"),
        "motif": "portrait",
    },
    {
        "file": "char_director.png",
        "asset_type": "character",
        "name": "干练女总监 · 沈清",
        "badge": "主角 · 预置角色",
        "tags": "职场,商战,女主,都市",
        "description": "米白西装造型利落的商业总监，气质克制笃定，适合逆袭商战剧。",
        "prompt": "人物角色定妆照，30岁东方女性企业总监，剪裁利落的米白西装，低马尾，眼神自信从容，高层落地窗柔光，高清写实，半身正面",
        "variants": ["米白西装", "黑色晚礼服"],
        "voice_name": "zh-CN-XiaohanNeural",
        "palette": ("#1B1815", "#D6B46A", "#2C261F"),
        "motif": "portrait",
    },
    {
        "file": "char_swordsman.png",
        "asset_type": "character",
        "name": "古风剑客 · 陆无涯",
        "badge": "主角 · 预置角色",
        "tags": "古风,武侠,仙侠,男主",
        "description": "白衣玄纹长衫的孤傲剑客，风吹长发衣袂飘逸，适合武侠仙侠剧。",
        "prompt": "古风人物定妆照，年轻东方男剑客，白衣墨纹长衫，长发高束，腰佩古剑，云海薄雾侧逆光，东方电影质感，半身正面",
        "variants": ["白衣剑装", "夜行黑袍"],
        "voice_name": "zh-CN-YunxiNeural",
        "palette": ("#09181A", "#38D9C0", "#163034"),
        "motif": "portrait",
    },
    {
        "file": "char_blogger.png",
        "asset_type": "character",
        "name": "活力探店博主 · 糖糖",
        "badge": "口播 · 预置角色",
        "tags": "种草,探店,博主,女生",
        "description": "笑容明朗的短视频探店与好物博主，适合电商种草和轻喜剧。",
        "prompt": "人物角色定妆照，24岁年轻东方女性短视频博主，暖色针织开衫，表情生动自然，手持轻巧手机支架，明亮柔光咖啡馆背景，半身正面",
        "variants": ["暖阳日常", "户外探店"],
        "voice_name": "zh-CN-XiaoyiNeural",
        "palette": ("#271A1D", "#F59E0B", "#3A2528"),
        "motif": "portrait",
    },
    {
        "file": "char_hacker.png",
        "asset_type": "character",
        "name": "赛博黑客 · 零号",
        "badge": "科幻 · 预置角色",
        "tags": "赛博,科幻,极客,反转",
        "description": "连帽机能外套的年轻技术天才，蓝紫屏幕反光映出锐利轮廓。",
        "prompt": "科幻人物定妆照，年轻东方黑客，深色机能连帽夹克，全息眼镜微光，青蓝与洋红霓虹屏幕反射，高细节电影剧照，半身正面",
        "variants": ["机能连帽", "战术潜行"],
        "voice_name": "zh-CN-YunxiaNeural",
        "palette": ("#0B1020", "#818CF8", "#18213B"),
        "motif": "portrait",
    },
    # 5 个电影场景
    {
        "file": "scene_rain_street.png",
        "asset_type": "scene",
        "name": "雨夜霓虹街角",
        "badge": "16:9 空镜 · 预置",
        "tags": "雨夜,悬疑,都市,夜景",
        "description": "潮湿沥青路面映着暖橙与青蓝霓虹光带，适合悬疑开场与街头对峙。",
        "prompt": "电影级空镜，雨夜都市街角，潮湿地面反射霓虹招牌光晕，细雨飘落，低饱和青灰暗部配暖橙路灯，无人，广角构图",
        "variants": ["主视角", "高空俯拍"],
        "voice_name": "",
        "palette": ("#0A1118", "#38BDF8", "#1C2938"),
        "motif": "street",
    },
    {
        "file": "scene_office.png",
        "asset_type": "scene",
        "name": "顶层落地窗总裁办公室",
        "badge": "16:9 空镜 · 预置",
        "tags": "商战,办公室,都市,高级感",
        "description": "极简黑白石材与胡桃木长桌，窗外城市天际线尽收眼底。",
        "prompt": "电影级空镜，顶层豪华现代办公室，全景落地窗俯瞰城市黄昏天际线，胡桃木大班台，暖金夕阳斜射，高级极简质感，无人",
        "variants": ["黄昏逆光", "蓝调夜景"],
        "voice_name": "",
        "palette": ("#15120E", "#D6B46A", "#2C241A"),
        "motif": "interior",
    },
    {
        "file": "scene_bamboo.png",
        "asset_type": "scene",
        "name": "云海竹林古亭",
        "badge": "16:9 空镜 · 预置",
        "tags": "古风,仙侠,武侠,自然",
        "description": "青翠竹海环绕飞檐石亭，山间薄雾缭绕，适合决战与告白戏。",
        "prompt": "东方古风电影空镜，云海深处的翠绿竹林与飞檐古亭，晨光穿透薄雾洒下丁达尔光束，诗意空灵，无人",
        "variants": ["晨雾", "月下"],
        "voice_name": "",
        "palette": ("#081615", "#38D9C0", "#133230"),
        "motif": "landscape",
    },
    {
        "file": "scene_warehouse.png",
        "asset_type": "scene",
        "name": "老旧工业仓库天光",
        "badge": "16:9 空镜 · 预置",
        "tags": "悬疑,仓库,废土,工业",
        "description": "斑驳水泥立柱与顶部单束冷白光柱，戏剧压迫感极强。",
        "prompt": "电影级空镜，工业风老旧仓库内部，高耸天窗倾泻冷白丁达尔光柱，斑驳水泥地面与漂浮微尘，强明暗对比，无人",
        "variants": ["正打全景", "逆光剪影"],
        "voice_name": "",
        "palette": ("#0F1215", "#94A3B8", "#232A32"),
        "motif": "interior",
    },
    {
        "file": "scene_cafe.png",
        "asset_type": "scene",
        "name": "暖阳木质书房咖啡角",
        "badge": "16:9 空镜 · 预置",
        "tags": "治愈,书房,咖啡,种草",
        "description": "午后斜阳穿过百叶窗洒在原木桌与绿植上，温柔安静的日常空间。",
        "prompt": "治愈系电影空镜，暖阳原木书房与手冲咖啡角，百叶窗光影条纹，浅米白墙面与绿植，柔和胶片颗粒，无人",
        "variants": ["午后暖光", "阴雨柔光"],
        "voice_name": "",
        "palette": ("#241C14", "#C89B6E", "#3B2E22"),
        "motif": "interior",
    },
    # 4 个高频道具
    {
        "file": "prop_dossier.png",
        "asset_type": "prop",
        "name": "机密牛皮纸档案袋",
        "badge": "特写道具 · 预置",
        "tags": "悬疑,商战,线索,文件",
        "description": "系着红白棉绳与蜡封的旧牛皮纸档案袋，悬疑与商战剧核心线索。",
        "prompt": "高清静物微距特写，机密牛皮纸档案袋，红色封签与微旧折痕，放在深色木桌上，侧逆电影布光，干净暗背景",
        "variants": ["封口完好", "已拆开"],
        "voice_name": "",
        "palette": ("#1D1711", "#D6B46A", "#34291E"),
        "motif": "prop",
    },
    {
        "file": "prop_compass.png",
        "asset_type": "prop",
        "name": "复古青铜罗盘",
        "badge": "特写道具 · 预置",
        "tags": "古风,探险,法器,道具",
        "description": "镌刻细腻星宿刻度的旧青铜罗盘，指针泛着幽微金属光泽。",
        "prompt": "高清静物特写，复古青铜八卦星宿罗盘，表面包浆纹理清晰，玻璃罩轻微反光，暗调青金光影，极致细节",
        "variants": ["静止", "泛起微光"],
        "voice_name": "",
        "palette": ("#0D1819", "#38D9C0", "#1E3335"),
        "motif": "prop",
    },
    {
        "file": "prop_phone.png",
        "asset_type": "prop",
        "name": "雨滴反光智能手机",
        "badge": "特写道具 · 预置",
        "tags": "都市,悬疑,来电,科技",
        "description": "黑色边框屏幕亮着冷白微光，细小雨珠清晰挂在玻璃表面。",
        "prompt": "高清静物特写，黑色智能手机平放暗色桌面，屏幕微亮泛冷光，细密水珠反射城市霓虹，电影浅景深",
        "variants": ["锁屏微光", "来电界面"],
        "voice_name": "",
        "palette": ("#0C111B", "#7DD3FC", "#1B263B"),
        "motif": "prop",
    },
    {
        "file": "prop_perfume.png",
        "asset_type": "prop",
        "name": "高定礼盒与香水瓶",
        "badge": "特写道具 · 预置",
        "tags": "电商,带货,美妆,礼盒",
        "description": "极简切面水晶瓶配哑光象牙礼盒，通透琥珀折射高级感十足。",
        "prompt": "商业影棚级静物摄影，极简高定透明玻璃香水瓶与哑光礼盒，琥珀色液体折射暖金光斑，柔和石材底座，干净构图",
        "variants": ["暖金柔光", "冷白极简"],
        "voice_name": "",
        "palette": ("#211B16", "#E7C68E", "#382F26"),
        "motif": "prop",
    },
]


def _hex_rgb(h: str) -> Tuple[int, int, int]:
    h = h.lstrip("#")
    return (int(h[0:2], 16), int(h[2:4], 16), int(h[4:6], 16))


def _render_starter_artwork(item: Dict[str, Any], out_path: Path) -> None:
    """用 Pillow 绘制高质感离线电影级概念封面 PNG（零外链、版权清晰、可作图生图参考）。"""
    is_wide = item["asset_type"] == "scene"
    w, h = (960, 540) if is_wide else (600, 800)
    bg_hex, accent_hex, mid_hex = item["palette"]
    c_bg = _hex_rgb(bg_hex)
    c_mid = _hex_rgb(mid_hex)
    c_acc = _hex_rgb(accent_hex)

    img = Image.new("RGB", (w, h), c_bg)
    draw = ImageDraw.Draw(img, "RGBA")

    # 电影感纵深渐变基底
    for y in range(h):
        t = y / max(1, h - 1)
        mix = 0.25 + 0.55 * (1 - abs(t - 0.36))
        cr = int(c_bg[0] * (1 - mix * 0.55) + c_mid[0] * (mix * 0.55))
        cg = int(c_bg[1] * (1 - mix * 0.55) + c_mid[1] * (mix * 0.55))
        cb = int(c_bg[2] * (1 - mix * 0.55) + c_mid[2] * (mix * 0.55))
        draw.line([(0, y), (w, y)], fill=(cr, cg, cb, 255))

    # 主光晕（柔和层次，不刺眼）
    cx, cy = (int(w * 0.58), int(h * 0.30)) if is_wide else (int(w * 0.5), int(h * 0.33))
    max_r = int(min(w, h) * 0.62)
    for step in range(14, 0, -1):
        rr = int(max_r * step / 14)
        alpha = int(12 * (1 - step / 16))
        draw.ellipse([cx - rr, cy - rr, cx + rr, cy + rr], fill=(c_acc[0], c_acc[1], c_acc[2], alpha))

    # 构图主体剪影（按类型区分）
    motif = item.get("motif", "prop")
    if motif == "portrait":
        draw.ellipse([w // 2 - 86, int(h * 0.22), w // 2 + 86, int(h * 0.22) + 216], fill=(8, 10, 14, 210))
        draw.pieslice([w // 2 - 220, int(h * 0.49), w // 2 + 220, int(h * 1.25)], 180, 360, fill=(6, 8, 12, 235))
        draw.arc([w // 2 - 90, int(h * 0.21), w // 2 + 90, int(h * 0.21) + 222], 200, 340, fill=(c_acc[0], c_acc[1], c_acc[2], 110), width=3)
    elif motif == "street":
        for i in range(6):
            bx = int(w * (0.04 + i * 0.165))
            bw = int(w * 0.12)
            bh = int(h * (0.35 + (i % 3) * 0.16))
            draw.rectangle([bx, h - bh - 120, bx + bw, h - 110], fill=(8, 12, 18, 215))
            draw.line([(bx + 18, h - bh - 95), (bx + 18, h - 140)], fill=(c_acc[0], c_acc[1], c_acc[2], 70), width=3)
        draw.polygon([(0, h), (w, h), (int(w * 0.68), h - 135), (int(w * 0.32), h - 135)], fill=(6, 10, 15, 225))
        draw.line([(w // 2, h - 135), (w // 2, h)], fill=(c_acc[0], c_acc[1], c_acc[2], 105), width=4)
    elif motif == "landscape":
        draw.polygon([(0, h), (int(w * 0.35), int(h * 0.45)), (int(w * 0.72), h)], fill=(8, 18, 18, 175))
        draw.polygon([(int(w * 0.25), h), (int(w * 0.78), int(h * 0.38)), (w, h)], fill=(6, 14, 14, 210))
        for bx in (110, 180, 770, 840):
            draw.line([(bx, 0), (bx + 12, h)], fill=(c_acc[0], c_acc[1], c_acc[2], 55), width=8)
    elif motif == "interior":
        draw.rectangle([int(w * 0.18), int(h * 0.12), int(w * 0.82), int(h * 0.68)], outline=(c_acc[0], c_acc[1], c_acc[2], 75), width=2)
        draw.polygon([(int(w * 0.35), int(h * 0.12)), (int(w * 0.65), int(h * 0.12)), (int(w * 0.84), h), (int(w * 0.16), h)], fill=(c_acc[0], c_acc[1], c_acc[2], 24))
        draw.line([(0, int(h * 0.72)), (w, int(h * 0.72))], fill=(255, 255, 255, 36), width=2)
    else:
        draw.rounded_rectangle([w // 2 - 125, h // 2 - 155, w // 2 + 125, h // 2 + 105], radius=28, fill=(10, 12, 16, 195), outline=(c_acc[0], c_acc[1], c_acc[2], 125), width=3)
        draw.ellipse([w // 2 - 58, h // 2 - 88, w // 2 + 58, h // 2 + 28], outline=(c_acc[0], c_acc[1], c_acc[2], 150), width=3)

    # 极细电影画幅暗角框线
    pad = 24
    draw.rounded_rectangle([pad, pad, w - pad, h - pad], radius=20, outline=(255, 255, 255, 30), width=1)

    # 底部柔和暗部遮罩，保证叠字清晰
    for y in range(int(h * 0.62), h):
        alpha = int(205 * ((y - h * 0.62) / (h * 0.38)))
        draw.line([(0, y), (w, y)], fill=(6, 8, 11, alpha))

    f_tag = _load_font(22 if is_wide else 20)
    f_title = _load_font(40 if is_wide else 34)
    f_sub = _load_font(22 if is_wide else 20)

    draw.text((42, 38), item["badge"], fill=(255, 255, 255, 190), font=f_tag)
    draw.text((42, h - 118), item["name"], fill=(255, 255, 255, 245), font=f_title)
    draw.text((42, h - 66), item["tags"].replace(",", " · "), fill=(c_acc[0], c_acc[1], c_acc[2], 220), font=f_sub)

    out_path.parent.mkdir(parents=True, exist_ok=True)
    img.convert("RGB").save(out_path, format="PNG", optimize=True)


def ensure_starter_assets_files() -> int:
    """确保 14 张离线预置素材概念封面 PNG 均已生成。"""
    STARTER_ASSETS_DIR.mkdir(parents=True, exist_ok=True)
    created = 0
    for item in STARTER_LIBRARY_ITEMS:
        fp = STARTER_ASSETS_DIR / item["file"]
        if not fp.is_file():
            _render_starter_artwork(item, fp)
            created += 1
    return created


def seed_starter_templates(db: Session) -> int:
    """按名称幂等补齐开源预置工作流模板，绝不覆盖用户自建模板。"""
    existing = {t.name for t in db.query(WorkflowTemplate.name).all()}
    added = 0
    for tpl in STARTER_WORKFLOW_TEMPLATES:
        if tpl["name"] in existing:
            continue
        db.add(
            WorkflowTemplate(
                name=tpl["name"],
                description=tpl["description"],
                category=tpl["category"],
                nodes_json=json.dumps(tpl["nodes"], ensure_ascii=False),
                edges_json=json.dumps(tpl["edges"], ensure_ascii=False),
            )
        )
        added += 1
    if added:
        db.commit()
    return added


def seed_starter_library(db: Session) -> int:
    """按名称幂等补齐开源预置公共素材库条目，绝不覆盖用户素材。"""
    ensure_starter_assets_files()
    existing = {i.name for i in db.query(LibraryItem.name).all()}
    added = 0
    for item in STARTER_LIBRARY_ITEMS:
        if item["name"] in existing:
            continue
        db.add(
            LibraryItem(
                asset_type=item["asset_type"],
                name=item["name"],
                badge=item["badge"],
                tags=item["tags"],
                description=item["description"],
                prompt=item["prompt"],
                variants_json=json.dumps(item["variants"], ensure_ascii=False),
                image_url=f"/starter-assets/{item['file']}",
                turnaround_url="",
                media_url="",
                voice_name=item.get("voice_name", ""),
            )
        )
        added += 1
    if added:
        db.commit()
    return added
