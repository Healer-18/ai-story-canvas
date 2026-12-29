import React, { useCallback, useEffect, useRef, useState } from 'react'
import {
  AlertCircle,
  ArrowUpCircle,
  Bookmark,
  CheckCircle2,
  Clapperboard,
  Cpu,
  Download,
  FolderOpen,
  GitBranch,
  LayoutGrid,
  Palette,
  PanelRightClose,
  PanelRightOpen,
  Pencil,
  Plus,
  Trash2,
  Wand2,
} from 'lucide-react'
import { api } from './api'
import { AssetsView } from './components/AssetsView'
import { BusyBar } from './components/BusyBar'
import { CanvasView } from './components/CanvasView'
import { EditorView } from './components/EditorView'
import { LibraryView } from './components/LibraryView'
import { ModelManagerModal } from './components/ModelManagerModal'
import { RightAgentPanel } from './components/RightAgentPanel'
import { StoryboardView } from './components/StoryboardView'
import { StudioView } from './components/StudioView'
import { UpdateModal } from './components/UpdateModal'
import type { ActiveView, AppTheme, LibraryItem, ModelConfig, ModelPreset, Project, ProjectDetail, UpdateCheckInfo } from './types'

const BrandLogoStarCurtain: React.FC<{ className?: string }> = ({ className = 'h-9 w-9' }) => (
  <svg viewBox="0 0 40 40" fill="none" xmlns="http://www.w3.org/2000/svg" className={className}>
    <defs>
      <linearGradient id="xm-bg" x1="0" y1="0" x2="40" y2="40" gradientUnits="userSpaceOnUse">
        <stop stopColor="#0E1528" />
        <stop offset="1" stopColor="#070A13" />
      </linearGradient>
      <linearGradient id="xm-grad" x1="2" y1="2" x2="38" y2="38" gradientUnits="userSpaceOnUse">
        <stop stopColor="#2DD4BF" />
        <stop offset="0.5" stopColor="#38BDF8" />
        <stop offset="1" stopColor="#A855F7" />
      </linearGradient>
      <radialGradient id="xm-glow" cx="0" cy="0" r="1" gradientUnits="userSpaceOnUse" gradientTransform="translate(20 20) rotate(45) scale(15)">
        <stop stopColor="#38BDF8" stopOpacity="0.42" />
        <stop offset="0.6" stopColor="#A855F7" stopOpacity="0.16" />
        <stop offset="1" stopColor="#070A13" stopOpacity="0" />
      </radialGradient>
      <linearGradient id="xm-star" x1="12" y1="10" x2="28" y2="30" gradientUnits="userSpaceOnUse">
        <stop stopColor="#FFFFFF" />
        <stop offset="0.55" stopColor="#E0F2FE" />
        <stop offset="1" stopColor="#5EEAD4" />
      </linearGradient>
    </defs>
    {/* 深空圆角底板与极光描边 */}
    <rect width="40" height="40" rx="11" fill="url(#xm-bg)" />
    <circle cx="20" cy="20" r="15" fill="url(#xm-glow)" />
    <rect x="0.85" y="0.85" width="38.3" height="38.3" rx="10.15" stroke="url(#xm-grad)" strokeOpacity="0.82" strokeWidth="1.5" />
    {/* 电影宽银幕取景框（幕） */}
    <rect x="6.5" y="10.6" width="27" height="18.8" rx="4.5" fill="#0B1120" fillOpacity="0.55" stroke="url(#xm-grad)" strokeWidth="1.65" />
    {/* 柔和极光星轨 */}
    <path d="M9.6 25.4C13.8 20.2 21.8 16.2 30.2 14.6" stroke="url(#xm-grad)" strokeWidth="1.35" strokeLinecap="round" strokeOpacity="0.7" />
    {/* 破框璀璨四角星芒（星） */}
    <path
      d="M20 8.8C20.7 15.2 24.8 19.3 31.2 20C24.8 20.7 20.7 24.8 20 31.2C19.3 24.8 15.2 20.7 8.8 20C15.2 19.3 19.3 15.2 20 8.8Z"
      fill="url(#xm-star)"
    />
    {/* 伴星与星尘点缀 */}
    <path d="M28.6 12.2L29.2 13.8L30.8 14.4L29.2 15L28.6 16.6L28 15L26.4 14.4L28 13.8L28.6 12.2Z" fill="#FDE68A" />
    <circle cx="11.6" cy="25.2" r="1.2" fill="#C084FC" />
  </svg>
)

