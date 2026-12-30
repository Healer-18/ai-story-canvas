import React, { useEffect, useMemo, useRef, useState } from 'react'
import {
  ArrowRight,
  BookmarkPlus,
  Film,
  History,
  Image as ImageIcon,
  Loader2,
  Mic,
  Plus,
  RefreshCw,
  ScanFace,
  Search,
  SlidersHorizontal,
  Sparkles,
  Trash2,
  Upload,
  User,
  X,
} from 'lucide-react'
import { api } from '../api'
import { appAlert, appConfirm } from './AppDialog'
import type { ActiveView, Asset, AssetType, ModelConfig, Shot, TtsVoice } from '../types'

interface Props {
  projectId: number
  assets: Asset[]
  shots: Shot[]
  models: ModelConfig[]
  exportCount: number
  onRefresh: () => Promise<void>
  onRefreshLibrary: () => Promise<void>
  onSwitchView: (view: ActiveView) => void
  onToast: (text: string, isErr?: boolean) => void
}

const TYPE_META: Record<AssetType, { label: string; dot: string; badge: string }> = {
  character: { label: '角色', dot: 'bg-sky-400', badge: 'bg-sky-500/25 text-sky-200 border-sky-400/35' },
  scene: { label: '场景', dot: 'bg-emerald-400', badge: 'bg-emerald-500/25 text-emerald-200 border-emerald-400/35' },
  prop: { label: '道具', dot: 'bg-cyan-400', badge: 'bg-cyan-500/25 text-cyan-200 border-cyan-400/35' },
  text: { label: '文本', dot: 'bg-slate-400', badge: 'bg-slate-500/25 text-slate-200 border-slate-400/35' },
  image: { label: '图片', dot: 'bg-indigo-400', badge: 'bg-indigo-500/25 text-indigo-200 border-indigo-400/35' },
  video: { label: '视频', dot: 'bg-violet-400', badge: 'bg-violet-500/25 text-violet-200 border-violet-400/35' },
  audio: { label: '音频', dot: 'bg-amber-400', badge: 'bg-amber-500/25 text-amber-200 border-amber-400/35' },
  script: { label: '剧本', dot: 'bg-amber-300', badge: 'bg-amber-500/20 text-amber-200 border-amber-400/30' },
  camera3d: { label: '3D机位', dot: 'bg-fuchsia-400', badge: 'bg-fuchsia-500/25 text-fuchsia-200 border-fuchsia-400/35' },
  storyboard_grid: { label: '宫格选镜', dot: 'bg-teal-400', badge: 'bg-teal-500/25 text-teal-200 border-teal-400/35' },
}

