import React, { useCallback, useEffect, useRef, useState } from 'react'
import {
  AlertCircle,
  CheckCircle2,
  Clapperboard,
  Cpu,
  Download,
  FolderOpen,
  GitBranch,
  LayoutList,
  Palette,
  PanelRightClose,
  PanelRightOpen,
  Pencil,
  Plus,
  Sparkles,
  Trash2,
  Wand2,
} from 'lucide-react'
import { api } from './api'
import { AssetsView } from './components/AssetsView'
import { BusyBar } from './components/BusyBar'
import { CanvasView } from './components/CanvasView'
import { EditorView } from './components/EditorView'
import { ModelManagerModal } from './components/ModelManagerModal'
import { RightAgentPanel } from './components/RightAgentPanel'
import { StoryboardView } from './components/StoryboardView'
import { StudioView } from './components/StudioView'
import type { ActiveView, ModelConfig, ModelPreset, Project, ProjectDetail } from './types'

export function App() {
  const [projects, setProjects] = useState<Project[]>([])
  const [activeProjectId, setActiveProjectId] = useState<number | null>(null)
  const [detail, setDetail] = useState<ProjectDetail | null>(null)
  const [models, setModels] = useState<ModelConfig[]>([])
  const [presets, setPresets] = useState<ModelPreset[]>([])
  const [view, setView] = useState<ActiveView>('assets')
  const [modelsOpen, setModelsOpen] = useState(false)
  const [refreshToken, setRefreshToken] = useState(0)
  const [toast, setToast] = useState<{ text: string; isErr?: boolean } | null>(null)
  const [rightOpen, setRightOpen] = useState(true)
  const [hideTip, setHideTip] = useState(false)
  const toastTimerRef = useRef<number | null>(null)

  useEffect(() => {
    const start = () => {
      setRightOpen(true)
      window.setTimeout(() => document.querySelector<HTMLTextAreaElement>('textarea[placeholder^="输入想法"]')?.focus(), 100)
    }
    window.addEventListener('start-script', start)
    return () => window.removeEventListener('start-script', start)
  }, [])

  const showToast = useCallback((text: string, isErr = false) => {
    if (toastTimerRef.current) {
      window.clearTimeout(toastTimerRef.current)
    }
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
    Promise.all([loadProjects(), loadModels()]).catch((err) => showToast(`连接后端失败：${err.message}`, true))
  }, [loadProjects, loadModels, showToast])

  useEffect(() => {
    if (activeProjectId != null) {
      loadDetail(activeProjectId).catch((err) => showToast(err.message, true))
    }
  }, [activeProjectId, loadDetail, showToast])

  const refreshAll = useCallback(async () => {
    if (activeProjectId != null) {
      await loadDetail(activeProjectId)
    }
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

  return (
    <div className="flex h-screen w-screen flex-col overflow-hidden bg-canvas text-gray-100">
      {/* 高级玻璃态顶栏 */}
      <header className="glass-panel z-20 flex shrink-0 items-center justify-between gap-3 overflow-x-auto border-b border-line px-4 py-2.5 whitespace-nowrap">
        <div className="flex shrink-0 items-center gap-3">
          {/* 品牌标识 */}
          <div className="flex items-center gap-2.5 pr-1">
            <div className="relative flex h-8 w-8 shrink-0 items-center justify-center rounded-xl bg-gradient-to-br from-sky-400 via-blue-500 to-indigo-600 text-white shadow-glow">
              <Sparkles className="h-4 w-4" />
            </div>
            <div className="hidden xl:block">
              <div className="text-xs font-semibold tracking-wide text-white">AI 独立画布</div>
              <div className="text-[10px] text-gray-500">短剧与提词器工作台</div>
            </div>
          </div>

          <span className="hidden h-5 w-px bg-line xl:block" />

          {/* 项目切换器 */}
          <div className="flex shrink-0 items-center gap-1 rounded-xl border border-line bg-[#11141d] p-1">
            <select
              value={activeProjectId ?? ''}
              onChange={(e) => setActiveProjectId(Number(e.target.value))}
              className="max-w-[175px] rounded-lg bg-transparent px-2 py-1 text-xs font-medium text-white outline-none hover:bg-white/[0.04]"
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
              title="删除当前项目"
            >
              <Trash2 className="h-3.5 w-3.5" />
            </button>
          </div>

          {/* 视图分段导航胶囊 */}
          <nav className="flex shrink-0 items-center gap-1 rounded-xl border border-line bg-[#10131b] p-1 text-xs">
            {(
              [
                { id: 'assets', label: '资产库', count: assetCount, icon: LayoutList },
                { id: 'canvas', label: '无限画布', count: null, icon: GitBranch },
                { id: 'storyboard', label: '分镜板', count: shotCount, icon: FolderOpen },
                { id: 'studio', label: '自由生成', count: null, icon: Wand2 },
                { id: 'editor', label: '剪辑成片', count: detail?.exports.length || null, icon: Clapperboard },
              ] as const
            ).map((item) => {
              const Icon = item.icon
              const active = view === item.id
              return (
                <button
                  key={item.id}
                  onClick={() => setView(item.id)}
                  className={`inline-flex shrink-0 items-center gap-1.5 whitespace-nowrap rounded-lg px-3 py-1.5 transition-all ${
                    active
                      ? 'bg-gradient-to-b from-white/15 to-white/[0.07] font-medium text-white shadow-[inset_0_1px_0_rgba(255,255,255,0.16)]'
                      : 'text-gray-400 hover:bg-white/[0.04] hover:text-gray-100'
                  }`}
                >
                  <Icon className={`h-3.5 w-3.5 ${active ? 'text-sky-400' : ''}`} />
                  <span>{item.label}</span>
                  {item.count != null && item.count > 0 && (
                    <span
                      className={`rounded-full px-1.5 py-0.2 text-[10px] ${
                        active ? 'bg-sky-400/20 text-sky-200' : 'bg-white/[0.06] text-gray-500'
                      }`}
                    >
                      {item.count}
                    </span>
                  )}
                </button>
              )
            })}
          </nav>
        </div>

        {/* 右侧状态与操作区 */}
        <div className="flex shrink-0 items-center gap-2 text-xs">
          {project && (
            <>
              <span className="hidden items-center gap-1.5 rounded-full border border-line bg-white/[0.03] px-3 py-1.5 text-gray-300 2xl:inline-flex">
                <Palette className="h-3 w-3 text-pink-400" />
                {project.selected_style || '待锁定画风'}
              </span>
              <select
                value={project.aspect_ratio}
                onChange={(e) => handleAspectChange(e.target.value)}
                className="shrink-0 rounded-full border border-line bg-[#11141d] px-3 py-1.5 text-gray-200 outline-none transition hover:border-lineLight"
                title="默认画面比例"
              >
                <option value="9:16">竖屏 9:16</option>
                <option value="16:9">横屏 16:9</option>
                <option value="1:1">方形 1:1</option>
                <option value="3:4">海报 3:4</option>
              </select>
            </>
          )}
          <button
            onClick={() => setModelsOpen(true)}
            className="inline-flex shrink-0 items-center gap-1.5 whitespace-nowrap rounded-full border border-sky-400/35 bg-sky-500/15 px-3.5 py-1.5 font-medium text-sky-100 transition hover:bg-sky-500/25 active:scale-[0.98]"
          >
            <Cpu className="h-3.5 w-3.5 text-sky-400" />
            模型配置
            <span
              className={`inline-flex items-center gap-1 rounded-full px-1.5 py-0.5 text-[10px] ${
                isDemoAll ? 'bg-amber-400/20 text-amber-200' : 'bg-emerald-400/20 text-emerald-200'
              }`}
            >
              <span className={`h-1.5 w-1.5 rounded-full ${isDemoAll ? 'bg-amber-300' : 'bg-emerald-400'}`} />
              {isDemoAll ? '演示' : '实时'}
            </span>
          </button>
          <a
            href="/api/download/source"
            download
            title="下载干净的开源源码包 (.zip)"
            className="inline-flex shrink-0 items-center gap-1 whitespace-nowrap rounded-full border border-line bg-white/[0.03] px-3 py-1.5 text-gray-300 transition hover:border-lineLight hover:bg-white/[0.07] hover:text-white"
          >
            <Download className="h-3.5 w-3.5" /> 源码包
          </a>
          <button
            onClick={() => setRightOpen((o) => !o)}
            className="inline-flex shrink-0 items-center gap-1 whitespace-nowrap rounded-full border border-line bg-white/[0.03] px-3 py-1.5 text-gray-300 transition hover:border-lineLight hover:text-white"
            title={rightOpen ? '收起右侧 AI 助手' : '打开右侧 AI 助手'}
          >
            {rightOpen ? <PanelRightClose className="h-3.5 w-3.5" /> : <PanelRightOpen className="h-3.5 w-3.5" />}
            {rightOpen ? '收起助手' : 'AI 助手'}
          </button>
        </div>
      </header>

      {/* 优雅的工作流提示条（演示模式时展示） */}
      {!hideTip && models.some((m) => m.is_default && m.provider_type === 'demo' && (m.capability === 'image' || m.capability === 'video')) && (
        <div className="flex shrink-0 flex-wrap items-center gap-x-4 gap-y-1.5 border-b border-amber-400/20 bg-gradient-to-r from-amber-500/[0.09] via-sky-500/[0.06] to-transparent px-5 py-2 text-xs text-amber-100/90">
          <span className="inline-flex items-center gap-1.5 font-medium">
            <span className="h-1.5 w-1.5 rounded-full bg-amber-400" />
            当前处于演示引擎（生成占位概念图）
          </span>
          <button
            onClick={() => setModelsOpen(true)}
            className="rounded-full bg-amber-300 px-3 py-0.5 text-[11px] font-semibold text-black transition hover:bg-amber-200"
          >
            接入真实模型
          </button>
          <div className="flex flex-wrap items-center gap-1.5 text-[11px] text-gray-400">
            <button onClick={() => window.dispatchEvent(new Event('start-script'))} className="hover:text-white">
              ① 右侧贴文案
            </button>
            <span>→</span>
            <button onClick={() => setView('assets')} className="hover:text-white">
              ② 生成资产
            </button>
            <span>→</span>
            <button onClick={() => setView('storyboard')} className="hover:text-white">
              ③ 分镜出图/视频/配音
            </button>
            <span>→</span>
            <button onClick={() => setView('editor')} className="hover:text-white">
              ④ 一键成片
            </button>
          </div>
          <button onClick={() => setHideTip(true)} className="ml-auto text-gray-500 transition hover:text-white" title="关闭提示">
            ✕
          </button>
        </div>
      )}

      {/* 主体工作区 + 右侧 AI 助手 */}
      <div className="flex flex-1 overflow-hidden">
        <main className="flex-1 overflow-hidden">
          {!detail ? (
            <div className="flex h-full flex-col items-center justify-center gap-3 text-sm text-gray-400">
              <div className="h-8 w-8 animate-spin rounded-full border-2 border-sky-400/30 border-t-sky-400" />
              <span>正在加载画布工作台...</span>
            </div>
          ) : view === 'assets' ? (
            <AssetsView
              projectId={detail.project.id}
              assets={detail.assets}
              shots={detail.shots}
              models={models}
              exportCount={detail.exports.length}
              onRefresh={refreshAll}
              onSwitchView={setView}
              onToast={showToast}
            />
          ) : view === 'canvas' ? (
            <CanvasView
              projectId={detail.project.id}
              refreshToken={refreshToken}
              models={models}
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

      {/* 底部等待任务条与多模型弹窗 */}
      <BusyBar />
      <ModelManagerModal
        open={modelsOpen}
        onClose={() => setModelsOpen(false)}
        models={models}
        presets={presets}
        onRefresh={loadModels}
      />

      {/* 高级全局轻提示 */}
      {toast && (
        <div
          className={`fixed bottom-6 left-1/2 z-[70] flex -translate-x-1/2 animate-fadeIn items-center gap-2 rounded-full border px-4 py-2 text-xs font-medium shadow-2xl backdrop-blur-xl ${
            toast.isErr
              ? 'border-red-500/40 bg-[#240d12]/95 text-red-100'
              : 'border-sky-400/35 bg-[#0f1726]/95 text-sky-50'
          }`}
        >
          {toast.isErr ? (
            <AlertCircle className="h-3.5 w-3.5 shrink-0 text-red-400" />
          ) : (
            <CheckCircle2 className="h-3.5 w-3.5 shrink-0 text-sky-400" />
          )}
          <span>{toast.text}</span>
        </div>
      )}
    </div>
  )
}

export default App
