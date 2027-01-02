export interface StyleOption {
  name: string
  description: string
  prompt: string
}

export interface Project {
  id: number
  name: string
  script_title: string
  raw_script: string
  aspect_ratio: string
  selected_style: string
  style_prompt: string
  style_options: StyleOption[]
  style_confirmed: boolean
  owner_name: string
  bgm_url: string
  created_at: string
  updated_at: string
}

export type AppTheme = 'obsidian' | 'noir-gold' | 'jade' | 'paper' | 'glacier'

export type AssetType =
  | 'character'
  | 'scene'
  | 'prop'
  | 'text'
  | 'image'
  | 'video'
  | 'audio'
  | 'script'
  | 'camera3d'
  | 'storyboard_grid'

export interface CanvasGroup {
  id: string
  label: string
  x: number
  y: number
  width: number
  height: number
  color: string
  node_ids: string[]
}

export interface WorkflowTemplate {
  id: number
  name: string
  description: string
  category: string
  nodes: any[]
  edges: any[]
  created_at: string
}

export interface HistoryEntry {
  url: string
  label?: string
  ts?: string
}

export interface TtsVoice {
  id: string
  name: string
  desc: string
}

export interface Asset {
  id: number
  project_id: number
  asset_type: AssetType
  name: string
  badge: string
  description: string
  prompt: string
  variants: string[]
  image_url: string
  turnaround_url?: string
  image_history?: HistoryEntry[]
  voice_name?: string
  voice_speed?: number
  voice_sample_url?: string
  media_url: string
  status: 'idle' | 'pending' | 'running' | 'done' | 'failed'
  error_message: string
  canvas_x: number
  canvas_y: number
  has_custom_pos: boolean
}

export interface Shot {
  id: number
  project_id: number
  order_index: number
  title: string
  shot_type: string
  duration_sec: number
  dialogue: string
  visual_prompt: string
  camera_motion: string
  camera_strength?: number
  negative_prompt?: string
  linked_asset_ids: number[]
  speaker_asset_id?: number
  image_url: string
  tail_image_url?: string
  image_history?: HistoryEntry[]
  image_status: 'idle' | 'running' | 'done' | 'failed'
  video_url: string
  video_history?: HistoryEntry[]
  video_status: 'idle' | 'running' | 'done' | 'failed'
  audio_url: string
  audio_status: 'idle' | 'running' | 'done' | 'failed'
  audio_duration_sec: number
  director_3d?: Director3DSceneState
  director_3d_ref_url?: string
  composition_source?: string
  error_message: string
}

export interface Director3DElement {
  id: string
  kind: 'character' | 'prop' | 'scenery'
  name: string
  asset_id: number
  color: string
  x: number
  y: number
  z: number
  yaw: number
  scale: number
  shape: string
}

export interface Director3DCamera {
  shot_size: '远景' | '全景' | '中景' | '近景' | '特写'
  yaw: number
  pitch: number
  dist: number
  focal: number
  target_x: number
  target_y: number
  target_z: number
}

export interface Director3DMotionTrack {
  enabled: boolean
  motion_type: '静止' | '推' | '拉' | '摇' | '移' | '跟' | '环绕'
  start_camera: Director3DCamera
  end_camera: Director3DCamera
}

export interface Director3DSceneState {
  version?: number
  template: string
  aspect_ratio: '9:16' | '16:9'
  elements: Director3DElement[]
  camera: Director3DCamera
  motion_track: Director3DMotionTrack
  export_mode: 'both' | 'prompt_only' | 'ref_only'
  composition_prompt?: string
  motion_prompt?: string
  updated_at?: string
}

export interface Director3DTemplate {
  id: string
  library_item_id?: number
  name: string
  category: string
  description: string
  image_url?: string
  camera?: Director3DCamera
  elements?: Director3DElement[]
  state?: Director3DSceneState
  is_custom?: boolean
}

export interface Director3DShotDetail {
  shot_id: number
  project_id: number
  shot_title: string
  order_index: number
  aspect_ratio: '9:16' | '16:9'
  state: Director3DSceneState
  composition_prompt: string
  motion_prompt: string
  layout: {
    id: string
    kind: string
    name: string
    asset_id: number
    screen_u: number
    screen_v: number
    depth: number
    in_frame: boolean
    screen_position: string
    facing: string
  }[]
  recommended_mode: { mode: 'both' | 'prompt_only' | 'ref_only'; reason: string }
  director_3d_ref_url: string
  composition_source: string
  project_assets: { id: number; asset_type: string; name: string; image_url: string }[]
  project_shots: { id: number; order_index: number; title: string; shot_type: string }[]
}

export type ModelCapability = 'llm' | 'image' | 'video' | 'tts'

export interface ModelConfig {
  id: number
  name: string
  capability: ModelCapability
  provider_type: 'demo' | 'openai_compatible' | 'edge_tts' | 'musetalk_local' | 'comfyui_local' | 'local_tts'
  base_url: string
  has_api_key: boolean
  api_key_encrypted?: boolean
  api_key_masked: string
  model_name: string
  extra: Record<string, unknown>
  is_default: boolean
}

export interface ModelPreset {
  label: string
  capability: ModelCapability
  provider_type: 'demo' | 'openai_compatible' | 'edge_tts' | 'musetalk_local' | 'comfyui_local' | 'local_tts'
  base_url: string
  model_name: string
}

