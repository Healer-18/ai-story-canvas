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

function fmtSec(sec: number): string {
  const m = Math.floor(sec / 60)
  const s = Math.floor(sec % 60)
  return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`
}

const SUBTITLE_STYLES: { id: 'classic_white' | 'drama_yellow' | 'cinema_box' | 'clean_minimal'; label: string }[] = [
  { id: 'classic_white', label: '经典白字黑边' },
  { id: 'drama_yellow', label: '短剧高亮黄' },
  { id: 'cinema_box', label: '电影黑底条' },
  { id: 'clean_minimal', label: '极简细白' },
]

export const EditorView: React.FC<Props> = ({ project, shots, exportsList, onRefresh, onToast }) => {
  const [resolution, setResolution] = useState(defaultResolutionForRatio(project.aspect_ratio))
  const [burnSubtitles, setBurnSubtitles] = useState(true)
  const [subtitleStyle, setSubtitleStyle] = useState<'classic_white' | 'drama_yellow' | 'cinema_box' | 'clean_minimal'>('classic_white')
  const [subtitlePosition, setSubtitlePosition] = useState<'bottom' | 'middle' | 'top'>('bottom')
  const [subtitleFontSize, setSubtitleFontSize] = useState(22)
  const [transition, setTransition] = useState<'none' | 'fade'>('fade')
  const [bgmVolume, setBgmVolume] = useState(0.18)
  const [keepOrigAudio, setKeepOrigAudio] = useState(false)
  const [origAudioVolume, setOrigAudioVolume] = useState(0.25)
  const [selectedShotIds, setSelectedShotIds] = useState<number[]>(() => shots.map((s) => s.id))
  const [busy, setBusy] = useState(false)
  const [activeExport, setActiveExport] = useState<ExportJob | null>(exportsList[0] || null)
  const [showLog, setShowLog] = useState(false)
  const bgmRef = useRef<HTMLInputElement | null>(null)

  useEffect(() => {
    setResolution(defaultResolutionForRatio(project.aspect_ratio))
    setActiveExport(exportsList[0] || null)
    setShowLog(false)
  }, [project.id, project.aspect_ratio])

  useEffect(() => {
    setSelectedShotIds((prev) => {
      const validIds = new Set(shots.map((s) => s.id))
      const kept = prev.filter((id) => validIds.has(id))
      return kept.length > 0 ? kept : shots.map((s) => s.id)
    })
  }, [project.id, shots.length])

  const allSelected = shots.length > 0 && selectedShotIds.length === shots.length
  const selectedShots = shots.filter((s) => selectedShotIds.includes(s.id))
  const toggleShotPick = (id: number) => {
    setSelectedShotIds((prev) => (prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]))
  }

  useEffect(() => {
    if (!activeExport && exportsList.length > 0) {
      setActiveExport(exportsList[0])
    } else if (activeExport) {
      const updated = exportsList.find((e) => e.id === activeExport.id)
      if (updated) setActiveExport(updated)
      else setActiveExport(exportsList[0] || null)
    }
  }, [exportsList])

  const totalDur = (selectedShots.length ? selectedShots : shots).reduce(
    (acc, s) => acc + (s.audio_duration_sec > 0 ? s.audio_duration_sec : s.duration_sec || 4),
    0,
  )
  const ticks = Array.from({ length: Math.max(4, Math.ceil(totalDur / 4) + 1) }, (_, i) => i * 4)
  const monitorPoster = (selectedShots.find((s) => s.image_url) || shots.find((s) => s.image_url))?.image_url || undefined
  const shotTrackWidth = (s: Shot) => `${Math.max(124, Math.round((s.audio_duration_sec || s.duration_sec || 4) * 28))}px`

  const handleExport = async () => {
    if (selectedShots.length === 0) {
      onToast('请至少勾选一个要合成的分镜', true)
      return
    }
    setBusy(true)
    try {
      const job = await api.createExport(project.id, {
        resolution,
        burn_subtitles: burnSubtitles,
        subtitle_style: subtitleStyle,
        subtitle_position: subtitlePosition,
        subtitle_font_size: subtitleFontSize,
        transition,
        bgm_volume: bgmVolume,
        shot_ids: allSelected ? undefined : selectedShotIds,
        keep_original_audio: keepOrigAudio,
        original_audio_volume: origAudioVolume,
      })
      setActiveExport(job)
      await onRefresh()
      onToast(
        allSelected
          ? `成片导出成功！总时长 ${job.duration_sec}s`
          : `已只合成选中的 ${selectedShots.length} 段！总时长 ${job.duration_sec}s`,
      )
    } catch (err: any) {
      onToast(err.message || '导出失败', true)
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="flex h-full flex-col overflow-hidden">
      {/* 顶部控制条 */}
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-line px-6 py-3.5">
        <div>
          <h1 className="flex items-center gap-2 text-xl font-semibold tracking-tight text-white">
            <Clapperboard className="h-5 w-5 text-sky-400" /> 专业非编剪辑台
          </h1>
          <p className="mt-0.5 text-xs text-gray-500">
            暗房成片监视器 + 多轨时间轴，自动保留视频原声或对齐配音，一键烧录字幕与 BGM 导出 MP4
          </p>
        </div>
        <button
          onClick={handleExport}
          disabled={busy || selectedShots.length === 0}
          className="btn-aurora inline-flex items-center gap-2 rounded-full px-5 py-2 text-xs font-semibold"
        >
          {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : <Play className="h-3.5 w-3.5 fill-current" />}
          {busy
            ? '正在合成高清 MP4...'
            : allSelected
              ? '一键剪辑成片 (导出 MP4)'
              : `只合成选中 ${selectedShots.length} 段 (导出 MP4)`}
        </button>
      </div>

      {/* 主区域：上（监视器 + 控制台左右并排）下（横跨整宽的多轨时间轴） */}
      <div className="flex min-h-0 flex-1 flex-col gap-3 overflow-y-auto px-6 py-4">
        <div className="grid grid-cols-1 gap-3.5 lg:grid-cols-[minmax(0,1fr)_320px]">
          {/* 左上：暗房级监视器 */}
          <div className="glass-card studio-stage relative flex min-h-[240px] flex-col items-center justify-center overflow-hidden rounded-3xl p-3.5">
            <div className="absolute left-4 top-3 flex items-center gap-2 text-[11px] text-gray-400">
              <span className="h-2 w-2 rounded-full bg-teal-400" />
              <span className="font-mono uppercase tracking-wider">Program Monitor</span>
              <span className="rounded bg-white/[0.06] px-1.5 py-0.5 text-[10px] text-gray-300 tabular-nums">{resolution}</span>
            </div>

            {activeExport?.output_url ? (
              <div className="mt-5 flex w-full flex-col items-center gap-2.5">
                <video
                  src={monitorPoster ? activeExport.output_url : `${activeExport.output_url}#t=0.1`}
                  poster={monitorPoster}
                  preload="metadata"
                  controls
                  className="max-h-[235px] rounded-2xl border border-white/10 bg-black shadow-2xl"
                />
                <div className="flex flex-wrap items-center justify-center gap-2 text-xs">
                  <a href={activeExport.output_url} download className="btn-aurora inline-flex items-center gap-1.5 rounded-full px-4 py-1.5 font-semibold">
                    <Download className="h-3.5 w-3.5" /> 下载 MP4
                  </a>
                  {activeExport.srt_url && (
                    <a
                      href={activeExport.srt_url}
                      download
                      className="inline-flex items-center gap-1.5 rounded-full border border-line bg-white/[0.06] px-3.5 py-1.5 text-gray-100 hover:bg-white/[0.12]"
                    >
                      <FileText className="h-3.5 w-3.5" /> 下载 SRT 字幕
                    </a>
                  )}
                  {activeExport.log && (
                    <button
                      onClick={() => setShowLog((v) => !v)}
                      className="inline-flex items-center gap-1 rounded-full border border-line bg-white/[0.04] px-3 py-1.5 text-gray-300 hover:text-white"
                    >
                      <Terminal className="h-3.5 w-3.5" /> {showLog ? '收起日志' : '合成日志'}
                    </button>
                  )}
                </div>
                {showLog && activeExport.log && (
                  <pre className="max-h-28 w-full overflow-y-auto whitespace-pre-wrap rounded-xl border border-line bg-[#06080e] p-3 font-mono text-[11px] text-gray-400">
                    {activeExport.log}
                  </pre>
                )}
              </div>
            ) : (
              <div className="text-center text-gray-500">
                <div className="mx-auto mb-3 flex h-14 w-14 items-center justify-center rounded-2xl border border-white/10 bg-white/[0.03] text-gray-400">
                  <Clapperboard className="h-7 w-7" />
                </div>
                <p className="text-sm font-medium text-gray-200">点击右上角「一键剪辑成片」，合成后的 MP4 将在这里播放</p>
                <p className="mt-1 text-xs text-gray-500">支持全片画面拼接、原声/配音对齐、字幕烧录与背景音乐混音</p>
              </div>
            )}
          </div>

          {/* 右上：紧凑导出控制台 + 历史记录 */}
          <div className="flex flex-col gap-3">
            <div className="glass-card rounded-3xl p-4 text-xs">
              <div className="mb-3 flex items-center justify-between">
                <h3 className="text-sm font-semibold text-white">导出参数</h3>
                <span className="font-mono text-[11px] text-teal-300 tabular-nums">{fmtSec(totalDur)}</span>
              </div>
              <div className="space-y-2.5">
                <div className="grid grid-cols-2 gap-2">
                  <div>
                    <label className="mb-1 block text-[11px] text-gray-400">分辨率</label>
                    <select
                      value={resolution}
                      onChange={(e) => setResolution(e.target.value)}
                      className="w-full rounded-xl border border-line bg-[#090c14] px-2.5 py-1.5 text-xs text-white outline-none"
                    >
                      <option value="1080x1920">1080×1920</option>
                      <option value="720x1280">720×1280</option>
                      <option value="1920x1080">1920×1080</option>
                      <option value="1080x1080">1080×1080</option>
                    </select>
                  </div>
                  <div>
                    <label className="mb-1 block text-[11px] text-gray-400">镜头转场</label>
                    <select
                      value={transition}
                      onChange={(e) => setTransition(e.target.value as any)}
                      className="w-full rounded-xl border border-line bg-[#090c14] px-2.5 py-1.5 text-xs text-white outline-none"
                    >
                      <option value="fade">柔和淡入淡出</option>
                      <option value="none">干脆硬切</option>
                    </select>
                  </div>
                </div>

                <label className="flex cursor-pointer items-center gap-2 rounded-xl border border-line bg-[#090c14] px-3 py-2 text-gray-200">
                  <input type="checkbox" checked={burnSubtitles} onChange={(e) => setBurnSubtitles(e.target.checked)} />
                  <Subtitles className="h-3.5 w-3.5 text-emerald-400" /> 自动烧录中文字幕
                </label>

                <div className="space-y-1.5 rounded-xl border border-line bg-[#090c14] px-3 py-2">
                  <label className="flex cursor-pointer items-center gap-2 text-gray-200">
                    <input type="checkbox" checked={keepOrigAudio} onChange={(e) => setKeepOrigAudio(e.target.checked)} />
                    <span>换配音时保留原视频环境音</span>
                  </label>
                  {keepOrigAudio && (
                    <div className="flex items-center gap-2 pt-0.5 text-[10px] text-gray-400">
                      <span>环境音量</span>
                      <input
                        type="range"
                        min={0.05}
                        max={0.8}
                        step={0.05}
                        value={origAudioVolume}
                        onChange={(e) => setOrigAudioVolume(Number(e.target.value))}
                        className="flex-1 accent-sky-400"
                      />
                      <span className="w-7 text-right font-mono text-gray-300">{Math.round(origAudioVolume * 100)}%</span>
                    </div>
                  )}
                </div>

                {burnSubtitles && (
                  <div className="space-y-2 rounded-xl border border-line bg-[#090c14] p-2.5">
                    <div className="grid grid-cols-2 gap-1.5">
                      {SUBTITLE_STYLES.map((st) => (
                        <button
                          key={st.id}
                          type="button"
                          onClick={() => setSubtitleStyle(st.id)}
                          className={`rounded-lg border px-2 py-1 text-[10px] transition ${
                            subtitleStyle === st.id
                              ? 'border-emerald-400/60 bg-emerald-500/20 font-semibold text-white'
                              : 'border-line bg-white/[0.03] text-gray-400 hover:text-white'
                          }`}
                        >
                          {st.label}
                        </button>
                      ))}
                    </div>
                    <div className="space-y-1.5">
                      <div className="grid grid-cols-3 gap-1 rounded-lg border border-line bg-[#06080f] p-0.5 text-[10px]">
                        {(
                          [
                            ['bottom', '底部'],
                            ['middle', '中下'],
                            ['top', '顶部'],
                          ] as const
                        ).map(([pos, label]) => (
                          <button
                            key={pos}
                            type="button"
                            onClick={() => setSubtitlePosition(pos)}
                            className={`shrink-0 whitespace-nowrap rounded-md px-2 py-1 transition ${
                              subtitlePosition === pos ? 'bg-white font-semibold text-black' : 'text-gray-400 hover:text-white'
                            }`}
                          >
                            {label}
                          </button>
                        ))}
                      </div>
                      <div className="flex items-center gap-2">
                        <span className="shrink-0 text-[10px] text-gray-400">字号</span>
                        <input
                          type="range"
                          min={14}
                          max={36}
                          step={1}
                          value={subtitleFontSize}
                          onChange={(e) => setSubtitleFontSize(Number(e.target.value))}
                          className="flex-1 accent-emerald-400"
                          title="字幕字号"
                        />
                        <span className="w-8 shrink-0 text-right font-mono text-[10px] text-gray-300 tabular-nums">{subtitleFontSize}px</span>
                      </div>
                    </div>
                    {/* 字幕实时风格预览条 */}
                    <div
                      className={`flex h-12 items-center justify-center rounded-lg border border-white/10 bg-gradient-to-b from-[#131926] to-[#080b12] px-2 ${
                        subtitlePosition === 'top' ? 'items-start pt-1.5' : subtitlePosition === 'bottom' ? 'items-end pb-1.5' : 'items-center'
                      }`}
                    >
                      <span
                        style={{ fontSize: `${Math.max(11, Math.min(18, Math.round(subtitleFontSize * 0.62)))}px` }}
                        className={`max-w-full truncate px-2 py-0.5 leading-tight ${
                          subtitleStyle === 'drama_yellow'
                            ? 'font-extrabold text-[#ffe500] drop-shadow-[0_1px_2px_rgba(0,0,0,0.95)]'
                            : subtitleStyle === 'cinema_box'
                              ? 'rounded bg-black/75 font-medium text-white'
                              : subtitleStyle === 'clean_minimal'
                                ? 'font-normal tracking-wide text-gray-100'
                                : 'font-semibold text-white drop-shadow-[0_1px_2px_rgba(0,0,0,0.95)]'
                        }`}
                      >
                        {(shots[0]?.dialogue || '雨停之前，这封信已经迟到了三年').slice(0, 18)}
                      </span>
                    </div>
                  </div>
                )}

                <div className="rounded-xl border border-line bg-[#090c14] p-3">
                  <div className="mb-1.5 flex items-center justify-between text-gray-300">
                    <span className="inline-flex items-center gap-1.5">
                      <Music className="h-3.5 w-3.5 text-pink-400" /> 背景音乐
                    </span>
                    <button onClick={() => bgmRef.current?.click()} className="inline-flex items-center gap-1 text-sky-400 hover:underline">
                      <Upload className="h-3 w-3" /> 上传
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
                          onToast(err.message || '上传失败', true)
                        } finally {
                          e.target.value = ''
                        }
                      }}
                    />
                  </div>
                  <div className="flex items-center gap-2">
                    <span className="text-[10px] text-gray-500">{project.bgm_url ? '已装载' : '未上传'}</span>
                    <input
                      type="range"
                      min={0}
                      max={1}
                      step={0.02}
                      value={bgmVolume}
                      onChange={(e) => setBgmVolume(Number(e.target.value))}
                      className="flex-1 accent-teal-400"
                    />
                    <span className="w-7 text-right text-[10px] text-gray-300 tabular-nums">{Math.round(bgmVolume * 100)}%</span>
                  </div>
                </div>
              </div>
            </div>

            {exportsList.length > 0 && (
              <div className="glass-card rounded-3xl p-4 text-xs">
                <h3 className="mb-2 text-xs font-semibold text-gray-300">历史成片 ({exportsList.length})</h3>
                <div className="max-h-28 space-y-1.5 overflow-y-auto">
                  {exportsList.map((e) => (
                    <button
                      key={e.id}
                      onClick={() => setActiveExport(e)}
                      className={`flex w-full items-center justify-between rounded-xl border px-3 py-1.5 text-left transition ${
                        activeExport?.id === e.id ? 'border-sky-400/60 bg-sky-500/15 text-white' : 'border-line bg-[#090c14] text-gray-300'
                      }`}
                    >
                      <span>#{e.id} · {e.resolution} · {e.duration_sec}s</span>
                      <span className="text-[10px] text-sky-300">播放</span>
                    </button>
                  ))}
                </div>
              </div>
            )}
          </div>
        </div>

        {/* 底部横跨整宽：专业非编多轨时间轴（带时间刻度尺） */}
        <div className="glass-card rounded-3xl p-4">
          <div className="mb-3 flex items-center justify-between text-xs">
            <div className="flex flex-wrap items-center gap-2.5">
              <span className="font-semibold text-white">多轨时间轴</span>
              <span className="rounded-full bg-white/[0.06] px-2.5 py-0.5 text-[11px] text-gray-300 tabular-nums">
                已选 {selectedShots.length}/{shots.length} 镜 · 总长 {totalDur.toFixed(1)}s
              </span>
              <button
                type="button"
                onClick={() => setSelectedShotIds(allSelected ? [] : shots.map((s) => s.id))}
                className="rounded-full border border-line px-2 py-0.5 text-[10px] text-gray-300 transition hover:border-lineLight hover:text-white"
              >
                {allSelected ? '清空勾选' : '全选'}
              </button>
            </div>
            <div className="hidden items-center gap-6 font-mono text-[10px] text-gray-500 sm:flex">
              {ticks.map((t) => (
                <span key={t}>{fmtSec(t)}</span>
              ))}
            </div>
          </div>

          <div className="space-y-2 overflow-x-auto pb-1">
            {/* V1 画面轨 */}
            <div className="flex items-center gap-2.5">
              <span className="w-16 shrink-0 font-mono text-[11px] font-semibold text-sky-400">V1 画面</span>
              <div className="flex flex-1 gap-1.5">
                {shots.map((s) => {
                  const picked = selectedShotIds.includes(s.id)
                  return (
                    <button
                      key={s.id}
                      type="button"
                      onClick={() => toggleShotPick(s.id)}
                      style={{ minWidth: shotTrackWidth(s) }}
                      className={`flex h-12 flex-1 items-center gap-2 overflow-hidden rounded-xl border px-2 text-left transition ${
                        picked
                          ? 'border-sky-400/60 bg-gradient-to-r from-sky-500/20 to-blue-600/10'
                          : 'border-line bg-white/[0.02] opacity-40'
                      }`}
                      title="点击勾选/取消是否参与本次导出合成"
                    >
                      <input type="checkbox" readOnly checked={picked} className="shrink-0 accent-sky-400" />
                      {s.image_url && <img src={s.image_url} className="h-8 w-8 rounded-lg object-cover" />}
                      <div className="min-w-0">
                        <div className="truncate text-[11px] font-medium text-white">{s.title}</div>
                        <div className="text-[9px] text-sky-300">{s.video_url ? '动态视频' : s.image_url ? '首帧图' : '占位卡'}</div>
                      </div>
                    </button>
                  )
                })}
              </div>
            </div>

            {/* A1 配音轨 */}
            <div className="flex items-center gap-2.5">
              <span className="w-16 shrink-0 font-mono text-[11px] font-semibold text-amber-400">A1 音频</span>
              <div className="flex flex-1 gap-1.5">
                {shots.map((s) => {
                  const picked = selectedShotIds.includes(s.id)
                  return (
                    <div
                      key={s.id}
                      style={{ minWidth: shotTrackWidth(s) }}
                      className={`flex h-8 flex-1 items-center rounded-xl border px-2.5 text-[10px] transition ${
                        s.audio_url
                          ? 'border-amber-400/35 bg-amber-500/15 text-amber-100'
                          : s.video_url
                            ? 'border-violet-400/30 bg-violet-500/10 text-violet-200'
                            : 'border-line bg-[#090c14] text-gray-500'
                      } ${picked ? '' : 'opacity-40'}`}
                    >
                      {s.audio_url ? `配音 ${(s.audio_duration_sec || s.duration_sec).toFixed(1)}s` : s.video_url ? '保留原声' : '静音占位'}
                    </div>
                  )
                })}
              </div>
            </div>

            {/* T1 字幕轨 */}
            <div className="flex items-center gap-2.5">
              <span className="w-16 shrink-0 font-mono text-[11px] font-semibold text-emerald-400">T1 字幕</span>
              <div className="flex flex-1 gap-1.5">
                {shots.map((s) => {
                  const picked = selectedShotIds.includes(s.id)
                  return (
                    <div
                      key={s.id}
                      style={{ minWidth: shotTrackWidth(s) }}
                      className={`flex h-8 flex-1 items-center truncate rounded-xl border border-emerald-400/30 bg-emerald-500/10 px-2.5 text-[10px] text-emerald-100 transition ${
                        picked ? '' : 'opacity-40'
                      }`}
                    >
                      <span className="truncate">{s.dialogue || '（无台词）'}</span>
                    </div>
                  )
                })}
              </div>
            </div>

            {/* A2 BGM 轨 */}
            <div className="flex items-center gap-2.5">
              <span className="w-16 shrink-0 font-mono text-[11px] font-semibold text-pink-400">A2 BGM</span>
              <div
                className={`flex h-8 flex-1 items-center rounded-xl border px-3 text-[10px] ${
                  project.bgm_url
                    ? 'border-pink-400/35 bg-pink-500/12 text-pink-100'
                    : 'border-dashed border-line bg-[#090c14] text-gray-500'
                }`}
              >
                {project.bgm_url ? `背景音乐已就绪 · 混音音量 ${Math.round(bgmVolume * 100)}%` : '暂未装载背景音乐（可在右上方上传 MP3 / WAV）'}
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
  )
}