export const AssetsView: React.FC<Props> = ({
  projectId,
  assets,
  shots,
  models,
  exportCount,
  onRefresh,
  onRefreshLibrary,
  onSwitchView,
  onToast,
}) => {
  const [tab, setTab] = useState<'all' | AssetType>('all')
  const [query, setQuery] = useState('')
  const [batchBusy, setBatchBusy] = useState(false)
  const [genBusyMap, setGenBusyMap] = useState<Record<number, boolean>>({})
  const [editing, setEditing] = useState<Asset | null>(null)
  const [previewTab, setPreviewTab] = useState<'front' | 'turnaround'>('front')
  const [genMode, setGenMode] = useState<'text_to_image' | 'image_to_image' | 'text_to_video' | 'image_to_video'>('text_to_image')
  const [selectedModelId, setSelectedModelId] = useState<string>('')
  const [refImageUrl, setRefImageUrl] = useState('')
  const [createOpen, setCreateOpen] = useState(false)
  const [newName, setNewName] = useState('')
  const [newType, setNewType] = useState<AssetType>('character')
  const [newDesc, setNewDesc] = useState('')
  const [newPrompt, setNewPrompt] = useState('')
  const [ttsVoices, setTtsVoices] = useState<TtsVoice[]>([])
  const [voiceMode, setVoiceMode] = useState<'preset' | 'clone' | 'custom'>('preset')
  const [previewBusy, setPreviewBusy] = useState(false)
  const [previewAudioUrl, setPreviewAudioUrl] = useState('')
  const uploadInputRef = useRef<HTMLInputElement | null>(null)
  const voiceUploadRef = useRef<HTMLInputElement | null>(null)
  const uploadTargetId = useRef<number | null>(null)

  useEffect(() => {
    api.listTtsVoices().then(setTtsVoices).catch(() => {})
  }, [])

  const voiceNameMap = useMemo(() => Object.fromEntries(ttsVoices.map((v) => [v.id, v.name])), [ttsVoices])

  const counts = useMemo(() => {
    const c: Record<string, number> = {}
    for (const a of assets) c[a.asset_type] = (c[a.asset_type] || 0) + 1
    return c
  }, [assets])

  const coreAssets = useMemo(
    () => assets.filter((a) => ['character', 'scene', 'prop'].includes(a.asset_type)),
    [assets],
  )
  const readyCoreCount = useMemo(() => coreAssets.filter((a) => !!(a.image_url || a.media_url)).length, [coreAssets])
  const progressPct = coreAssets.length > 0 ? Math.round((readyCoreCount / coreAssets.length) * 100) : 0
  const failedCount = useMemo(() => assets.filter((a) => a.status === 'failed').length, [assets])

  const nonScriptAssets = useMemo(() => assets.filter((a) => a.asset_type !== 'script'), [assets])

  const filtered = useMemo(() => {
    return assets.filter((a) => {
      if (tab === 'all') {
        if (a.asset_type === 'script') return false
      } else if (a.asset_type !== tab) {
        return false
      }
      if (query.trim() && !`${a.name}${a.description}${a.prompt}`.toLowerCase().includes(query.trim().toLowerCase())) {
        return false
      }
      return true
    })
  }, [assets, tab, query])

  const grouped: { type: AssetType; items: Asset[] }[] = useMemo(() => {
    const order: AssetType[] = ['character', 'scene', 'prop', 'image', 'video', 'script', 'text', 'audio']
    return order
      .map((type) => ({ type, items: filtered.filter((a) => a.asset_type === type) }))
      .filter((g) => g.items.length > 0)
  }, [filtered])

  const handleBatchGenerate = async (target = 'assets') => {
    setBatchBusy(true)
    try {
      let only_missing = target === 'assets'
      if (only_missing && coreAssets.length > 0 && coreAssets.every((a) => a.image_url)) {
        if (!(await appConfirm(`${coreAssets.length} 个核心资产都已经有图了。要全部重做吗？真实模型会重新扣费。`, { title: '确认全部重做' }))) return
        only_missing = false
      }
      const res = await api.batchGenerate(projectId, {
        target,
        asset_types: ['character', 'scene', 'prop'],
        only_missing,
      })
      if (res.fail_count) await appAlert(`失败 ${res.fail_count} 项，原因：\n\n${res.errors.join('\n\n')}`, { title: '部分资产生成失败' })
      await onRefresh()
      onToast(
        `批量处理完成：成功 ${res.ok_count} 项${res.fail_count ? `，失败 ${res.fail_count} 项` : ''}`,
        res.fail_count > 0,
      )
    } catch (err: any) {
      onToast(err.message || '批量生成失败', true)
    } finally {
      setBatchBusy(false)
    }
  }

  const handleGenerateOne = async (
    asset: Asset,
    opts?: { mode?: string; model_config_id?: number | null; prompt_override?: string; ref_image_url?: string },
  ) => {
    setGenBusyMap((m) => ({ ...m, [asset.id]: true }))
    try {
      await api.generateAsset(asset.id, opts || {})
      await onRefresh()
      onToast(`「${asset.name}」生成完成，已同步到画布`)
    } catch (err: any) {
      onToast(err.message || '生成失败', true)
    } finally {
      setGenBusyMap((m) => ({ ...m, [asset.id]: false }))
    }
  }

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!newName.trim()) return
    try {
      await api.createAsset(projectId, {
        name: newName.trim(),
        asset_type: newType,
        description: newDesc.trim(),
        prompt: newPrompt.trim() || newDesc.trim(),
      })
      setNewName('')
      setNewDesc('')
      setNewPrompt('')
      setCreateOpen(false)
      await onRefresh()
      onToast('已新建资产并同步到画布')
    } catch (err: any) {
      onToast(err.message, true)
    }
  }

  const openEditor = (a: Asset) => {
    setEditing({ ...a, voice_speed: a.voice_speed || 1.0 })
    setPreviewTab('front')
    setPreviewAudioUrl('')
    setVoiceMode(a.voice_sample_url ? 'clone' : a.voice_name && !ttsVoices.some((v) => v.id === a.voice_name) ? 'custom' : 'preset')
    setGenMode(a.asset_type === 'video' ? (a.image_url ? 'image_to_video' : 'text_to_video') : a.image_url ? 'image_to_image' : 'text_to_image')
    setRefImageUrl(a.image_url || '')
    setSelectedModelId('')
  }

  const handleAutoMatchVoice = (asset: Asset) => {
    const txt = `${asset.name} ${asset.description} ${asset.prompt}`
    let pick = 'zh-CN-YunxiNeural'
    if (/女|妹|姐|妈|姨|网红|博主|公主|小姐|仙女/.test(txt)) {
      pick = /活泼|网红|探店|博主|甜/.test(txt) ? 'zh-CN-XiaoyiNeural' : /总监|职场|顾问|温柔/.test(txt) ? 'zh-CN-XiaohanNeural' : 'zh-CN-XiaoxiaoNeural'
    } else if (/绑匪|反派|大佬|老板|硬汉|侦探|警|冷酷|沙哑/.test(txt)) {
      pick = 'zh-CN-YunjianNeural'
    } else if (/专家|教授|播音|旁白|解说|新闻|医生/.test(txt)) {
      pick = 'zh-CN-YunyangNeural'
    } else if (/少年|黑客|极客|男孩/.test(txt)) {
      pick = 'zh-CN-YunxiaNeural'
    }
    setVoiceMode('preset')
    setEditing((prev) => (prev ? { ...prev, voice_name: pick } : prev))
    onToast(`已按角色设定智能匹配声线：${voiceNameMap[pick] || pick}`)
  }

  const handlePreviewVoice = async (asset: Asset) => {
    setPreviewBusy(true)
    try {
      const sampleText = asset.description?.slice(0, 32) || `你好，我是${asset.name}，很高兴进入星幕工坊片场。`
      const res = await api.previewTts({
        text: sampleText,
        voice_name: asset.voice_name || '',
        speed: asset.voice_speed || 1.0,
      })
      setPreviewAudioUrl(res.url)
      onToast(`已合成试听（${res.duration_sec}s）`)
    } catch (err: any) {
      onToast(err.message || '试听合成失败', true)
    } finally {
      setPreviewBusy(false)
    }
  }

  const handleGenerateTurnaround = async (asset: Asset, modelConfigId?: number | null, promptOverride?: string) => {
    if (!asset.image_url) return onToast('请先生成或上传该角色的正面定妆照，再生成三视图', true)
    setGenBusyMap((m) => ({ ...m, [asset.id]: true }))
    try {
      const updated = await api.generateAssetTurnaround(asset.id, {
        model_config_id: modelConfigId ?? null,
        prompt_override: promptOverride,
      })
      setEditing((prev) => (prev && prev.id === updated.id ? { ...prev, turnaround_url: updated.turnaround_url } : prev))
      if (editing && editing.id === updated.id) setPreviewTab('turnaround')
      await onRefresh()
      onToast(`「${asset.name}」正/侧/背三视图已锁定！后续分镜将自动携带多角度参考`)
    } catch (err: any) {
      onToast(err.message || '生成三视图失败', true)
    } finally {
      setGenBusyMap((m) => ({ ...m, [asset.id]: false }))
    }
  }

  const handleSaveToLibrary = async (asset: Asset) => {
    try {
      const res = await api.saveAssetToLibrary(asset.id)
      await onRefreshLibrary()
      onToast(res.updated ? `已更新公共素材库中的「${asset.name}」` : `已将「${asset.name}」收藏到全局公共素材库`)
    } catch (err: any) {
      onToast(err.message || '收藏失败', true)
    }
  }

  const imageModels = models.filter((m) => m.capability === 'image')
  const videoModels = models.filter((m) => m.capability === 'video' && m.provider_type !== 'musetalk_local')
  const currentModelList = genMode.includes('video') ? videoModels : imageModels

  return (
    <div className="flex h-full flex-col overflow-hidden">
      <input
        ref={uploadInputRef}
        type="file"
        accept="image/*"
        className="hidden"
        onChange={async (e) => {
          const f = e.target.files?.[0]
          const aid = uploadTargetId.current
          if (!f || !aid) return
          try {
            const updated = await api.uploadAssetImage(aid, f)
            setEditing((prev) => (prev && prev.id === updated.id ? { ...prev, image_url: updated.image_url, status: updated.status } : prev))
            if (editing && editing.id === updated.id) setRefImageUrl(updated.image_url || '')
            await onRefresh()
            onToast('参考图上传成功，已实时同步画布')
          } catch (err: any) {
            onToast(err.message, true)
          } finally {
            e.target.value = ''
          }
        }}
      />

      {/* 开放式极简电影工作室标头（去重盒子，放大呼吸留白） */}
      <div className="border-b border-line px-7 pb-5 pt-6">
        <div className="flex flex-wrap items-end justify-between gap-4">
          <div className="min-w-0">
            <div className="flex flex-wrap items-baseline gap-3">
              <h1 className="text-2xl font-semibold tracking-tight text-white">剧组资产库</h1>
              <span className="text-xs text-gray-400 tabular-nums">
                {readyCoreCount}/{coreAssets.length} 就绪 · 角色 {counts.character || 0} · 场景 {counts.scene || 0} · 道具 {counts.prop || 0} · 分镜 {shots.length}
              </span>
            </div>
            <div className="mt-2.5 flex items-center gap-3">
              <div className="h-[3px] w-36 overflow-hidden rounded-full bg-white/[0.08]">
                <div
                  className="h-full rounded-full bg-gradient-to-r from-teal-400 via-sky-400 to-indigo-400 transition-all duration-500"
                  style={{ width: `${progressPct}%` }}
                />
              </div>
              <p className="text-xs text-gray-500">自动提炼角色定妆、场景空镜与道具，实时联动无限画布</p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2.5">
            <button
              onClick={() => handleBatchGenerate('assets')}
              disabled={batchBusy}
              className="btn-aurora inline-flex items-center gap-1.5 rounded-full px-4 py-2 text-xs font-semibold"
            >
              {batchBusy ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Sparkles className="h-3.5 w-3.5" />}
              {batchBusy ? '批量渲染中...' : '一键批量生成'}
            </button>
            <button
              onClick={() => onSwitchView('storyboard')}
              className="inline-flex items-center gap-1.5 rounded-full border border-line bg-white/[0.04] px-4 py-2 text-xs font-medium text-gray-100 transition hover:border-lineLight hover:bg-white/[0.09]"
            >
              进入分镜板 <ArrowRight className="h-3.5 w-3.5" />
            </button>
          </div>
        </div>
      </div>

      {/* 精简工具筛选条 */}
      <div className="mx-7 mb-4 mt-4 flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-1 rounded-full border border-line bg-[#0d1018]/80 p-1">
          <button
            onClick={() => setTab('all')}
            className={`rounded-full px-3 py-1 text-xs transition ${
              tab === 'all' ? 'bg-white font-semibold text-black shadow' : 'text-gray-400 hover:text-white'
            }`}
          >
            全部 {nonScriptAssets.length}
          </button>
          {(['character', 'scene', 'prop', 'image', 'video', 'script'] as AssetType[]).map((t) => {
            const cnt = counts[t] || 0
            if (cnt === 0 && !['character', 'scene', 'prop'].includes(t)) return null
            return (
              <button
                key={t}
                onClick={() => setTab(t)}
                className={`rounded-full px-3 py-1 text-xs transition ${
                  tab === t ? 'bg-white font-semibold text-black shadow' : 'text-gray-400 hover:text-white'
                }`}
              >
                {TYPE_META[t].label} {cnt}
              </button>
            )
          })}
          {exportCount > 0 && (
            <button onClick={() => onSwitchView('editor')} className="rounded-full px-3 py-1 text-xs text-violet-300 hover:text-white">
              已出成片 {exportCount}
            </button>
          )}
        </div>

        <div className="flex items-center gap-2">
          <div className="relative">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-gray-500" />
            <input
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="筛选角色、场景或关键词..."
              className="w-52 rounded-full border border-line bg-[#0d1018] py-1.5 pl-8 pr-3 text-xs text-gray-200 outline-none transition-colors focus:w-64 focus:border-sky-400/50"
            />
          </div>
          {failedCount > 0 && (
            <button
              onClick={() => handleBatchGenerate('failed')}
              className="inline-flex items-center gap-1 rounded-full border border-red-400/35 bg-red-500/10 px-3 py-1.5 text-xs text-red-200 transition hover:bg-red-500/20"
            >
              <RefreshCw className="h-3 w-3" /> 重试 {failedCount}
            </button>
          )}
          <button
            onClick={() => setCreateOpen(true)}
            className="inline-flex items-center gap-1 rounded-full border border-line bg-white/[0.06] px-3.5 py-1.5 text-xs font-medium text-white transition hover:bg-white hover:text-black"
          >
            <Plus className="h-3.5 w-3.5" /> 新建资产
          </button>
        </div>
      </div>

      {/* 电影选角画册风格卡片流 */}
      <div className="flex-1 space-y-7 overflow-y-auto px-7 pb-10">
        {grouped.length === 0 ? (
          <div className="glass-card flex h-72 flex-col items-center justify-center rounded-3xl border-dashed text-gray-400">
            <ImageIcon className="mb-3 h-10 w-10 text-gray-600" />
            <p className="text-sm font-medium text-gray-200">暂无匹配资产</p>
            <p className="mt-1 text-xs text-gray-500">拖入或粘贴提词器文案，AI 将自动构建全剧角色与场景档案</p>
            {assets.length === 0 && (
              <button
                onClick={() => window.dispatchEvent(new Event('start-script'))}
                className="btn-aurora mt-4 rounded-full px-5 py-2 text-xs font-semibold"
              >
                粘贴文案开始创作
              </button>
            )}
          </div>
        ) : (
          grouped.map((g) => (
            <section key={g.type} className="animate-fadeIn">
              <div className="mb-3 flex items-center gap-2.5">
                <span className={`h-2 w-2 rounded-full ${TYPE_META[g.type].dot}`} />
                <h2 className="text-sm font-semibold tracking-wide text-white">{TYPE_META[g.type].label}</h2>
                <span className="rounded-md bg-white/[0.06] px-1.5 py-0.5 text-[10px] text-gray-400 tabular-nums">{g.items.length}</span>
                <div className="h-px flex-1 bg-gradient-to-r from-white/[0.08] to-transparent" />
              </div>

              <div className="grid grid-cols-1 gap-5 sm:grid-cols-2 lg:grid-cols-3 2xl:grid-cols-4">
                {g.items.map((a) => {
                  const busy = !!genBusyMap[a.id] || a.status === 'running'
                  const isWide = g.type === 'scene' && g.items.length >= 2
                  return (
                    <div
                      key={a.id}
                      className={`glass-card group relative flex flex-col overflow-hidden rounded-2xl transition-transform duration-150 hover:-translate-y-0.5 hover:shadow-[0_14px_26px_-14px_rgba(0,0,0,0.6)] ${
                        isWide ? 'sm:col-span-2 lg:col-span-2' : ''
                      }`}
                    >
                      {/* 海报视觉区 */}
                      <div
                        onClick={() => openEditor(a)}
                        className={`relative cursor-pointer overflow-hidden bg-[#090c14] ${g.type === 'scene' ? 'h-56' : 'h-56'}`}
                      >
                        {a.media_url ? (
                          <video
                            src={a.media_url}
                            className="h-full w-full object-cover transition duration-500 group-hover:scale-105"
                            muted
                            loop
                            playsInline
                            onMouseEnter={(e) => e.currentTarget.play()}
                            onMouseLeave={(e) => e.currentTarget.pause()}
                          />
                        ) : a.image_url ? (
                          <img
                            src={a.image_url}
                            alt={a.name}
                            loading="lazy"
                            decoding="async"
                            className={`h-full w-full object-cover transition-transform duration-300 group-hover:scale-105 ${
                              g.type === 'character' ? 'object-[50%_18%]' : 'object-center'
                            }`}
                          />
                        ) : (
                          <div className="studio-stage flex h-full w-full flex-col items-center justify-center gap-2 text-gray-600">
                            {g.type === 'character' ? (
                              <User className="h-10 w-10 opacity-50" />
                            ) : g.type === 'video' ? (
                              <Film className="h-10 w-10 opacity-50" />
                            ) : (
                              <ImageIcon className="h-10 w-10 opacity-50" />
                            )}
                            <span className="text-[11px] text-gray-500">点击配置提示词或立即渲染</span>
                          </div>
                        )}

                        {/* 电影级上下柔光渐变遮罩 */}
                        <div className="pointer-events-none absolute inset-x-0 top-0 h-16 bg-gradient-to-b from-black/65 to-transparent" />
                        <div className="pointer-events-none absolute inset-x-0 bottom-0 h-28 bg-gradient-to-t from-[#070910] via-[#070910]/75 to-transparent" />

                        {/* 顶部角标与状态（高对比半透明底色，避免大量磨砂模糊图层拖慢滚动） */}
                        <div className="poster-keep-white absolute inset-x-3 top-3 flex items-center justify-between gap-2">
                          {a.badge ? (
                            <span className="rounded-full border border-white/15 bg-black/75 px-2.5 py-0.5 text-[10px] font-medium text-gray-100">
                              {a.badge}
                            </span>
                          ) : (
                            <span />
                          )}
                          <div className="flex items-center gap-1.5">
                            {a.asset_type === 'character' && a.voice_name && (
                              <span
                                className="inline-flex items-center gap-0.5 rounded-full border border-white/15 bg-black/75 px-2 py-0.5 text-[10px] font-medium text-amber-200"
                                title={`角色专属音色：${voiceNameMap[a.voice_name] || a.voice_name}`}
                              >
                                <Mic className="h-2.5 w-2.5" />
                                {(voiceNameMap[a.voice_name] || a.voice_name).split('（')[0]}
                              </span>
                            )}
                            {a.asset_type === 'character' && a.turnaround_url && (
                              <span className="rounded-full border border-emerald-400/35 bg-black/75 px-2 py-0.5 text-[10px] font-medium text-emerald-200">
                                3视角已锁
                              </span>
                            )}
                            {a.status === 'failed' && (
                              <span title={a.error_message} className="rounded-full bg-red-500/90 px-2 py-0.5 text-[10px] font-medium text-white">
                                失败
                              </span>
                            )}
                          </div>
                        </div>

                        {/* 底部沉浸式名称与悬浮动作按钮 */}
                        <div className="poster-keep-white absolute inset-x-0 bottom-0 flex items-end justify-between gap-2 p-3.5">
                          <div className="min-w-0">
                            <div className="truncate text-sm font-semibold text-white drop-shadow">{a.name}</div>
                            <div className="mt-0.5 truncate text-[11px] text-gray-300/80">
                              {a.status === 'failed' && a.error_message ? a.error_message : a.description || a.prompt || '未填写描述'}
                            </div>
                          </div>
                          <div className="flex shrink-0 items-center gap-1.5" onClick={(e) => e.stopPropagation()}>
                            {a.asset_type === 'character' && a.image_url && (
                              <button
                                onClick={() => handleGenerateTurnaround(a)}
                                disabled={busy}
                                className={`rounded-full border p-1.5 transition disabled:opacity-50 ${
                                  a.turnaround_url
                                    ? 'border-emerald-400/50 bg-emerald-500/30 text-emerald-200 hover:bg-emerald-400 hover:text-black'
                                    : 'border-white/15 bg-black/75 text-sky-300 hover:bg-sky-400 hover:text-black'
                                }`}
                                title={a.turnaround_url ? '已锁定正/侧/背三视图（点击重绘三视图）' : '一键生成正/侧/背三视图（锁多角度不变脸）'}
                              >
                                <ScanFace className="h-3.5 w-3.5" />
                              </button>
                            )}
                            {a.asset_type !== 'script' && (
                              <button
                                onClick={() => handleSaveToLibrary(a)}
                                className="rounded-full border border-white/15 bg-black/75 p-1.5 text-teal-300 transition hover:bg-teal-400 hover:text-black"
                                title="一键收藏到全局公共素材库（跨项目复用）"
                              >
                                <BookmarkPlus className="h-3.5 w-3.5" />
                              </button>
                            )}
                            <button
                              onClick={() => openEditor(a)}
                              className="rounded-full border border-white/15 bg-black/75 p-1.5 text-gray-200 transition hover:bg-white hover:text-black"
                              title="编辑提示词 / 参考图 / 切换模型"
                            >
                              <SlidersHorizontal className="h-3.5 w-3.5" />
                            </button>
                            <button
                              onClick={() => handleGenerateOne(a)}
                              disabled={busy}
                              className="poster-redraw-btn inline-flex items-center gap-1 rounded-full border px-3 py-1.5 text-[11px] font-semibold shadow-lg transition active:scale-95 disabled:opacity-50"
                            >
                              {busy ? <Loader2 className="h-3 w-3 animate-spin" /> : <Sparkles className="h-3 w-3" />}
                              {busy ? '渲染中' : a.image_url || a.media_url ? '重绘' : '生成'}
                            </button>
                          </div>
                        </div>

                        {busy && (
                          <div className="absolute inset-0 flex flex-col items-center justify-center gap-2 bg-black/65 backdrop-blur-sm">
                            <Loader2 className="h-7 w-7 animate-spin text-sky-400" />
                            <span className="text-xs font-medium text-sky-100">AI 正在绘制...</span>
                          </div>
                        )}
                      </div>
                    </div>
                  )
                })}
              </div>
            </section>
          ))
        )}
      </div>

      {/* 资产双栏编辑弹窗 */}
      {editing && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 p-4 backdrop-blur-md">
          <div className="glass-card w-full max-w-3xl animate-modalIn overflow-hidden rounded-3xl shadow-2xl">
            <div className="flex items-center justify-between border-b border-line px-6 py-4">
              <div>
                <h3 className="text-base font-semibold text-white">编辑资产档案 · {editing.name}</h3>
                <p className="text-[11px] text-gray-400">修改提示词、上传参考图或单独指定模型重新生成</p>
              </div>
              <button onClick={() => setEditing(null)} className="rounded-xl p-1.5 text-gray-400 hover:bg-white/[0.08] hover:text-white">
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="grid grid-cols-1 gap-5 p-6 md:grid-cols-[260px_1fr]">
              <div className="flex flex-col gap-2.5">
                {editing.asset_type === 'character' && (
                  <div className="grid grid-cols-2 gap-1 rounded-xl border border-line bg-[#090c14] p-1 text-[11px]">
                    <button
                      type="button"
                      onClick={() => setPreviewTab('front')}
                      className={`rounded-lg py-1 font-medium transition ${previewTab === 'front' ? 'bg-white text-black' : 'text-gray-400 hover:text-white'}`}
                    >
                      正面定妆照
                    </button>
                    <button
                      type="button"
                      onClick={() => setPreviewTab('turnaround')}
                      className={`rounded-lg py-1 font-medium transition ${previewTab === 'turnaround' ? 'bg-emerald-400 text-black' : 'text-gray-400 hover:text-white'}`}
                    >
                      三视图{editing.turnaround_url ? ' ✓' : ''}
                    </button>
                  </div>
                )}
                <div className="studio-stage flex h-60 items-center justify-center overflow-hidden rounded-2xl border border-line">
                  {previewTab === 'turnaround' && editing.asset_type === 'character' ? (
                    editing.turnaround_url ? (
                      <img src={editing.turnaround_url} alt={`${editing.name} 三视图`} className="h-full w-full object-contain" />
                    ) : (
                      <div className="px-4 text-center text-xs text-gray-500">
                        <ScanFace className="mx-auto mb-2 h-8 w-8 opacity-60" />
                        尚未生成正/侧/背三视图设定卡
                      </div>
                    )
                  ) : editing.media_url ? (
                    <video src={editing.media_url} controls className="h-full w-full object-contain" />
                  ) : refImageUrl || editing.image_url ? (
                    <img src={refImageUrl || editing.image_url} alt={editing.name} className="h-full w-full object-contain" />
                  ) : (
                    <div className="text-center text-xs text-gray-500">
                      <ImageIcon className="mx-auto mb-2 h-8 w-8 opacity-60" />
                      暂无预览
                    </div>
                  )}
                </div>
                {editing.asset_type === 'character' && (
                  <button
                    type="button"
                    disabled={!!genBusyMap[editing.id] || !editing.image_url}
                    onClick={() =>
                      handleGenerateTurnaround(
                        editing,
                        selectedModelId ? Number(selectedModelId) : null,
                        editing.prompt,
                      )
                    }
                    className="inline-flex w-full items-center justify-center gap-1.5 rounded-xl border border-emerald-400/40 bg-emerald-500/15 py-2 text-xs font-semibold text-emerald-200 transition hover:bg-emerald-500/25 disabled:opacity-50"
                  >
                    {genBusyMap[editing.id] ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <ScanFace className="h-3.5 w-3.5" />}
                    {editing.turnaround_url ? '重绘三视图（正/侧/背）' : '一键生成三视图（锁多角度）'}
                  </button>
                )}
                <button
                  onClick={() => {
                    uploadTargetId.current = editing.id
                    uploadInputRef.current?.click()
                  }}
                  className="inline-flex w-full items-center justify-center gap-1.5 rounded-xl border border-line bg-white/[0.04] py-2 text-xs text-gray-200 transition hover:border-sky-400/50 hover:text-white"
                >
                  <Upload className="h-3.5 w-3.5" /> 上传 / 替换正面照
                </button>
                {editing.image_history && editing.image_history.length >= 2 && (
                  <div className="rounded-xl border border-line bg-[#090c14] p-2">
                    <div className="mb-1.5 flex items-center gap-1 text-[10px] text-gray-400">
                      <History className="h-3 w-3 text-sky-400" />
                      抽卡历史（点击一键回退 · {editing.image_history.length}版）
                    </div>
                    <div className="flex gap-1.5 overflow-x-auto pb-0.5">
                      {editing.image_history.map((h, i) => {
                        const active = h.url === editing.image_url
                        return (
                          <button
                            key={`${h.url}-${i}`}
                            type="button"
                            title={`${h.label || '历史版本'} ${h.ts || ''}（点击切换）`}
                            onClick={async () => {
                              try {
                                const updated = await api.selectAssetHistory(editing.id, h.url)
                                setEditing({ ...editing, image_url: updated.image_url, image_history: updated.image_history })
                                setRefImageUrl(updated.image_url || '')
                                setPreviewTab('front')
                                await onRefresh()
                                onToast('已切换至该历史版本')
                              } catch (err: any) {
                                onToast(err.message || '切换失败', true)
                              }
                            }}
                            className={`relative h-12 w-12 shrink-0 overflow-hidden rounded-lg border transition ${
                              active ? 'border-sky-400 ring-2 ring-sky-400/40' : 'border-line opacity-70 hover:opacity-100'
                            }`}
                          >
                            <img src={h.url} alt="" className="h-full w-full object-cover object-top" />
                            <span className="absolute inset-x-0 bottom-0 bg-black/70 text-center text-[8px] text-white">v{i + 1}</span>
                          </button>
                        )
                      })}
                    </div>
                  </div>
                )}
              </div>

              <div className="space-y-3.5 text-xs">
                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label className="mb-1 block text-gray-400">名称</label>
                    <input
                      value={editing.name}
                      onChange={(e) => setEditing({ ...editing, name: e.target.value })}
                      className="w-full rounded-xl border border-line bg-[#0b0e16] px-3 py-2 text-sm text-white outline-none focus:border-sky-400/60"
                    />
                  </div>
                  <div>
                    <label className="mb-1 block text-gray-400">角标标签</label>
                    <input
                      value={editing.badge}
                      onChange={(e) => setEditing({ ...editing, badge: e.target.value })}
                      className="w-full rounded-xl border border-line bg-[#0b0e16] px-3 py-2 text-sm text-white outline-none focus:border-sky-400/60"
                    />
                  </div>
                </div>
                <div>
                  <label className="mb-1 block text-gray-400">简短描述</label>
                  <input
                    value={editing.description}
                    onChange={(e) => setEditing({ ...editing, description: e.target.value })}
                    className="w-full rounded-xl border border-line bg-[#0b0e16] px-3 py-2 text-sm text-white outline-none focus:border-sky-400/60"
                  />
                </div>
                {editing.asset_type === 'character' && (
                  <div className="space-y-2.5 rounded-2xl border border-line bg-white/[0.03] p-3">
                    <input
                      ref={voiceUploadRef}
                      type="file"
                      accept=".mp3,.wav,.m4a,.aac,.ogg,.flac"
                      className="hidden"
                      onChange={async (e) => {
                        const f = e.target.files?.[0]
                        if (!f || !editing) return
                        try {
                          const updated = await api.uploadAssetVoice(editing.id, f)
                          setEditing((prev) => (prev ? { ...prev, voice_sample_url: updated.voice_sample_url } : prev))
                          await onRefresh()
                          onToast('干声样本上传成功！')
                        } catch (err: any) {
                          onToast(err.message || '上传干声失败', true)
                        } finally {
                          e.target.value = ''
                        }
                      }}
                    />
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="flex items-center gap-1.5 font-semibold text-white">
                        <Mic className="h-3.5 w-3.5 text-amber-400" /> 角色声音工坊
                      </span>
                      <button
                        type="button"
                        onClick={() => handleAutoMatchVoice(editing)}
                        className="rounded-full border border-line bg-white/[0.05] px-2.5 py-0.5 text-[11px] text-gray-200 transition hover:border-lineLight"
                      >
                        AI 匹配声线
                      </button>
                    </div>

                    <div className="grid grid-cols-3 gap-1 rounded-xl border border-line bg-white/[0.02] p-0.5 text-[11px]">
                      {(
                        [
                          { id: 'preset', label: '内置声线' },
                          { id: 'clone', label: '上传干声' },
                          { id: 'custom', label: '自定义 ID' },
                        ] as const
                      ).map((tabItem) => (
                        <button
                          key={tabItem.id}
                          type="button"
                          onClick={() => setVoiceMode(tabItem.id)}
                          className={`rounded-lg py-1 transition ${voiceMode === tabItem.id ? 'theme-pill-active' : 'theme-pill-idle'}`}
                        >
                          {tabItem.label}
                        </button>
                      ))}
                    </div>

                    {voiceMode === 'preset' ? (
                      <select
                        value={editing.voice_name || ''}
                        onChange={(e) => setEditing({ ...editing, voice_name: e.target.value })}
                        className="w-full rounded-xl border border-line bg-[#0b0e16] px-3 py-2 text-xs text-white outline-none"
                      >
                        <option value="">跟随系统默认音色</option>
                        {ttsVoices.map((v) => (
                          <option key={v.id} value={v.id}>
                            {v.name} — {v.desc}
                          </option>
                        ))}
                      </select>
                    ) : voiceMode === 'clone' ? (
                      <div className="space-y-2">
                        <button
                          type="button"
                          onClick={() => voiceUploadRef.current?.click()}
                          className="flex w-full items-center justify-center gap-1.5 rounded-xl border border-dashed border-lineLight bg-white/[0.02] py-2.5 text-xs text-gray-200 transition hover:bg-white/[0.06]"
                        >
                          <Upload className="h-3.5 w-3.5" /> {editing.voice_sample_url ? '替换干声样本（.mp3/.wav/.m4a）' : '上传角色干声样本（.mp3/.wav/.m4a）'}
                        </button>
                        {editing.voice_sample_url && (
                          <audio src={editing.voice_sample_url} controls className="h-8 w-full" />
                        )}
                      </div>
                    ) : (
                      <input
                        value={editing.voice_name || ''}
                        onChange={(e) => setEditing({ ...editing, voice_name: e.target.value })}
                        placeholder="输入自定义音色 ID，例如：zh-CN-YunzeNeural"
                        className="w-full rounded-xl border border-line bg-[#0b0e16] px-3 py-2 font-mono text-xs text-white outline-none"
                      />
                    )}

                    <div className="flex items-center gap-3 pt-0.5 text-[11px]">
                      <span className="shrink-0 text-gray-400">语速</span>
                      <input
                        type="range"
                        min={0.7}
                        max={1.4}
                        step={0.05}
                        value={editing.voice_speed || 1.0}
                        onChange={(e) => setEditing({ ...editing, voice_speed: Number(e.target.value) })}
                        className="flex-1 accent-sky-400"
                      />
                      <span className="w-10 text-right font-mono font-semibold text-white">{(editing.voice_speed || 1.0).toFixed(2).replace(/0$/, '')}x</span>
                      <button
                        type="button"
                        disabled={previewBusy}
                        onClick={() => handlePreviewVoice(editing)}
                        className="shrink-0 rounded-full border border-line bg-white/[0.06] px-2.5 py-1 text-[11px] font-medium text-white transition hover:border-lineLight disabled:opacity-50"
                      >
                        {previewBusy ? '合成中...' : '合成试听'}
                      </button>
                    </div>
                    {previewAudioUrl && <audio src={previewAudioUrl} controls autoPlay className="h-8 w-full" />}
                  </div>
                )}
                <div>
                  <label className="mb-1 block text-gray-400">画面提示词（自动叠加当前锁定画风）</label>
                  <textarea
                    rows={3}
                    value={editing.prompt}
                    onChange={(e) => setEditing({ ...editing, prompt: e.target.value })}
                    className="w-full rounded-xl border border-line bg-[#0b0e16] px-3 py-2 text-sm text-white outline-none focus:border-sky-400/60"
                  />
                </div>
                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label className="mb-1 block text-gray-400">本次生成方式</label>
                    <select
                      value={genMode}
                      onChange={(e) => {
                        setGenMode(e.target.value as any)
                        setSelectedModelId('')
                      }}
                      className="w-full rounded-xl border border-line bg-[#0b0e16] px-3 py-2 text-sm text-white outline-none focus:border-sky-400/60"
                    >
                      <option value="text_to_image">文生图（新建图片）</option>
                      <option value="image_to_image">图生图（基于当前参考图）</option>
                      <option value="text_to_video">文生视频（直接生成视频）</option>
                      <option value="image_to_video">图生视频（当前图转视频）</option>
                    </select>
                  </div>
                  <div>
                    <label className="mb-1 block text-gray-400">指定模型</label>
                    <select
                      value={selectedModelId}
                      onChange={(e) => setSelectedModelId(e.target.value)}
                      className="w-full rounded-xl border border-line bg-[#0b0e16] px-3 py-2 text-sm text-white outline-none focus:border-sky-400/60"
                    >
                      <option value="">跟随默认模型</option>
                      {currentModelList.map((m) => (
                        <option key={m.id} value={String(m.id)}>
                          {m.name} ({m.model_name || m.provider_type})
                        </option>
                      ))}
                    </select>
                  </div>
                </div>
                <div className="flex items-center gap-2 pt-2">
                  <button
                    onClick={async () => {
                      if (!(await appConfirm('确定删除这个资产吗？删除后对应磁盘文件也会清理且无法找回。', { danger: true }))) return
                      try {
                        await api.deleteAsset(editing.id)
                        setEditing(null)
                        await onRefresh()
                        onToast('已删除资产')
                      } catch (err: any) {
                        onToast(err.message || '删除失败', true)
                      }
                    }}
                    className="inline-flex items-center gap-1.5 rounded-xl border border-red-500/30 bg-red-500/10 px-3 py-2 text-xs text-red-300 transition hover:bg-red-500/20"
                  >
                    <Trash2 className="h-3.5 w-3.5" /> 删除
                  </button>
                  <div className="flex-1" />
                  <button
                    onClick={async () => {
                      try {
                        await api.updateAsset(editing.id, {
                          name: editing.name,
                          badge: editing.badge,
                          description: editing.description,
                          prompt: editing.prompt,
                          voice_name: editing.voice_name || '',
                          voice_speed: editing.voice_speed || 1.0,
                        })
                        await onRefresh()
                        setEditing(null)
                        onToast('已保存修改并同步画布')
                      } catch (err: any) {
                        onToast(err.message || '保存失败', true)
                      }
                    }}
                    className="rounded-xl border border-line bg-white/[0.06] px-4 py-2 text-xs text-white transition hover:bg-white/[0.12]"
                  >
                    仅保存
                  </button>
                  <button
                    onClick={async () => {
                      const saved = editing
                      const latestRef = refImageUrl || saved.image_url
                      try {
                        await api.updateAsset(saved.id, {
                          name: saved.name,
                          badge: saved.badge,
                          description: saved.description,
                          prompt: saved.prompt,
                          voice_name: saved.voice_name || '',
                          voice_speed: saved.voice_speed || 1.0,
                        })
                        setEditing(null)
                        await handleGenerateOne(saved, {
                          mode: genMode,
                          model_config_id: selectedModelId ? Number(selectedModelId) : null,
                          prompt_override: saved.prompt,
                          ref_image_url: latestRef,
                        })
                      } catch (err: any) {
                        onToast(err.message || '保存失败', true)
                      }
                    }}
                    className="btn-aurora inline-flex items-center gap-1.5 rounded-xl px-4 py-2 text-xs font-semibold"
                  >
                    <Sparkles className="h-3.5 w-3.5" /> 保存并生成
                  </button>
                </div>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* 新建资产弹窗 */}
      {createOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 p-4 backdrop-blur-md">
          <form onSubmit={handleCreate} className="glass-card w-full max-w-md animate-modalIn rounded-3xl p-6 shadow-2xl">
            <div className="mb-4 flex items-center justify-between">
              <h3 className="text-base font-semibold text-white">新建剧组资产</h3>
              <button type="button" onClick={() => setCreateOpen(false)} className="rounded-lg p-1 text-gray-400 hover:bg-white/[0.08] hover:text-white">
                <X className="h-4 w-4" />
              </button>
            </div>
            <div className="space-y-3 text-xs">
              <div>
                <label className="mb-1 block text-gray-400">资产分类</label>
                <select
                  value={newType}
                  onChange={(e) => setNewType(e.target.value as AssetType)}
                  className="w-full rounded-xl border border-line bg-[#0b0e16] px-3 py-2 text-sm text-white outline-none"
                >
                  <option value="character">角色</option>
                  <option value="scene">场景</option>
                  <option value="prop">道具</option>
                  <option value="image">图片</option>
                  <option value="video">视频</option>
                </select>
              </div>
              <div>
                <label className="mb-1 block text-gray-400">名称</label>
                <input
                  value={newName}
                  onChange={(e) => setNewName(e.target.value)}
                  placeholder="例如：男主角 / 夜间仓库"
                  className="w-full rounded-xl border border-line bg-[#0b0e16] px-3 py-2 text-sm text-white outline-none focus:border-sky-400/60"
                />
              </div>
              <div>
                <label className="mb-1 block text-gray-400">简短描述</label>
                <input
                  value={newDesc}
                  onChange={(e) => setNewDesc(e.target.value)}
                  placeholder="角色外貌或场景氛围"
                  className="w-full rounded-xl border border-line bg-[#0b0e16] px-3 py-2 text-sm text-white outline-none focus:border-sky-400/60"
                />
              </div>
              <div>
                <label className="mb-1 block text-gray-400">绘图/视频提示词</label>
                <textarea
                  rows={3}
                  value={newPrompt}
                  onChange={(e) => setNewPrompt(e.target.value)}
                  className="w-full rounded-xl border border-line bg-[#0b0e16] px-3 py-2 text-sm text-white outline-none focus:border-sky-400/60"
                />
              </div>
              <button type="submit" className="btn-aurora mt-1 w-full rounded-xl py-2.5 text-sm font-semibold">
                添加到资产库并同步画布
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  )
}
