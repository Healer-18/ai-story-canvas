import type {
  AgentSummary,
  Asset,
  CanvasGroup,
  Director3DSceneState,
  Director3DShotDetail,
  Director3DTemplate,
  ExportJob,
  ExtensionsInfo,
  FreeCanvasBoard,
  FreeCanvasState,
  JobEstimate,
  JobRun,
  LibraryItem,
  ModelCapability,
  ModelConfig,
  ModelPreset,
  ProductScriptResult,
  Project,
  ProjectDetail,
  QcReport,
  RemakeAnalysisResult,
  RemakeShotItem,
  ReversePromptResult,
  Shot,
  ToolFrame,
  ToolRecord,
  TtsVoice,
  UpdateApplyResult,
  UpdateCheckInfo,
  UpdateStatusInfo,
  ViralBreakdownResult,
  WorkflowTemplate,
} from './types'

async function req<T>(url: string, options?: RequestInit): Promise<T> {
  const slow = options?.method === 'POST' && /generate|lipsync|export/.test(url)
  if (slow) window.dispatchEvent(new CustomEvent('job', { detail: 1 }))
  let res: Response
  try {
    res = await fetch(url, {
      headers: options?.body instanceof FormData ? undefined : { 'Content-Type': 'application/json', ...(options?.headers || {}) },
      ...options,
    })
  } catch {
    throw new Error(slow ? '等待时间太长，页面断开了。后台可能还在生成，过几分钟刷新看看，先别重复点。' : '连不上软件后台，请重新双击启动文件。')
  } finally {
    if (slow) window.dispatchEvent(new CustomEvent('job', { detail: -1 }))
  }
  if (!res.ok) {
    let detail = `请求失败 (${res.status})`
    try {
      const data = await res.json()
      if (data?.detail) detail = String(data.detail)
    } catch {
      // 忽略解析异常
    }
    throw new Error(detail)
  }
  return res.json()
}

// 静态配置列表会话级 Promise 缓存，避免每次切页或打开弹窗重复请求
let _ttsVoicesPromise: Promise<TtsVoice[]> | null = null
let _modelPresetsPromise: Promise<ModelPreset[]> | null = null

