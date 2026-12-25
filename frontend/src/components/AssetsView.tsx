import React, { useMemo, useRef, useState } from 'react'
import {
  ArrowRight,
  Film,
  Image as ImageIcon,
  Loader2,
  MoreHorizontal,
  Plus,
  RefreshCw,
  Search,
  Sparkles,
  Trash2,
  Upload,
  User,
  X,
} from 'lucide-react'
import { api } from '../api'
import type { ActiveView, Asset, AssetType, ModelConfig, Shot } from '../types'

interface Props {
  projectId: number
  assets: Asset[]
  shots: Shot[]
  models: ModelConfig[]
  exportCount: number
  onRefresh: () => Promise<void>
  onSwitchView: (view: ActiveView) => void
  onToast: (text: string, isErr?: boolean) => void
}

const TYPE_META: Record<AssetType, { label: string; accent: string }> = {
  character: { label: '角色', accent: 'from-sky-500/20 to-blue-500/10 text-sky-300 border-sky-400/30' },
  scene: { label: '场景', accent: 'from-emerald-500/20 to-teal-500/10 text-emerald-300 border-emerald-400/30' },
  prop: { label: '道具', accent: 'from-cyan-500/20 to-sky-500/10 text-cyan-300 border-cyan-400/30' },
  text: { label: '文本', accent: 'from-slate-500/20 to-slate-500/10 text-slate-300 border-slate-400/30' },
  image: { label: '图片', accent: 'from-indigo-500/20 to-sky-500/10 text-indigo-300 border-indigo-400/30' },
  video: { label: '视频', accent: 'from-violet-500/20 to-fuchsia-500/10 text-violet-300 border-violet-400/30' },
  audio: { label: '音频', accent: 'from-amber-500/20 to-orange-500/10 text-amber-300 border-amber-400/30' },
  script: { label: '剧本', accent: 'from-amber-500/20 to-yellow-500/10 text-amber-200 border-amber-400/30' },
}

