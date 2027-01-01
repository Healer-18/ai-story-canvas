import React, { useCallback, useEffect, useRef, useState } from 'react'
import {
  AlertCircle,
  ArrowUpCircle,
  BookOpen,
  Bookmark,
  CheckCircle2,
  Clapperboard,
  Code2,
  Cpu,
  FolderOpen,
  GitBranch,
  Home,
  LayoutGrid,
  Minus,
  Palette,
  PanelRightClose,
  PanelRightOpen,
  Pencil,
  Plus,
  Repeat2,
  ScanText,
  Search,
  Square,
  Trash2,
  Wand2,
  X,
} from 'lucide-react'
import { api } from './api'
import { AppDialogHost, appConfirm, appPrompt } from './components/AppDialog'
import { AssetsView } from './components/AssetsView'
import { BusyBar } from './components/BusyBar'
import { CanvasView } from './components/CanvasView'
import { EditorView } from './components/EditorView'
import { ExtensionsView } from './components/ExtensionsView'
import { GuideView } from './components/GuideView'
import { HomeView } from './components/HomeView'
import { LibraryView } from './components/LibraryView'
import { ModelManagerModal } from './components/ModelManagerModal'
import { PromptLabView } from './components/PromptLabView'
import { RemakeView } from './components/RemakeView'
import { RightAgentPanel } from './components/RightAgentPanel'
import { StoryboardView } from './components/StoryboardView'
import { StudioView } from './components/StudioView'
import { UpdateModal } from './components/UpdateModal'
import type {
  ActiveView,
  AppTheme,
  CanvasLaunchIntent,
  LibraryItem,
  ModelConfig,
  ModelPreset,
  Project,
  ProjectDetail,
  UpdateCheckInfo,
} from './types'

const THEMES: { id: AppTheme; label: string; dot: string }[] = [
  { id: 'obsidian', label: '曜石', dot: 'bg-[#1b1e24] ring-1 ring-white/40' },
  { id: 'noir-gold', label: '黑金', dot: 'bg-[#d6b46a]' },
  { id: 'jade', label: '青玉', dot: 'bg-[#38d9c0]' },
  { id: 'paper', label: '宣纸', dot: 'bg-[#f6f4ef] ring-1 ring-black/25' },
  { id: 'glacier', label: '冰川', dot: 'bg-[#2563eb]' },
]

const VIEW_LABELS: Record<ActiveView, string> = {
  home: '创作首页',
  remake: '爆款复刻',
  prompt_lab: '提示词生成器',
  assets: '资产与声音',
  library: '公共素材库',
  canvas: '双模画布',
  storyboard: '分镜与运镜',
  studio: '自由生成台',
  editor: '剪辑成片',
  extensions: '扩展与更新',
  guide: '使用说明书',
}

const BrandLogoXM: React.FC<{ className?: string; theme: AppTheme }> = ({ className = 'h-9 w-9', theme }) => {
  const palette: Record<AppTheme, [string, string, string, string, string]> = {
    obsidian: ['#181b22', '#0d0f12', '#e2e8f0', '#7dd3fc', '#7dd3fc'],
    'noir-gold': ['#211c14', '#0f0d0a', '#f2dfb3', '#c29a48', '#fde68a'],
    jade: ['#112a2e', '#061012', '#99f6e4', '#2dd4bf', '#ccfbf1'],
    paper: ['#231f1b', '#12100e', '#f3dec5', '#c89b6e', '#fde68a'],
    glacier: ['#1e3a8a', '#0f172a', '#dbeafe', '#60a5fa', '#93c5fd'],
  }
  const [bg1, bg2, g1, g2, star] = palette[theme]
  return (
    <svg viewBox="0 0 64 64" fill="none" xmlns="http://www.w3.org/2000/svg" className={className}>
      <defs>
        <linearGradient id="xm5-app-bg" x1="0" y1="0" x2="64" y2="64" gradientUnits="userSpaceOnUse">
          <stop stopColor={bg1} />
          <stop offset="1" stopColor={bg2} />
        </linearGradient>
        <linearGradient id="xm5-app-g" x1="10" y1="16" x2="54" y2="48" gradientUnits="userSpaceOnUse">
          <stop stopColor={g1} />
          <stop offset="1" stopColor={g2} />
        </linearGradient>
      </defs>
      <rect width="64" height="64" rx="16" fill="url(#xm5-app-bg)" />
      <rect x="1.5" y="1.5" width="61" height="61" rx="14.5" stroke="url(#xm5-app-g)" strokeOpacity="0.62" strokeWidth="1.6" />
      <path d="M13 43L23.5 21L32 36L40.5 21L51 43" stroke="url(#xm5-app-g)" strokeWidth="5.2" strokeLinecap="round" strokeLinejoin="round" />
      <path d="M13 21L23.5 43" stroke="#FFFFFF" strokeOpacity="0.92" strokeWidth="4.4" strokeLinecap="round" />
      <path d="M49 12L50.5 16L54.5 17.5L50.5 19L49 23L47.5 19L43.5 17.5L47.5 16L49 12Z" fill={star} />
    </svg>
  )
}

