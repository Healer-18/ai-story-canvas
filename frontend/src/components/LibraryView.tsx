import React, { useEffect, useMemo, useRef, useState } from 'react'
import {
  Bookmark,
  Download,
  Film,
  Image as ImageIcon,
  Import,
  Mic,
  Music,
  Plus,
  Search,
  SlidersHorizontal,
  Trash2,
  Upload,
  User,
  X,
} from 'lucide-react'
import { api } from '../api'
import { appConfirm } from './AppDialog'
import type { LibraryItem, TtsVoice } from '../types'

interface Props {
  projectId: number | null
  projectName: string
  items: LibraryItem[]
  onRefreshLibrary: () => Promise<void>
  onRefreshProject: () => Promise<void>
  onToast: (text: string, isErr?: boolean) => void
}

type LibType = LibraryItem['asset_type']

const TYPE_META: Record<LibType, { label: string; dot: string; badge: string }> = {
  character: { label: '角色', dot: 'bg-sky-400', badge: 'bg-sky-500/25 text-sky-200 border-sky-400/35' },
  scene: { label: '场景', dot: 'bg-emerald-400', badge: 'bg-emerald-500/25 text-emerald-200 border-emerald-400/35' },
  prop: { label: '道具', dot: 'bg-cyan-400', badge: 'bg-cyan-500/25 text-cyan-200 border-cyan-400/35' },
  image: { label: '图片', dot: 'bg-indigo-400', badge: 'bg-indigo-500/25 text-indigo-200 border-indigo-400/35' },
  video: { label: '视频', dot: 'bg-violet-400', badge: 'bg-violet-500/25 text-violet-200 border-violet-400/35' },
  audio: { label: '音频', dot: 'bg-amber-400', badge: 'bg-amber-500/25 text-amber-200 border-amber-400/35' },
}

