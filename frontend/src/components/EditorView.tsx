import React, { useEffect, useRef, useState } from 'react'
import { Clapperboard, Download, FileText, Loader2, Music, Play, Subtitles, Terminal, Upload } from 'lucide-react'
import { api } from '../api'
import type { ExportJob, Project, Shot } from '../types'

interface Props {
  project: Project
  shots: Shot[]
  exportsList: ExportJob[]
  onRefresh: () => Promise<void>
  onToast: (t: string, isErr?: boolean) => void
}

function defaultResolutionForRatio(ratio: string): string {
  if (ratio === '16:9') return '1920x1080'
  if (ratio === '1:1') return '1080x1080'
  return '1080x1920'
}

export const EditorView: React.FC<Props> = ({ project, shots, exportsList, onRefresh, onToast }) => {
  const [resolution, setResolution] = useState(defaultResolutionForRatio(project.aspect_ratio))
  const [burnSubtitles, setBurnSubtitles] = useState(true)
  const [transition, setTransition] = useState<'none' | 'fade'>('fade')
  const [bgmVolume, setBgmVolume] = useState(0.18)
  const [busy, setBusy] = useState(false)
  const [activeExport, setActiveExport] = useState<ExportJob | null>(exportsList[0] || null)
  const [showLog, setShowLog] = useState(false)
  const bgmRef = useRef<HTMLInputElement | null>(null)

  // 切换项目时同步更新推荐分辨率与当前成片预览
  useEffect(() => {
    setResolution(defaultResolutionForRatio(project.aspect_ratio))
    setActiveExport(exportsList[0] || null)
    setShowLog(false)
  }, [project.id, project.aspect_ratio])

  // 当同一项目导出列表刷新时，保持选中记录最新
  useEffect(() => {
    if (!activeExport && exportsList.length > 0) {
      setActiveExport(exportsList[0])
    } else if (activeExport) {
      const updated = exportsList.find((e) => e.id === activeExport.id)
      if (updated) setActiveExport(updated)
      else setActiveExport(exportsList[0] || null)
    }
  }, [exportsList])

  const totalDur = shots.reduce((acc, s) => acc + (s.audio_duration_sec > 0 ? s.audio_duration_sec : s.duration_sec || 4), 0)

  const handleExport = async () => {
    setBusy(true)
    try {
      const job = await api.createExport(project.id, {
        resolution,
        burn_subtitles: burnSubtitles,
        transition,
        bgm_volume: bgmVolume,
      })
      setActiveExport(job)
      await onRefresh()
      onToast(`成片导出成功！总时长 ${job.duration_sec}s`)
    } catch (err: any) {
      onToast(err.message || '导出失败', true)
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="flex h-full flex-col overflow-hidden">
      <div className="flex flex-wrap items-center justify-between gap-4 border-b border-line px-8 py-5">
        <div>
          <h1 className="flex items-center gap-2 text-2xl font-semibold tracking-tight text-white">
            <Clapperboard className="h-5 w-5 text-sky-400" /> 多轨剪辑器 · 一键成片
          </h1>
          <p className="mt-1 text-xs text-gray-400">
            自动按分镜顺序拼接视频/首帧图、保留原声或对齐配音时长、烧录中文字幕并混入背景音乐，一键导出高清 MP4
          </p>
        </div>
        <button
          onClick={handleExport}
          disabled={busy || shots.length === 0}
          className="inline-flex items-center gap-2 rounded-full bg-white px-5 py-2.5 text-sm font-semibold text-black shadow-glow transition hover:bg-gray-200 active:scale-[0.98] disabled:opacity-50"
        >
          {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : <Play className="h-4 w-4 fill-current" />}
          {busy ? '正在合成 MP4...' : '一键剪辑成片 (导出 MP4)'}
        </button>
      </div>

      <div className="grid flex-1 grid-cols-1 gap-6 overflow-y-auto px-8 py-6 xl:grid-cols-[minmax(0,1fr)_360px]">
        {/* 左侧：成片监视器 + 多轨时间轴 */}
        <div className="min-w-0 space-y-5">
          <div className="glass-card relative flex min-h-[320px] items-center justify-center overflow-hidden rounded-3xl p-5">
            <div className="pointer-events-none absolute inset-0 bg-[radial-gradient(circle_at_50%_20%,rgba(56,189,248,0.07),transparent_65%)]" />
            {activeExport?.output_url ? (
              <div className="relative flex w-full flex-col items-center gap-3.5">
                <video src={activeExport.output_url} controls className="max-h-[400px] rounded-2xl border border-line bg-black shadow-2xl" />
                <div className="flex flex-wrap items-center justify-center gap-2 text-xs">
                  <a
                    href={activeExport.output_url}
                    download
                    className="inline-flex items-center gap-1.5 rounded-full bg-white px-4 py-1.5 font-semibold text-black shadow-glow transition hover:bg-gray-200"
                  >
                    <Download className="h-3.5 w-3.5" /> 下载 MP4 成片
                  </a>
                  {activeExport.srt_url && (
                    <a
                      href={activeExport.srt_url}
                      download
                      className="inline-flex items-center gap-1.5 rounded-full border border-line bg-white/[0.06] px-4 py-1.5 text-gray-100 transition hover:bg-white/[0.12]"
                    >
                      <FileText className="h-3.5 w-3.5" /> 下载 SRT 字幕
                    </a>
                  )}
                  {activeExport.log && (
                    <button
                      onClick={() => setShowLog((v) => !v)}
                      className="inline-flex items-center gap-1 rounded-full border border-line bg-white/[0.04] px-3 py-1.5 text-gray-300 transition hover:text-white"
                    >
                      <Terminal className="h-3.5 w-3.5" /> {showLog ? '收起日志' : '合成日志'}
                    </button>
                  )}
                  <span className="rounded-full bg-white/[0.06] px-3 py-1 text-gray-300">
                    {activeExport.resolution} · {activeExport.duration_sec}s
                  </span>
                </div>
                {showLog && activeExport.log && (
                  <pre className="max-h-36 w-full overflow-y-auto whitespace-pre-wrap rounded-xl border border-line bg-[#080a0f] p-3 font-mono text-[11px] leading-relaxed text-gray-400">
                    {activeExport.log}
                  </pre>
                )}
              </div>
            ) : (
              <div className="relative text-center text-gray-500">
                <div className="mx-auto mb-3 flex h-14 w-14 items-center justify-center rounded-2xl border border-line bg-white/[0.03] text-gray-500">
                  <Clapperboard className="h-7 w-7" />
                </div>
                <p className="text-sm font-medium text-gray-300">点击右上角「一键剪辑成片」，合成后的 MP4 将在这里播放</p>
                <p className="mt-1 text-xs text-gray-500">即使部分分镜未生成视频，也会自动用首帧图或占位卡对齐配音生成预览成片</p>
              </div>
            )}
          </div>

          {/* 专业多轨时间轴 */}
          <div className="glass-card rounded-3xl p-5">
            <div className="mb-3.5 flex items-center justify-between text-xs text-gray-400">
              <span className="font-semibold text-white">多轨时间轴（{shots.length} 镜）</span>
              <span className="rounded-full bg-white/[0.06] px-2.5 py-0.5 text-gray-300">预计总时长 {totalDur.toFixed(1)}s</span>
            </div>
            <div className="space-y-2.5 overflow-x-auto pb-1">
              {/* 画面轨 */}
              <div className="flex items-center gap-2.5">
                <span className="w-16 shrink-0 text-[11px] font-medium text-sky-400">画面轨</span>
                <div className="flex gap-1.5">
                  {shots.map((s) => (
                    <div
                      key={s.id}
                      style={{ minWidth: `${Math.max(96, (s.audio_duration_sec || s.duration_sec || 4) * 24)}px` }}
                      className="flex h-12 items-center gap-2 overflow-hidden rounded-xl border border-sky-400/30 bg-sky-500/10 px-2"
                    >
                      {s.image_url && <img src={s.image_url} className="h-8 w-8 rounded-lg object-cover" />}
                      <div className="min-w-0">
                        <div className="truncate text-[10px] font-medium text-white">{s.title}</div>
                        <div className="text-[9px] text-sky-300">{s.video_url ? '视频片段' : s.image_url ? '首帧图' : '占位画面'}</div>
                      </div>
                    </div>
                  ))}
                </div>
              </div>
              {/* 配音轨 */}
              <div className="flex items-center gap-2.5">
                <span className="w-16 shrink-0 text-[11px] font-medium text-amber-400">配音轨</span>
                <div className="flex gap-1.5">
                  {shots.map((s) => (
                    <div
                      key={s.id}
                      style={{ minWidth: `${Math.max(96, (s.audio_duration_sec || s.duration_sec || 4) * 24)}px` }}
                      className={`flex h-8 items-center rounded-xl border px-2.5 text-[10px] ${
                        s.audio_url
                          ? 'border-amber-400/35 bg-amber-500/15 text-amber-100'
                          : s.video_url
                            ? 'border-violet-400/25 bg-violet-500/10 text-violet-200'
                            : 'border-line bg-[#0e1118] text-gray-500'
                      }`}
                    >
                      {s.audio_url
                        ? `配音 ${(s.audio_duration_sec || s.duration_sec).toFixed(1)}s`
                        : s.video_url
                          ? '保留视频原声/静音'
                          : '静音占位'}
                    </div>
                  ))}
                </div>
              </div>
              {/* 字幕轨 */}
              <div className="flex items-center gap-2.5">
                <span className="w-16 shrink-0 text-[11px] font-medium text-emerald-400">字幕轨</span>
                <div className="flex gap-1.5">
                  {shots.map((s) => (
                    <div
                      key={s.id}
                      style={{ minWidth: `${Math.max(96, (s.audio_duration_sec || s.duration_sec || 4) * 24)}px` }}
                      className="flex h-8 items-center truncate rounded-xl border border-emerald-400/30 bg-emerald-500/10 px-2.5 text-[10px] text-emerald-100"
                    >
                      <span className="truncate">{s.dialogue || '（无台词）'}</span>
                    </div>
                  ))}
                </div>
              </div>
              {/* 背景音乐轨 */}
              <div className="flex items-center gap-2.5">
                <span className="w-16 shrink-0 text-[11px] font-medium text-pink-400">BGM 轨</span>
                <div
                  className={`flex h-8 flex-1 items-center rounded-xl border px-3 text-[10px] ${
                    project.bgm_url
                      ? 'border-pink-400/35 bg-pink-500/10 text-pink-200'
                      : 'border-dashed border-line bg-[#0e1118] text-gray-500'
                  }`}
                >
                  {project.bgm_url ? `已装载背景音乐（混音音量 ${Math.round(bgmVolume * 100)}%）` : '未装载背景音乐（可在右侧上传 MP3 / WAV）'}
                </div>
              </div>
            </div>
          </div>
        </div>

        {/* 右侧：导出参数与历史记录 */}
        <div className="space-y-4">
          <div className="glass-card rounded-3xl p-5 text-xs">
            <h3 className="mb-3.5 text-sm font-semibold text-white">导出参数设置</h3>
            <div className="space-y-3.5">
              <div>
                <label className="mb-1 block text-gray-400">输出分辨率</label>
                <select
                  value={resolution}
                  onChange={(e) => setResolution(e.target.value)}
                  className="w-full rounded-xl border border-line bg-[#0e1118] px-3 py-2 text-sm text-white outline-none focus:border-sky-400/60"
                >
                  <option value="1080x1920">1080×1920（9:16 竖屏高清）</option>
                  <option value="720x1280">720×1280（9:16 竖屏快速）</option>
                  <option value="1920x1080">1920×1080（16:9 横屏高清）</option>
                  <option value="1080x1080">1080×1080（1:1 方形）</option>
                </select>
              </div>
              <div>
                <label className="mb-1 block text-gray-400">镜头转场效果</label>
                <select
                  value={transition}
                  onChange={(e) => setTransition(e.target.value as any)}
                  className="w-full rounded-xl border border-line bg-[#0e1118] px-3 py-2 text-sm text-white outline-none focus:border-sky-400/60"
                >
                  <option value="fade">柔和淡入淡出</option>
                  <option value="none">干脆硬切</option>
                </select>
              </div>
              <label className="flex cursor-pointer items-center gap-2 text-gray-200">
                <input type="checkbox" checked={burnSubtitles} onChange={(e) => setBurnSubtitles(e.target.checked)} />
                <Subtitles className="h-3.5 w-3.5 text-emerald-400" /> 自动烧录中文字幕到画面
              </label>

              <div className="rounded-2xl border border-line bg-[#0e1118] p-3.5">
                <div className="mb-2 flex items-center justify-between text-gray-300">
                  <span className="inline-flex items-center gap-1.5">
                    <Music className="h-3.5 w-3.5 text-pink-400" /> 背景音乐
                  </span>
                  <button onClick={() => bgmRef.current?.click()} className="inline-flex items-center gap-1 text-sky-400 hover:underline">
                    <Upload className="h-3 w-3" /> 上传音频
                  </button>
                  <input
                    ref={bgmRef}
                    type="file"
                    accept="audio/*"
                    className="hidden"
                    onChange={async (e) => {
                      const f = e.target.files?.[0]
                      if (!f) return
                      try {
                        await api.uploadBgm(project.id, f)
                        await onRefresh()
                        onToast('背景音乐已上传')
                      } catch (err: any) {
                        onToast(err.message || '上传背景音乐失败', true)
                      } finally {
                        e.target.value = ''
                      }
                    }}
                  />
                </div>
                <div className="text-[11px] text-gray-500">{project.bgm_url ? '已绑定自定义背景音乐' : '暂未上传背景音乐'}</div>
                <div className="mt-2.5 flex items-center gap-2">
                  <span className="text-[11px] text-gray-400">音量</span>
                  <input
                    type="range"
                    min={0}
                    max={1}
                    step={0.02}
                    value={bgmVolume}
                    onChange={(e) => setBgmVolume(Number(e.target.value))}
                    className="flex-1 accent-sky-400"
                  />
                  <span className="w-8 text-right text-[11px] text-gray-300">{Math.round(bgmVolume * 100)}%</span>
                </div>
              </div>
            </div>
          </div>

          <div className="glass-card rounded-3xl p-5 text-xs">
            <h3 className="mb-3 text-sm font-semibold text-white">历史导出记录</h3>
            {exportsList.length === 0 ? (
              <p className="text-gray-500">暂无导出记录</p>
            ) : (
              <div className="space-y-2">
                {exportsList.map((e) => (
                  <button
                    key={e.id}
                    onClick={() => setActiveExport(e)}
                    className={`flex w-full items-center justify-between rounded-2xl border px-3.5 py-2.5 text-left transition ${
                      activeExport?.id === e.id
                        ? 'border-sky-400/60 bg-sky-500/12 text-white'
                        : 'border-line bg-[#0e1118] text-gray-300 hover:border-lineLight'
                    }`}
                  >
                    <div>
                      <div className="font-medium">
                        成片 #{e.id} · {e.resolution}
                      </div>
                      <div className="text-[10px] text-gray-500">
                        {e.duration_sec}s · {e.status === 'done' ? '导出成功' : e.status === 'failed' ? '已失败' : '处理中'}
                      </div>
                    </div>
                    <span className="text-[11px] text-sky-400">查看</span>
                  </button>
                ))}
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  )
}
