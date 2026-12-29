from typing import Any, Dict, List, Optional
from pydantic import BaseModel, Field


class ProjectCreate(BaseModel):
    name: str = "未命名画布"
    script_title: str = "提词器大字稿"
    aspect_ratio: str = "9:16"
    raw_script: str = ""


class ProjectUpdate(BaseModel):
    name: Optional[str] = None
    script_title: Optional[str] = None
    aspect_ratio: Optional[str] = None
    raw_script: Optional[str] = None
    selected_style: Optional[str] = None
    style_prompt: Optional[str] = None
    style_confirmed: Optional[bool] = None
    bgm_url: Optional[str] = None


class StyleConfirmRequest(BaseModel):
    style_name: str
    style_prompt: str = ""
    aspect_ratio: Optional[str] = None


class ScriptParseRequest(BaseModel):
    script_text: Optional[str] = None
    script_title: Optional[str] = None
    model_config_id: Optional[int] = None
    clear_existing: bool = True


class AssetCreate(BaseModel):
    asset_type: str = "character"
    name: str
    badge: str = ""
    description: str = ""
    prompt: str = ""
    variants: List[str] = Field(default_factory=list)


class AssetUpdate(BaseModel):
    name: Optional[str] = None
    asset_type: Optional[str] = None
    badge: Optional[str] = None
    description: Optional[str] = None
    prompt: Optional[str] = None
    variants: Optional[List[str]] = None
    voice_name: Optional[str] = None
    voice_speed: Optional[float] = None
    voice_sample_url: Optional[str] = None
    canvas_x: Optional[float] = None
    canvas_y: Optional[float] = None


class HistorySelectRequest(BaseModel):
    url: str
    kind: str = "image"  # image | video


class AssetGenerateRequest(BaseModel):
    model_config_id: Optional[int] = None
    prompt_override: Optional[str] = None
    ref_image_url: Optional[str] = None
    mode: Optional[str] = None  # text_to_image | image_to_image | text_to_video | image_to_video
    duration_sec: Optional[float] = None


class StudioGenerateRequest(BaseModel):
    project_id: int
    mode: str  # text_to_image | image_to_image | text_to_video | image_to_video | lipsync
    prompt: str
    title: str = "自由生成作品"
    aspect_ratio: str = "9:16"
    duration_sec: float = 4.0
    ref_image_url: str = ""
    model_config_id: Optional[int] = None
    save_to_assets: bool = True
    use_project_style: bool = True


class StudioLipsyncRequest(BaseModel):
    project_id: int
    title: str = "MuseTalk 对口型视频"
    visual_url: str
    audio_url: str = ""
    dialogue_text: str = ""
    fps: int = 25
    batch_size: int = 8
    save_to_assets: bool = True
    tts_model_config_id: Optional[int] = None


class ShotLipsyncRequest(BaseModel):
    fps: int = 25
    batch_size: int = 8
    tts_model_config_id: Optional[int] = None


class BatchGenerateRequest(BaseModel):
    target: str = "assets"  # assets | shots_image | shots_video | shots_audio | failed
    asset_types: List[str] = Field(default_factory=lambda: ["character", "scene", "prop"])
    model_config_id: Optional[int] = None
    only_missing: bool = False


class ShotCreate(BaseModel):
    title: str = ""
    shot_type: str = "中景"
    duration_sec: float = 4.0
    dialogue: str = ""
    visual_prompt: str = ""
    camera_motion: str = "缓慢推近"
    linked_asset_ids: List[int] = Field(default_factory=list)


class ShotUpdate(BaseModel):
    order_index: Optional[int] = None
    title: Optional[str] = None
    shot_type: Optional[str] = None
    duration_sec: Optional[float] = None
    dialogue: Optional[str] = None
    visual_prompt: Optional[str] = None
    camera_motion: Optional[str] = None
    camera_strength: Optional[int] = None
    negative_prompt: Optional[str] = None
    tail_image_url: Optional[str] = None
    linked_asset_ids: Optional[List[int]] = None
    speaker_asset_id: Optional[int] = None


class ShotReorderRequest(BaseModel):
    shot_ids: List[int]


class ModelConfigCreate(BaseModel):
    name: str
    capability: str  # llm | image | video | tts
    provider_type: str = "openai_compatible"
    base_url: str = ""
    api_key: str = ""
    model_name: str = ""
    extra: Dict[str, Any] = Field(default_factory=dict)
    is_default: bool = False


class ModelConfigUpdate(BaseModel):
    name: Optional[str] = None
    provider_type: Optional[str] = None
    base_url: Optional[str] = None
    api_key: Optional[str] = None
    model_name: Optional[str] = None
    extra: Optional[Dict[str, Any]] = None
    is_default: Optional[bool] = None