export const LibraryView: React.FC<Props> = ({
  projectId,
  projectName,
  items,
  onRefreshLibrary,
  onRefreshProject,
  onToast,
}) => {
  const [tab, setTab] = useState<'all' | LibType>('all')
  const [query, setQuery] = useState('')
  const [editing, setEditing] = useState<LibraryItem | null>(null)
  const [createOpen, setCreateOpen] = useState(false)
  const [uploadType, setUploadType] = useState<LibType>('character')
  const [newName, setNewName] = useState('')
  const [newType, setNewType] = useState<LibType>('character')
  const [newTags, setNewTags] = useState('')
  const [newDesc, setNewDesc] = useState('')
  const [newPrompt, setNewPrompt] = useState('')
  const [busyId, setBusyId] = useState<number | null>(null)
  const [ttsVoices, setTtsVoices] = useState<TtsVoice[]>([])
  const uploadInputRef = useRef<HTMLInputElement | null>(null)
  const itemImgRef = useRef<HTMLInputElement | null>(null)

  useEffect(() => {
    api.listTtsVoices().then(setTtsVoices).catch(() => {})
  }, [])

  const voiceNameMap = useMemo(() => Object.fromEntries(ttsVoices.map((v) => [v.id, v.name])), [ttsVoices])

  const counts = useMemo(() => {
    const c: Record<string, number> = {}
    for (const i of items) c[i.asset_type] = (c[i.asset_type] || 0) + 1
    return c
  }, [items])

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase()
    return items.filter((i) => {
      if (tab !== 'all' && i.asset_type !== tab) return false
      if (q && !`${i.name}${i.tags}${i.description}${i.prompt}`.toLowerCase().includes(q)) return false
      return true
    })
  }, [items, tab, query])

  const handleImport = async (item: LibraryItem) => {
    if (!projectId) return onToast('请先选择一个目标项目', true)
    setBusyId(item.id)
    try {
      await api.importLibraryToProject(item.id, projectId)
      await onRefreshProject()
      onToast(`已将「${item.name}」导入当前项目「${projectName}」，并同步到画布`)
    } catch (err: any) {
      onToast(err.message || '导入失败', true)
    } finally {
      setBusyId(null)
    }
  }

  const handleUploadLocal = async (file: File) => {
    try {
      const created = await api.uploadLibraryFile(file, { asset_type: uploadType })
      await onRefreshLibrary()
      onToast(`已上传「${created.name}」到全局公共素材库`)
    } catch (err: any) {
      onToast(err.message || '上传失败', true)
    }
  }

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!newName.trim()) return
    try {
      await api.createLibraryItem({
        name: newName.trim(),
        asset_type: newType,
        tags: newTags.trim(),
        description: newDesc.trim(),
        prompt: newPrompt.trim() || newDesc.trim(),
      })
      setNewName('')
      setNewTags('')
      setNewDesc('')
      setNewPrompt('')
      setCreateOpen(false)
      await onRefreshLibrary()
      onToast('已保存到全局公共素材库')
    } catch (err: any) {
      onToast(err.message || '创建失败', true)
    }
  }

  return (
    <div className="flex h-full flex-col overflow-hidden">
      <input
        ref={uploadInputRef}
        type="file"
        accept="image/*,video/*,audio/*"
        className="hidden"
        onChange={(e) => {
          const f = e.target.files?.[0]
          if (f) handleUploadLocal(f)
          e.target.value = ''
        }}
      />
      <input
        ref={itemImgRef}
        type="file"
        accept="image/*"
        className="hidden"
        onChange={async (e) => {
          const f = e.target.files?.[0]
          if (!f || !editing) return
          try {
            const updated = await api.uploadLibraryItemImage(editing.id, f)
            setEditing(updated)
            await onRefreshLibrary()
            onToast('封面/参考图已更新')
          } catch (err: any) {
            onToast(err.message || '上传失败', true)
          } finally {
            e.target.value = ''
          }
        }}
      />

      {/* 顶部 Hero 面板 */}
      <div className="px-6 pb-4 pt-5">
        <div className="glass-card relative overflow-hidden rounded-3xl p-5">
          <div className="pointer-events-none absolute -right-12 -top-16 h-48 w-64 rounded-full bg-gradient-to-br from-violet-500/20 via-sky-500/15 to-teal-500/20 blur-3xl" />

          <div className="relative flex flex-wrap items-center justify-between gap-4">
            <div className="min-w-0">
              <div className="flex items-center gap-3">
                <h1 className="flex items-center gap-2 text-xl font-bold tracking-tight text-white">
                  <Bookmark className="h-5 w-5 text-teal-400" /> 全局公共素材库
                </h1>
                <span className="rounded-full border border-sky-400/30 bg-sky-500/10 px-2.5 py-0.5 text-[11px] font-medium text-sky-200 tabular-nums">
                  共 {items.length} 项永久资产
                </span>
              </div>
              <p className="mt-1 text-xs text-gray-400">
                跨项目永久保存常用主角定妆照、固定场景、道具、视频与音频；新建剧集时一键导入复用，不会随单个项目删除而丢失
              </p>
              <div className="mt-2.5 flex flex-wrap items-center gap-3 text-[11px] text-gray-400 tabular-nums">
                <span className="inline-flex items-center gap-1"><i className="h-1.5 w-1.5 rounded-full bg-sky-400" />角色 {counts.character || 0}</span>
                <span className="inline-flex items-center gap-1"><i className="h-1.5 w-1.5 rounded-full bg-emerald-400" />场景 {counts.scene || 0}</span>
                <span className="inline-flex items-center gap-1"><i className="h-1.5 w-1.5 rounded-full bg-cyan-400" />道具 {counts.prop || 0}</span>
                <span className="inline-flex items-center gap-1"><i className="h-1.5 w-1.5 rounded-full bg-violet-400" />视频 {counts.video || 0}</span>
                <span className="inline-flex items-center gap-1"><i className="h-1.5 w-1.5 rounded-full bg-amber-400" />音频 {counts.audio || 0}</span>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <div className="flex items-center rounded-full border border-line bg-[#0b0e16] p-0.5 text-xs">
                <select
                  value={uploadType}
                  onChange={(e) => setUploadType(e.target.value as LibType)}
                  className="rounded-full bg-transparent px-2.5 py-1 text-xs text-gray-200 outline-none"
                  title="上传入库分类"
                >
                  <option value="character">角色</option>
                  <option value="scene">场景</option>
                  <option value="prop">道具</option>
                  <option value="image">图片</option>
                  <option value="video">视频</option>
                  <option value="audio">音频</option>
                </select>
                <button
                  onClick={() => uploadInputRef.current?.click()}
                  className="btn-aurora inline-flex items-center gap-1.5 rounded-full px-3.5 py-1.5 text-xs font-semibold"
                >
                  <Upload className="h-3.5 w-3.5" /> 上传本地素材
                </button>
              </div>
              <button
                onClick={async () => {
                  try {
                    const res = await api.seedStarterPack()
                    await onRefreshLibrary()
                    await onRefreshProject()
                    onToast(
                      res.added_library || res.added_templates
                        ? `已补充开源预置素材 +${res.added_library} 项、工作流模板 +${res.added_templates} 套`
                        : '开源预置素材与模板已全部就绪',
                    )
                  } catch (err: any) {
                    onToast(err.message || '补充预置包失败', true)
                  }
                }}
                className="inline-flex items-center gap-1.5 rounded-full border border-line bg-white/[0.04] px-3.5 py-2 text-xs font-medium text-gray-200 transition hover:border-lineLight hover:text-white"
              >
                <Download className="h-3.5 w-3.5" /> 补充开源预置素材
              </button>
              <button
                onClick={() => setCreateOpen(true)}
                className="inline-flex items-center gap-1.5 rounded-full border border-line bg-white/[0.06] px-3.5 py-2 text-xs font-medium text-white transition hover:border-lineLight"
              >
                <Plus className="h-3.5 w-3.5" /> 新建档案
              </button>
            </div>
          </div>
        </div>
      </div>

      {/* 分类筛选与搜索 */}
      <div className="mx-6 mb-4 flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-1 rounded-full border border-line bg-[#0d1018]/80 p-1">
          <button
            onClick={() => setTab('all')}
            className={`rounded-full px-3 py-1 text-xs transition ${
              tab === 'all' ? 'bg-white font-semibold text-black shadow' : 'text-gray-400 hover:text-white'
            }`}
          >
            全部 {items.length}
          </button>
          {(['character', 'scene', 'prop', 'image', 'video', 'audio'] as LibType[]).map((t) => (
            <button
              key={t}
              onClick={() => setTab(t)}
              className={`rounded-full px-3 py-1 text-xs transition ${
                tab === t ? 'bg-white font-semibold text-black shadow' : 'text-gray-400 hover:text-white'
              }`}
            >
              {TYPE_META[t].label} {counts[t] || 0}
            </button>
          ))}
        </div>

        <div className="relative">
          <Search className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-gray-500" />
          <input
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="搜索名称、标签或提示词..."
            className="w-48 rounded-full border border-line bg-[#0d1018] py-1.5 pl-8 pr-3 text-xs text-gray-200 outline-none transition-all focus:w-60 focus:border-sky-400/50"
          />
        </div>
      </div>

      {/* 素材卡片墙 */}
      <div className="flex-1 overflow-y-auto px-6 pb-10">
        {filtered.length === 0 ? (
          <div className="glass-card flex h-72 flex-col items-center justify-center rounded-3xl border-dashed px-6 text-center text-gray-400">
            <div className="mb-3 flex h-14 w-14 items-center justify-center rounded-2xl border border-white/10 bg-white/[0.03] text-teal-400">
              <Bookmark className="h-7 w-7" />
            </div>
            <p className="text-sm font-semibold text-gray-200">全局公共素材库暂时还是空的</p>
            <p className="mt-1.5 max-w-md text-xs leading-relaxed text-gray-500">
              你可以点击右上角「上传本地素材」直接存入图片/视频/音频，或者回到「剧组资产库」，点击满意角色或场景卡片上的书签图标一键收藏到这里！
            </p>
          </div>
        ) : (
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3 2xl:grid-cols-4">
            {filtered.map((item) => {
              const meta = TYPE_META[item.asset_type] || TYPE_META.image
              const isWide = item.asset_type === 'scene'
              return (
                <div
                  key={item.id}
                  className={`glass-card group relative flex flex-col overflow-hidden rounded-2xl transition-transform duration-150 hover:-translate-y-0.5 hover:shadow-[0_14px_28px_-14px_rgba(56,189,248,0.2)] ${
                    isWide ? 'sm:col-span-2' : ''
                  }`}
                >
                  <div
                    onClick={() => setEditing({ ...item })}
                    className={`relative cursor-pointer overflow-hidden bg-[#090c14] ${isWide ? 'h-60' : 'h-56'}`}
                  >
                    {item.asset_type === 'audio' && item.media_url ? (
                      <div className="studio-stage flex h-full w-full flex-col items-center justify-center gap-3 px-4" onClick={(e) => e.stopPropagation()}>
                        <div className="flex h-12 w-12 items-center justify-center rounded-2xl bg-amber-500/20 text-amber-300">
                          <Music className="h-6 w-6" />
                        </div>
                        <audio src={item.media_url} controls className="h-8 w-full max-w-[240px]" />
                      </div>
                    ) : item.media_url ? (
                      <video
                        src={item.media_url}
                        className="h-full w-full object-cover transition duration-500 group-hover:scale-105"
                        muted
                        loop
                        playsInline
                        onMouseEnter={(e) => e.currentTarget.play()}
                        onMouseLeave={(e) => e.currentTarget.pause()}
                      />
                    ) : item.image_url ? (
                      <img
                        src={item.image_url}
                        alt={item.name}
                        loading="lazy"
                        decoding="async"
                        className={`h-full w-full object-cover transition-transform duration-300 group-hover:scale-105 ${
                          item.asset_type === 'character' ? 'object-[50%_18%]' : 'object-center'
                        }`}
                      />
                    ) : (
                      <div className="studio-stage flex h-full w-full flex-col items-center justify-center gap-2 text-gray-600">
                        {item.asset_type === 'character' ? (
                          <User className="h-10 w-10 opacity-50" />
                        ) : item.asset_type === 'video' ? (
                          <Film className="h-10 w-10 opacity-50" />
                        ) : (
                          <ImageIcon className="h-10 w-10 opacity-50" />
                        )}
                        <span className="text-[11px] text-gray-500">点击编辑或上传封面</span>
                      </div>
                    )}

                    <div className="pointer-events-none absolute inset-x-0 top-0 h-16 bg-gradient-to-b from-black/65 to-transparent" />
                    <div className="pointer-events-none absolute inset-x-0 bottom-0 h-28 bg-gradient-to-t from-[#070910] via-[#070910]/75 to-transparent" />

                    <div className="absolute inset-x-3 top-3 flex items-center justify-between gap-2">
                      <span className={`rounded-full border px-2.5 py-0.5 text-[10px] font-medium ${meta.badge}`}>
                        {meta.label}
                        {item.badge ? ` · ${item.badge}` : ''}
                      </span>
                      <div className="flex items-center gap-1.5">
                        {item.voice_name && (
                          <span className="inline-flex items-center gap-0.5 rounded-full border border-amber-400/40 bg-amber-500/90 px-2 py-0.5 text-[10px] font-semibold text-black">
                            <Mic className="h-2.5 w-2.5" />
                            {(voiceNameMap[item.voice_name] || item.voice_name).split('（')[0]}
                          </span>
                        )}
                        {item.turnaround_url && (
                          <span className="rounded-full border border-emerald-400/40 bg-emerald-500/90 px-2 py-0.5 text-[10px] font-semibold text-white">
                            3视角已锁
                          </span>
                        )}
                        {item.tags && (
                          <span className="max-w-[100px] truncate rounded-full bg-black/75 px-2 py-0.5 text-[10px] text-gray-300">
                            {item.tags}
                          </span>
                        )}
                      </div>
                    </div>

                    <div className="poster-keep-white absolute inset-x-0 bottom-0 flex items-end justify-between gap-2 p-3.5">
                      <div className="min-w-0">
                        <div className="truncate text-sm font-semibold text-white drop-shadow">{item.name}</div>
                        <div className="mt-0.5 truncate text-[11px] text-gray-300/80">{item.description || item.prompt || '点击查看详情'}</div>
                      </div>
                      <div className="flex shrink-0 items-center gap-1.5" onClick={(e) => e.stopPropagation()}>
                        <button
                          onClick={() => setEditing({ ...item })}
                          className="rounded-full border border-white/15 bg-black/75 p-1.5 text-gray-200 transition hover:bg-white hover:text-black"
                          title="编辑档案"
                        >
                          <SlidersHorizontal className="h-3.5 w-3.5" />
                        </button>
                        <button
                          onClick={() => handleImport(item)}
                          disabled={busyId === item.id || !projectId}
                          className="btn-aurora inline-flex items-center gap-1 rounded-full px-3 py-1.5 text-[11px] font-semibold"
                          title={`一键导入到当前项目「${projectName}」`}
                        >
                          <Import className="h-3 w-3" />
                          {busyId === item.id ? '导入中' : '导入项目'}
                        </button>
                      </div>
                    </div>
                  </div>
                </div>
              )
            })}
          </div>
        )}
      </div>

      {/* 编辑公共素材弹窗 */}
      {editing && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 p-4 backdrop-blur-md">
          <div className="glass-card w-full max-w-3xl animate-modalIn overflow-hidden rounded-3xl shadow-2xl">
            <div className="flex items-center justify-between border-b border-line px-6 py-4">
              <div>
                <h3 className="text-base font-semibold text-white">公共素材档案 · {editing.name}</h3>
                <p className="text-[11px] text-gray-400">全局永久保存，可随时一键导入到任意短剧项目</p>
              </div>
              <button onClick={() => setEditing(null)} className="rounded-xl p-1.5 text-gray-400 hover:bg-white/[0.08] hover:text-white">
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="grid grid-cols-1 gap-5 p-6 md:grid-cols-[240px_1fr]">
              <div className="flex flex-col gap-2.5">
                <div className="studio-stage flex h-64 items-center justify-center overflow-hidden rounded-2xl border border-line">
                  {editing.asset_type === 'audio' && editing.media_url ? (
                    <audio src={editing.media_url} controls className="w-52" />
                  ) : editing.media_url ? (
                    <video src={editing.media_url} controls className="h-full w-full object-contain" />
                  ) : editing.image_url ? (
                    <img src={editing.image_url} alt={editing.name} className="h-full w-full object-contain" />
                  ) : (
                    <div className="text-center text-xs text-gray-500">
                      <ImageIcon className="mx-auto mb-2 h-8 w-8 opacity-60" />
                      暂无封面图
                    </div>
                  )}
                </div>
                {editing.turnaround_url && (
                  <div className="overflow-hidden rounded-xl border border-emerald-400/35 bg-[#090c14] p-1.5">
                    <div className="mb-1 text-[10px] font-medium text-emerald-300">已绑定三视图设定卡（导入项目自动同步）</div>
                    <img src={editing.turnaround_url} alt="三视图" className="h-24 w-full rounded-lg object-contain" />
                  </div>
                )}
                <button
                  onClick={() => itemImgRef.current?.click()}
                  className="inline-flex w-full items-center justify-center gap-1.5 rounded-xl border border-line bg-white/[0.04] py-2 text-xs text-gray-200 transition hover:border-sky-400/50 hover:text-white"
                >
                  <Upload className="h-3.5 w-3.5" /> 上传 / 替换封面图
                </button>
                {(editing.media_url || editing.image_url) && (
                  <a
                    href={editing.media_url || editing.image_url}
                    download
                    className="inline-flex w-full items-center justify-center gap-1.5 rounded-xl border border-line bg-white/[0.03] py-2 text-xs text-gray-300 hover:text-white"
                  >
                    <Download className="h-3.5 w-3.5" /> 下载原文件
                  </a>
                )}
              </div>

              <div className="space-y-3 text-xs">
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
                    <label className="mb-1 block text-gray-400">分类</label>
                    <select
                      value={editing.asset_type}
                      onChange={(e) => setEditing({ ...editing, asset_type: e.target.value as LibType })}
                      className="w-full rounded-xl border border-line bg-[#0b0e16] px-3 py-2 text-sm text-white outline-none"
                    >
                      <option value="character">角色</option>
                      <option value="scene">场景</option>
                      <option value="prop">道具</option>
                      <option value="image">图片</option>
                      <option value="video">视频</option>
                      <option value="audio">音频</option>
                    </select>
                  </div>
                </div>
                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label className="mb-1 block text-gray-400">角标</label>
                    <input
                      value={editing.badge}
                      onChange={(e) => setEditing({ ...editing, badge: e.target.value })}
                      className="w-full rounded-xl border border-line bg-[#0b0e16] px-3 py-2 text-sm text-white outline-none"
                    />
                  </div>
                  <div>
                    <label className="mb-1 block text-gray-400">标签（方便检索）</label>
                    <input
                      value={editing.tags}
                      onChange={(e) => setEditing({ ...editing, tags: e.target.value })}
                      placeholder="例如：男主, 都市, 固定口播"
                      className="w-full rounded-xl border border-line bg-[#0b0e16] px-3 py-2 text-sm text-white outline-none"
                    />
                  </div>
                </div>
                <div>
                  <label className="mb-1 block text-gray-400">简短描述</label>
                  <input
                    value={editing.description}
                    onChange={(e) => setEditing({ ...editing, description: e.target.value })}
                    className="w-full rounded-xl border border-line bg-[#0b0e16] px-3 py-2 text-sm text-white outline-none"
                  />
                </div>
                {editing.asset_type === 'character' && (
                  <div>
                    <label className="mb-1 flex items-center gap-1.5 text-gray-400">
                      <Mic className="h-3 w-3 text-amber-400" /> 角色专属音色（导入项目时自动带入）
                    </label>
                    <select
                      value={editing.voice_name || ''}
                      onChange={(e) => setEditing({ ...editing, voice_name: e.target.value })}
                      className="w-full rounded-xl border border-line bg-[#0b0e16] px-3 py-2 text-sm text-white outline-none"
                    >
                      <option value="">跟随系统默认音色</option>
                      {ttsVoices.map((v) => (
                        <option key={v.id} value={v.id}>
                          {v.name} — {v.desc}
                        </option>
                      ))}
                    </select>
                  </div>
                )}
                <div>
                  <label className="mb-1 block text-gray-400">复用提示词</label>
                  <textarea
                    rows={3}
                    value={editing.prompt}
                    onChange={(e) => setEditing({ ...editing, prompt: e.target.value })}
                    className="w-full rounded-xl border border-line bg-[#0b0e16] px-3 py-2 text-sm text-white outline-none"
                  />
                </div>

                <div className="flex items-center gap-2 pt-2">
                  <button
                    onClick={async () => {
                      if (!(await appConfirm(`确定从公共素材库移除「${editing.name}」吗？`, { danger: true }))) return
                      try {
                        await api.deleteLibraryItem(editing.id)
                        setEditing(null)
                        await onRefreshLibrary()
                        onToast('已从公共素材库移除')
                      } catch (err: any) {
                        onToast(err.message || '删除失败', true)
                      }
                    }}
                    className="inline-flex items-center gap-1.5 rounded-xl border border-red-500/30 bg-red-500/10 px-3 py-2 text-xs text-red-300 hover:bg-red-500/20"
                  >
                    <Trash2 className="h-3.5 w-3.5" /> 删除
                  </button>
                  <div className="flex-1" />
                  <button
                    onClick={async () => {
                      try {
                        await api.updateLibraryItem(editing.id, {
                          name: editing.name,
                          asset_type: editing.asset_type,
                          badge: editing.badge,
                          tags: editing.tags,
                          description: editing.description,
                          prompt: editing.prompt,
                          voice_name: editing.voice_name || '',
                        })
                        await onRefreshLibrary()
                        setEditing(null)
                        onToast('公共素材已保存')
                      } catch (err: any) {
                        onToast(err.message || '保存失败', true)
                      }
                    }}
                    className="rounded-xl border border-line bg-white/[0.06] px-4 py-2 text-xs text-white hover:bg-white/[0.12]"
                  >
                    保存修改
                  </button>
                  <button
                    onClick={async () => {
                      const target = editing
                      setEditing(null)
                      await handleImport(target)
                    }}
                    disabled={!projectId}
                    className="btn-aurora inline-flex items-center gap-1.5 rounded-xl px-4 py-2 text-xs font-semibold"
                  >
                    <Import className="h-3.5 w-3.5" /> 导入当前项目
                  </button>
                </div>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* 新建公共档案弹窗 */}
      {createOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 p-4 backdrop-blur-md">
          <form onSubmit={handleCreate} className="glass-card w-full max-w-md animate-modalIn rounded-3xl p-6 shadow-2xl">
            <div className="mb-4 flex items-center justify-between">
              <h3 className="text-base font-semibold text-white">新建公共资产档案</h3>
              <button type="button" onClick={() => setCreateOpen(false)} className="rounded-lg p-1 text-gray-400 hover:bg-white/[0.08] hover:text-white">
                <X className="h-4 w-4" />
              </button>
            </div>
            <div className="space-y-3 text-xs">
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="mb-1 block text-gray-400">分类</label>
                  <select value={newType} onChange={(e) => setNewType(e.target.value as LibType)} className="w-full rounded-xl border border-line bg-[#0b0e16] px-3 py-2 text-sm text-white outline-none">
                    <option value="character">角色</option>
                    <option value="scene">场景</option>
                    <option value="prop">道具</option>
                    <option value="image">图片</option>
                    <option value="video">视频</option>
                  </select>
                </div>
                <div>
                  <label className="mb-1 block text-gray-400">标签</label>
                  <input value={newTags} onChange={(e) => setNewTags(e.target.value)} placeholder="如：固定主角" className="w-full rounded-xl border border-line bg-[#0b0e16] px-3 py-2 text-sm text-white outline-none" />
                </div>
              </div>
              <div>
                <label className="mb-1 block text-gray-400">名称</label>
                <input value={newName} onChange={(e) => setNewName(e.target.value)} placeholder="例如：固定男主 / 直播间主场景" className="w-full rounded-xl border border-line bg-[#0b0e16] px-3 py-2 text-sm text-white outline-none" />
              </div>
              <div>
                <label className="mb-1 block text-gray-400">简短描述</label>
                <input value={newDesc} onChange={(e) => setNewDesc(e.target.value)} className="w-full rounded-xl border border-line bg-[#0b0e16] px-3 py-2 text-sm text-white outline-none" />
              </div>
              <div>
                <label className="mb-1 block text-gray-400">提示词</label>
                <textarea rows={3} value={newPrompt} onChange={(e) => setNewPrompt(e.target.value)} className="w-full rounded-xl border border-line bg-[#0b0e16] px-3 py-2 text-sm text-white outline-none" />
              </div>
              <button type="submit" className="btn-aurora mt-1 w-full rounded-xl py-2.5 text-sm font-semibold">
                存入全局公共素材库
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  )
}
