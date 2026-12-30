import React, { useRef, useState } from 'react'
import {
  ArrowRight,
  BookOpen,
  Bookmark,
  Camera,
  Clapperboard,
  FileUp,
  GitBranch,
  Grid2x2,
  Loader2,
  Plus,
  Sparkles,
  Trash2,
  Video,
} from 'lucide-react'
import { api } from '../api'
import type { ActiveView, Asset, CanvasLaunchIntent, Project, Shot } from '../types'

interface Props {
  projects: Project[]
  activeProjectId: number | null
  activeAssets: Asset[]
  activeShots: Shot[]
  libraryCount: number
  onSelectProject: (id: number) => void
  onCreateProject: () => Promise<void>
  onDeleteProject: (id: number) => Promise<void>
  onRefresh: () => Promise<void>
  onOpenView: (view: ActiveView, canvasIntent?: CanvasLaunchIntent) => void
  onToast: (text: string, isErr?: boolean) => void
}

type ComposerMode = 'script' | 'image' | 'video'

const QUICK_SCRIPTS = [
  {
    label: '悬疑雨夜反转',
    text: '【场景：雨夜霓虹街角】\n侦探林深：午夜十一点，那封本该销毁的档案袋怎么会在你手里？\n总监沈清：林侦探，真正想掩盖这笔交易的人，此刻就在楼上看着我们。\n侦探林深：看来今晚，谁也别想先离开这条街。',
  },
  {
    label: '古风竹林对峙',
    text: '【场景：云海竹林古亭】\n剑客陆无涯：十年未见，你的剑意倒比从前更冷了几分。\n神秘人：当年云海一别，我本以为你早已弃剑归隐。\n剑客陆无涯：今日之战，不问恩怨，只论剑心。',
  },
  {
    label: '电商好物种草',
    text: '【场景：暖阳木质书房咖啡角】\n博主糖糖：第一次打开这个高定礼盒，整个办公室都安静了！\n博主糖糖：通透琥珀瓶身配清冷木质调，留香整整一整天，点击左下角看细节。',
  },
  {
    label: '职场逆袭金句',
    text: '【场景：顶层落地窗总裁办公室】\n总监沈清：你以为拉开团队差距的是加班时长？\n总监沈清：其实真正值钱的，是你沉淀下来的可复用工作流。',
  },
]