export const api = {
  // 项目与剧本
  listProjects: () => req<Project[]>('/api/projects'),
  createProject: (payload: { name: string; script_title?: string; aspect_ratio?: string }) =>
    req<Project>('/api/projects', { method: 'POST', body: JSON.stringify(payload) }),
  getProjectDetail: (id: number) => req<ProjectDetail>(`/api/projects/${id}`),
  updateProject: (id: number, payload: Partial<Project>) =>
    req<Project>(`/api/projects/${id}`, { method: 'PATCH', body: JSON.stringify(payload) }),
  deleteProject: (id: number) => req<{ ok: boolean }>(`/api/projects/${id}`, { method: 'DELETE' }),
  uploadScript: (id: number, file: File) => {
    const fd = new FormData()
    fd.append('file', file)
    return req<{ project: Project; char_count: number }>(`/api/projects/${id}/upload-script`, { method: 'POST', body: fd })
  },
  uploadBgm: (id: number, file: File) => {
    const fd = new FormData()
    fd.append('file', file)
    return req<{ bgm_url: string; project: Project }>(`/api/projects/${id}/upload-bgm`, { method: 'POST', body: fd })
  },
  uploadImage: (projectId: number, file: File) => {
    const fd = new FormData()
    fd.append('file', file)
    return req<{ url: string; filename: string }>(`/api/projects/${projectId}/upload-image`, { method: 'POST', body: fd })
  },
  uploadAudio: (projectId: number, file: File) => {
    const fd = new FormData()
    fd.append('file', file)
    return req<{ url: string; filename: string }>(`/api/projects/${projectId}/upload-audio`, { method: 'POST', body: fd })
  },
  uploadVideo: (projectId: number, file: File) => {
    const fd = new FormData()
    fd.append('file', file)
    return req<{ url: string; filename: string }>(`/api/projects/${projectId}/upload-video`, { method: 'POST', body: fd })
  },
  parseScript: (id: number, payload: { script_text?: string; script_title?: string; model_config_id?: number | null }) =>
    req<ProjectDetail>(`/api/projects/${id}/parse-script`, { method: 'POST', body: JSON.stringify(payload) }),
  confirmStyle: (id: number, payload: { style_name: string; style_prompt?: string; aspect_ratio?: string }) =>
    req<ProjectDetail>(`/api/projects/${id}/confirm-style`, { method: 'POST', body: JSON.stringify(payload) }),
  sendChat: (id: number, payload: { content: string; model_config_id?: number | null }) =>
    req<ProjectDetail>(`/api/projects/${id}/chat`, { method: 'POST', body: JSON.stringify(payload) }),

  // 资产
  createAsset: (projectId: number, payload: Partial<Asset>) =>
    req<Asset>(`/api/projects/${projectId}/assets`, { method: 'POST', body: JSON.stringify(payload) }),
  updateAsset: (id: number, payload: Partial<Asset>) =>
    req<Asset>(`/api/assets/${id}`, { method: 'PATCH', body: JSON.stringify(payload) }),
  deleteAsset: (id: number) => req<{ ok: boolean }>(`/api/assets/${id}`, { method: 'DELETE' }),
  uploadAssetImage: (id: number, file: File) => {
    const fd = new FormData()
    fd.append('file', file)
    return req<Asset>(`/api/assets/${id}/upload-image`, { method: 'POST', body: fd })
  },
  generateAsset: (
    id: number,
    payload: { model_config_id?: number | null; prompt_override?: string; ref_image_url?: string; mode?: string; duration_sec?: number } = {},
  ) => req<Asset>(`/api/assets/${id}/generate`, { method: 'POST', body: JSON.stringify(payload) }),
  generateAssetTurnaround: (
    id: number,
    payload: { model_config_id?: number | null; prompt_override?: string } = {},
  ) => req<Asset>(`/api/assets/${id}/generate-turnaround`, { method: 'POST', body: JSON.stringify(payload) }),
  selectAssetHistory: (id: number, url: string) =>
    req<Asset>(`/api/assets/${id}/select-history`, { method: 'POST', body: JSON.stringify({ url, kind: 'image' }) }),
  listTtsVoices: () => {
    if (!_ttsVoicesPromise) {
      _ttsVoicesPromise = req<TtsVoice[]>('/api/tts/voices').catch((err) => {
        _ttsVoicesPromise = null
        throw err
      })
    }
    return _ttsVoicesPromise
  },
  previewTts: (payload: { text: string; voice_name?: string; speed?: number; model_config_id?: number | null }) =>
    req<{ url: string; duration_sec: number }>('/api/tts/preview', { method: 'POST', body: JSON.stringify(payload) }),
  uploadAssetVoice: (id: number, file: File) => {
    const fd = new FormData()
    fd.append('file', file)
    return req<Asset>(`/api/assets/${id}/upload-voice`, { method: 'POST', body: fd })
  },
  uploadShotAudio: (id: number, file: File) => {
    const fd = new FormData()
    fd.append('file', file)
    return req<Shot>(`/api/shots/${id}/upload-audio`, { method: 'POST', body: fd })
  },
  uploadShotTailImage: (id: number, file: File) => {
    const fd = new FormData()
    fd.append('file', file)
    return req<Shot>(`/api/shots/${id}/upload-tail-image`, { method: 'POST', body: fd })
  },

  // 分镜
  createShot: (projectId: number, payload: Partial<Shot>) =>
    req<Shot>(`/api/projects/${projectId}/shots`, { method: 'POST', body: JSON.stringify(payload) }),
  updateShot: (id: number, payload: Partial<Shot>) =>
    req<Shot>(`/api/shots/${id}`, { method: 'PATCH', body: JSON.stringify(payload) }),
  deleteShot: (id: number) => req<{ ok: boolean }>(`/api/shots/${id}`, { method: 'DELETE' }),
  reorderShots: (projectId: number, shot_ids: number[]) =>
    req<Shot[]>(`/api/projects/${projectId}/shots/reorder`, { method: 'POST', body: JSON.stringify({ shot_ids }) }),
  selectShotHistory: (id: number, url: string, kind: 'image' | 'video') =>
    req<Shot>(`/api/shots/${id}/select-history`, { method: 'POST', body: JSON.stringify({ url, kind }) }),
  usePrevShotTail: (id: number) =>
    req<Shot>(`/api/shots/${id}/use-prev-tail`, { method: 'POST' }),
  generateShotImage: (
    id: number,
    payload: { model_config_id?: number | null; prompt_override?: string; ref_image_url?: string; mode?: string } = {},
  ) => req<Shot>(`/api/shots/${id}/generate-image`, { method: 'POST', body: JSON.stringify(payload) }),
  generateShotVideo: (
    id: number,
    payload: { model_config_id?: number | null; prompt_override?: string; ref_image_url?: string; mode?: string; duration_sec?: number } = {},
  ) => req<Shot>(`/api/shots/${id}/generate-video`, { method: 'POST', body: JSON.stringify(payload) }),
  generateShotAudio: (id: number, payload: { model_config_id?: number | null } = {}) =>
    req<Shot>(`/api/shots/${id}/generate-audio`, { method: 'POST', body: JSON.stringify(payload) }),
  lipsyncShot: (id: number, payload: { fps?: number; batch_size?: number; tts_model_config_id?: number | null } = {}) =>
    req<Shot>(`/api/shots/${id}/lipsync`, { method: 'POST', body: JSON.stringify(payload) }),
  musetalkStatus: () =>
    req<{ ready: boolean; root: string; python_exists: boolean; weights_exists: boolean; ffmpeg_exists: boolean; message: string }>('/api/musetalk/status'),
  studioLipsync: (payload: {
    project_id: number
    title: string
    visual_url: string
    audio_url: string
    dialogue_text: string
    fps?: number
    batch_size?: number
    save_to_assets: boolean
    tts_model_config_id?: number | null
  }) => req<{ kind: 'video'; url: string; asset: Asset | null; model_used: string }>('/api/studio/lipsync', { method: 'POST', body: JSON.stringify(payload) }),

  // 批量与自由创作台
  batchGenerate: (
    projectId: number,
    payload: { target: string; asset_types?: string[]; model_config_id?: number | null; only_missing?: boolean },
  ) =>
    req<{ ok_count: number; fail_count: number; errors: string[] }>(`/api/projects/${projectId}/batch-generate`, {
      method: 'POST',
      body: JSON.stringify(payload),
    }),
  studioGenerate: (payload: {
    project_id: number
    mode: 'text_to_image' | 'image_to_image' | 'text_to_video' | 'image_to_video'
    prompt: string
    title: string
    aspect_ratio: string
    duration_sec: number
    ref_image_url: string
    model_config_id?: number | null
    save_to_assets: boolean
    use_project_style: boolean
  }) =>
    req<{ kind: 'image' | 'video'; url: string; asset: Asset | null; model_used: string }>('/api/studio/generate', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  // 多模型中心
  listModels: () => req<ModelConfig[]>('/api/models'),
  listModelPresets: () => {
    if (!_modelPresetsPromise) {
      _modelPresetsPromise = req<ModelPreset[]>('/api/models/presets').catch((err) => {
        _modelPresetsPromise = null
        throw err
      })
    }
    return _modelPresetsPromise
  },
  createModel: (payload: any) => req<ModelConfig>('/api/models', { method: 'POST', body: JSON.stringify(payload) }),
  updateModel: (id: number, payload: any) => req<ModelConfig>(`/api/models/${id}`, { method: 'PATCH', body: JSON.stringify(payload) }),
  setDefaultModel: (id: number) => req<ModelConfig>(`/api/models/${id}/set-default`, { method: 'POST' }),
  deleteModel: (id: number) => req<{ ok: boolean }>(`/api/models/${id}`, { method: 'DELETE' }),
  testModel: (id: number) => req<{ ok: boolean; message: string }>(`/api/models/${id}/test`, { method: 'POST' }),
  discoverModels: (payload: { base_url: string; api_key: string }) =>
    req<{ ok: boolean; models: { id: string; capability: ModelCapability }[]; count: number; message: string }>('/api/models/discover', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  // 画布同步与 LibTV 融合编排
  getCanvas: (projectId: number) => req<{ nodes: any[]; edges: any[]; groups?: CanvasGroup[] }>(`/api/projects/${projectId}/canvas`),
  saveCanvasPositions: (projectId: number, positions: Record<string, { x: number; y: number }>) =>
    req<{ ok: boolean }>(`/api/projects/${projectId}/canvas/positions`, { method: 'POST', body: JSON.stringify({ positions }) }),
  resetCanvasLayout: (projectId: number) =>
    req<{ ok: boolean }>(`/api/projects/${projectId}/canvas/reset-layout`, { method: 'POST' }),
  createCanvasEdge: (projectId: number, source: string, target: string) =>
    req<{ ok: boolean; edge: any }>(`/api/projects/${projectId}/canvas/edges`, { method: 'POST', body: JSON.stringify({ source, target }) }),
  deleteCanvasEdge: (projectId: number, edge_id: string) =>
    req<{ ok: boolean }>(`/api/projects/${projectId}/canvas/edges/delete`, { method: 'POST', body: JSON.stringify({ edge_id }) }),
  createQuickCanvasNode: (
    projectId: number,
    payload: { asset_type: string; name?: string; prompt?: string; x: number; y: number },
  ) => req<{ node_id: string; asset?: Asset; shot?: Shot }>(`/api/projects/${projectId}/canvas/quick-node`, { method: 'POST', body: JSON.stringify(payload) }),
  dropFileToCanvas: (projectId: number, file: File, x: number, y: number) => {
    const fd = new FormData()
    fd.append('file', file)
    fd.append('x', String(x))
    fd.append('y', String(y))
    return req<{ node_id: string; asset: Asset }>(`/api/projects/${projectId}/canvas/drop-file`, { method: 'POST', body: fd })
  },
  saveCanvasGroups: (projectId: number, groups: CanvasGroup[]) =>
    req<{ ok: boolean; groups: CanvasGroup[] }>(`/api/projects/${projectId}/canvas/groups`, { method: 'POST', body: JSON.stringify({ groups }) }),
  runCanvasDownstream: (projectId: number, start_node_id: string, model_config_id?: number | null) =>
    req<{ ok: boolean; executed_count: number; failed_count: number; executed: string[]; errors: string[] }>(
      `/api/projects/${projectId}/canvas/run-downstream`,
      { method: 'POST', body: JSON.stringify({ start_node_id, model_config_id: model_config_id ?? null }) },
    ),
  generateCanvasGrid: (
    projectId: number,
    payload: {
      prompt?: string
      title?: string
      grid_size?: 4 | 9
      ref_image_url?: string
      ref_image_urls?: string[]
      model_config_id?: number | null
      source_node_id?: string | null
      target_asset_id?: number | null
      canvas_x?: number
      canvas_y?: number
    },
  ) => req<{ node_id: string; asset: Asset }>(`/api/projects/${projectId}/canvas/grid-generate`, { method: 'POST', body: JSON.stringify(payload) }),
  splitCanvasGrid: (projectId: number, assetId: number, payload: { grid_size: number; cell_index: number; target_shot_id?: number | null }) =>
    req<{ kind: string; node_id?: string; url: string; asset?: Asset; shot?: Shot }>(
      `/api/projects/${projectId}/canvas/split-grid/${assetId}`,
      { method: 'POST', body: JSON.stringify(payload) },
    ),
  extrapolateCanvasFrame: (
    projectId: number,
    payload: {
      source_image_url: string
      direction: 'next_3s' | 'prev_3s' | 'reverse_angle'
      prompt?: string
      model_config_id?: number | null
      source_node_id?: string | null
      canvas_x?: number
      canvas_y?: number
    },
  ) => req<{ node_id: string; asset: Asset }>(`/api/projects/${projectId}/canvas/extrapolate`, { method: 'POST', body: JSON.stringify(payload) }),
  listWorkflowTemplates: () => req<WorkflowTemplate[]>('/api/canvas/templates'),
  createWorkflowTemplate: (payload: { name: string; description?: string; category?: string; nodes: any[]; edges: any[] }) =>
    req<WorkflowTemplate>('/api/canvas/templates', { method: 'POST', body: JSON.stringify(payload) }),
  deleteWorkflowTemplate: (id: number) => req<{ ok: boolean }>(`/api/canvas/templates/${id}`, { method: 'DELETE' }),
  applyWorkflowTemplate: (projectId: number, templateId: number) =>
    req<{ ok: boolean; group_id: string; created_count: number; focus?: { x: number; y: number } }>(
      `/api/projects/${projectId}/canvas/templates/${templateId}/apply`,
      { method: 'POST' },
    ),
  getFreeCanvas: (projectId: number) => req<FreeCanvasState>(`/api/projects/${projectId}/canvas/free`),
  saveFreeCanvas: (projectId: number, payload: { active_board_id: string; boards: FreeCanvasBoard[] }) =>
    req<{ ok: boolean } & FreeCanvasState>(`/api/projects/${projectId}/canvas/free`, { method: 'PUT', body: JSON.stringify(payload) }),
  writebackCanvasToShot: (projectId: number, payload: { source_node_id: string; target_shot_id: number; slot: 'image' | 'tail' | 'video' }) =>
    req<{ ok: boolean; slot: string; shot: Shot }>(`/api/projects/${projectId}/canvas/writeback-shot`, { method: 'POST', body: JSON.stringify(payload) }),
  listCanvasSnapshots: (projectId: number) =>
    req<{ id: string; created_at: string; reason: string; asset_count: number; shot_count: number }[]>(`/api/projects/${projectId}/canvas/snapshots`),
  restoreCanvasSnapshot: (projectId: number, snapshot_id = 'latest') =>
    req<{ ok: boolean; restored_reason: string; restored_at: string; restored_assets: number; restored_shots: number }>(
      `/api/projects/${projectId}/canvas/snapshots/restore`,
      { method: 'POST', body: JSON.stringify({ snapshot_id }) },
    ),
  continueCanvasTail: (
    projectId: number,
    payload: { source_node_id: string; count: number; prompt?: string; model_config_id?: number | null; auto_video?: boolean },
  ) =>
    req<{ ok: boolean; created_count: number; shots: Shot[] }>(`/api/projects/${projectId}/canvas/continue-tail`, {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  // 网络自动探测与脱敏诊断
  getSystemDiagnostics: () =>
    req<{
      version: string
      platform: string
      proxy: { detected: boolean; proxy_url: string; source: string; message: string }
      ffmpeg_ready: boolean
      musetalk_ready: boolean
      text: string
    }>('/api/system/diagnostics'),
  detectSystemProxy: () =>
    req<{ detected: boolean; proxy_url: string; source: string; message: string }>('/api/system/detect-proxy', { method: 'POST' }),
  exportSystemLogs: () =>
    req<{ version: string; cors_wildcard_warning: boolean; model_failure_stats: Record<string, { calls: number; failed: number; last_error: string }>; recent_log: string }>(
      '/api/system/logs/export',
    ),

  // 智能体编排、统一任务与逐镜验收
  getAgentSummary: (projectId: number) => req<AgentSummary>(`/api/agent/projects/${projectId}/summary`),
  agentAutopilot: (payload: {
    prompt: string
    project_name?: string
    cost_limit_cny?: number
    confirm_over_limit?: boolean
  }) =>
    req<{ ok: boolean; status: string; project_id: number; job_id?: string; estimate?: JobEstimate; qc?: QcReport; message?: string }>(
      '/api/agent/autopilot',
      { method: 'POST', body: JSON.stringify(payload) },
    ),
  agentSchedule: (payload: { project_id: number; target?: string; only_missing?: boolean; cost_limit_cny?: number; confirm_over_limit?: boolean }) =>
    req<JobRun>('/api/agent/schedule', { method: 'POST', body: JSON.stringify(payload) }),
  agentVerify: (projectId: number, staticThreshold = 1.5) =>
    req<QcReport>(`/api/agent/verify?project_id=${projectId}&static_threshold=${staticThreshold}`, { method: 'POST' }),
  qcRetryFailed: (projectId: number) => req<JobRun>(`/api/projects/${projectId}/qc/retry-failed`, { method: 'POST' }),
  cancelJob: (jobId: string) => req<JobRun>(`/api/jobs/${jobId}/cancel`, { method: 'POST' }),
  pauseJob: (jobId: string) => req<JobRun>(`/api/jobs/${jobId}/pause`, { method: 'POST' }),
  resumeJob: (jobId: string, confirmOverLimit = false) =>
    req<JobRun>(`/api/jobs/${jobId}/resume`, { method: 'POST', body: JSON.stringify({ confirm_over_limit: confirmOverLimit }) }),

  // 3D 导演台（场景编辑、快照落库、跨镜复用、模板资产库与构图导出回填）
  listDirector3DTemplates: () =>
    req<{ builtin: Director3DTemplate[]; custom: Director3DTemplate[]; shot_sizes: string[] }>('/api/director3d/templates'),
  saveDirector3DTemplate: (payload: { name: string; description?: string; tags?: string; state: Director3DSceneState }) =>
    req<{ ok: boolean; template: LibraryItem; state: Director3DSceneState }>('/api/director3d/templates', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),
  deleteDirector3DTemplate: (libraryItemId: number) =>
    req<{ ok: boolean }>(`/api/director3d/templates/${libraryItemId}`, { method: 'DELETE' }),
  getShotDirector3D: (shotId: number) => req<Director3DShotDetail>(`/api/director3d/shots/${shotId}`),
  saveShotDirector3D: (shotId: number, state: Director3DSceneState) =>
    req<{ ok: boolean; shot_id: number; state: Director3DSceneState; composition_prompt: string; motion_prompt: string }>(
      `/api/director3d/shots/${shotId}`,
      { method: 'PUT', body: JSON.stringify({ state }) },
    ),
  exportShotDirector3D: (
    shotId: number,
    payload: { state?: Director3DSceneState; mode?: 'both' | 'prompt_only' | 'ref_only'; ref_image_base64?: string },
  ) =>
    req<{
      ok: boolean
      shot: Shot
      state: Director3DSceneState
      export_mode: string
      composition_source: string
      composition_prompt: string
      motion_prompt: string
      ref_image_url: string
    }>(`/api/director3d/shots/${shotId}/export`, { method: 'POST', body: JSON.stringify(payload) }),
  copyShotDirector3D: (shotId: number, targetShotId: number, keepTargetCamera = true) =>
    req<{ ok: boolean; source_shot_id: number; target_shot_id: number; state: Director3DSceneState }>(
      `/api/director3d/shots/${shotId}/copy-to/${targetShotId}`,
      { method: 'POST', body: JSON.stringify({ keep_target_camera: keepTargetCamera }) },
    ),

  // 一键成片导出
  createExport: (
    projectId: number,
    payload: {
      resolution: string
      burn_subtitles: boolean
      subtitle_style?: string
      subtitle_position?: string
      subtitle_font_size?: number
      transition: string
      bgm_volume: number
      shot_ids?: number[]
      keep_original_audio?: boolean
      original_audio_volume?: number
    },
  ) => req<ExportJob>(`/api/projects/${projectId}/export`, { method: 'POST', body: JSON.stringify(payload) }),

  // 跨项目全局公共素材库
  listLibrary: (assetType?: string) =>
    req<LibraryItem[]>(assetType && assetType !== 'all' ? `/api/library?asset_type=${encodeURIComponent(assetType)}` : '/api/library'),
  createLibraryItem: (payload: Partial<LibraryItem>) =>
    req<LibraryItem>('/api/library', { method: 'POST', body: JSON.stringify(payload) }),
  uploadLibraryFile: (file: File, opts: { asset_type?: string; name?: string; tags?: string; description?: string; prompt?: string } = {}) => {
    const fd = new FormData()
    fd.append('file', file)
    if (opts.asset_type) fd.append('asset_type', opts.asset_type)
    if (opts.name) fd.append('name', opts.name)
    if (opts.tags) fd.append('tags', opts.tags)
    if (opts.description) fd.append('description', opts.description)
    if (opts.prompt) fd.append('prompt', opts.prompt)
    return req<LibraryItem>('/api/library/upload', { method: 'POST', body: fd })
  },
  saveAssetToLibrary: (assetId: number) =>
    req<{ updated: boolean; item: LibraryItem }>(`/api/library/from-asset/${assetId}`, { method: 'POST' }),
  importLibraryToProject: (itemId: number, projectId: number) =>
    req<Asset>(`/api/library/${itemId}/import-to/${projectId}`, { method: 'POST' }),
  updateLibraryItem: (itemId: number, payload: Partial<LibraryItem>) =>
    req<LibraryItem>(`/api/library/${itemId}`, { method: 'PATCH', body: JSON.stringify(payload) }),
  uploadLibraryItemImage: (itemId: number, file: File) => {
    const fd = new FormData()
    fd.append('file', file)
    return req<LibraryItem>(`/api/library/${itemId}/upload-image`, { method: 'POST', body: fd })
  },
  deleteLibraryItem: (itemId: number) => req<{ ok: boolean }>(`/api/library/${itemId}`, { method: 'DELETE' }),
  seedStarterPack: () =>
    req<{ ok: boolean; added_library: number; added_templates: number; total_library: number }>('/api/library/seed-starter', { method: 'POST' }),

  // 健康检查、扩展中心与纯覆盖自动更新
  health: () => req<{ status: string; version?: string; ffmpeg?: string }>('/api/health'),
  getExtensionsInfo: () => req<ExtensionsInfo>('/api/extensions/info'),
  checkUpdate: (force = false) => req<UpdateCheckInfo>(`/api/updater/check${force ? '?force=true' : ''}`),
  getUpdaterStatus: () => req<UpdateStatusInfo>('/api/updater/status'),
  setUpdaterPrefs: (auto_update: boolean) =>
    req<{ ok: boolean; auto_update: boolean }>('/api/updater/prefs', { method: 'POST', body: JSON.stringify({ auto_update }) }),
  applyUpdate: (download_url?: string) =>
    req<UpdateApplyResult>('/api/updater/apply', {
      method: 'POST',
      body: JSON.stringify({ download_url: download_url || undefined, auto_restart: true }),
    }),

  // 爆款复刻与提示词生成器
  listToolRecords: (toolType?: string) =>
    req<ToolRecord[]>(toolType ? `/api/tools/records?tool_type=${encodeURIComponent(toolType)}` : '/api/tools/records'),
  deleteToolRecord: (id: number) => req<{ ok: boolean }>(`/api/tools/records/${id}`, { method: 'DELETE' }),
  uploadToolMedia: (file: File) => {
    const fd = new FormData()
    fd.append('file', file)
    return req<{ url: string; kind: 'image' | 'video'; filename: string; duration_sec: number; width: number; height: number; frames: ToolFrame[] }>(
      '/api/tools/upload-media',
      { method: 'POST', body: fd },
    )
  },
  analyzeRemake: (payload: {
    video_url: string
    mode: 'structure' | 'replace' | 'advanced'
    product_name: string
    selling_points: string
    product_image_url?: string
    model_config_id?: number | null
  }) => req<RemakeAnalysisResult>('/api/tools/remake/analyze', { method: 'POST', body: JSON.stringify(payload) }),
  applyRemakeToProject: (payload: {
    project_id: number
    new_project_name?: string
    product_name?: string
    product_image_url?: string
    shots: RemakeShotItem[]
  }) =>
    req<{ ok: boolean; project_id: number; project_name: string; shot_count: number }>('/api/tools/remake/apply-to-project', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),
  reversePrompt: (payload: {
    media_url: string
    media_kind: 'image' | 'video'
    language: 'zh' | 'en' | 'both'
    focus?: string
    model_config_id?: number | null
  }) => req<ReversePromptResult>('/api/tools/prompt/reverse', { method: 'POST', body: JSON.stringify(payload) }),
  breakdownViral: (payload: { video_url?: string; script_text?: string; model_config_id?: number | null }) =>
    req<ViralBreakdownResult>('/api/tools/prompt/viral-breakdown', { method: 'POST', body: JSON.stringify(payload) }),
  generateProductScript: (payload: {
    product_name: string
    target_audience?: string
    selling_points?: string
    style?: string
    duration_sec?: number
    language?: string
    model_config_id?: number | null
  }) => req<ProductScriptResult>('/api/tools/prompt/product-script', { method: 'POST', body: JSON.stringify(payload) }),
}