export interface ChatMessage {
  id: number
  project_id: number
  role: 'user' | 'assistant' | 'system'
  content: string
  message_type: 'text' | 'style_picker' | 'style_confirmed' | 'extraction_summary'
  meta: Record<string, any>
  created_at: string
}

export interface ExportJob {
  id: number
  project_id: number
  status: 'pending' | 'running' | 'done' | 'failed'
  output_url: string
  srt_url: string
  resolution: string
  burn_subtitles: boolean
  subtitle_style?: string
  transition: string
  bgm_volume: number
  duration_sec: number
  log: string
  error_message: string
  created_at: string
}

export interface ProjectDetail {
  project: Project
  assets: Asset[]
  shots: Shot[]
  messages: ChatMessage[]
  exports: ExportJob[]
}

export interface LibraryItem {
  id: number
  asset_type: 'character' | 'scene' | 'prop' | 'image' | 'video' | 'audio'
  name: string
  badge: string
  tags: string
  description: string
  prompt: string
  variants: string[]
  image_url: string
  turnaround_url?: string
  voice_name?: string
  media_url: string
  created_at: string
  updated_at: string
}

export interface UpdateCheckInfo {
  current_version: string
  latest_version: string
  has_update: boolean
  auto_update?: boolean
  release_name: string
  release_notes: string
  release_url: string
  download_url: string
  asset_name: string
  asset_size_kb: number
  published_at: string
  checked_at: string
  error: string
}

export interface UpdateStatusInfo {
  current_version: string
  update_repo: string
  auto_update?: boolean
  protected_data: string[]
  backups: { name: string; size_kb: number }[]
}

export interface FreeCanvasBoard {
  id: string
  name: string
  nodes: any[]
  edges: any[]
}

export interface FreeCanvasState {
  active_board_id: string
  boards: FreeCanvasBoard[]
}

export interface ExtensionsInfo {
  version: string
  project_root: string
  cli_entry: string
  tools: { name: string; desc: string }[]
  mcp_config: Record<string, any>
  mcp_config_json: string
}

export interface UpdateApplyResult {
  ok: boolean
  previous_version: string
  new_version: string
  updated_files: number
  protected_skipped: number
  backup_path: string
  deps_updated: boolean
  warnings: string[]
  restarting: boolean
  message: string
}

export type ActiveView = 'home' | 'remake' | 'prompt_lab' | 'assets' | 'library' | 'canvas' | 'storyboard' | 'studio' | 'editor' | 'extensions' | 'guide'

export type CanvasLaunchIntent = null | 'grid4' | 'camera3d' | 'templates'

export interface ToolFrame {
  time_sec: number
  time_label: string
  url: string
}

export interface RemakeShotItem {
  order_index: number
  time_range: string
  frame_url: string
  original_desc?: string
  shot_type: string
  duration_sec: number
  camera_motion: string
  visual_prompt: string
  dialogue: string
}

export interface RemakeAnalysisResult {
  record_id?: number
  summary: string
  hook_analysis: string
  pacing: string
  duration_sec: number
  frames: ToolFrame[]
  shots: RemakeShotItem[]
}

export interface ReversePromptResult {
  record_id?: number
  prompt: string
  negative_prompt: string
  dimensions: Record<string, string>
  meta?: Record<string, any>
  frames?: ToolFrame[]
}

export interface ViralBreakdownResult {
  record_id?: number
  hook_3s: string
  formula: string
  emotion_curve: string
  reusable_script: string
  segments: { stage: string; timing: string; purpose: string; prompt: string }[]
  frames?: ToolFrame[]
}

export interface ProductScriptResult {
  record_id?: number
  title: string
  cover_idea: string
  full_script: string
  shots: { title: string; duration_sec: number; dialogue: string; visual_prompt: string }[]
}

export interface ToolRecord {
  id: number
  tool_type: 'remake' | 'reverse_prompt' | 'viral_breakdown' | 'product_script'
  title: string
  media_url: string
  input: Record<string, any>
  output: Record<string, any>
  created_at: string
}

export interface JobRun {
  id: string
  project_id: number | null
  job_type: string
  title: string
  status: 'queued' | 'running' | 'paused' | 'completed' | 'failed' | 'cancelled' | 'awaiting_confirm'
  current_step: string
  progress_pct: number
  total_items: number
  done_items: number
  failed_items: number
  retry_count: number
  max_retries: number
  estimated_calls: number
  estimated_cost_cny: number
  cost_limit_cny: number
  model_name: string
  duration_ms: number
  error_message: string
  created_at: string
  updated_at: string
}

export interface JobEstimate {
  project_id: number
  target: string
  estimated_calls: number
  estimated_cost_cny: number
  cost_limit_cny: number
  over_limit: boolean
}

export interface QcReport {
  project_id: number
  status: 'pass' | 'warn' | 'fail'
  checked_at: string
  summary: { total: number; pass: number; warn: number; fail: number; needs_redo: number }
  contact_sheet_url: string
}

export interface AgentSummary {
  project_id: number
  project_name: string
  assets_total: number
  assets_done: number
  shots_total: number
  jobs: JobRun[]
  qc_report: QcReport
  cost_summary: { total_calls: number; failed_calls: number; total_cost_cny: number; cost_limit_cny: number }
}
