import React, { useEffect, useRef, useState } from 'react'
import {
  ArrowRight,
  Film,
  FolderOpen,
  History,
  Image as ImageIcon,
  Loader2,
  Plus,
  Sparkles,
  Trash2,
  Upload,
  X,
} from 'lucide-react'
import { api } from '../api'
import type {
  ActiveView,
  Asset,
  LibraryItem,
  ModelConfig,
  RemakeAnalysisResult,
  RemakeShotItem,
  ToolRecord,
} from '../types'

interface Props {
  projectId: number | null
  projectName: string
  assets: Asset[]
  libraryItems: LibraryItem[]
  models: ModelConfig[]
  onProjectChanged: (newProjectId: number) => Promise<void>
  onSwitchView: (view: ActiveView) => void
  onToast: (text: string, isErr?: boolean) => void
}

const MODE_OPTIONS = [
  { id: 'structure' as const, label: '结构复刻', desc: '照原片镜头节奏与景别重新拍一条，画面和台词换成你的商品。' },
  { id: 'replace' as const, label: '替换元素', desc: '保留场景构图与动作逻辑，重点替换主体商品与核心卖点。' },
  { id: 'advanced' as const, label: '高级替换', desc: '升级黄金 3 秒情绪钩子、运镜张力与收口转化话术。' },
]