export const HomeView: React.FC<Props> = ({
  projects,
  activeProjectId,
  activeAssets,
  activeShots,
  libraryCount,
  onSelectProject,
  onCreateProject,
  onDeleteProject,
  onRefresh,
  onOpenView,
  onToast,
}) => {
  const [mode, setMode] = useState<ComposerMode>('script')
  const [idea, setIdea] = useState('')
  const [ratio, setRatio] = useState<'9:16' | '16:9' | '1:1'>('9:16')
  const [busy, setBusy] = useState(false)
  const fileRef = useRef<HTMLInputElement | null>(null)

  const handleSubmit = async () => {
    const text = idea.trim()
    if (!text) {
      onOpenView(mode === 'script' ? 'assets' : 'studio')
      return
    }
    setBusy(true)
    try {
      let pid = activeProjectId
      if (!pid) {
        const created = await api.createProject({ name: text.slice(0, 14) || '新短剧项目', aspect_ratio: ratio })
        pid = created.id
        onSelectProject(pid)
      } else {
        await api.updateProject(pid, { aspect_ratio: ratio })
      }

      if (mode === 'script') {
        await api.parseScript(pid, { script_text: text, script_title: text.slice(0, 16) })
        await onRefresh()
        setIdea('')
        onToast('已完成剧本拆解！角色、场景、道具已同步至资产库与分镜台')
        onOpenView('assets')
      } else {
        await api.studioGenerate({
          project_id: pid,
          mode: mode === 'image' ? 'text_to_image' : 'text_to_video',
          prompt: text,
          title: text.slice(0, 14) || (mode === 'image' ? '灵感画面' : '灵感视频'),
          aspect_ratio: ratio,
          duration_sec: 4,
          ref_image_url: '',
          save_to_assets: true,
          use_project_style: true,
        })
        await onRefresh()
        setIdea('')
        onToast(mode === 'image' ? '画面已生成并保存到资产库' : '视频已生成并保存到资产库')
        onOpenView('assets')
      }
    } catch (err: any) {
      onToast(err.message || '创作执行失败', true)
    } finally {
      setBusy(false)
    }
  }

  const handleUploadFile = async (file: File) => {
    if (!activeProjectId) {
      onToast('请先新建一个短剧项目', true)
      return
    }
    setBusy(true)
    try {
      await api.uploadScript(activeProjectId, file)
      await api.parseScript(activeProjectId, {})
      await onRefresh()
      onToast(`已拆解《${file.name}》并同步生成资产库与分镜`)
      onOpenView('assets')
    } catch (err: any) {
      onToast(err.message || '导入失败', true)
    } finally {
      setBusy(false)
    }
  }

  const coverImgs = activeAssets.filter((a) => !!a.image_url).slice(0, 4)

  const capabilities = [
    {
      title: '双模创作画布',
      desc: '「剧本流水线」全局总览与独立「自由节点」画板随时切换，两边素材互通并支持回写分镜。',
      icon: GitBranch,
      onClick: () => onOpenView('canvas'),
    },
    {
      title: '角色三视图与声音',
      desc: '正/侧/背多角度一致定妆，内置声音工坊支持干声上传、语速调节与实时试听。',
      icon: Camera,
      onClick: () => onOpenView('assets'),
    },
    {
      title: '四/九宫格选镜',
      desc: '一次出图生成多格构图，本地无损裁切高清首帧零额外算力，支持 3 秒剧情推演。',
      icon: Grid2x2,
      onClick: () => onOpenView('canvas', 'grid4'),
    },
    {
      title: '首尾帧与六维运镜',
      desc: '首尾双槽衔接、推拉横升环绕控制条、强度滑块与角色/真人双轨配音。',
      icon: Video,
      onClick: () => onOpenView('storyboard'),
    },
  ]

  return (
    <div className="flex h-full flex-col overflow-y-auto px-6 py-8 md:px-12 md:py-10">
      <input
        ref={fileRef}
        type="file"
        accept=".txt,.md,.docx,.srt"
        className="hidden"
        onChange={(e) => {
          const f = e.target.files?.[0]
          if (f) handleUploadFile(f)
          e.target.value = ''
        }}
      />

      <div className="mx-auto flex w-full max-w-5xl flex-col gap-10">
        {/* 1. 大留白居中 Hero + 万能灵感台 */}
        <section className="mx-auto flex w-full max-w-3xl flex-col items-center pt-2 text-center">
          <h1 className="text-3xl font-semibold tracking-tight text-white md:text-[42px] md:leading-[1.18]">
            把故事，拍成电影
          </h1>
          <p className="mt-3 max-w-2xl text-sm leading-relaxed text-gray-400">
            从一句剧本灵感出发，一键拆解资产与分镜，在双模画布中自由编排成片。
          </p>

          <div className="glass-card mt-7 w-full rounded-2xl p-4 text-left md:p-5">
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-line pb-3">
              <div className="inline-flex items-center gap-1 rounded-full border border-line bg-white/[0.03] p-0.5 text-xs">
                {(
                  [
                    { id: 'script', label: '剧本拆短剧' },
                    { id: 'image', label: '画面创作' },
                    { id: 'video', label: '首尾帧视频' },
                  ] as const
                ).map((m) => (
                  <button
                    key={m.id}
                    type="button"
                    onClick={() => setMode(m.id)}
                    className={`rounded-full px-3 py-1 transition ${
                      mode === m.id ? 'theme-pill-active' : 'theme-pill-idle'
                    }`}
                  >
                    {m.label}
                  </button>
                ))}
              </div>
              <span className="text-xs text-gray-500">支持粘贴大纲、对白或上传剧本文档</span>
            </div>

            <textarea
              rows={3}
              value={idea}
              onChange={(e) => setIdea(e.target.value)}
              onKeyDown={(e) => {
                if ((e.metaKey || e.ctrlKey) && e.key === 'Enter') handleSubmit()
              }}
              placeholder={
                mode === 'script'
                  ? '粘贴完整剧本或故事想法，一键拆解角色、场景、道具资产库与分镜（留空可直接进入资产库）……'
                  : mode === 'image'
                    ? '描述你想生成的画面构图、光影、材质与氛围……'
                    : '描述画面动态运动、摄影机运镜方向与情绪节奏……'
              }
              className="mt-3 w-full resize-none bg-transparent text-sm leading-relaxed text-white outline-none placeholder:text-gray-500"
            />

            {mode === 'script' && (
              <div className="mt-2 flex flex-wrap items-center gap-1.5 text-xs">
                <span className="text-gray-500">快捷灵感：</span>
                {QUICK_SCRIPTS.map((s) => (
                  <button
                    key={s.label}
                    type="button"
                    onClick={() => setIdea(s.text)}
                    className="rounded-full border border-line bg-white/[0.03] px-2.5 py-0.5 text-gray-300 transition hover:border-lineLight hover:text-white"
                  >
                    {s.label}
                  </button>
                ))}
              </div>
            )}

            <div className="mt-3 flex flex-wrap items-center justify-between gap-2 border-t border-line pt-3">
              <div className="flex flex-wrap items-center gap-2 text-xs">
                <button
                  type="button"
                  onClick={() => fileRef.current?.click()}
                  disabled={busy}
                  className="inline-flex items-center gap-1.5 rounded-full border border-line bg-white/[0.04] px-3 py-1.5 text-gray-200 transition hover:border-lineLight hover:text-white disabled:opacity-50"
                >
                  <FileUp className="h-3.5 w-3.5" /> 上传剧本
                </button>
                <div className="inline-flex rounded-full border border-line bg-white/[0.03] p-0.5">
                  {(['9:16', '16:9', '1:1'] as const).map((r) => (
                    <button
                      key={r}
                      type="button"
                      onClick={() => setRatio(r)}
                      className={`rounded-full px-2.5 py-1 text-xs transition ${
                        ratio === r ? 'theme-pill-active' : 'theme-pill-idle'
                      }`}
                    >
                      {r}
                    </button>
                  ))}
                </div>
              </div>

              <button
                type="button"
                onClick={handleSubmit}
                disabled={busy}
                className="btn-aurora inline-flex items-center gap-1.5 rounded-full px-5 py-2 text-xs font-semibold"
              >
                {busy ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Sparkles className="h-3.5 w-3.5" />}
                {busy
                  ? '正在执行...'
                  : idea.trim()
                    ? mode === 'script'
                      ? '一键拆解生成资产库'
                      : '立即生成'
                    : mode === 'script'
                      ? '进入资产库'
                      : '打开生成台'}
                {!busy && <ArrowRight className="h-3.5 w-3.5" />}
              </button>
            </div>
          </div>
        </section>

        {/* 2. 四项极简能力卡 */}
        <section className="grid grid-cols-1 gap-3.5 sm:grid-cols-2 lg:grid-cols-4">
          {capabilities.map((cap) => {
            const Icon = cap.icon
            return (
              <button
                key={cap.title}
                onClick={cap.onClick}
                className="glass-card flex flex-col items-start rounded-2xl p-4 text-left transition hover:-translate-y-0.5"
              >
                <div className="flex h-9 w-9 items-center justify-center rounded-xl border border-line bg-white/[0.04] text-sky-400">
                  <Icon className="h-4 w-4" />
                </div>
                <div className="mt-3 text-sm font-semibold text-white">{cap.title}</div>
                <p className="mt-1 text-xs leading-relaxed text-gray-400">{cap.desc}</p>
              </button>
            )
          })}
        </section>

        {/* 3. 最近项目画廊 */}
        <section className="space-y-4 pb-6">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-line pb-3">
            <div>
              <h2 className="text-sm font-semibold text-white">最近项目 ({projects.length})</h2>
              <p className="mt-0.5 text-xs text-gray-500">公共素材库已就绪 {libraryCount} 项，所有数据本地保存，更新永不丢失</p>
            </div>
            <div className="flex items-center gap-2 text-xs">
              <button
                onClick={() => onOpenView('guide')}
                className="inline-flex items-center gap-1 rounded-full border border-line bg-white/[0.03] px-3 py-1.5 text-gray-300 transition hover:border-lineLight hover:text-white"
              >
                <BookOpen className="h-3.5 w-3.5" /> 使用说明书
              </button>
              <button
                onClick={() => onOpenView('remake')}
                className="inline-flex items-center gap-1 rounded-full border border-line bg-white/[0.03] px-3 py-1.5 text-gray-300 transition hover:border-lineLight hover:text-white"
              >
                爆款复刻
              </button>
              <button
                onClick={() => onOpenView('prompt_lab')}
                className="inline-flex items-center gap-1 rounded-full border border-line bg-white/[0.03] px-3 py-1.5 text-gray-300 transition hover:border-lineLight hover:text-white"
              >
                提示词反推
              </button>
              <button
                onClick={() => onOpenView('library')}
                className="inline-flex items-center gap-1 rounded-full border border-line bg-white/[0.03] px-3 py-1.5 text-gray-300 transition hover:border-lineLight hover:text-white"
              >
                <Bookmark className="h-3.5 w-3.5" /> 浏览预置素材库
              </button>
              <button
                onClick={onCreateProject}
                className="inline-flex items-center gap-1 rounded-full border border-line bg-white/[0.05] px-3.5 py-1.5 font-medium text-white transition hover:border-lineLight"
              >
                <Plus className="h-3.5 w-3.5" /> 新建项目
              </button>
            </div>
          </div>

          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
            {projects.map((p) => {
              const isCurrent = p.id === activeProjectId
              return (
                <div
                  key={p.id}
                  onClick={() => onSelectProject(p.id)}
                  className={`glass-card group flex cursor-pointer flex-col overflow-hidden rounded-2xl transition hover:-translate-y-0.5 ${
                    isCurrent ? 'ring-1 ring-sky-400/50' : ''
                  }`}
                >
                  <div className="relative h-36 overflow-hidden bg-[#0c0f17]">
                    {isCurrent && coverImgs.length > 0 ? (
                      <div className={`grid h-full w-full ${coverImgs.length >= 2 ? 'grid-cols-2' : 'grid-cols-1'} gap-0.5`}>
                        {coverImgs.slice(0, 4).map((img) => (
                          <img key={img.id} src={img.image_url} alt={img.name} loading="lazy" decoding="async" className="h-full w-full object-cover object-[50%_20%]" />
                        ))}
                      </div>
                    ) : (
                      <div className="studio-stage flex h-full w-full flex-col items-center justify-center gap-1.5 text-gray-500">
                        <Clapperboard className="h-7 w-7 opacity-45" />
                        <span className="text-xs">{p.selected_style || '点击打开项目'}</span>
                      </div>
                    )}
                    <div className="pointer-events-none absolute inset-0 bg-gradient-to-t from-black/85 via-black/20 to-transparent" />
                    <div className="poster-keep-white absolute inset-x-3 top-3 flex items-center justify-between gap-2 text-xs">
                      <span className="rounded-full border border-white/15 bg-black/75 px-2.5 py-0.5">
                        {p.aspect_ratio} · {p.selected_style || '待定画风'}
                      </span>
                      {isCurrent && (
                        <span className="rounded-full bg-emerald-500/85 px-2 py-0.5 font-medium text-white">当前</span>
                      )}
                    </div>
                    <div className="poster-keep-white absolute inset-x-3.5 bottom-3 flex items-end justify-between gap-2">
                      <div className="min-w-0">
                        <div className="truncate text-sm font-semibold text-white">{p.name}</div>
                        <div className="truncate text-xs text-white/75">
                          {isCurrent
                            ? `${activeAssets.filter((a) => a.asset_type !== 'script').length} 项资产 · ${activeShots.length} 个分镜`
                            : p.script_title || '点击切换进入'}
                        </div>
                      </div>
                      {projects.length > 1 && (
                        <button
                          onClick={(e) => {
                            e.stopPropagation()
                            onDeleteProject(p.id)
                          }}
                          className="rounded-full border border-white/15 bg-black/55 p-1.5 text-white/80 transition hover:bg-red-500/85 hover:text-white"
                          title="删除项目"
                        >
                          <Trash2 className="h-3 w-3" />
                        </button>
                      )}
                    </div>
                  </div>

                  <div className="flex items-center justify-between gap-2 px-3.5 py-2.5 text-xs">
                    <div className="flex items-center gap-1.5">
                      <button
                        onClick={(e) => {
                          e.stopPropagation()
                          onSelectProject(p.id)
                          onOpenView('assets')
                        }}
                        className="rounded-full border border-line bg-white/[0.04] px-2.5 py-1 font-medium text-white transition hover:border-lineLight"
                      >
                        资产库
                      </button>
                      <button
                        onClick={(e) => {
                          e.stopPropagation()
                          onSelectProject(p.id)
                          onOpenView('canvas')
                        }}
                        className="rounded-full px-2.5 py-1 text-gray-400 transition hover:bg-white/[0.06] hover:text-white"
                      >
                        画布
                      </button>
                      <button
                        onClick={(e) => {
                          e.stopPropagation()
                          onSelectProject(p.id)
                          onOpenView('editor')
                        }}
                        className="rounded-full px-2.5 py-1 text-gray-400 transition hover:bg-white/[0.06] hover:text-white"
                      >
                        成片
                      </button>
                    </div>
                    <ArrowRight className="h-3.5 w-3.5 text-gray-500 transition group-hover:translate-x-0.5 group-hover:text-white" />
                  </div>
                </div>
              )
            })}

            <button
              onClick={onCreateProject}
              className="flex min-h-[190px] flex-col items-center justify-center gap-2 rounded-2xl border border-dashed border-line bg-white/[0.02] text-gray-400 transition hover:border-lineLight hover:text-white"
            >
              <div className="flex h-9 w-9 items-center justify-center rounded-full border border-line bg-white/[0.04]">
                <Plus className="h-4 w-4" />
              </div>
              <span className="text-xs font-medium">新建项目</span>
            </button>
          </div>
        </section>
      </div>
    </div>
  )
}