export const AssetsView: React.FC<Props> = ({
  projectId,
  assets,
  shots,
  models,
  exportCount,
  onRefresh,
  onSwitchView,
  onToast,
}) => {
  const [tab, setTab] = useState<'all' | AssetType>('all')
  const [query, setQuery] = useState('')
  const [batchBusy, setBatchBusy] = useState(false)
  const [genBusyMap, setGenBusyMap] = useState<Record<number, boolean>>({})
  const [editing, setEditing] = useState<Asset | null>(null)
  const [genMode, setGenMode] = useState<'text_to_image' | 'image_to_image' | 'text_to_video' | 'image_to_video'>('text_to_image')
  const [selectedModelId, setSelectedModelId] = useState<string>('')
  const [refImageUrl, setRefImageUrl] = useState('')
  const [createOpen, setCreateOpen] = useState(false)
  const [newName, setNewName] = useState('')
  const [newType, setNewType] = useState<AssetType>('character')
  const [newDesc, setNewDesc] = useState('')
  const [newPrompt, setNewPrompt] = useState('')
  const uploadInputRef = useRef<HTMLInputElement | null>(null)
  const uploadTargetId = useRef<number | null>(null)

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
  const failedCount = useMemo(() => assets.filter((a) => a.status === 'failed').length, [assets])

  const filtered = useMemo(() => {
    return assets.filter((a) => {
      if (tab !== 'all' && a.asset_type !== tab) return false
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
        if (!window.confirm(`${coreAssets.length} 个核心资产都已经有图了。要全部重做吗？真实模型会重新扣费。`)) return
        only_missing = false
      }
      const res = await api.batchGenerate(projectId, {
        target,
        asset_types: ['character', 'scene', 'prop'],
        only_missing,
      })
      if (res.fail_count) window.alert(`失败 ${res.fail_count} 项，原因：\n\n${res.errors.join('\n\n')}`)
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
    setEditing({ ...a })
    setGenMode(a.asset_type === 'video' ? (a.image_url ? 'image_to_video' : 'text_to_video') : a.image_url ? 'image_to_image' : 'text_to_image')
    setRefImageUrl(a.image_url || '')
    setSelectedModelId('')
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
            // 同步更新正在打开的编辑弹窗与参考图状态，避免紧接着点击生成时用到旧图
            setEditing((prev) => (prev && prev.id === updated.id ? { ...prev, image_url: updated.image_url, status: updated.status } : prev))
            if (editing && editing.id === updated.id) {
              setRefImageUrl(updated.image_url || '')
            }
            await onRefresh()
            onToast('参考图上传成功，已实时同步画布')
          } catch (err: any) {
            onToast(err.message, true)
          } finally {
            e.target.value = ''
          }
        }}
      />

      {/* 顶栏标题与进度概览 */}
      <div className="flex flex-wrap items-end justify-between gap-4 px-8 pb-4 pt-6">
        <div>
          <div className="flex items-center gap-3">
            <h1 className="text-2xl font-semibold tracking-tight text-white">资产库</h1>
            {coreAssets.length > 0 && (
              <span className="inline-flex items-center gap-1.5 rounded-full border border-line bg-white/[0.04] px-3 py-1 text-[11px] text-gray-300">
                <span className={`h-1.5 w-1.5 rounded-full ${readyCoreCount === coreAssets.length ? 'bg-emerald-400' : 'bg-sky-400'}`} />
                核心资产进度 {readyCoreCount}/{coreAssets.length}
              </span>
            )}
          </div>
          <p className="mt-1 text-xs text-gray-400">查看从提词器文案中拆解出的角色、场景与道具，任何编辑均与无限画布双向同步</p>
        </div>

        <div className="flex items-center gap-2.5">
          <button
            onClick={() => handleBatchGenerate('assets')}
            disabled={batchBusy}
            className="inline-flex items-center gap-1.5 rounded-full bg-white px-4 py-2 text-xs font-semibold text-black shadow-glow transition hover:bg-gray-100 active:scale-[0.98] disabled:opacity-60"
          >
            {batchBusy ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Sparkles className="h-3.5 w-3.5" />}
            {batchBusy ? '批量生成中...' : '一键批量生成资产'}
          </button>
          <button
            onClick={() => onSwitchView('storyboard')}
            className="inline-flex items-center gap-1.5 rounded-full border border-line bg-white/[0.04] px-4 py-2 text-xs font-medium text-gray-200 transition hover:border-lineLight hover:bg-white/[0.08] hover:text-white"
          >
            进入分镜板 <ArrowRight className="h-3.5 w-3.5" />
          </button>
        </div>
      </div>

      {/* 玻璃态分类筛选条 */}
      <div className="glass-panel mx-8 mb-5 flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-line px-3 py-2">
        <div className="flex flex-wrap items-center gap-1">
          <button
            onClick={() => setTab('all')}
            className={`rounded-full px-3.5 py-1.5 text-xs font-medium transition ${
              tab === 'all' ? 'bg-white text-black shadow' : 'text-gray-300 hover:bg-white/[0.06] hover:text-white'
            }`}
          >
            全部 {assets.length}
          </button>
          {(['character', 'scene', 'prop', 'image', 'video', 'script', 'text', 'audio'] as AssetType[]).map((t) => {
            const cnt = counts[t] || 0
            if (cnt === 0 && !['character', 'scene', 'prop'].includes(t)) return null
            return (
              <button
                key={t}
                onClick={() => setTab(t)}
                className={`rounded-full px-3 py-1.5 text-xs transition ${
                  tab === t ? 'bg-white font-medium text-black shadow' : 'text-gray-400 hover:bg-white/[0.06] hover:text-gray-100'
                }`}
              >
                {TYPE_META[t].label} {cnt}
              </button>
            )
          })}
          <span className="mx-1 h-3.5 w-px bg-line" />
          <button
            onClick={() => onSwitchView('storyboard')}
            className="rounded-full px-3 py-1.5 text-xs text-sky-300/85 hover:bg-sky-500/10 hover:text-sky-200"
          >
            分镜 {shots.length}
          </button>
          <button
            onClick={() => onSwitchView('editor')}
            className="rounded-full px-3 py-1.5 text-xs text-violet-300/85 hover:bg-violet-500/10 hover:text-violet-200"
          >
            成片 {exportCount}
          </button>
        </div>

        <div className="flex items-center gap-2">
          <div className="relative">
            <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-gray-500" />
            <input
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="搜索名称或提示词"
              className="w-36 rounded-full border border-line bg-[#0e1018] py-1.5 pl-8 pr-3 text-xs text-gray-200 outline-none transition-all focus:w-48 focus:border-sky-400/50"
            />
          </div>
          {failedCount > 0 && (
            <button
              onClick={() => handleBatchGenerate('failed')}
              title="重试全部失败的资产"
              className="inline-flex items-center gap-1 rounded-full border border-red-400/35 bg-red-500/10 px-3 py-1.5 text-xs text-red-200 transition hover:bg-red-500/20"
            >
              <RefreshCw className="h-3 w-3" /> 重试失败 ({failedCount})
            </button>
          )}
          <button
            onClick={() => setCreateOpen(true)}
            className="inline-flex items-center gap-1 rounded-full border border-line bg-white/[0.06] px-3 py-1.5 text-xs font-medium text-gray-100 transition hover:bg-white hover:text-black"
            title="新建资产"
          >
            <Plus className="h-3.5 w-3.5" /> 新建
          </button>
        </div>
      </div>

      {/* 分组画廊卡片网格 */}
      <div className="flex-1 space-y-8 overflow-y-auto px-8 pb-12">
        {grouped.length === 0 ? (
          <div className="glass-card flex h-72 flex-col items-center justify-center rounded-3xl border-dashed text-gray-400">
            <div className="mb-3 flex h-14 w-14 items-center justify-center rounded-2xl bg-white/[0.04] text-gray-500">
              <ImageIcon className="h-7 w-7" />
            </div>
            <p className="text-sm font-medium text-gray-200">暂无匹配资产</p>
            <p className="mt-1 text-xs text-gray-500">在右侧上传提词器文案后，会自动拆解出角色、场景与道具</p>
            {assets.length === 0 && (
              <button
                onClick={() => window.dispatchEvent(new Event('start-script'))}
                className="mt-4 rounded-full bg-white px-5 py-2 text-xs font-semibold text-black shadow-glow transition hover:bg-gray-200"
              >
                粘贴文案开始拆解
              </button>
            )}
          </div>
        ) : (
          grouped.map((g) => (
            <section key={g.type} className="animate-fadeIn">
              <div className="mb-3.5 flex items-center gap-2.5">
                <span className={`rounded-lg border bg-gradient-to-r px-2.5 py-0.5 text-xs font-medium ${TYPE_META[g.type].accent}`}>
                  {TYPE_META[g.type].label}
                </span>
                <span className="text-xs text-gray-500">{g.items.length} 项</span>
                <div className="h-px flex-1 bg-gradient-to-r from-white/[0.08] to-transparent" />
              </div>

              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
                {g.items.map((a) => {
                  const busy = !!genBusyMap[a.id] || a.status === 'running'
                  const isWide = g.type === 'scene'
                  return (
                    <div
                      key={a.id}
                      className={`glass-card group flex flex-col overflow-hidden rounded-2xl transition-all duration-200 hover:-translate-y-0.5 ${
                        isWide ? 'sm:col-span-2 lg:col-span-2' : ''
                      }`}
                    >
                      {/* 画面预览区 */}
                      <div
                        onClick={() => openEditor(a)}
                        className={`relative cursor-pointer overflow-hidden bg-[#0c0e14] ${isWide ? 'h-56' : 'h-48'}`}
                      >
                        {a.media_url ? (
                          <video
                            src={a.media_url}
                            className="h-full w-full object-contain transition duration-300 group-hover:scale-[1.03]"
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
                            className="h-full w-full object-contain transition duration-300 group-hover:scale-[1.04]"
                          />
                        ) : (
                          <div className="flex h-full w-full flex-col items-center justify-center gap-2 text-gray-600">
                            {g.type === 'character' ? (
                              <User className="h-9 w-9 opacity-60" />
                            ) : g.type === 'video' ? (
                              <Film className="h-9 w-9 opacity-60" />
                            ) : (
                              <ImageIcon className="h-9 w-9 opacity-60" />
                            )}
                            <span className="text-[11px] text-gray-600">点击编辑或生成</span>
                          </div>
                        )}

                        {/* 顶部渐暗遮罩保证角标清晰 */}
                        <div className="pointer-events-none absolute inset-x-0 top-0 h-14 bg-gradient-to-b from-black/60 to-transparent" />

                        {a.badge && (
                          <span className="absolute left-3 top-3 rounded-full border border-sky-300/30 bg-sky-500/80 px-2.5 py-0.5 text-[10px] font-medium text-white backdrop-blur">
                            {a.badge}
                          </span>
                        )}

                        {a.status === 'failed' && (
                          <span
                            title={a.error_message || '生成失败'}
                            className="absolute right-3 top-3 rounded-full border border-red-400/40 bg-red-600/90 px-2.5 py-0.5 text-[10px] font-medium text-white backdrop-blur"
                          >
                            生成失败
                          </span>
                        )}

                        {busy && (
                          <div className="absolute inset-0 flex flex-col items-center justify-center gap-2 bg-black/60 backdrop-blur-[2px]">
                            <Loader2 className="h-6 w-6 animate-spin text-sky-400" />
                            <span className="text-[11px] font-medium text-sky-100">正在生成...</span>
                          </div>
                        )}
                      </div>

                      {/* 底部信息与快捷按钮 */}
                      <div className="flex items-center justify-between gap-2 px-4 py-3">
                        <div className="min-w-0">
                          <div className="truncate text-sm font-medium text-white">{a.name}</div>
                          <div className="truncate text-[11px] text-gray-400">
                            {a.status === 'failed' && a.error_message ? a.error_message : a.description || a.prompt || '点击查看详情'}
                          </div>
                        </div>
                        <div className="flex shrink-0 items-center gap-1.5">
                          <button
                            onClick={() => openEditor(a)}
                            className="rounded-lg p-1.5 text-gray-400 transition hover:bg-white/[0.08] hover:text-white"
                            title="编辑提示词 / 切换模型 / 上传参考图"
                          >
                            <MoreHorizontal className="h-4 w-4" />
                          </button>
                          <button
                            onClick={() => handleGenerateOne(a)}
                            disabled={busy}
                            className="inline-flex items-center gap-1 rounded-full bg-white px-3 py-1.5 text-xs font-semibold text-black transition hover:bg-gray-200 active:scale-[0.97] disabled:opacity-50"
                          >
                            {busy ? <Loader2 className="h-3 w-3 animate-spin" /> : <Sparkles className="h-3 w-3" />}
                            {busy ? '生成中' : a.image_url || a.media_url ? '重绘' : '生成'}
                          </button>
                        </div>
                      </div>
                    </div>
                  )
                })}
              </div>
            </section>
          ))
        )}
      </div>

      {/* 资产详情与多模型生成弹窗（双栏预览+编辑） */}
      {editing && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4 backdrop-blur-md">
          <div className="glass-card w-full max-w-3xl animate-modalIn overflow-hidden rounded-3xl shadow-2xl">
            <div className="flex items-center justify-between border-b border-line px-6 py-4">
              <div>
                <h3 className="text-base font-semibold text-white">编辑资产 · {editing.name}</h3>
                <p className="text-[11px] text-gray-400">支持上传参考图、自由切换模型并实时同步画布节点</p>
              </div>
              <button onClick={() => setEditing(null)} className="rounded-lg p-1.5 text-gray-400 hover:bg-white/[0.08] hover:text-white">
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="grid grid-cols-1 gap-5 p-6 md:grid-cols-[240px_1fr]">
              {/* 左侧素材预览 */}
              <div className="flex flex-col gap-2.5">
                <div className="flex h-64 items-center justify-center overflow-hidden rounded-2xl border border-line bg-[#0a0c12]">
                  {editing.media_url ? (
                    <video src={editing.media_url} controls className="h-full w-full object-contain" />
                  ) : refImageUrl || editing.image_url ? (
                    <img src={refImageUrl || editing.image_url} alt={editing.name} className="h-full w-full object-contain" />
                  ) : (
                    <div className="text-center text-xs text-gray-600">
                      <ImageIcon className="mx-auto mb-2 h-8 w-8 opacity-60" />
                      暂无预览图
                    </div>
                  )}
                </div>
                <button
                  onClick={() => {
                    uploadTargetId.current = editing.id
                    uploadInputRef.current?.click()
                  }}
                  className="inline-flex w-full items-center justify-center gap-1.5 rounded-xl border border-line bg-white/[0.04] py-2 text-xs text-gray-200 transition hover:border-sky-400/50 hover:text-white"
                >
                  <Upload className="h-3.5 w-3.5" /> 上传 / 替换参考图
                </button>
              </div>

              {/* 右侧参数编辑 */}
              <div className="space-y-3.5 text-xs">
                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label className="mb-1 block text-gray-400">名称</label>
                    <input
                      value={editing.name}
                      onChange={(e) => setEditing({ ...editing, name: e.target.value })}
                      className="w-full rounded-xl border border-line bg-[#0e1118] px-3 py-2 text-sm text-white outline-none focus:border-sky-400/60"
                    />
                  </div>
                  <div>
                    <label className="mb-1 block text-gray-400">角标标签</label>
                    <input
                      value={editing.badge}
                      onChange={(e) => setEditing({ ...editing, badge: e.target.value })}
                      className="w-full rounded-xl border border-line bg-[#0e1118] px-3 py-2 text-sm text-white outline-none focus:border-sky-400/60"
                    />
                  </div>
                </div>

                <div>
                  <label className="mb-1 block text-gray-400">简短说明</label>
                  <input
                    value={editing.description}
                    onChange={(e) => setEditing({ ...editing, description: e.target.value })}
                    className="w-full rounded-xl border border-line bg-[#0e1118] px-3 py-2 text-sm text-white outline-none focus:border-sky-400/60"
                  />
                </div>

                <div>
                  <label className="mb-1 block text-gray-400">画面提示词（生成时会自动叠加已锁定画风）</label>
                  <textarea
                    rows={3}
                    value={editing.prompt}
                    onChange={(e) => setEditing({ ...editing, prompt: e.target.value })}
                    className="w-full rounded-xl border border-line bg-[#0e1118] px-3 py-2 text-sm text-white outline-none focus:border-sky-400/60"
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
                      className="w-full rounded-xl border border-line bg-[#0e1118] px-3 py-2 text-sm text-white outline-none focus:border-sky-400/60"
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
                      className="w-full rounded-xl border border-line bg-[#0e1118] px-3 py-2 text-sm text-white outline-none focus:border-sky-400/60"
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
                      if (!window.confirm('确定删除这个资产吗？删除后对应磁盘文件也会清理且无法找回。')) return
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
                    className="inline-flex items-center gap-1.5 rounded-xl bg-white px-4 py-2 text-xs font-semibold text-black shadow-glow transition hover:bg-gray-200"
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
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4 backdrop-blur-md">
          <form onSubmit={handleCreate} className="glass-card w-full max-w-md animate-modalIn rounded-3xl p-6 shadow-2xl">
            <div className="mb-4 flex items-center justify-between">
              <h3 className="text-base font-semibold text-white">新建资产</h3>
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
                  className="w-full rounded-xl border border-line bg-[#0e1118] px-3 py-2 text-sm text-white outline-none"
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
                  className="w-full rounded-xl border border-line bg-[#0e1118] px-3 py-2 text-sm text-white outline-none focus:border-sky-400/60"
                />
              </div>
              <div>
                <label className="mb-1 block text-gray-400">简短描述</label>
                <input
                  value={newDesc}
                  onChange={(e) => setNewDesc(e.target.value)}
                  placeholder="角色外貌或场景氛围"
                  className="w-full rounded-xl border border-line bg-[#0e1118] px-3 py-2 text-sm text-white outline-none focus:border-sky-400/60"
                />
              </div>
              <div>
                <label className="mb-1 block text-gray-400">绘图/视频提示词</label>
                <textarea
                  rows={3}
                  value={newPrompt}
                  onChange={(e) => setNewPrompt(e.target.value)}
                  className="w-full rounded-xl border border-line bg-[#0e1118] px-3 py-2 text-sm text-white outline-none focus:border-sky-400/60"
                />
              </div>
              <button type="submit" className="mt-1 w-full rounded-xl bg-white py-2.5 text-sm font-semibold text-black shadow-glow transition hover:bg-gray-200">
                添加到资产库并同步画布
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  )
}