export const RemakeView: React.FC<Props> = ({
  projectId,
  projectName,
  assets,
  libraryItems,
  models,
  onProjectChanged,
  onSwitchView,
  onToast,
}) => {
  const [videoUrl, setVideoUrl] = useState('')
  const [videoName, setVideoName] = useState('')
  const [mode, setMode] = useState<'structure' | 'replace' | 'advanced'>('structure')
  const [productName, setProductName] = useState('')
  const [sellingPoints, setSellingPoints] = useState('')
  const [productImageUrl, setProductImageUrl] = useState('')
  const [modelId, setModelId] = useState('')
  const [uploading, setUploading] = useState(false)
  const [analyzing, setAnalyzing] = useState(false)
  const [applying, setApplying] = useState(false)
  const [result, setResult] = useState<RemakeAnalysisResult | null>(null)
  const [editableShots, setEditableShots] = useState<RemakeShotItem[]>([])
  const [pickerOpen, setPickerOpen] = useState(false)
  const [historyOpen, setHistoryOpen] = useState(false)
  const [records, setRecords] = useState<ToolRecord[]>([])
  const vidRef = useRef<HTMLInputElement | null>(null)
  const imgRef = useRef<HTMLInputElement | null>(null)

  const llmModels = models.filter((m) => m.capability === 'llm')

  const loadRecords = async () => {
    try {
      const list = await api.listToolRecords('remake')
      setRecords(list)
    } catch {
      // 忽略
    }
  }

  useEffect(() => {
    loadRecords()
  }, [])

  const handleUploadVideo = async (file: File) => {
    setUploading(true)
    try {
      const res = await api.uploadToolMedia(file)
      if (res.kind !== 'video') {
        onToast('请上传视频文件（mp4 / mov / webm）', true)
        return
      }
      setVideoUrl(res.url)
      setVideoName(res.filename)
      onToast(`原片已上传（${res.duration_sec ? `${res.duration_sec}s · ` : ''}已抽取 ${res.frames.length} 帧）`)
    } catch (err: any) {
      onToast(err.message || '上传视频失败', true)
    } finally {
      setUploading(false)
    }
  }

  const handleUploadProductImg = async (file: File) => {
    try {
      const res = await api.uploadToolMedia(file)
      if (res.kind !== 'image') return onToast('请上传商品参考图片', true)
      setProductImageUrl(res.url)
      onToast('商品参考图已就绪')
    } catch (err: any) {
      onToast(err.message || '上传失败', true)
    }
  }

  const handleAnalyze = async () => {
    if (!videoUrl) return onToast('请先上传或选择一段原片视频', true)
    setAnalyzing(true)
    try {
      const res = await api.analyzeRemake({
        video_url: videoUrl,
        mode,
        product_name: productName.trim(),
        selling_points: sellingPoints.trim(),
        product_image_url: productImageUrl,
        model_config_id: modelId ? Number(modelId) : null,
      })
      setResult(res)
      setEditableShots(res.shots || [])
      await loadRecords()
      onToast(`已完成拆解，生成 ${res.shots.length} 个可编辑复刻分镜`)
    } catch (err: any) {
      onToast(err.message || '拆解失败', true)
    } finally {
      setAnalyzing(false)
    }
  }

  const handleApply = async (createNew: boolean) => {
    if (!editableShots.length) return
    setApplying(true)
    try {
      const targetPid = createNew ? 0 : (projectId || 0)
      const res = await api.applyRemakeToProject({
        project_id: targetPid,
        new_project_name: createNew ? `复刻·${productName.trim() || '新短剧'}` : '',
        product_name: productName.trim(),
        product_image_url: productImageUrl,
        shots: editableShots,
      })
      await onProjectChanged(res.project_id)
      onToast(`已将 ${res.shot_count} 个复刻镜头导入「${res.project_name}」分镜台`)
      onSwitchView('storyboard')
    } catch (err: any) {
      onToast(err.message || '导入分镜台失败', true)
    } finally {
      setApplying(false)
    }
  }

  const updateShot = (idx: number, patch: Partial<RemakeShotItem>) => {
    setEditableShots((prev) => prev.map((s, i) => (i === idx ? { ...s, ...patch } : s)))
  }

  const videoCandidates = [
    ...assets.filter((a) => a.media_url && a.asset_type === 'video').map((a) => ({ label: a.name, sub: '项目资产', url: a.media_url })),
    ...libraryItems.filter((it) => it.media_url && it.asset_type === 'video').map((it) => ({ label: it.name, sub: '公共素材库', url: it.media_url })),
  ]

  const currentModeDesc = MODE_OPTIONS.find((m) => m.id === mode)?.desc || ''

  return (
    <div className="flex h-full overflow-hidden">
      <input
        ref={vidRef}
        type="file"
        accept="video/*"
        className="hidden"
        onChange={(e) => {
          const f = e.target.files?.[0]
          if (f) handleUploadVideo(f)
          e.target.value = ''
        }}
      />
      <input
        ref={imgRef}
        type="file"
        accept="image/*"
        className="hidden"
        onChange={(e) => {
          const f = e.target.files?.[0]
          if (f) handleUploadProductImg(f)
          e.target.value = ''
        }}
      />

      {/* 左栏：原片与商品配置控制台 */}
      <aside className="flex w-full max-w-[350px] shrink-0 flex-col overflow-y-auto border-r border-line p-5 space-y-5" style={{ background: 'var(--xm-topbar)' }}>
        <div className="flex items-center justify-between">
          <div>
            <h1 className="text-lg font-semibold tracking-tight text-white">爆款复刻</h1>
            <p className="mt-0.5 text-xs text-gray-400">拆解爆款节奏，一键换成你的商品</p>
          </div>
          <button
            onClick={() => {
              setHistoryOpen((v) => !v)
              loadRecords()
            }}
            className="inline-flex items-center gap-1 rounded-full border border-line bg-white/[0.04] px-2.5 py-1 text-xs text-gray-300 transition hover:border-lineLight hover:text-white"
          >
            <History className="h-3.5 w-3.5" /> 复刻记录
          </button>
        </div>

        {/* 原片上传区 */}
        <div className="space-y-2.5">
          <div className="text-xs font-semibold text-white">原片</div>
          <div
            onDragOver={(e) => e.preventDefault()}
            onDrop={(e) => {
              e.preventDefault()
              const f = e.dataTransfer.files?.[0]
              if (f) handleUploadVideo(f)
            }}
            onClick={() => vidRef.current?.click()}
            className="glass-card flex cursor-pointer flex-col items-center justify-center gap-2 rounded-2xl border border-dashed border-lineLight px-4 py-5 text-center transition hover:bg-white/[0.03]"
          >
            {uploading ? (
              <Loader2 className="h-6 w-6 animate-spin text-sky-400" />
            ) : videoUrl ? (
              <video src={videoUrl} className="max-h-36 w-full rounded-xl bg-black object-contain" controls onClick={(e) => e.stopPropagation()} />
            ) : (
              <Upload className="h-6 w-6 text-gray-400" />
            )}
            <div className="text-xs font-medium text-white">
              {uploading ? '正在上传并抽帧...' : videoUrl ? (videoName || '已选择原片，点击更换') : '拖放爆款视频，或点击上传'}
            </div>
            <div className="text-[11px] text-gray-500">支持 mp4 / mov / webm · 最大 100MB</div>
          </div>

          <button
            onClick={() => setPickerOpen(true)}
            className="flex w-full items-center justify-center gap-1.5 rounded-xl border border-line bg-white/[0.03] py-2 text-xs text-gray-200 transition hover:border-lineLight hover:text-white"
          >
            <FolderOpen className="h-3.5 w-3.5" /> 从资产库 / 素材库选择视频
          </button>
        </div>

        {/* 复刻方式 */}
        <div className="space-y-2">
          <div className="text-xs font-semibold text-white">复刻方式</div>
          <div className="grid grid-cols-3 gap-1 rounded-xl border border-line bg-white/[0.03] p-0.5 text-xs">
            {MODE_OPTIONS.map((m) => (
              <button
                key={m.id}
                onClick={() => setMode(m.id)}
                className={`rounded-lg py-1.5 transition ${mode === m.id ? 'theme-pill-active' : 'theme-pill-idle'}`}
              >
                {m.label}
              </button>
            ))}
          </div>
          <p className="text-xs leading-relaxed text-gray-400">{currentModeDesc}</p>
        </div>

        {/* 我的商品 */}
        <div className="space-y-3">
          <div className="text-xs font-semibold text-white">我的商品 / 主题</div>
          <div className="space-y-1.5">
            <label className="text-xs text-gray-400">商品名</label>
            <input
              value={productName}
              onChange={(e) => setProductName(e.target.value)}
              placeholder="例如：保湿面霜 / 便携咖啡杯"
              className="w-full rounded-xl border border-line bg-[#0b0e16] px-3 py-2 text-xs text-white outline-none focus:border-lineLight"
            />
          </div>
          <div className="space-y-1.5">
            <label className="text-xs text-gray-400">卖点（一行一个，写真实特点）</label>
            <textarea
              rows={3}
              value={sellingPoints}
              onChange={(e) => setSellingPoints(e.target.value)}
              placeholder={'24 小时锁水保湿\n敏感肌可用不刺激\n轻薄吸收不黏腻'}
              className="w-full resize-none rounded-xl border border-line bg-[#0b0e16] px-3 py-2 text-xs leading-relaxed text-white outline-none focus:border-lineLight"
            />
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => imgRef.current?.click()}
              className="inline-flex flex-1 items-center justify-center gap-1.5 rounded-xl border border-line bg-white/[0.03] py-2 text-xs text-gray-200 transition hover:border-lineLight"
            >
              <ImageIcon className="h-3.5 w-3.5" /> {productImageUrl ? '更换商品图' : '上传商品参考图（可选）'}
            </button>
            {productImageUrl && (
              <img src={productImageUrl} alt="商品" className="h-9 w-9 rounded-lg border border-line object-cover" />
            )}
          </div>
          {llmModels.length > 0 && (
            <select
              value={modelId}
              onChange={(e) => setModelId(e.target.value)}
              className="w-full rounded-xl border border-line bg-[#0b0e16] px-3 py-2 text-xs text-gray-200 outline-none"
            >
              <option value="">拆解模型：跟随默认</option>
              {llmModels.map((m) => (
                <option key={m.id} value={String(m.id)}>
                  {m.name}
                </option>
              ))}
            </select>
          )}
        </div>

        <button
          disabled={analyzing || !videoUrl}
          onClick={handleAnalyze}
          className="btn-aurora mt-auto flex w-full items-center justify-center gap-1.5 rounded-full py-2.5 text-xs font-semibold"
        >
          {analyzing ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Sparkles className="h-3.5 w-3.5" />}
          {analyzing ? '正在抽帧并拆解...' : '开始拆解'}
        </button>
      </aside>

      {/* 右栏：拆解结果与镜头编辑工作台 */}
      <main className="relative flex-1 overflow-y-auto p-6 md:p-8">
        {!result ? (
          <div className="flex h-full min-h-[420px] flex-col items-center justify-center text-center">
            <div className="glass-card flex h-12 w-12 items-center justify-center rounded-2xl text-sky-400">
              <Film className="h-5 w-5" />
            </div>
            <h2 className="mt-4 text-base font-semibold text-white">照着一条爆款，做出你自己的短片</h2>
            <ol className="mt-3 space-y-1.5 text-xs text-gray-400">
              <li>1. 在左侧上传一条参考视频，自动抽取关键帧并拆出镜头结构</li>
              <li>2. 填写你的商品与核心卖点，逐镜替换为你的画面提示词与台词</li>
              <li>3. 点击一键导入分镜台，批量出图、配音、合成成片并与原片对比</li>
            </ol>
          </div>
        ) : (
          <div className="mx-auto max-w-4xl space-y-5 pb-10">
            {/* 顶部总览与一键导入 */}
            <div className="glass-card rounded-2xl p-5 space-y-3">
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div className="space-y-1">
                  <div className="text-sm font-semibold text-white">拆解总览（{editableShots.length} 个复刻分镜）</div>
                  <p className="text-xs leading-relaxed text-gray-300">{result.summary}</p>
                </div>
                <div className="flex flex-wrap items-center gap-2 text-xs">
                  <button
                    disabled={applying}
                    onClick={() => handleApply(false)}
                    className="rounded-full border border-line bg-white/[0.06] px-3.5 py-1.5 font-medium text-white transition hover:border-lineLight disabled:opacity-50"
                  >
                    导入「{projectName || '当前项目'}」
                  </button>
                  <button
                    disabled={applying}
                    onClick={() => handleApply(true)}
                    className="btn-aurora inline-flex items-center gap-1 rounded-full px-4 py-1.5 font-semibold"
                  >
                    <Plus className="h-3.5 w-3.5" /> 新建项目并导入
                    <ArrowRight className="h-3.5 w-3.5" />
                  </button>
                </div>
              </div>
              <div className="grid grid-cols-1 gap-2.5 pt-1 md:grid-cols-2 text-xs">
                <div className="rounded-xl border border-line bg-white/[0.03] p-3">
                  <div className="font-medium text-white">前 3 秒钩子解析</div>
                  <div className="mt-1 text-gray-400">{result.hook_analysis}</div>
                </div>
                <div className="rounded-xl border border-line bg-white/[0.03] p-3">
                  <div className="font-medium text-white">节奏与时长</div>
                  <div className="mt-1 text-gray-400">{result.pacing}</div>
                </div>
              </div>
            </div>

            {/* 逐镜可编辑复刻表 */}
            <div className="space-y-3">
              {editableShots.map((sh, idx) => (
                <div key={idx} className="glass-card grid grid-cols-1 gap-4 rounded-2xl p-4 md:grid-cols-[160px_1fr]">
                  <div className="space-y-1.5">
                    <div className="relative aspect-[9/12] overflow-hidden rounded-xl border border-line bg-black/40">
                      {sh.frame_url ? (
                        <img src={sh.frame_url} alt={sh.time_range} className="h-full w-full object-cover" />
                      ) : (
                        <div className="flex h-full items-center justify-center text-xs text-gray-500">原片关键帧</div>
                      )}
                      <span className="poster-keep-white absolute left-2 top-2 rounded-md bg-black/65 px-1.5 py-0.5 font-mono text-[10px]">
                        {sh.time_range || `镜 ${idx + 1}`}
                      </span>
                    </div>
                    <div className="text-[11px] text-gray-400">{sh.shot_type} · {sh.camera_motion} · {sh.duration_sec}s</div>
                  </div>
                  <div className="space-y-2.5 text-xs">
                    {sh.original_desc && <div className="text-gray-400">原片参考：{sh.original_desc}</div>}
                    <div>
                      <label className="mb-1 block text-gray-400">新画面提示词</label>
                      <textarea
                        rows={2}
                        value={sh.visual_prompt}
                        onChange={(e) => updateShot(idx, { visual_prompt: e.target.value })}
                        className="w-full rounded-xl border border-line bg-[#0b0e16] px-3 py-2 text-xs text-white outline-none"
                      />
                    </div>
                    <div>
                      <label className="mb-1 block text-gray-400">新口播台词</label>
                      <textarea
                        rows={2}
                        value={sh.dialogue}
                        onChange={(e) => updateShot(idx, { dialogue: e.target.value })}
                        className="w-full rounded-xl border border-line bg-[#0b0e16] px-3 py-2 text-xs text-white outline-none"
                      />
                    </div>
                  </div>
                </div>
              ))}
            </div>
          </div>
        )}

        {/* 复刻历史记录抽屉 */}
        {historyOpen && (
          <div className="glass-card absolute bottom-4 right-4 top-4 z-30 flex w-80 flex-col rounded-2xl p-4 shadow-2xl text-xs">
            <div className="mb-3 flex items-center justify-between border-b border-line pb-2">
              <span className="font-semibold text-white">历史复刻记录 ({records.length})</span>
              <button onClick={() => setHistoryOpen(false)} className="text-gray-400 hover:text-white"><X className="h-4 w-4" /></button>
            </div>
            <div className="flex-1 space-y-2 overflow-y-auto">
              {records.map((rec) => (
                <div key={rec.id} className="rounded-xl border border-line bg-white/[0.03] p-3 space-y-1.5">
                  <div className="flex items-start justify-between gap-2">
                    <button
                      onClick={() => {
                        setVideoUrl(rec.media_url || '')
                        setProductName(rec.input?.product_name || '')
                        setSellingPoints(rec.input?.selling_points || '')
                        const out = rec.output as RemakeAnalysisResult
                        setResult(out)
                        setEditableShots(out.shots || [])
                        setHistoryOpen(false)
                      }}
                      className="text-left font-medium text-white hover:underline"
                    >
                      {rec.title}
                    </button>
                    <button
                      onClick={async () => {
                        await api.deleteToolRecord(rec.id)
                        await loadRecords()
                      }}
                      className="text-gray-500 hover:text-red-400"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  </div>
                  <div className="text-[11px] text-gray-400 line-clamp-2">{rec.output?.summary}</div>
                </div>
              ))}
              {records.length === 0 && <div className="py-10 text-center text-gray-500">暂无复刻记录</div>}
            </div>
          </div>
        )}
      </main>

      {/* 选择视频弹窗 */}
      {pickerOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4 backdrop-blur-sm" onClick={() => setPickerOpen(false)}>
          <div className="glass-card w-full max-w-md rounded-2xl p-5 shadow-2xl text-xs" onClick={(e) => e.stopPropagation()}>
            <div className="mb-3 flex items-center justify-between border-b border-line pb-2">
              <span className="font-semibold text-white">选择视频素材</span>
              <button onClick={() => setPickerOpen(false)} className="text-gray-400 hover:text-white"><X className="h-4 w-4" /></button>
            </div>
            <div className="max-h-72 space-y-2 overflow-y-auto">
              {videoCandidates.map((v, i) => (
                <button
                  key={`${v.url}-${i}`}
                  onClick={() => {
                    setVideoUrl(v.url)
                    setVideoName(v.label)
                    setPickerOpen(false)
                  }}
                  className="flex w-full items-center justify-between rounded-xl border border-line bg-white/[0.03] px-3 py-2 text-left hover:border-lineLight"
                >
                  <span className="font-medium text-white">{v.label}</span>
                  <span className="text-gray-400">{v.sub}</span>
                </button>
              ))}
              {videoCandidates.length === 0 && <div className="py-8 text-center text-gray-500">资产库与素材库暂无视频，请直接上传本地原片</div>}
            </div>
          </div>
        </div>
      )}
    </div>
  )
}