function normalizeTheme(raw: string | null): AppTheme {
  if (raw === 'obsidian' || raw === 'noir-gold' || raw === 'jade' || raw === 'paper' || raw === 'glacier') return raw
  if (raw === 'daylight') return 'paper'
  return 'obsidian'
}

const VALID_VIEWS: ActiveView[] = [
  'home',
  'remake',
  'prompt_lab',
  'canvas',
  'assets',
  'library',
  'storyboard',
  'studio',
  'editor',
  'extensions',
  'guide',
]

function readInitialView(): ActiveView {
  const v = new URLSearchParams(window.location.search).get('view') as ActiveView | null
  return v && VALID_VIEWS.includes(v) ? v : 'home'
}

function readInitialTheme(): AppTheme {
  const t = new URLSearchParams(window.location.search).get('theme')
  if (t) return normalizeTheme(t)
  return normalizeTheme(localStorage.getItem('xingmu_theme'))
}

export function App() {
  const [projects, setProjects] = useState<Project[]>([])
  const [activeProjectId, setActiveProjectId] = useState<number | null>(null)
  const [detail, setDetail] = useState<ProjectDetail | null>(null)
  const [models, setModels] = useState<ModelConfig[]>([])
  const [presets, setPresets] = useState<ModelPreset[]>([])
  const [libraryItems, setLibraryItems] = useState<LibraryItem[]>([])
  const [view, setView] = useState<ActiveView>(readInitialView)
  const [visitedViews, setVisitedViews] = useState<Set<ActiveView>>(() => new Set([readInitialView()]))
  const [canvasIntent, setCanvasIntent] = useState<CanvasLaunchIntent>(null)
  const [studioPrefillPrompt, setStudioPrefillPrompt] = useState('')
  const [agentPrefill, setAgentPrefill] = useState('')
  const [modelsOpen, setModelsOpen] = useState(false)
  const [updateOpen, setUpdateOpen] = useState(false)
  const [updateInfo, setUpdateInfo] = useState<UpdateCheckInfo | null>(null)
  const [hideUpdateBanner, setHideUpdateBanner] = useState(false)
  const [cmdOpen, setCmdOpen] = useState(false)
  const [cmdQuery, setCmdQuery] = useState('')
  const [refreshToken, setRefreshToken] = useState(0)
  const [toast, setToast] = useState<{ text: string; isErr?: boolean } | null>(null)
  const [rightOpen, setRightOpen] = useState(false)
  const [inDesktopShell, setInDesktopShell] = useState(() => Boolean((window as any).pywebview?.api))
  const [theme, setTheme] = useState<AppTheme>(readInitialTheme)
  const toastTimerRef = useRef<number | null>(null)

  useEffect(() => {
    const syncShell = () => setInDesktopShell(Boolean((window as any).pywebview?.api))
    syncShell()
    window.addEventListener('pywebviewready', syncShell)
    return () => window.removeEventListener('pywebviewready', syncShell)
  }, [])

  const showToast = useCallback((text: string, isErr = false) => {
    if (toastTimerRef.current) window.clearTimeout(toastTimerRef.current)
    setToast({ text, isErr })
    toastTimerRef.current = window.setTimeout(() => {
      setToast(null)
      toastTimerRef.current = null
    }, 3400)
  }, [])

  useEffect(() => {
    document.documentElement.setAttribute('data-theme', theme)
    localStorage.setItem('xingmu_theme', theme)
    const themeColors: Record<AppTheme, string> = {
      obsidian: '#0E1013',
      'noir-gold': '#100E0C',
      jade: '#091417',
      paper: '#FAF9F6',
      glacier: '#F9FAFC',
    }
    let meta = document.querySelector<HTMLMetaElement>('meta[name="theme-color"]')
    if (!meta) {
      meta = document.createElement('meta')
      meta.name = 'theme-color'
      document.head.appendChild(meta)
    }
    meta.content = themeColors[theme]
  }, [theme])

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault()
        setCmdOpen((v) => !v)
        setCmdQuery('')
      } else if (e.key === 'Escape') {
        setCmdOpen(false)
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [])

  useEffect(() => {
    // 启动 2 秒后静默检查新版本；若用户开启自动更新偏好，则后台自动拉取覆盖并重启
    const timer = window.setTimeout(() => {
      api
        .checkUpdate(false)
        .then(async (res) => {
          setUpdateInfo(res)
          if (res.has_update && res.auto_update && res.download_url) {
            showToast(`检测到新版 v${res.latest_version}，正在自动备份资料并无损升级...`)
            try {
              const applied = await api.applyUpdate(res.download_url)
              showToast(`已自动升级至 v${applied.new_version}，正在平滑重启...`)
              window.setTimeout(() => window.location.replace(`/?v=${Date.now()}`), 4500)
            } catch {
              // 静默回退到横幅提示
            }
          }
        })
        .catch(() => {})
    }, 2000)
    return () => window.clearTimeout(timer)
  }, [showToast])

  useEffect(() => {
    const start = () => {
      setRightOpen(true)
      window.setTimeout(() => document.querySelector<HTMLTextAreaElement>('textarea[placeholder^="输入想法"]')?.focus(), 100)
    }
    window.addEventListener('start-script', start)
    return () => window.removeEventListener('start-script', start)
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
    await Promise.all([
      activeProjectId != null ? loadDetail(activeProjectId) : Promise.resolve(),
      loadProjects(),
    ])
  }, [activeProjectId, loadDetail, loadProjects])

  const patchDetail = useCallback((updater: (prev: ProjectDetail) => ProjectDetail) => {
    setDetail((prev) => (prev ? updater(prev) : prev))
  }, [])

  const handleOpenView = useCallback((nextView: ActiveView, intent: CanvasLaunchIntent = null) => {
    setView(nextView)
    setVisitedViews((prev) => {
      if (prev.has(nextView)) return prev
      const next = new Set(prev)
      next.add(nextView)
      return next
    })
    setCanvasIntent(nextView === 'canvas' ? intent : null)
  }, [])

  const handleNewProject = async () => {
    const name = await appPrompt('请输入新短剧项目名称：', `新短剧项目 ${projects.length + 1}`, { title: '新建项目' })
    if (!name?.trim()) return
    try {
      const p = await api.createProject({ name: name.trim(), aspect_ratio: '9:16' })
      await loadProjects()
      setActiveProjectId(p.id)
      setView('assets')
      showToast(`已创建新项目「${p.name}」`)
    } catch (err: any) {
      showToast(err.message || '创建项目失败', true)
    }
  }

  const project = detail?.project

  const handleRenameProject = async () => {
    if (!project) return
    const name = (await appPrompt('输入新的项目名称：', project.name, { title: '重命名项目' }))?.trim()
    if (!name || name === project.name) return
    try {
      await api.updateProject(project.id, { name })
      await refreshAll()
      showToast(`已重命名为「${name}」`)
    } catch (err: any) {
      showToast(err.message || '重命名失败', true)
    }
  }

  const handleDeleteProject = async (targetId?: number) => {
    const pid = targetId ?? project?.id
    const targetObj = projects.find((x) => x.id === pid)
    if (!pid || !targetObj) return
    if (projects.length <= 1) return showToast('至少需要保留一个项目，请先新建一个再删除', true)
    if (!(await appConfirm(`确定删除项目「${targetObj.name}」吗？里面的资产、分镜和成片文件都会一并清理且无法恢复。`, { danger: true }))) return
    try {
      await api.deleteProject(pid)
      const list = await api.listProjects()
      setProjects(list)
      setActiveProjectId(list[0]?.id ?? null)
      showToast(`已删除项目「${targetObj.name}」`)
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

  const coreNavItems: { id: ActiveView; label: string; count?: number | null; icon: React.ComponentType<{ className?: string }> }[] = [
    { id: 'home', label: '首页', icon: Home },
    { id: 'canvas', label: '画布', icon: GitBranch },
    { id: 'assets', label: '资产', count: assetCount, icon: LayoutGrid },
    { id: 'storyboard', label: '分镜', count: shotCount, icon: FolderOpen },
    { id: 'editor', label: '剪辑', icon: Clapperboard },
  ]

  const toolNavItems: { id: ActiveView; label: string; count?: number | null; icon: React.ComponentType<{ className?: string }> }[] = [
    { id: 'remake', label: '复刻', icon: Repeat2 },
    { id: 'prompt_lab', label: '提示词', icon: ScanText },
    { id: 'library', label: '素材', count: libraryItems.length || null, icon: Bookmark },
    { id: 'studio', label: '生成', icon: Wand2 },
    { id: 'extensions', label: '扩展', icon: Code2 },
  ]

  const navItems = [...coreNavItems, ...toolNavItems]

  const cmdItems = [
    ...navItems.map((n) => ({ label: `前往 · ${VIEW_LABELS[n.id]}`, action: () => handleOpenView(n.id) })),
    { label: '前往 · 使用说明书', action: () => handleOpenView('guide') },
    ...THEMES.map((t) => ({ label: `切换配色 · ${t.label}`, action: () => setTheme(t.id) })),
    { label: '新建短剧项目', action: () => handleNewProject() },
    { label: '打开模型配置', action: () => setModelsOpen(true) },
    { label: '打开更新中心', action: () => setUpdateOpen(true) },
  ].filter((c) => !cmdQuery.trim() || c.label.toLowerCase().includes(cmdQuery.trim().toLowerCase()))

  return (
    <div className="flex h-screen w-screen overflow-hidden bg-canvas">
      {/* 纤细左侧图标导航轨（68px，底部仅保留唯一「更新」入口） */}
      <aside
        className="z-30 flex w-[68px] shrink-0 flex-col items-center justify-between border-r border-line py-3"
        style={{ background: 'var(--xm-rail)' }}
      >
        <div className="flex min-h-0 flex-col items-center gap-3 overflow-y-auto">
          <button
            onClick={() => handleOpenView('home')}
            title="返回创作首页"
            className="flex shrink-0 flex-col items-center gap-1 transition hover:scale-[1.03]"
          >
            <BrandLogoXM theme={theme} className="h-9 w-9 rounded-xl shadow-md" />
          </button>

          <nav className="flex flex-col items-center gap-0.5">
            {coreNavItems.map((item) => {
              const Icon = item.icon
              const active = view === item.id
              return (
                <button
                  key={item.id}
                  onClick={() => handleOpenView(item.id)}
                  title={VIEW_LABELS[item.id]}
                  className={`relative flex w-13 min-w-[52px] flex-col items-center gap-0.5 rounded-xl py-1.5 transition ${
                    active ? 'theme-pill-active' : 'theme-pill-idle hover:bg-white/[0.06]'
                  }`}
                >
                  {item.count != null && item.count > 0 && (
                    <span
                      className={`absolute right-0.5 top-0.5 rounded-full px-1 text-[9px] font-semibold leading-[14px] tabular-nums ${
                        active ? 'bg-black/20 text-current' : 'bg-white/15 text-gray-300'
                      }`}
                    >
                      {item.count}
                    </span>
                  )}
                  <Icon className="h-[17px] w-[17px]" />
                  <span className="text-[10px] tracking-wide">{item.label}</span>
                </button>
              )
            })}
            <div className="my-1.5 h-px w-8 bg-white/10" aria-hidden="true" />
            {toolNavItems.map((item) => {
              const Icon = item.icon
              const active = view === item.id
              return (
                <button
                  key={item.id}
                  onClick={() => handleOpenView(item.id)}
                  title={VIEW_LABELS[item.id]}
                  className={`relative flex w-13 min-w-[52px] flex-col items-center gap-0.5 rounded-xl py-1.5 transition ${
                    active ? 'theme-pill-active' : 'theme-pill-idle hover:bg-white/[0.06]'
                  }`}
                >
                  {item.count != null && item.count > 0 && (
                    <span
                      className={`absolute right-0.5 top-0.5 rounded-full px-1 text-[9px] font-semibold leading-[14px] tabular-nums ${
                        active ? 'bg-black/20 text-current' : 'bg-white/15 text-gray-300'
                      }`}
                    >
                      {item.count}
                    </span>
                  )}
                  <Icon className="h-[17px] w-[17px]" />
                  <span className="text-[10px] tracking-wide">{item.label}</span>
                </button>
              )
            })}
          </nav>
        </div>

        {/* 左下角：使用说明书 + 唯一「更新」入口（仅发现新版亮绿点） */}
        <div className="mt-2 flex shrink-0 flex-col items-center gap-1.5">
          <button
            onClick={() => handleOpenView('guide')}
            title="使用说明书（新手入门、画布攻略与常见问题）"
            className={`flex h-9 w-10 items-center justify-center rounded-xl border transition ${
              view === 'guide'
                ? 'theme-pill-active border-transparent'
                : 'border-line bg-white/[0.04] text-gray-300 hover:border-lineLight hover:text-white'
            }`}
          >
            <BookOpen className="h-[17px] w-[17px]" />
          </button>
          <button
            onClick={() => setUpdateOpen(true)}
            title={
              updateInfo?.has_update
                ? `发现新版本 v${updateInfo.latest_version}（点击无损覆盖更新）`
                : `软件更新中心（当前已是最新 v${updateInfo?.current_version || '3.5.1'}）`
            }
            className="relative flex h-9 w-10 items-center justify-center rounded-xl border border-line bg-white/[0.04] text-gray-300 transition hover:border-lineLight hover:text-white"
          >
            <ArrowUpCircle className={`h-[17px] w-[17px] ${updateInfo?.has_update ? 'text-emerald-400' : ''}`} />
            {updateInfo?.has_update && (
              <span
                className="absolute right-1.5 top-1 h-2 w-2 rounded-full bg-emerald-400 ring-2"
                style={{ ['--tw-ring-color' as any]: 'var(--xm-rail)' }}
              />
            )}
          </button>
        </div>
      </aside>

      {/* 右侧主区域 */}
      <div className="flex min-w-0 flex-1 flex-col overflow-hidden">
        {/* 一体化极简顶栏（桌面端无边框可拖拽，右侧无缝嵌入最小化/最大化/关闭三键） */}
        <header
          className={`glass-panel z-20 flex h-[56px] shrink-0 items-center justify-between gap-3 border-b border-line px-5 ${
            inDesktopShell ? 'pywebview-drag-region select-none pr-2' : ''
          }`}
          onDoubleClick={(e) => {
            if (inDesktopShell && (e.target as HTMLElement).closest('button, select, input') == null) {
              ;(window as any).pywebview?.api?.toggle_maximize?.()
            }
          }}
        >
          <div className="flex min-w-0 items-center gap-2.5 text-xs">
            <span className="font-semibold tracking-tight text-white">星幕工坊</span>
            <span className="text-gray-500">/</span>
            <span className="font-medium text-gray-300 whitespace-nowrap">{VIEW_LABELS[view]}</span>

            {project && view !== 'home' && view !== 'extensions' && view !== 'remake' && view !== 'prompt_lab' && view !== 'guide' && (
              <div className="ml-2 hidden items-center gap-1 rounded-full border border-line bg-white/[0.03] px-1 py-0.5 lg:flex">
                <select
                  value={activeProjectId ?? ''}
                  onChange={(e) => setActiveProjectId(Number(e.target.value))}
                  className="max-w-[160px] rounded-full bg-transparent px-2 py-0.5 text-xs font-medium text-white outline-none"
                >
                  {projects.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.name}
                    </option>
                  ))}
                </select>
                <button onClick={handleNewProject} className="rounded-full p-1 text-gray-400 hover:text-white" title="新建项目">
                  <Plus className="h-3 w-3" />
                </button>
                <button onClick={handleRenameProject} className="rounded-full p-1 text-gray-400 hover:text-white" title="重命名">
                  <Pencil className="h-3 w-3" />
                </button>
                <button onClick={() => handleDeleteProject()} className="rounded-full p-1 text-gray-400 hover:text-red-400" title="删除项目">
                  <Trash2 className="h-3 w-3" />
                </button>
                <span className="mx-0.5 h-3 w-px bg-white/15" />
                <span className="inline-flex items-center gap-1 px-1.5 text-gray-400">
                  <Palette className="h-3 w-3" />
                  <span className="max-w-[96px] truncate">{project.selected_style || '待定画风'}</span>
                </span>
                <select
                  value={project.aspect_ratio}
                  onChange={(e) => handleAspectChange(e.target.value)}
                  className="rounded-full bg-transparent px-1.5 py-0.5 text-xs text-gray-300 outline-none"
                  title="默认比例"
                >
                  <option value="9:16">9:16</option>
                  <option value="16:9">16:9</option>
                  <option value="1:1">1:1</option>
                  <option value="3:4">3:4</option>
                </select>
              </div>
            )}

            <button
              onClick={() => {
                setCmdOpen(true)
                setCmdQuery('')
              }}
              className="hidden items-center gap-1 rounded-md border border-line bg-white/[0.03] px-2 py-0.5 font-mono text-[11px] text-gray-400 transition hover:border-lineLight hover:text-white xl:inline-flex"
              title="打开快捷命令面板"
            >
              <Search className="h-3 w-3" /> Ctrl+K
            </button>
          </div>

          <div className="flex shrink-0 items-center gap-2 text-xs">
            {/* 5 组高定配色切换胶囊 */}
            <div className="hidden items-center gap-0.5 rounded-full border border-line bg-white/[0.04] p-0.5 sm:inline-flex">
              {THEMES.map((t) => (
                <button
                  key={t.id}
                  onClick={() => setTheme(t.id)}
                  className={`inline-flex items-center gap-1 rounded-full px-2.5 py-1 text-[11px] whitespace-nowrap transition ${
                    theme === t.id ? 'theme-pill-active' : 'theme-pill-idle'
                  }`}
                >
                  <span className={`h-2.5 w-2.5 rounded-full ${t.dot}`} />
                  {t.label}
                </button>
              ))}
            </div>

            {/* 唯一模型配置入口 */}
            <button
              onClick={() => setModelsOpen(true)}
              className="inline-flex items-center gap-1.5 rounded-full border border-line bg-white/[0.04] px-3 py-1.5 font-medium text-white transition hover:border-lineLight"
            >
              <span className={`h-1.5 w-1.5 rounded-full ${isDemoAll ? 'bg-amber-400' : 'bg-emerald-400'}`} />
              <Cpu className="h-3.5 w-3.5 text-gray-400" />
              <span>模型</span>
            </button>

            {/* AI 导演（默认收起，把空间留给创作） */}
            <button
              onClick={() => setRightOpen((o) => !o)}
              className={`inline-flex items-center gap-1.5 rounded-full border px-3 py-1.5 transition ${
                rightOpen ? 'theme-pill-active border-transparent' : 'border-line bg-white/[0.04] text-gray-200 hover:border-lineLight'
              }`}
            >
              {rightOpen ? <PanelRightClose className="h-3.5 w-3.5" /> : <PanelRightOpen className="h-3.5 w-3.5" />}
              <span>{rightOpen ? '收起导演' : 'AI 导演'}</span>
            </button>

            {/* 无边框原生桌面窗口控制三键（仅在桌面客户端壳内显示） */}
            {inDesktopShell && (
              <div className="ml-1.5 flex items-center gap-0.5 border-l border-line pl-2">
                <button
                  onClick={() => (window as any).pywebview?.api?.minimize?.()}
                  title="最小化"
                  className="flex h-8 w-8 items-center justify-center rounded-lg text-gray-400 transition hover:bg-white/[0.08] hover:text-white"
                >
                  <Minus className="h-3.5 w-3.5" />
                </button>
                <button
                  onClick={() => (window as any).pywebview?.api?.toggle_maximize?.()}
                  title="最大化 / 还原"
                  className="flex h-8 w-8 items-center justify-center rounded-lg text-gray-400 transition hover:bg-white/[0.08] hover:text-white"
                >
                  <Square className="h-3 w-3" />
                </button>
                <button
                  onClick={() => (window as any).pywebview?.api?.close?.()}
                  title="关闭窗口"
                  className="flex h-8 w-8 items-center justify-center rounded-lg text-gray-400 transition hover:bg-red-500/85 hover:text-white"
                >
                  <X className="h-3.5 w-3.5" />
                </button>
              </div>
            )}
          </div>
        </header>

        {/* 新版本自动推送横幅（仅在发现新版本时出现） */}
        {updateInfo?.has_update && !hideUpdateBanner && (
          <div className="flex shrink-0 flex-wrap items-center gap-x-3 gap-y-1 border-b border-emerald-400/25 bg-emerald-500/[0.1] px-6 py-1.5 text-xs text-emerald-200">
            <span className="inline-flex items-center gap-1.5 font-medium">
              <ArrowUpCircle className="h-3.5 w-3.5 text-emerald-400" />
              发现星幕工坊新版本 v{updateInfo.latest_version}（纯覆盖无损升级，保留全部项目、素材与密钥）
            </span>
            <button
              onClick={() => setUpdateOpen(true)}
              className="rounded-full bg-emerald-400 px-2.5 py-0.5 text-[11px] font-semibold text-black transition hover:bg-emerald-300"
            >
              立即更新
            </button>
            <button onClick={() => setHideUpdateBanner(true)} className="ml-auto text-gray-400 hover:text-white" title="隐藏">
              ✕
            </button>
          </div>
        )}

        {/* 主内容 + 默认收起的 AI 导演侧栏 */}
        <div className="flex min-h-0 flex-1 overflow-hidden">
          <main className="relative min-w-0 flex-1 overflow-hidden">
            {view === 'home' && (
              <HomeView
                projects={projects}
                activeProjectId={activeProjectId}
                activeAssets={detail?.assets || []}
                activeShots={detail?.shots || []}
                libraryCount={libraryItems.length}
                onSelectProject={(id) => setActiveProjectId(id)}
                onCreateProject={handleNewProject}
                onDeleteProject={(id) => handleDeleteProject(id)}
                onRefresh={refreshAll}
                onOpenView={handleOpenView}
                onToast={showToast}
              />
            )}
            {view === 'remake' && (
              <RemakeView
                projectId={activeProjectId}
                projectName={project?.name || ''}
                assets={detail?.assets || []}
                libraryItems={libraryItems}
                models={models}
                onProjectChanged={async (newPid) => {
                  await loadProjects()
                  setActiveProjectId(newPid)
                  await loadDetail(newPid)
                }}
                onSwitchView={(v) => handleOpenView(v)}
                onToast={showToast}
              />
            )}
            {view === 'prompt_lab' && (
              <PromptLabView
                projectId={activeProjectId}
                assets={detail?.assets || []}
                libraryItems={libraryItems}
                models={models}
                onSendToStudio={(p) => {
                  setStudioPrefillPrompt(p)
                  handleOpenView('studio')
                }}
                onRefreshProject={refreshAll}
                onSwitchView={(v) => handleOpenView(v)}
                onToast={showToast}
              />
            )}
            {view === 'guide' && (
              <GuideView
                onSwitchView={(v) => handleOpenView(v)}
                onOpenModels={() => setModelsOpen(true)}
                onOpenUpdate={() => setUpdateOpen(true)}
              />
            )}
            {view === 'extensions' && (
              <ExtensionsView
                updateInfo={updateInfo}
                onOpenUpdateModal={() => setUpdateOpen(true)}
                onUpdateInfoChange={(next) => {
                  setUpdateInfo(next)
                  if (next.has_update) setHideUpdateBanner(false)
                }}
                onToast={showToast}
              />
            )}
            {!detail && (view === 'assets' || view === 'library' || view === 'canvas' || view === 'storyboard' || view === 'studio' || view === 'editor') && (
              <div className="flex h-full flex-col items-center justify-center gap-3 text-sm text-gray-400">
                <div className="h-8 w-8 animate-spin rounded-full border-2 border-sky-400/30 border-t-sky-400" />
                <span>正在唤醒工作台...</span>
              </div>
            )}
            {detail && visitedViews.has('assets') && (
              <div className={view === 'assets' ? 'h-full w-full' : 'hidden'}>
                <AssetsView
                  projectId={detail.project.id}
                  assets={detail.assets}
                  shots={detail.shots}
                  models={models}
                  exportCount={detail.exports.length}
                  onRefresh={refreshAll}
                  onRefreshLibrary={loadLibrary}
                  onSwitchView={(v) => handleOpenView(v)}
                  onToast={showToast}
                />
              </div>
            )}
            {detail && visitedViews.has('library') && (
              <div className={view === 'library' ? 'h-full w-full' : 'hidden'}>
                <LibraryView
                  projectId={detail.project.id}
                  projectName={detail.project.name}
                  items={libraryItems}
                  onRefreshLibrary={loadLibrary}
                  onRefreshProject={refreshAll}
                  onToast={showToast}
                />
              </div>
            )}
            {detail && visitedViews.has('canvas') && (
              <div className={view === 'canvas' ? 'h-full w-full' : 'hidden'}>
                <CanvasView
                  projectId={detail.project.id}
                  refreshToken={refreshToken}
                  isActive={view === 'canvas'}
                  models={models}
                  shots={detail.shots}
                  assets={detail.assets}
                  libraryItems={libraryItems}
                  theme={theme}
                  launchIntent={canvasIntent}
                  onClearLaunchIntent={() => setCanvasIntent(null)}
                  onRefresh={refreshAll}
                  onSendToAgent={(text) => {
                    setAgentPrefill(text)
                    setRightOpen(true)
                  }}
                  onSwitchView={(v) => handleOpenView(v)}
                  onToast={showToast}
                />
              </div>
            )}
            {detail && visitedViews.has('storyboard') && (
              <div className={view === 'storyboard' ? 'h-full w-full' : 'hidden'}>
                <StoryboardView
                  projectId={detail.project.id}
                  shots={detail.shots}
                  assets={detail.assets}
                  models={models}
                  onRefresh={refreshAll}
                  onPatchShots={(updater) => patchDetail((prev) => ({ ...prev, shots: updater(prev.shots) }))}
                  onSwitchView={(v) => handleOpenView(v)}
                  onToast={showToast}
                />
              </div>
            )}
            {detail && view === 'studio' && (
              <StudioView
                projectId={detail.project.id}
                assets={detail.assets}
                models={models}
                defaultAspectRatio={detail.project.aspect_ratio}
                initialPrompt={studioPrefillPrompt}
                onConsumedInitialPrompt={() => setStudioPrefillPrompt('')}
                onRefresh={refreshAll}
                onToast={showToast}
              />
            )}
            {detail && visitedViews.has('editor') && (
              <div className={view === 'editor' ? 'h-full w-full' : 'hidden'}>
                <EditorView
                  project={detail.project}
                  shots={detail.shots}
                  exportsList={detail.exports}
                  onRefresh={refreshAll}
                  onToast={showToast}
                />
              </div>
            )}
          </main>

          {rightOpen && detail && (
            <RightAgentPanel
              project={detail.project}
              messages={detail.messages}
              models={models}
              prefillText={agentPrefill}
              onConsumedPrefill={() => setAgentPrefill('')}
              onUpdated={refreshAll}
              onOpenModels={() => setModelsOpen(true)}
              onToast={showToast}
            />
          )}
        </div>
      </div>

      {/* Ctrl+K 快捷命令面板 */}
      {cmdOpen && (
        <div className="fixed inset-0 z-[75] flex items-start justify-center bg-black/60 pt-24 p-4 backdrop-blur-sm" onClick={() => setCmdOpen(false)}>
          <div className="glass-card w-full max-w-md overflow-hidden rounded-2xl shadow-2xl" onClick={(e) => e.stopPropagation()}>
            <div className="flex items-center gap-2 border-b border-line px-4 py-3">
              <Search className="h-4 w-4 text-gray-400" />
              <input
                autoFocus
                value={cmdQuery}
                onChange={(e) => setCmdQuery(e.target.value)}
                placeholder="输入页面、配色或操作关键词..."
                className="flex-1 bg-transparent text-sm text-white outline-none placeholder:text-gray-500"
              />
              <button onClick={() => setCmdOpen(false)} className="text-gray-400 hover:text-white">
                <X className="h-4 w-4" />
              </button>
            </div>
            <div className="max-h-72 overflow-y-auto p-2 text-xs">
              {cmdItems.map((it) => (
                <button
                  key={it.label}
                  onClick={() => {
                    it.action()
                    setCmdOpen(false)
                  }}
                  className="flex w-full items-center justify-between rounded-xl px-3 py-2 text-left text-gray-200 transition hover:bg-white/[0.08] hover:text-white"
                >
                  <span>{it.label}</span>
                </button>
              ))}
              {cmdItems.length === 0 && <div className="px-3 py-6 text-center text-gray-500">未找到匹配指令</div>}
            </div>
          </div>
        </div>
      )}

      <BusyBar />
      <AppDialogHost />
      <ModelManagerModal open={modelsOpen} onClose={() => setModelsOpen(false)} models={models} presets={presets} onRefresh={loadModels} />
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
          className={`fixed top-[68px] left-1/2 z-[80] flex max-w-[90vw] -translate-x-1/2 items-center gap-2 rounded-full border px-4 py-2 text-xs font-medium shadow-2xl backdrop-blur-xl ${
            toast.isErr ? 'toast-banner-err' : 'toast-banner'
          }`}
        >
          {toast.isErr ? <AlertCircle className="h-3.5 w-3.5 shrink-0 text-red-500" /> : <CheckCircle2 className="h-3.5 w-3.5 shrink-0 text-emerald-500" />}
          <span className="truncate">{toast.text}</span>
        </div>
      )}
    </div>
  )
}

export default App