export function App() {
  const [projects, setProjects] = useState<Project[]>([])
  const [activeProjectId, setActiveProjectId] = useState<number | null>(null)
  const [detail, setDetail] = useState<ProjectDetail | null>(null)
  const [models, setModels] = useState<ModelConfig[]>([])
  const [presets, setPresets] = useState<ModelPreset[]>([])
  const [libraryItems, setLibraryItems] = useState<LibraryItem[]>([])
  const [view, setView] = useState<ActiveView>('assets')
  const [modelsOpen, setModelsOpen] = useState(false)
  const [updateOpen, setUpdateOpen] = useState(false)
  const [updateInfo, setUpdateInfo] = useState<UpdateCheckInfo | null>(null)
  const [hideUpdateBanner, setHideUpdateBanner] = useState(false)
  const [refreshToken, setRefreshToken] = useState(0)
  const [toast, setToast] = useState<{ text: string; isErr?: boolean } | null>(null)
  const [rightOpen, setRightOpen] = useState(true)
  const [hideTip, setHideTip] = useState(false)
  const [theme, setTheme] = useState<AppTheme>(() => {
    const saved = localStorage.getItem('xingmu_theme')
    if (saved === 'aurora' || saved === 'noir-gold' || saved === 'daylight') return saved
    return 'aurora'
  })
  const toastTimerRef = useRef<number | null>(null)

  useEffect(() => {
    document.documentElement.setAttribute('data-theme', theme)
    localStorage.setItem('xingmu_theme', theme)
  }, [theme])

  useEffect(() => {
    // 启动 2 秒后静默检查一次官方新版本，离线不打扰
    const timer = window.setTimeout(() => {
      api
        .checkUpdate(false)
        .then((res) => setUpdateInfo(res))
        .catch(() => {})
    }, 2000)
    return () => window.clearTimeout(timer)
  }, [])

  useEffect(() => {
    const start = () => {
      setRightOpen(true)
      window.setTimeout(() => document.querySelector<HTMLTextAreaElement>('textarea[placeholder^="输入想法"]')?.focus(), 100)
    }
    window.addEventListener('start-script', start)
    return () => window.removeEventListener('start-script', start)
  }, [])

  const showToast = useCallback((text: string, isErr = false) => {
    if (toastTimerRef.current) window.clearTimeout(toastTimerRef.current)
    setToast({ text, isErr })
    toastTimerRef.current = window.setTimeout(() => {
      setToast(null)
      toastTimerRef.current = null
    }, 3600)
  }, [])

  useEffect(() => {
    return () => {
      if (toastTimerRef.current) window.clearTimeout(toastTimerRef.current)
    }
  }, [])

  const loadModels = useCallback(async () => {
    const [mList, pList] = await Promise.all([api.listModels(), api.listModelPresets()])
    setModels(mList)
    setPresets(pList)
  }, [])

  const loadLibrary = useCallback(async () => {
    const list = await api.listLibrary()
    setLibraryItems(list)
  }, [])

  const loadDetail = useCallback(async (pid: number) => {
    const d = await api.getProjectDetail(pid)
    setDetail(d)
    setRefreshToken((t) => t + 1)
  }, [])

  const loadProjects = useCallback(async () => {
    const list = await api.listProjects()
    setProjects(list)
    if (list.length > 0) {
      setActiveProjectId((prev) => (prev && list.some((p) => p.id === prev) ? prev : list[0].id))
    }
  }, [])

  useEffect(() => {
    Promise.all([loadProjects(), loadModels(), loadLibrary()]).catch((err) => showToast(`连接后端失败：${err.message}`, true))
  }, [loadProjects, loadModels, loadLibrary, showToast])

  useEffect(() => {
    if (activeProjectId != null) {
      loadDetail(activeProjectId).catch((err) => showToast(err.message, true))
    }
  }, [activeProjectId, loadDetail, showToast])

  const refreshAll = useCallback(async () => {
    if (activeProjectId != null) await loadDetail(activeProjectId)
    await loadProjects()
  }, [activeProjectId, loadDetail, loadProjects])

  const handleNewProject = async () => {
    const name = window.prompt('请输入新画布项目名称：', `新短剧画布 ${projects.length + 1}`)
    if (!name?.trim()) return
    try {
      const p = await api.createProject({ name: name.trim(), aspect_ratio: '9:16' })
      await loadProjects()
      setActiveProjectId(p.id)
      setView('assets')
      showToast(`已创建新画布「${p.name}」`)
    } catch (err: any) {
      showToast(err.message || '创建项目失败', true)
    }
  }

  const project = detail?.project

  const handleRenameProject = async () => {
    if (!project) return
    const name = window.prompt('输入新的项目名称：', project.name)?.trim()
    if (!name || name === project.name) return
    try {
      await api.updateProject(project.id, { name })
      await refreshAll()
      showToast(`已重命名为「${name}」`)
    } catch (err: any) {
      showToast(err.message || '重命名失败', true)
    }
  }

  const handleDeleteProject = async () => {
    if (!project) return
    if (projects.length <= 1) return showToast('至少需要保留一个项目，请先新建一个再删除', true)
    if (!window.confirm(`确定删除项目「${project.name}」吗？里面的资产、分镜和成片文件都会一并清理且无法恢复。`)) return
    try {
      await api.deleteProject(project.id)
      const list = await api.listProjects()
      setProjects(list)
      setActiveProjectId(list[0]?.id ?? null)
      showToast(`已删除项目「${project.name}」`)
    } catch (err: any) {
      showToast(err.message || '删除项目失败', true)
    }
  }

  const handleAspectChange = async (nextRatio: string) => {
    if (!project) return
    try {
      await api.updateProject(project.id, { aspect_ratio: nextRatio })
      await refreshAll()
      showToast(`默认画面比例已切换为 ${nextRatio}`)
    } catch (err: any) {
      showToast(err.message || '修改画面比例失败', true)
    }
  }

  const isDemoAll = models.filter((m) => m.is_default && m.capability !== 'tts').every((m) => m.provider_type === 'demo')
  const assetCount = detail?.assets.filter((a) => a.asset_type !== 'script').length ?? 0
  const shotCount = detail?.shots.length ?? 0
  const exportCount = detail?.exports.length ?? 0

  const navItems = [
    { id: 'assets' as const, label: '资产库', count: assetCount, icon: LayoutGrid },
    { id: 'library' as const, label: '素材库', count: libraryItems.length || null, icon: Bookmark },
    { id: 'canvas' as const, label: '画布', count: null, icon: GitBranch },
    { id: 'storyboard' as const, label: '分镜', count: shotCount, icon: FolderOpen },
    { id: 'studio' as const, label: '生成台', count: null, icon: Wand2 },
    { id: 'editor' as const, label: '剪辑', count: exportCount || null, icon: Clapperboard },
  ]

  return (
    <div className="flex h-screen w-screen overflow-hidden bg-canvas text-gray-100">
      {/* 左侧专业创作工具栏（电影工作室风格纤细导航轨） */}
      <aside className="glass-panel z-30 flex w-[74px] shrink-0 flex-col items-center justify-between border-r border-line py-3.5">
        <div className="flex flex-col items-center gap-5">
          {/* 专属极光流带 Y 品牌图标与名称 */}
          <button
            onClick={() => setView('assets')}
            title="星幕工坊 · AI 短剧创作工作台"
            className="group relative flex flex-col items-center gap-1 transition hover:scale-105"
          >
            <BrandLogoStarCurtain className="h-10 w-10 shadow-glow" />
            <span className="bg-gradient-to-r from-teal-200 via-sky-200 to-violet-200 bg-clip-text text-[10px] font-bold tracking-wider text-transparent">
              星幕工坊
            </span>
          </button>

          <div className="h-px w-8 bg-line" />

          {/* 五大核心工作区竖向图标导航 */}
          <nav className="flex flex-col items-center gap-2">
            {navItems.map((item) => {
              const Icon = item.icon
              const active = view === item.id
              return (
                <button
                  key={item.id}
                  onClick={() => setView(item.id)}
                  className={`group relative flex w-14 flex-col items-center gap-1 rounded-2xl py-2 transition-all ${
                    active
                      ? 'bg-gradient-to-b from-sky-500/20 via-blue-500/15 to-violet-500/15 text-white shadow-[inset_0_1px_0_rgba(255,255,255,0.18)] ring-1 ring-sky-400/35'
                      : 'text-gray-400 hover:bg-white/[0.05] hover:text-gray-100'
                  }`}
                >
                  {active && (
                    <span className="absolute -left-[9px] top-1/2 h-6 w-1 -translate-y-1/2 rounded-r-full bg-gradient-to-b from-teal-400 via-sky-400 to-violet-400 shadow-glow" />
                  )}
                  <div className="relative">
                    <Icon className={`h-[18px] w-[18px] transition ${active ? 'text-sky-300' : 'group-hover:text-white'}`} />
                    {item.count != null && item.count > 0 && (
                      <span
                        className={`absolute -right-2.5 -top-1.5 rounded-full px-1 text-[9px] font-semibold tabular-nums leading-4 ${
                          active ? 'bg-sky-400 text-black' : 'bg-white/15 text-gray-200'
                        }`}
                      >
                        {item.count}
                      </span>
                    )}
                  </div>
                  <span className={`text-[10px] tracking-wide ${active ? 'font-semibold text-white' : 'text-gray-500 group-hover:text-gray-300'}`}>
                    {item.label}
                  </span>
                </button>
              )
            })}
          </nav>
        </div>

        {/* 底部工具按钮（模型配置 & 版本更新 & 安装包下载） */}
        <div className="flex flex-col items-center gap-2">
          <button
            onClick={() => setModelsOpen(true)}
            title="多模型调度中心"
            className="relative flex h-11 w-11 items-center justify-center rounded-2xl border border-sky-400/30 bg-sky-500/10 text-sky-300 transition hover:bg-sky-500/20 hover:text-white"
          >
            <Cpu className="h-[18px] w-[18px]" />
            <span
              className={`absolute right-2 top-2 h-2 w-2 rounded-full ring-2 ring-[#0b0d14] ${
                isDemoAll ? 'bg-amber-400' : 'bg-emerald-400'
              }`}
            />
          </button>
          <button
            onClick={() => setUpdateOpen(true)}
            title={updateInfo?.has_update ? `发现新版本 v${updateInfo.latest_version}（点击无损覆盖更新）` : `检查软件更新（当前 v${updateInfo?.current_version || '2.1.0'}）`}
            className={`relative flex h-10 w-10 items-center justify-center rounded-2xl border transition ${
              updateInfo?.has_update
                ? 'border-emerald-400/50 bg-emerald-500/15 text-emerald-300 hover:bg-emerald-500/25'
                : 'border-line bg-white/[0.03] text-gray-400 hover:border-lineLight hover:bg-white/[0.08] hover:text-white'
            }`}
          >
            <ArrowUpCircle className="h-4 w-4" />
            {updateInfo?.has_update && (
              <span className="absolute right-1.5 top-1.5 flex h-2.5 w-2.5">
                <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-emerald-400 opacity-75" />
                <span className="relative inline-flex h-2.5 w-2.5 rounded-full bg-emerald-400 ring-2 ring-[#0b0d14]" />
              </span>
            )}
          </button>
          <a
            href="/api/download/source"
            download
            title="下载星幕工坊开箱包 (.zip)"
            className="flex h-10 w-10 items-center justify-center rounded-2xl border border-line bg-white/[0.03] text-gray-400 transition hover:border-lineLight hover:bg-white/[0.08] hover:text-white"
          >
            <Download className="h-4 w-4" />
          </a>
        </div>
      </aside>

      {/* 右侧主区域（极简通透顶栏 + 工作台主体 + 右侧 AI 助手） */}
      <div className="flex min-w-0 flex-1 flex-col overflow-hidden">
        {/* 极简通透顶栏 */}
        <header className="glass-panel z-20 flex h-14 shrink-0 items-center justify-between gap-3 border-b border-line px-6">
          {/* 左侧：项目切换与画风状态 */}
          <div className="flex min-w-0 items-center gap-3">
            <div className="flex items-center gap-1 rounded-xl border border-line bg-white/[0.03] p-1">
              <select
                value={activeProjectId ?? ''}
                onChange={(e) => setActiveProjectId(Number(e.target.value))}
                className="max-w-[210px] rounded-lg bg-transparent px-2.5 py-1 text-xs font-semibold text-white outline-none hover:bg-white/[0.04]"
              >
                {projects.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.name}
                  </option>
                ))}
              </select>
              <button
                onClick={handleNewProject}
                className="rounded-lg p-1.5 text-gray-400 transition hover:bg-white/[0.08] hover:text-white"
                title="新建画布项目"
              >
                <Plus className="h-3.5 w-3.5" />
              </button>
              <button
                onClick={handleRenameProject}
                className="rounded-lg p-1.5 text-gray-400 transition hover:bg-white/[0.08] hover:text-white"
                title="项目改名"
              >
                <Pencil className="h-3.5 w-3.5" />
              </button>
              <button
                onClick={handleDeleteProject}
                className="rounded-lg p-1.5 text-gray-400 transition hover:bg-red-500/15 hover:text-red-400"
                title="删除项目"
              >
                <Trash2 className="h-3.5 w-3.5" />
              </button>
            </div>

            {project && (
              <div className="hidden items-center gap-2 md:flex">
                <span className="inline-flex items-center gap-1.5 rounded-full border border-line bg-white/[0.03] px-3 py-1 text-xs text-gray-300">
                  <Palette className="h-3 w-3 text-teal-400" />
                  <span className="max-w-[140px] truncate">{project.selected_style || '待锁定画风'}</span>
                </span>
                <select
                  value={project.aspect_ratio}
                  onChange={(e) => handleAspectChange(e.target.value)}
                  className="rounded-full border border-line bg-white/[0.03] px-3 py-1 text-xs text-gray-200 outline-none transition hover:border-lineLight"
                  title="默认画面比例"
                >
                  <option value="9:16">竖屏 9:16</option>
                  <option value="16:9">横屏 16:9</option>
                  <option value="1:1">方形 1:1</option>
                  <option value="3:4">海报 3:4</option>
                </select>
              </div>
            )}
          </div>

          {/* 右侧：右上角一键换肤（极光 / 黑金 / 白昼）+ 模型调度 + AI 助手开关 */}
          <div className="flex shrink-0 items-center gap-2 text-xs">
            <div
              className="hidden items-center gap-0.5 rounded-full border border-line bg-white/[0.04] p-0.5 sm:inline-flex"
              title="一键换肤：极光星幕 / 黑金片场 / 极简画廊"
            >
              {(
                [
                  { id: 'aurora', label: '极光', dot: 'bg-gradient-to-tr from-teal-400 via-sky-400 to-violet-400' },
                  { id: 'noir-gold', label: '黑金', dot: 'bg-gradient-to-tr from-amber-300 to-yellow-600' },
                  { id: 'daylight', label: '白昼', dot: 'bg-[#f4f3ee] ring-1 ring-gray-400' },
                ] as const
              ).map((t) => (
                <button
                  key={t.id}
                  onClick={() => setTheme(t.id)}
                  className={`inline-flex items-center gap-1 rounded-full px-2.5 py-1 text-[11px] transition ${
                    theme === t.id
                      ? 'bg-sky-500/20 font-semibold text-white ring-1 ring-sky-400/45'
                      : 'text-gray-400 hover:text-white'
                  }`}
                >
                  <span className={`h-2.5 w-2.5 rounded-full ${t.dot}`} />
                  {t.label}
                </button>
              ))}
            </div>
            <button
              onClick={() => setModelsOpen(true)}
              className="inline-flex items-center gap-2 rounded-full border border-sky-400/30 bg-gradient-to-r from-teal-500/15 via-sky-500/15 to-violet-500/15 px-3.5 py-1.5 font-medium text-sky-100 transition hover:border-sky-300/50 hover:brightness-110"
            >
              <Cpu className="h-3.5 w-3.5 text-sky-300" />
              <span>模型配置</span>
              <span
                className={`inline-flex items-center gap-1 rounded-full px-1.5 py-0.5 text-[10px] font-semibold ${
                  isDemoAll ? 'bg-amber-400/20 text-amber-200' : 'bg-emerald-400/20 text-emerald-200'
                }`}
              >
                <span className={`h-1.5 w-1.5 rounded-full ${isDemoAll ? 'bg-amber-300' : 'bg-emerald-400'}`} />
                {isDemoAll ? '演示模式' : '真实模型'}
              </span>
            </button>
            <button
              onClick={() => setRightOpen((o) => !o)}
              className={`inline-flex items-center gap-1.5 rounded-full border px-3 py-1.5 transition ${
                rightOpen
                  ? 'border-white/15 bg-white/10 text-white'
                  : 'border-line bg-white/[0.03] text-gray-300 hover:border-lineLight hover:text-white'
              }`}
              title={rightOpen ? '收起右侧 AI 助手（获得更宽广画布）' : '打开右侧 AI 助手'}
            >
              {rightOpen ? <PanelRightClose className="h-3.5 w-3.5" /> : <PanelRightOpen className="h-3.5 w-3.5" />}
              <span>{rightOpen ? '收起助手' : 'AI 助手'}</span>
            </button>
          </div>
        </header>

        {/* 新版本自动推送横幅（纯覆盖更新，零数据丢失） */}
        {updateInfo?.has_update && !hideUpdateBanner && (
          <div className="flex shrink-0 flex-wrap items-center gap-x-3 gap-y-1 border-b border-emerald-400/25 bg-gradient-to-r from-emerald-500/[0.12] via-teal-500/[0.08] to-sky-500/[0.08] px-6 py-1.5 text-xs text-emerald-100">
            <span className="inline-flex items-center gap-1.5 font-medium">
              <ArrowUpCircle className="h-3.5 w-3.5 text-emerald-400" />
              发现星幕工坊新版本 v{updateInfo.latest_version}（纯覆盖更新，自动备份并完整保留全部项目、素材与 API 密钥）
            </span>
            <button
              onClick={() => setUpdateOpen(true)}
              className="rounded-full bg-emerald-400 px-2.5 py-0.5 text-[11px] font-semibold text-black transition hover:bg-emerald-300"
            >
              立即查看更新
            </button>
            <button
              onClick={() => setHideUpdateBanner(true)}
              className="ml-auto text-gray-400 transition hover:text-white"
              title="本次隐藏提醒"
            >
              ✕
            </button>
          </div>
        )}

        {/* 轻量演示引导条（可关闭） */}
        {!hideTip && models.some((m) => m.is_default && m.provider_type === 'demo' && (m.capability === 'image' || m.capability === 'video')) && (
          <div className="flex shrink-0 flex-wrap items-center gap-x-4 gap-y-1 border-b border-amber-400/15 bg-gradient-to-r from-amber-500/[0.08] via-sky-500/[0.05] to-transparent px-6 py-1.5 text-xs text-amber-100/90">
            <span className="inline-flex items-center gap-1.5 font-medium">
              <span className="h-1.5 w-1.5 rounded-full bg-amber-400" />
              当前运行在内置演示引擎（零配置即可全流程出片）
            </span>
            <button
              onClick={() => setModelsOpen(true)}
              className="rounded-full bg-amber-300 px-2.5 py-0.5 text-[11px] font-semibold text-black transition hover:bg-amber-200"
            >
              接入真实 API
            </button>
            <div className="hidden items-center gap-1.5 text-[11px] text-gray-400 lg:flex">
              <button onClick={() => window.dispatchEvent(new Event('start-script'))} className="hover:text-white">
                ① 拖入文案
              </button>
              <span>→</span>
              <button onClick={() => setView('assets')} className="hover:text-white">
                ② 批量出资产
              </button>
              <span>→</span>
              <button onClick={() => setView('storyboard')} className="hover:text-white">
                ③ 分镜与配音
              </button>
              <span>→</span>
              <button onClick={() => setView('editor')} className="hover:text-white">
                ④ 一键剪辑成片
              </button>
            </div>
            <button onClick={() => setHideTip(true)} className="ml-auto text-gray-500 transition hover:text-white" title="关闭提示">
              ✕
            </button>
          </div>
        )}

        {/* 中央工作区 + 右侧 AI 拆解助手 */}
        <div className="flex min-h-0 flex-1 overflow-hidden">
          <main className="min-w-0 flex-1 overflow-hidden">
            {!detail ? (
              <div className="flex h-full flex-col items-center justify-center gap-3 text-sm text-gray-400">
                <div className="h-9 w-9 animate-spin rounded-full border-2 border-sky-400/30 border-t-sky-400" />
                <span>正在唤醒工作台...</span>
              </div>
            ) : view === 'assets' ? (
              <AssetsView
                projectId={detail.project.id}
                assets={detail.assets}
                shots={detail.shots}
                models={models}
                exportCount={detail.exports.length}
                onRefresh={refreshAll}
                onRefreshLibrary={loadLibrary}
                onSwitchView={setView}
                onToast={showToast}
              />
            ) : view === 'library' ? (
              <LibraryView
                projectId={detail.project.id}
                projectName={detail.project.name}
                items={libraryItems}
                onRefreshLibrary={loadLibrary}
                onRefreshProject={refreshAll}
                onToast={showToast}
              />
            ) : view === 'canvas' ? (
              <CanvasView
                projectId={detail.project.id}
                refreshToken={refreshToken}
                models={models}
                shots={detail.shots}
                theme={theme}
                onRefresh={refreshAll}
                onSwitchView={setView}
                onToast={showToast}
              />
            ) : view === 'storyboard' ? (
              <StoryboardView
                projectId={detail.project.id}
                shots={detail.shots}
                assets={detail.assets}
                models={models}
                onRefresh={refreshAll}
                onSwitchView={setView}
                onToast={showToast}
              />
            ) : view === 'studio' ? (
              <StudioView
                projectId={detail.project.id}
                assets={detail.assets}
                models={models}
                defaultAspectRatio={detail.project.aspect_ratio}
                onRefresh={refreshAll}
                onToast={showToast}
              />
            ) : (
              <EditorView
                project={detail.project}
                shots={detail.shots}
                exportsList={detail.exports}
                onRefresh={refreshAll}
                onToast={showToast}
              />
            )}
          </main>

          {rightOpen && detail && (
            <RightAgentPanel
              project={detail.project}
              messages={detail.messages}
              models={models}
              onUpdated={refreshAll}
              onOpenModels={() => setModelsOpen(true)}
              onToast={showToast}
            />
          )}
        </div>
      </div>

      <BusyBar />
      <ModelManagerModal
        open={modelsOpen}
        onClose={() => setModelsOpen(false)}
        models={models}
        presets={presets}
        onRefresh={loadModels}
      />
      <UpdateModal
        open={updateOpen}
        onClose={() => setUpdateOpen(false)}
        info={updateInfo}
        onInfoChange={(next) => {
          setUpdateInfo(next)
          if (next.has_update) setHideUpdateBanner(false)
        }}
        onToast={showToast}
      />

      {toast && (
        <div
          className={`fixed bottom-6 left-1/2 z-[70] flex -translate-x-1/2 animate-fadeIn items-center gap-2 rounded-full border px-4 py-2 text-xs font-medium shadow-2xl backdrop-blur-xl ${
            toast.isErr
              ? 'border-red-500/40 bg-[#240d12]/95 text-red-100'
              : 'border-sky-400/35 bg-[#0c1424]/95 text-sky-50'
          }`}
        >
          {toast.isErr ? (
            <AlertCircle className="h-3.5 w-3.5 shrink-0 text-red-400" />
          ) : (
            <CheckCircle2 className="h-3.5 w-3.5 shrink-0 text-teal-400" />
          )}
          <span>{toast.text}</span>
        </div>
      )}
    </div>
  )
}

export default App
