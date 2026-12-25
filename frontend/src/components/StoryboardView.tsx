import React, { useEffect, useState } from 'react'
import {
  ArrowDown,
  ArrowUp,
  Film,
  Image as ImageIcon,
  Loader2,
  Mic,
  Plus,
  Sparkles,
  Trash2,
} from 'lucide-react'
import { api } from '../api'
import type { ActiveView, Asset, ModelConfig, Shot } from '../types'

interface Props {
  projectId: number
  shots: Shot[]
  assets: Asset[]
  models: ModelConfig[]
  onRefresh: () => Promise<void>
  onSwitchView: (v: ActiveView) => void
  onToast: (t: string, isErr?: boolean) => void
}

export const StoryboardView: React.FC<Props> = ({ projectId, shots, assets, models, onRefresh, onSwitchView, onToast }) => {
  const [busyKey, setBusyKey] = useState<string>('')
  const [imgModelId, setImgModelId] = useState<string>('')
  const [vidModelId, setVidModelId] = useState<string>('')
  const [ttsModelId, setTtsModelId] = useState<string>('')
  // 受控草稿表：彻底解决外部重拆解后文本框不更新、以及改完文案立刻点生成出现竞态的问题
  const [drafts, setDrafts] = useState<Record<number, { dialogue: string; visual_prompt: string }>>({})

  useEffect(() => {
    const next: Record<number, { dialogue: string; visual_prompt: string }> = {}
    for (const s of shots) {
      next[s.id] = { dialogue: s.dialogue, visual_prompt: s.visual_prompt }
    }
    setDrafts(next)
  }, [shots])

  const imgModels = models.filter((m) => m.capability === 'image')
  const vidModels = models.filter((m) => m.capability === 'video' && m.provider_type !== 'musetalk_local')
  const ttsModels = models.filter((m) => m.capability === 'tts')

  const assetMap = Object.fromEntries(assets.map((a) => [a.id, a]))

  const flushShotDraft = async (s: Shot) => {
    const d = drafts[s.id]
    if (!d) return
    const changed: Partial<Shot> = {}
    if (d.dialogue !== s.dialogue) changed.dialogue = d.dialogue
    if (d.visual_prompt !== s.visual_prompt) changed.visual_prompt = d.visual_prompt
    if (Object.keys(changed).length > 0) {
      await api.updateShot(s.id, changed)
    }
  }

  const runBatch = async (target: string, label: string) => {
    setBusyKey(target)
    try {
      for (const s of shots) {
        await flushShotDraft(s)
      }
      const model_config_id =
        target === 'shots_image'
          ? imgModelId
            ? Number(imgModelId)
            : null
          : target === 'shots_video'
            ? vidModelId
              ? Number(vidModelId)
              : null
            : ttsModelId
              ? Number(ttsModelId)
              : null
      const field = target === 'shots_image' ? 'image_url' : target === 'shots_video' ? 'video_url' : 'audio_url'
      let only_missing = true
      if (shots.length > 0 && shots.every((s) => s[field])) {
        if (!window.confirm(`全部 ${shots.length} 镜都已经有结果了。要全部重做吗？真实模型会重新扣费。`)) return
        only_missing = false
      }
      const res = await api.batchGenerate(projectId, { target, model_config_id, only_missing })
      if (res.fail_count) window.alert(`失败 ${res.fail_count} 项，原因：\n\n${res.errors.join('\n\n')}`)
      await onRefresh()
      onToast(`${label}完成：成功 ${res.ok_count} 镜${res.fail_count ? `，失败 ${res.fail_count} 镜` : ''}`, res.fail_count > 0)
    } catch (err: any) {
      onToast(err.message, true)
    } finally {
      setBusyKey('')
    }
  }

  const moveShot = async (index: number, delta: number) => {
    const next = [...shots]
    const target = index + delta
    if (target < 0 || target >= next.length) return
    ;[next[index], next[target]] = [next[target], next[index]]
    try {
      await api.reorderShots(
        projectId,
        next.map((s) => s.id),
      )
      await onRefresh()
    } catch (err: any) {
      onToast(err.message || '调整顺序失败', true)
    }
  }

  return (
    <div className="flex h-full flex-col overflow-hidden">
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-line px-8 py-5">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight text-white">分镜故事板</h1>
          <p className="mt-1 text-xs text-gray-400">每个镜头都支持独立切换模型，完成首帧绘制、视频生成、拟真配音与本地对口型</p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <button
            onClick={() => runBatch('shots_image', '批量首帧图')}
            disabled={!!busyKey || shots.length === 0}
            className="inline-flex items-center gap-1.5 rounded-full bg-white px-4 py-1.5 text-xs font-semibold text-black shadow-glow transition hover:bg-gray-200 disabled:opacity-50"
          >
            {busyKey === 'shots_image' ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <ImageIcon className="h-3.5 w-3.5" />}
            批量生首帧
          </button>
          <button
            onClick={() => runBatch('shots_video', '批量图生视频')}
            disabled={!!busyKey || shots.length === 0}
            className="inline-flex items-center gap-1.5 rounded-full border border-violet-400/35 bg-violet-500/15 px-3.5 py-1.5 text-xs font-medium text-violet-100 transition hover:bg-violet-500/25 disabled:opacity-50"
          >
            {busyKey === 'shots_video' ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Film className="h-3.5 w-3.5" />}
            批量生视频
          </button>
          <button
            onClick={() => runBatch('shots_audio', '批量配音')}
            disabled={!!busyKey || shots.length === 0}
            className="inline-flex items-center gap-1.5 rounded-full border border-amber-400/35 bg-amber-500/15 px-3.5 py-1.5 text-xs font-medium text-amber-100 transition hover:bg-amber-500/25 disabled:opacity-50"
          >
            {busyKey === 'shots_audio' ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Mic className="h-3.5 w-3.5" />}
            批量配音
          </button>
          <button
            onClick={async () => {
              try {
                await api.createShot(projectId, { title: `分镜 ${String(shots.length + 1).padStart(2, '0')}`, dialogue: '新镜头台词' })
                await onRefresh()
                onToast('已新增分镜')
              } catch (err: any) {
                onToast(err.message || '新增失败', true)
              }
            }}
            className="inline-flex items-center gap-1 rounded-full border border-line bg-white/[0.04] px-3 py-1.5 text-xs text-gray-200 transition hover:bg-white/[0.1]"
          >
            <Plus className="h-3.5 w-3.5" /> 加一镜
          </button>
          <button
            onClick={() => onSwitchView('editor')}
            className="inline-flex items-center gap-1 rounded-full bg-gradient-to-r from-sky-500 to-blue-600 px-4 py-1.5 text-xs font-semibold text-white shadow-glow transition hover:brightness-110"
          >
            去剪辑成片 →
          </button>
        </div>
      </div>

      {/* 模型调度条 */}
      <div className="glass-panel flex flex-wrap items-center gap-5 border-b border-line px-8 py-2.5 text-xs text-gray-400">
        <div className="flex items-center gap-2">
          <span>生图模型</span>
          <select
            value={imgModelId}
            onChange={(e) => setImgModelId(e.target.value)}
            className="rounded-lg border border-line bg-[#0e1118] px-2.5 py-1 text-xs text-gray-100 outline-none focus:border-sky-400/50"
          >
            <option value="">跟随默认</option>
            {imgModels.map((m) => (
              <option key={m.id} value={String(m.id)}>
                {m.name}
              </option>
            ))}
          </select>
        </div>
        <div className="flex items-center gap-2">
          <span>生视频模型</span>
          <select
            value={vidModelId}
            onChange={(e) => setVidModelId(e.target.value)}
            className="rounded-lg border border-line bg-[#0e1118] px-2.5 py-1 text-xs text-gray-100 outline-none focus:border-sky-400/50"
          >
            <option value="">跟随默认</option>
            {vidModels.map((m) => (
              <option key={m.id} value={String(m.id)}>
                {m.name}
              </option>
            ))}
          </select>
        </div>
        <div className="flex items-center gap-2">
          <span>配音模型</span>
          <select
            value={ttsModelId}
            onChange={(e) => setTtsModelId(e.target.value)}
            className="rounded-lg border border-line bg-[#0e1118] px-2.5 py-1 text-xs text-gray-100 outline-none focus:border-sky-400/50"
          >
            <option value="">跟随默认</option>
            {ttsModels.map((m) => (
              <option key={m.id} value={String(m.id)}>
                {m.name}
              </option>
            ))}
          </select>
        </div>
      </div>

      {/* 分镜卡片流 */}
      <div className="flex-1 space-y-4 overflow-y-auto px-8 py-6">
        {shots.length === 0 ? (
          <div className="glass-card flex h-64 flex-col items-center justify-center rounded-3xl border-dashed text-gray-400">
            <Film className="mb-3 h-10 w-10 text-gray-600" />
            <p className="text-sm text-gray-200">当前还没有分镜镜头</p>
            <p className="mt-1 text-xs text-gray-500">在右侧上传提词器文案会自动拆解分镜，也可以点击右上角「加一镜」手动添加</p>
          </div>
        ) : (
          shots.map((s, idx) => {
            const draft = drafts[s.id] || { dialogue: s.dialogue, visual_prompt: s.visual_prompt }
            return (
              <div
                key={s.id}
                className="glass-card grid animate-fadeIn grid-cols-1 gap-4 rounded-2xl p-4 transition-all xl:grid-cols-[210px_235px_1fr]"
              >
                {/* 首帧图 */}
                <div className="flex flex-col gap-2">
                  <div className="relative flex h-48 items-center justify-center overflow-hidden rounded-xl border border-line bg-[#0a0c12]">
                    {s.image_url ? (
                      <img src={s.image_url} alt={s.title} className="h-full w-full object-contain" />
                    ) : (
                      <div className="text-center text-xs text-gray-600">
                        <ImageIcon className="mx-auto mb-1.5 h-6 w-6 opacity-60" />
                        首帧图待生成
                      </div>
                    )}
                    <span className="absolute left-2 top-2 rounded-full border border-white/15 bg-black/70 px-2.5 py-0.5 text-[10px] font-medium text-white backdrop-blur">
                      #{String(idx + 1).padStart(2, '0')} · {s.shot_type}
                    </span>
                  </div>
                  <div className="grid grid-cols-2 gap-1.5">
                    <button
                      disabled={!!busyKey}
                      onClick={async () => {
                        setBusyKey(`img-${s.id}`)
                        try {
                          await flushShotDraft(s)
                          await api.generateShotImage(s.id, {
                            model_config_id: imgModelId ? Number(imgModelId) : null,
                            mode: 'text_to_image',
                            prompt_override: draft.visual_prompt,
                          })
                          await onRefresh()
                          onToast(`「${s.title}」首帧已生成`)
                        } catch (e: any) {
                          onToast(e.message, true)
                        } finally {
                          setBusyKey('')
                        }
                      }}
                      className="rounded-xl bg-white py-1.5 text-[11px] font-semibold text-black transition hover:bg-gray-200 disabled:opacity-50"
                    >
                      {busyKey === `img-${s.id}` ? '生成中...' : '文生首帧'}
                    </button>
                    <button
                      disabled={!!busyKey}
                      onClick={async () => {
                        setBusyKey(`i2i-${s.id}`)
                        try {
                          await flushShotDraft(s)
                          await api.generateShotImage(s.id, {
                            model_config_id: imgModelId ? Number(imgModelId) : null,
                            mode: 'image_to_image',
                            prompt_override: draft.visual_prompt,
                          })
                          await onRefresh()
                          onToast(`「${s.title}」参考图生图已完成`)
                        } catch (e: any) {
                          onToast(e.message, true)
                        } finally {
                          setBusyKey('')
                        }
                      }}
                      className="rounded-xl border border-line bg-white/[0.05] py-1.5 text-[11px] text-gray-200 transition hover:bg-white/[0.1] hover:text-white disabled:opacity-50"
                      title="参考已关联资产图保持角色与场景一致"
                    >
                      {busyKey === `i2i-${s.id}` ? '生成中...' : '参考图生图'}
                    </button>
                  </div>
                </div>

                {/* 视频片段 */}
                <div className="flex flex-col gap-2">
                  <div className="relative flex h-48 items-center justify-center overflow-hidden rounded-xl border border-line bg-[#0a0c12]">
                    {s.video_url ? (
                      <video src={s.video_url} controls className="h-full w-full object-contain" />
                    ) : (
                      <div className="text-center text-xs text-gray-600">
                        <Film className="mx-auto mb-1.5 h-6 w-6 opacity-60" />
                        视频片段待生成
                      </div>
                    )}
                    <span className="absolute left-2 top-2 rounded-full border border-violet-300/30 bg-violet-600/80 px-2.5 py-0.5 text-[10px] font-medium text-white backdrop-blur">
                      {s.duration_sec}s · {s.camera_motion}
                    </span>
                  </div>
                  <div className="grid grid-cols-3 gap-1">
                    <button
                      disabled={!!busyKey}
                      onClick={async () => {
                        setBusyKey(`vid-${s.id}`)
                        try {
                          await flushShotDraft(s)
                          await api.generateShotVideo(s.id, {
                            model_config_id: vidModelId ? Number(vidModelId) : null,
                            mode: 'image_to_video',
                            duration_sec: s.duration_sec,
                            prompt_override: draft.visual_prompt,
                          })
                          await onRefresh()
                          onToast(`「${s.title}」图生视频完成`)
                        } catch (e: any) {
                          onToast(e.message, true)
                        } finally {
                          setBusyKey('')
                        }
                      }}
                      className="rounded-xl border border-violet-400/35 bg-violet-500/15 py-1.5 text-[10px] font-medium text-violet-100 transition hover:bg-violet-500/25 disabled:opacity-50"
                    >
                      {busyKey === `vid-${s.id}` ? '生成中' : '图生视频'}
                    </button>
                    <button
                      disabled={!!busyKey}
                      onClick={async () => {
                        setBusyKey(`t2v-${s.id}`)
                        try {
                          await flushShotDraft(s)
                          await api.generateShotVideo(s.id, {
                            model_config_id: vidModelId ? Number(vidModelId) : null,
                            mode: 'text_to_video',
                            duration_sec: s.duration_sec,
                            prompt_override: draft.visual_prompt,
                          })
                          await onRefresh()
                          onToast(`「${s.title}」文生视频完成`)
                        } catch (e: any) {
                          onToast(e.message, true)
                        } finally {
                          setBusyKey('')
                        }
                      }}
                      className="rounded-xl border border-line bg-white/[0.05] py-1.5 text-[10px] text-gray-200 transition hover:bg-white/[0.1] disabled:opacity-50"
                    >
                      {busyKey === `t2v-${s.id}` ? '生成中' : '文生视频'}
                    </button>
                    <button
                      disabled={!!busyKey}
                      onClick={async () => {
                        setBusyKey(`mt-${s.id}`)
                        try {
                          await flushShotDraft(s)
                          await api.lipsyncShot(s.id, {
                            tts_model_config_id: ttsModelId ? Number(ttsModelId) : null,
                          })
                          await onRefresh()
                          onToast(`「${s.title}」MuseTalk 对口型合成完成`)
                        } catch (e: any) {
                          onToast(e.message, true)
                        } finally {
                          setBusyKey('')
                        }
                      }}
                      title="调用本地 MuseTalk v1.5 根据配音生成真人口型视频"
                      className="rounded-xl border border-emerald-400/35 bg-emerald-500/15 py-1.5 text-[10px] font-medium text-emerald-100 transition hover:bg-emerald-500/25 disabled:opacity-50"
                    >
                      {busyKey === `mt-${s.id}` ? '口型中' : '对口型'}
                    </button>
                  </div>
                </div>

                {/* 文本编辑与配音控制 */}
                <div className="flex flex-col justify-between gap-3 text-xs">
                  <div className="space-y-2.5">
                    <div className="flex items-center justify-between gap-2">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <span className="font-semibold text-white">{s.title}</span>
                        {s.linked_asset_ids.map((aid) =>
                          assetMap[aid] ? (
                            <span key={aid} className="rounded-full border border-sky-400/25 bg-sky-500/10 px-2 py-0.5 text-[10px] text-sky-300">
                              @{assetMap[aid].name}
                            </span>
                          ) : null,
                        )}
                      </div>
                      <div className="flex items-center gap-1">
                        <button onClick={() => moveShot(idx, -1)} className="rounded-lg p-1.5 text-gray-400 transition hover:bg-white/[0.08] hover:text-white" title="上移镜头">
                          <ArrowUp className="h-3.5 w-3.5" />
                        </button>
                        <button onClick={() => moveShot(idx, 1)} className="rounded-lg p-1.5 text-gray-400 transition hover:bg-white/[0.08] hover:text-white" title="下移镜头">
                          <ArrowDown className="h-3.5 w-3.5" />
                        </button>
                        <button
                          onClick={async () => {
                            if (!window.confirm('确定删除这个分镜吗？对应素材文件也会清理且无法找回。')) return
                            try {
                              await api.deleteShot(s.id)
                              await onRefresh()
                              onToast('已删除分镜')
                            } catch (e: any) {
                              onToast(e.message || '删除失败', true)
                            }
                          }}
                          className="rounded-lg p-1.5 text-gray-500 transition hover:bg-red-500/15 hover:text-red-400"
                          title="删除分镜"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      </div>
                    </div>

                    <div>
                      <label className="mb-1 block text-[11px] text-gray-400">台词 / 旁白（自动用于字幕与配音）</label>
                      <textarea
                        rows={2}
                        value={draft.dialogue}
                        onChange={(e) =>
                          setDrafts((prev) => ({
                            ...prev,
                            [s.id]: { ...draft, dialogue: e.target.value },
                          }))
                        }
                        onBlur={async () => {
                          try {
                            await flushShotDraft(s)
                            await onRefresh()
                          } catch (e: any) {
                            onToast(e.message || '保存台词失败', true)
                          }
                        }}
                        className="w-full rounded-xl border border-line bg-[#0e1118] px-3 py-2 text-xs text-gray-100 outline-none transition focus:border-sky-400/60"
                      />
                    </div>
                    <div>
                      <label className="mb-1 block text-[11px] text-gray-400">画面提示词</label>
                      <textarea
                        rows={2}
                        value={draft.visual_prompt}
                        onChange={(e) =>
                          setDrafts((prev) => ({
                            ...prev,
                            [s.id]: { ...draft, visual_prompt: e.target.value },
                          }))
                        }
                        onBlur={async () => {
                          try {
                            await flushShotDraft(s)
                            await onRefresh()
                          } catch (e: any) {
                            onToast(e.message || '保存提示词失败', true)
                          }
                        }}
                        className="w-full rounded-xl border border-line bg-[#0e1118] px-3 py-2 text-xs text-gray-200 outline-none transition focus:border-sky-400/60"
                      />
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center gap-2.5 pt-1">
                    <button
                      disabled={!!busyKey}
                      onClick={async () => {
                        setBusyKey(`aud-${s.id}`)
                        try {
                          await flushShotDraft(s)
                          await api.generateShotAudio(s.id, { model_config_id: ttsModelId ? Number(ttsModelId) : null })
                          await onRefresh()
                          onToast(`「${s.title}」配音合成完成`)
                        } catch (e: any) {
                          onToast(e.message, true)
                        } finally {
                          setBusyKey('')
                        }
                      }}
                      className="inline-flex items-center gap-1.5 rounded-xl border border-amber-400/35 bg-amber-500/15 px-3 py-1.5 text-[11px] font-medium text-amber-100 transition hover:bg-amber-500/25 disabled:opacity-50"
                    >
                      <Sparkles className="h-3 w-3" /> {busyKey === `aud-${s.id}` ? '合成配音中...' : s.audio_url ? '重生成配音' : '生成配音'}
                    </button>
                    {s.audio_url && <audio src={s.audio_url} controls className="h-8 max-w-[240px]" />}
                    {s.audio_duration_sec > 0 && (
                      <span className="rounded-full bg-white/[0.06] px-2.5 py-0.5 text-[11px] text-gray-300">
                        配音 {s.audio_duration_sec}s
                      </span>
                    )}
                    {s.error_message && <span className="truncate text-[11px] text-red-400">上次失败：{s.error_message}</span>}
                  </div>
                </div>
              </div>
            )
          })
        )}
      </div>
    </div>
  )
}