class ChatSendRequest(BaseModel):
    content: str
    model_config_id: Optional[int] = None
    auto_parse_if_long: bool = True


class CanvasPositionsRequest(BaseModel):
    positions: Dict[str, Dict[str, float]]


class CanvasEdgeRequest(BaseModel):
    source: str
    target: str


class CanvasEdgeDeleteRequest(BaseModel):
    edge_id: str


class CanvasGroupItem(BaseModel):
    id: str
    label: str = "工作流分组"
    x: float = 0.0
    y: float = 0.0
    width: float = 640.0
    height: float = 360.0
    color: str = "sky"
    node_ids: List[str] = Field(default_factory=list)


class CanvasGroupsSaveRequest(BaseModel):
    groups: List[CanvasGroupItem] = Field(default_factory=list)


class CanvasQuickNodeRequest(BaseModel):
    asset_type: str = "text"  # text | image | video | audio | camera3d | storyboard_grid | shot
    name: str = ""
    prompt: str = ""
    x: float = 420.0
    y: float = 200.0


class CanvasRunDownstreamRequest(BaseModel):
    start_node_id: str
    model_config_id: Optional[int] = None


class GridGenerateRequest(BaseModel):
    prompt: str = ""
    title: str = "四宫格选镜"
    grid_size: int = 4  # 4 | 9
    ref_image_url: str = ""
    ref_image_urls: List[str] = Field(default_factory=list)
    model_config_id: Optional[int] = None
    source_node_id: Optional[str] = None
    target_asset_id: Optional[int] = None
    canvas_x: Optional[float] = None
    canvas_y: Optional[float] = None


class GridSplitRequest(BaseModel):
    grid_size: int = 4
    cell_index: int = 0
    target_shot_id: Optional[int] = None


class ExtrapolateFrameRequest(BaseModel):
    source_image_url: str
    direction: str = "next_3s"  # next_3s | prev_3s | reverse_angle
    prompt: str = ""
    model_config_id: Optional[int] = None
    source_node_id: Optional[str] = None
    canvas_x: Optional[float] = None
    canvas_y: Optional[float] = None


class WorkflowTemplateCreate(BaseModel):
    name: str
    description: str = ""
    category: str = "短剧流水线"
    nodes: List[Dict[str, Any]] = Field(default_factory=list)
    edges: List[Dict[str, Any]] = Field(default_factory=list)


class ExportCreateRequest(BaseModel):
    resolution: str = "1080x1920"
    burn_subtitles: bool = True
    subtitle_style: str = "classic_white"  # classic_white | drama_yellow | cinema_box | clean_minimal
    subtitle_position: str = "bottom"  # bottom | middle | top
    subtitle_font_size: int = 22
    transition: str = "none"
    bgm_volume: float = 0.18
    shot_ids: Optional[List[int]] = None
    keep_original_audio: bool = False
    original_audio_volume: float = 0.25


class LibraryItemCreate(BaseModel):
    asset_type: str = "character"
    name: str
    badge: str = ""
    tags: str = ""
    description: str = ""
    prompt: str = ""
    variants: List[str] = Field(default_factory=list)
    voice_name: str = ""
    image_url: str = ""
    media_url: str = ""


class LibraryItemUpdate(BaseModel):
    asset_type: Optional[str] = None
    name: Optional[str] = None
    badge: Optional[str] = None
    tags: Optional[str] = None
    description: Optional[str] = None
    prompt: Optional[str] = None
    variants: Optional[List[str]] = None
    voice_name: Optional[str] = None


class TtsPreviewRequest(BaseModel):
    text: str
    voice_name: str = ""
    speed: float = 1.0
    model_config_id: Optional[int] = None


class FreeCanvasSaveRequest(BaseModel):
    active_board_id: str = "main"
    boards: List[Dict[str, Any]] = Field(default_factory=list)


class CanvasWritebackShotRequest(BaseModel):
    source_node_id: str
    target_shot_id: int
    slot: str = "image"  # image | tail | video


class UpdaterPrefsRequest(BaseModel):
    auto_update: bool = False


class CanvasContinueTailRequest(BaseModel):
    source_node_id: str
    count: int = 2
    prompt: str = ""
    model_config_id: Optional[int] = None
    auto_video: bool = True


class CanvasSnapshotRestoreRequest(BaseModel):
    snapshot_id: str = "latest"


class ModelDiscoverRequest(BaseModel):
    base_url: str
    api_key: str = ""
