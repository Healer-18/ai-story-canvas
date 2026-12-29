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
  error_message: string
}

export type ModelCapability = 'llm' | 'image' | 'video' | 'tts'

export interface ModelConfig {
  id: number
  name: string
  capability: ModelCapability
  provider_type: 'demo' | 'openai_compatible' | 'edge_tts' | 'musetalk_local'
  base_url: string
  has_api_key: boolean
  api_key_masked: string
  model_name: string
  extra: Record<string, any>
  is_default: boolean
}

export interface ModelPreset {
  label: string
  capability: ModelCapability
  provider_type: 'demo' | 'openai_compatible' | 'edge_tts' | 'musetalk_local'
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

export type ActiveView = 'home' | 'assets' | 'library' | 'canvas' | 'storyboard' | 'studio' | 'editor' | 'extensions'

export type CanvasLaunchIntent = null | 'grid4' | 'camera3d' | 'templates'
