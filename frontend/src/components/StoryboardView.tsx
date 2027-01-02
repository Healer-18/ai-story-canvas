import React, { useEffect, useRef, useState } from 'react'
import {
  ArrowDown,
  ArrowUp,
  Camera,
  Film,
  History,
  Image as ImageIcon,
  Link2,
  Loader2,
  Mic,
  Plus,
  Sparkles,
  Trash2,
  Upload,
} from 'lucide-react'
import { api } from '../api'
import { appAlert, appConfirm } from './AppDialog'
import { Director3DModal } from './Director3DModal'
import type { ActiveView, Asset, ModelConfig, Shot, TtsVoice } from '../types'

interface Props {
  projectId: number
  shots: Shot[]
  assets: Asset[]
  models: ModelConfig[]
  onRefresh: () => Promise<void>
  onPatchShots?: (updater: (prev: Shot[]) => Shot[]) => void
  onSwitchView: (v: ActiveView) => void
  onToast: (t: string, isErr?: boolean) => void
}

export const StoryboardView: React.FC<Props> = ({ projectId, shots, assets, models, onRefresh, onPatchShots, onSwitchView, onToast }) => {
  const [busyKey, setBusyKey] = useState<string>('')
  const [imgModelId, setImgModelId] = useState<string>('')
  const [vidModelId, setVidModelId] = useState<string>('')
  const [ttsModelId, setTtsModelId] = useState<string>('')
  const [pickingShotId, setPickingShotId] = useState<number | null>(null)
  const [drafts, setDrafts] = useState<Record<number, { dialogue: string; visual_prompt: string }>>({})
  const [ttsVoices, setTtsVoices] = useState<TtsVoice[]>([])
  const [openNegMap, setOpenNegMap] = useState<Record<number, boolean>>({})
  const [director3DShotId, setDirector3DShotId] = useState<number | null>(null)
  const audioUploadRef = useRef<HTMLInputElement | null>(null)
  const tailUploadRef = useRef<HTMLInputElement | null>(null)
  const uploadShotIdRef = useRef<number | null>(null)
  const strengthTimersRef = useRef<Record<number, number>>({})

  useEffect(() => {
    return () => {
      Object.values(strengthTimersRef.current).forEach((t) => window.clearTimeout(t))
    }
  }, [])

  const patchOneShot = (shotId: number, patch: Partial<Shot>) => {
    onPatchShots?.((prev) => prev.map((it) => (it.id === shotId ? { ...it, ...patch } : it)))
  }

  useEffect(() => {
    api.listTtsVoices().then(setTtsVoices).catch(() => {})
  }, [])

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
  const characterAssets = assets.filter((a) => a.asset_type === 'character')
  const voiceNameMap = Object.fromEntries(ttsVoices.map((v) => [v.id, v.name]))

  const resolveVoiceLabel = (s: Shot): string => {
    if (s.speaker_asset_id && assetMap[s.speaker_asset_id]?.voice_name) {
      const vid = assetMap[s.speaker_asset_id].voice_name!
      return `${assetMap[s.speaker_asset_id].name}·${(voiceNameMap[vid] || vid).split('（')[0]}`
    }
    for (const lid of s.linked_asset_ids) {
      const a = assetMap[lid]
      if (a && a.asset_type === 'character' && a.voice_name) {
        return `${a.name}·${(voiceNameMap[a.voice_name] || a.voice_name).split('（')[0]}`
      }
    }
    return '默认音色'
  }

  const flushShotDraft = async (s: Shot): Promise<boolean> => {
    const d = drafts[s.id]
    if (!d) return false
    const changed: Partial<Shot> = {}
    if (d.dialogue !== s.dialogue) changed.dialogue = d.dialogue
    if (d.visual_prompt !== s.visual_prompt) changed.visual_prompt = d.visual_prompt
    if (Object.keys(changed).length > 0) {
      patchOneShot(s.id, changed)
      await api.updateShot(s.id, changed)
      return true
    }
    return false
  }

  const runBatch = async (target: string, label: string) => {
    setBusyKey(target)
    try {
      for (const s of shots) await flushShotDraft(s)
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
        if (!(await appConfirm(`全部 ${shots.length} 镜都已经有结果了。要全部重做吗？真实模型会重新扣费。`, { title: '确认全部重做' }))) return
        only_missing = false
      }
      const res = await api.batchGenerate(projectId, { target, model_config_id, only_missing })
      if (res.fail_count) await appAlert(`失败 ${res.fail_count} 项，原因：\n\n${res.errors.join('\n\n')}`, { title: '部分分镜生成失败' })
      await onRefresh()
      onToast(`${label}完成：成功 ${res.ok_count} 镜${res.fail_count ? `，失败 ${res.fail_count} 镜` : ''}`, res.fail_count > 0)
    } catch (err: any) {
      onToast(err.message, true)
    } finally {
      setBusyKey('')
    }
  }

  const moveShot = async (index: number, delta: number) => {
    const prevOrder = shots
    const next = [...shots]
    const target = index + delta
    if (target < 0 || target >= next.length) return
    ;[next[index], next[target]] = [next[target], next[index]]
    onPatchShots?.(() => next)
    try {
      await api.reorderShots(projectId, next.map((s) => s.id))
      if (!onPatchShots) await onRefresh()
    } catch (err: any) {
      onPatchShots?.(() => prevOrder)
      onToast(err.message || '调整顺序失败', true)
    }
  }

  return (
    <div className="flex h-full flex-col overflow-hidden">
      <input
        ref={audioUploadRef}
        type="file"
        accept=".mp3,.wav,.m4a,.aac,.ogg,.flac"
        className="hidden"
        onChange={async (e) => {
          const f = e.target.files?.[0]
          const sid = uploadShotIdRef.current
          if (!f || !sid) return
          try {
            await api.uploadShotAudio(sid, f)
            await onRefresh()
            onToast('已上传本地真人配音并同步时长')
          } catch (err: any) {
            onToast(err.message || '上传配音失败', true)
          } finally {
            e.target.value = ''
          }
        }}
      />
      <input
        ref={tailUploadRef}
        type="file"
        accept="image/*"
        className="hidden"
        onChange={async (e) => {
          const f = e.target.files?.[0]
          const sid = uploadShotIdRef.current
          if (!f || !sid) return
          try {
            await api.uploadShotTailImage(sid, f)
            await onRefresh()
            onToast('已更新分镜尾帧参考图')
          } catch (err: any) {
            onToast(err.message || '上传尾帧图失败', true)
          } finally {
            e.target.value = ''
          }
        }}
      />
      {/* 顶栏控制区 */}
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-line px-7 py-5">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight text-white">电影分镜台</h1>
          <p className="mt-1 text-xs text-gray-500">左首帧、中动态视频、右台词与导演提示词，每镜独立换模型制作</p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <button
            onClick={() => runBatch('shots_image', '批量首帧图')}
            disabled={!!busyKey || shots.length === 0}
            className="btn-aurora inline-flex items-center gap-1.5 rounded-full px-3.5 py-1.5 text-xs font-semibold"
          >
            {busyKey === 'shots_image' ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <ImageIcon className="h-3.5 w-3.5" />}
            批量生首帧
          </button>
          <button
            onClick={() => runBatch('shots_video', '批量图生视频')}
            disabled={!!busyKey || shots.length === 0}
            className="inline-flex items-center gap-1.5 rounded-full border border-violet-400/35 bg-violet-500/15 px-3 py-1.5 text-xs font-medium text-violet-100 transition hover:bg-violet-500/25 disabled:opacity-50"
          >
            {busyKey === 'shots_video' ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Film className="h-3.5 w-3.5" />}
            批量生视频
          </button>
          <button
            onClick={() => runBatch('shots_audio', '批量配音')}
            disabled={!!busyKey || shots.length === 0}
            className="inline-flex items-center gap-1.5 rounded-full border border-amber-400/35 bg-amber-500/15 px-3 py-1.5 text-xs font-medium text-amber-100 transition hover:bg-amber-500/25 disabled:opacity-50"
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
            className="inline-flex items-center gap-1 rounded-full border border-line bg-white/[0.05] px-3 py-1.5 text-xs text-gray-200 transition hover:bg-white/[0.1]"
          >
            <Plus className="h-3.5 w-3.5" /> 加一镜
          </button>
          <button
            onClick={() => onSwitchView('editor')}
            className="inline-flex items-center gap-1 rounded-full bg-white px-3.5 py-1.5 text-xs font-semibold text-black transition hover:bg-gray-200"
          >
            去剪辑成片 →
          </button>
        </div>
      </div>

      {/* 紧凑模型选择栏 */}
      <div className="glass-panel flex flex-wrap items-center gap-4 border-b border-line px-6 py-2 text-xs text-gray-400">
        <label className="flex items-center gap-1.5">
          <span>生图</span>
          <select value={imgModelId} onChange={(e) => setImgModelId(e.target.value)} className="rounded-lg border border-line bg-[#0b0e16] px-2 py-1 text-xs text-gray-100 outline-none">
            <option value="">默认</option>
            {imgModels.map((m) => (
              <option key={m.id} value={String(m.id)}>{m.name}</option>
            ))}
          </select>
        </label>
        <label className="flex items-center gap-1.5">
          <span>视频</span>
          <select value={vidModelId} onChange={(e) => setVidModelId(e.target.value)} className="rounded-lg border border-line bg-[#0b0e16] px-2 py-1 text-xs text-gray-100 outline-none">
            <option value="">默认</option>
            {vidModels.map((m) => (
              <option key={m.id} value={String(m.id)}>{m.name}</option>
            ))}
          </select>
        </label>
        <label className="flex items-center gap-1.5">
          <span>配音</span>
          <select value={ttsModelId} onChange={(e) => setTtsModelId(e.target.value)} className="rounded-lg border border-line bg-[#0b0e16] px-2 py-1 text-xs text-gray-100 outline-none">
            <option value="">默认</option>
            {ttsModels.map((m) => (
              <option key={m.id} value={String(m.id)}>{m.name}</option>
            ))}
          </select>
        </label>
      </div>

      {/* 横向舒展的双监视窗电影分镜列表 */}
      <div className="flex-1 space-y-4 overflow-y-auto px-6 py-5">
        {shots.length === 0 ? (
          <div className="glass-card flex h-64 flex-col items-center justify-center rounded-3xl border-dashed text-gray-400">
            <Film className="mb-3 h-10 w-10 text-gray-600" />
            <p className="text-sm text-gray-200">当前还没有分镜镜头</p>
            <p className="mt-1 text-xs text-gray-500">在右侧上传提词器文案会自动拆解分镜，也可点击右上角手动添加</p>
          </div>
        ) : (
          shots.map((s, idx) => {
            const draft = drafts[s.id] || { dialogue: s.dialogue, visual_prompt: s.visual_prompt }
            return (
              <div
                key={s.id}
                className="glass-card animate-fadeIn overflow-hidden rounded-3xl p-4"
              >
                {/* 分镜顶眉：编号 + 景别运镜 + 关联资产 + 排序删除 */}
                <div className="mb-3 flex flex-wrap items-center justify-between gap-2 border-b border-line pb-2.5">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="inline-flex h-6 items-center rounded-lg bg-gradient-to-r from-teal-500/25 via-sky-500/25 to-violet-500/25 px-2.5 text-xs font-bold text-white tabular-nums ring-1 ring-sky-400/30">
                      SCENE {String(idx + 1).padStart(2, '0')}
                    </span>
                    <span className="rounded-full border border-line bg-white/[0.04] px-2.5 py-0.5 text-[11px] text-gray-300">
                      {s.shot_type} · {s.camera_motion} · {s.duration_sec}s
                    </span>
                    {s.linked_asset_ids.map((aid) =>
                      assetMap[aid] ? (
                        <span
                          key={aid}
                          className="inline-flex items-center gap-1.5 rounded-full border border-sky-400/25 bg-sky-500/10 py-0.5 pl-1 pr-2 text-[10px] text-sky-200"
                          title={
                            assetMap[aid].turnaround_url
                              ? `已锁定正面 + 三视图：${assetMap[aid].name}（生首帧自动携带多角度参考）`
                              : assetMap[aid].image_url
                                ? `已同步资产图：${assetMap[aid].name}（生成首帧时将自动参考）`
                                : `关联资产：${assetMap[aid].name}`
                          }
                        >
                          {assetMap[aid].image_url ? (
                            <img src={assetMap[aid].image_url} alt={assetMap[aid].name} loading="lazy" decoding="async" className="h-4 w-4 rounded-full object-cover object-top ring-1 ring-white/25" />
                          ) : (
                            <span className="ml-1 h-1.5 w-1.5 rounded-full bg-sky-400" />
                          )}
                          @{assetMap[aid].name}
                          {assetMap[aid].turnaround_url && (
                            <span className="rounded bg-emerald-500/25 px-1 text-[9px] font-semibold text-emerald-300">3角锁</span>
                          )}
                        </span>
                      ) : null,
                    )}
                    <button
                      type="button"
                      onClick={() => setDirector3DShotId(s.id)}
                      className={`inline-flex items-center gap-1 rounded-full border px-2.5 py-0.5 text-[10px] font-medium transition ${
                        s.composition_source === 'director_3d'
                          ? 'border-emerald-400/50 bg-emerald-500/15 text-emerald-200 hover:bg-emerald-500/25'
                          : 'border-sky-400/35 bg-sky-500/10 text-sky-200 hover:bg-sky-500/20'
                      }`}
                      title="打开 3D 导演台调整机位、人物站位、景别与运镜轨迹并回填本镜"
                    >
                      <Camera className="h-3 w-3" />
                      {s.composition_source === 'director_3d' ? '3D导演台 · 已绑定' : '3D导演台'}
                    </button>
                    <button
                      type="button"
                      onClick={() => setPickingShotId((prev) => (prev === s.id ? null : s.id))}
                      className="rounded-full border border-dashed border-white/20 px-2 py-0.5 text-[10px] text-gray-400 transition hover:border-sky-400/50 hover:text-sky-200"
                      title="手动增删该分镜关联的角色/场景/道具"
                    >
                      {pickingShotId === s.id ? '完成' : '+ 关联'}
                    </button>
                  </div>
                  <div className="flex items-center gap-1">
                    <button onClick={() => moveShot(idx, -1)} className="rounded-lg p-1.5 text-gray-400 hover:bg-white/[0.08] hover:text-white" title="上移">
                      <ArrowUp className="h-3.5 w-3.5" />
                    </button>
                    <button onClick={() => moveShot(idx, 1)} className="rounded-lg p-1.5 text-gray-400 hover:bg-white/[0.08] hover:text-white" title="下移">
                      <ArrowDown className="h-3.5 w-3.5" />
                    </button>
                    <button
                      onClick={async () => {
                        if (!(await appConfirm('确定删除这个分镜吗？', { danger: true }))) return
                        try {
                          await api.deleteShot(s.id)
                          await onRefresh()
                          onToast('已删除分镜')
                        } catch (e: any) {
                          onToast(e.message || '删除失败', true)
                        }
                      }}
                      className="rounded-lg p-1.5 text-gray-500 hover:bg-red-500/15 hover:text-red-400"
                      title="删除分镜"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  </div>
                </div>

                {pickingShotId === s.id && (
                  <div className="mb-3 flex flex-wrap items-center gap-1.5 rounded-2xl border border-sky-400/25 bg-[#090d17] p-2.5 text-[11px]">
                    <span className="mr-1 text-gray-400">勾选本镜关联资产：</span>
                    {assets
                      .filter((a) => ['character', 'scene', 'prop', 'image'].includes(a.asset_type))
                      .map((a) => {
                        const linked = s.linked_asset_ids.includes(a.id)
                        return (
                          <button
                            key={a.id}
                            type="button"
                            onClick={async () => {
                              const prevIds = s.linked_asset_ids
                              const nextIds = linked
                                ? prevIds.filter((id) => id !== a.id)
                                : [...prevIds, a.id]
                              patchOneShot(s.id, { linked_asset_ids: nextIds })
                              try {
                                await api.updateShot(s.id, { linked_asset_ids: nextIds })
                                if (!onPatchShots) await onRefresh()
                              } catch (err: any) {
                                patchOneShot(s.id, { linked_asset_ids: prevIds })
                                onToast(err.message || '更新关联失败', true)
                              }
                            }}
                            className={`inline-flex items-center gap-1 rounded-full border px-2.5 py-0.5 transition ${
                              linked
                                ? 'border-sky-400 bg-sky-500/20 text-white'
                                : 'border-line bg-white/[0.03] text-gray-400 hover:text-white'
                            }`}
                          >
                            {a.image_url && <img src={a.image_url} loading="lazy" decoding="async" className="h-3.5 w-3.5 rounded-full object-cover object-top" />}
                            {a.name}
                          </button>
                        )
                      })}
                  </div>
                )}

                {/* 主体：左双屏监视窗（首帧 + 视频并排）+ 右台词提示词编辑区 */}
                <div className="grid grid-cols-1 gap-4 lg:grid-cols-[360px_1fr]">
                  {/* 左侧双监视窗 */}
                  <div className="grid grid-cols-2 gap-3">
                    {/* 首帧监视窗 */}
                    <div className="flex flex-col gap-2">
                      <div className="studio-stage relative flex h-44 items-center justify-center overflow-hidden rounded-2xl border border-line">
                        {s.image_url ? (
                          <img src={s.image_url} alt={s.title} loading="lazy" decoding="async" className="h-full w-full object-cover" />
                        ) : (
                          <div className="text-center text-[11px] text-gray-500">
                            <ImageIcon className="mx-auto mb-1 h-5 w-5 opacity-50" />
                            待生首帧
                          </div>
                        )}
                        <span className="absolute left-2 top-2 rounded-md bg-black/75 px-1.5 py-0.5 text-[10px] text-gray-200">
                          首帧图
                        </span>
                      </div>
                      <div className="grid grid-cols-2 gap-1">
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
                          className="rounded-xl bg-white py-1.5 text-[10px] font-semibold text-black transition hover:bg-gray-200 disabled:opacity-50"
                        >
                          {busyKey === `img-${s.id}` ? '渲染中' : '文生首帧'}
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
                          className="rounded-xl border border-line bg-white/[0.06] py-1.5 text-[10px] text-gray-200 hover:bg-white/[0.12] disabled:opacity-50"
                        >
                          {busyKey === `i2i-${s.id}` ? '渲染中' : '图生图'}
                        </button>
                      </div>
                      {idx > 0 && (
                        <button
                          disabled={!!busyKey}
                          onClick={async () => {
                            setBusyKey(`tail-${s.id}`)
                            try {
                              await api.usePrevShotTail(s.id)
                              await onRefresh()
                              onToast(`已自动提取上一镜尾帧作为「${s.title}」首帧`)
                            } catch (e: any) {
                              onToast(e.message || '提取上一镜尾帧失败', true)
                            } finally {
                              setBusyKey('')
                            }
                          }}
                          className="inline-flex items-center justify-center gap-1 rounded-xl border border-teal-400/35 bg-teal-500/12 py-1 text-[10px] font-medium text-teal-200 transition hover:bg-teal-500/25 disabled:opacity-50"
                          title="提取上一镜视频最后一帧（或上一镜画面）作为本镜首帧，实现连续镜头无缝衔接"
                        >
                          <Link2 className="h-3 w-3" />
                          {busyKey === `tail-${s.id}` ? '提取中...' : '承接上镜尾帧'}
                        </button>
                      )}
                      {s.image_history && s.image_history.length > 1 && (
                        <div className="flex flex-wrap items-center gap-1 pt-0.5">
                          <History className="h-3 w-3 text-gray-500" />
                          {s.image_history.map((h, hi) => (
                            <button
                              key={`${h.url}-${hi}`}
                              type="button"
                              title={`${h.label || '历史首帧'} ${h.ts || ''}（点击一键切换）`}
                              onClick={async () => {
                                try {
                                  await api.selectShotHistory(s.id, h.url, 'image')
                                  await onRefresh()
                                  onToast(`已切换至首帧历史版本 v${hi + 1}`)
                                } catch (e: any) {
                                  onToast(e.message || '切换失败', true)
                                }
                              }}
                              className={`rounded-md px-1.5 py-0.5 text-[9px] tabular-nums transition ${
                                h.url === s.image_url
                                  ? 'bg-sky-400 font-semibold text-black'
                                  : 'bg-white/[0.06] text-gray-400 hover:bg-white/[0.15] hover:text-white'
                              }`}
                            >
                              v{hi + 1}
                            </button>
                          ))}
                        </div>
                      )}
                    </div>

                    {/* 视频监视窗 */}
                    <div className="flex flex-col gap-2">
                      <div className="studio-stage relative flex h-44 items-center justify-center overflow-hidden rounded-2xl border border-line">
                        {s.video_url ? (
                          <video
                            src={s.image_url ? s.video_url : `${s.video_url}#t=0.1`}
                            poster={s.image_url || undefined}
                            preload="metadata"
                            controls
                            className="h-full w-full object-cover"
                          />
                        ) : (
                          <div className="text-center text-[11px] text-gray-500">
                            <Film className="mx-auto mb-1 h-5 w-5 opacity-50" />
                            待生视频
                          </div>
                        )}
                        <span className="absolute left-2 top-2 rounded-md bg-violet-600/90 px-1.5 py-0.5 text-[10px] text-white">
                          动态视频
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
                          className="rounded-xl border border-violet-400/35 bg-violet-500/15 py-1.5 text-[10px] text-violet-100 hover:bg-violet-500/25 disabled:opacity-50"
                        >
                          {busyKey === `vid-${s.id}` ? '...' : '图生'}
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
                          className="rounded-xl border border-line bg-white/[0.06] py-1.5 text-[10px] text-gray-200 hover:bg-white/[0.12] disabled:opacity-50"
                        >
                          {busyKey === `t2v-${s.id}` ? '...' : '文生'}
                        </button>
                        <button
                          disabled={!!busyKey}
                          onClick={async () => {
                            setBusyKey(`mt-${s.id}`)
                            try {
                              await flushShotDraft(s)
                              await api.lipsyncShot(s.id, { tts_model_config_id: ttsModelId ? Number(ttsModelId) : null })
                              await onRefresh()
                              onToast(`「${s.title}」MuseTalk 对口型完成`)
                            } catch (e: any) {
                              onToast(e.message, true)
                            } finally {
                              setBusyKey('')
                            }
                          }}
                          className="rounded-xl border border-emerald-400/35 bg-emerald-500/15 py-1.5 text-[10px] font-medium text-emerald-100 hover:bg-emerald-500/25 disabled:opacity-50"
                        >
                          {busyKey === `mt-${s.id}` ? '...' : '口型'}
                        </button>
                      </div>
                      {s.video_history && s.video_history.length > 1 && (
                        <div className="flex flex-wrap items-center gap-1 pt-0.5">
                          <History className="h-3 w-3 text-gray-500" />
                          {s.video_history.map((h, hi) => (
                            <button
                              key={`${h.url}-${hi}`}
                              type="button"
                              title={`${h.label || '历史视频'} ${h.ts || ''}（点击一键切换）`}
                              onClick={async () => {
                                try {
                                  await api.selectShotHistory(s.id, h.url, 'video')
                                  await onRefresh()
                                  onToast(`已切换至视频历史版本 v${hi + 1}`)
                                } catch (e: any) {
                                  onToast(e.message || '切换失败', true)
                                }
                              }}
                              className={`rounded-md px-1.5 py-0.5 text-[9px] tabular-nums transition ${
                                h.url === s.video_url
                                  ? 'bg-violet-400 font-semibold text-black'
                                  : 'bg-white/[0.06] text-gray-400 hover:bg-white/[0.15] hover:text-white'
                              }`}
                            >
                              v{hi + 1}
                            </button>
                          ))}
                        </div>
                      )}
                    </div>
                  </div>

                  {/* 右侧台词、六维运镜与画面提示词 */}
                  <div className="flex flex-col justify-between gap-2.5 text-xs">
                    {/* 六维运镜控制条 + 强度滑块 + 尾帧槽 */}
                    <div className="flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-line bg-white/[0.025] px-3 py-2">
                      <div className="flex flex-wrap items-center gap-1">
                        <span className="mr-1 text-[11px] text-gray-400">运镜：</span>
                        {['推近', '拉远', '横移', '升降', '环绕', '固定'].map((mv) => {
                          const active = (s.camera_motion || '').includes(mv)
                          return (
                            <button
                              key={mv}
                              type="button"
                              onClick={async () => {
                                const prevMotion = s.camera_motion
                                patchOneShot(s.id, { camera_motion: mv })
                                try {
                                  await api.updateShot(s.id, { camera_motion: mv })
                                  if (!onPatchShots) await onRefresh()
                                } catch (err: any) {
                                  patchOneShot(s.id, { camera_motion: prevMotion })
                                  onToast(err.message || '更新运镜失败', true)
                                }
                              }}
                              className={`rounded-lg border px-2 py-0.5 text-[11px] transition ${
                                active ? 'theme-pill-active border-transparent' : 'border-line text-gray-400 hover:text-white'
                              }`}
                            >
                              {mv}
                            </button>
                          )
                        })}
                      </div>
                      <div className="flex flex-wrap items-center gap-2 text-[11px]">
                        <span className="text-gray-400">强度</span>
                        <input
                          type="range"
                          min={1}
                          max={10}
                          value={s.camera_strength || 5}
                          onChange={(e) => {
                            const val = Number(e.target.value)
                            const prevVal = s.camera_strength || 5
                            patchOneShot(s.id, { camera_strength: val })
                            const oldTimer = strengthTimersRef.current[s.id]
                            if (oldTimer) window.clearTimeout(oldTimer)
                            strengthTimersRef.current[s.id] = window.setTimeout(async () => {
                              try {
                                await api.updateShot(s.id, { camera_strength: val })
                                if (!onPatchShots) await onRefresh()
                              } catch {
                                patchOneShot(s.id, { camera_strength: prevVal })
                              }
                            }, 250)
                          }}
                          className="w-20 accent-sky-400"
                        />
                        <span className="w-4 text-right font-mono font-semibold text-white">{s.camera_strength || 5}</span>
                        <button
                          type="button"
                          onClick={() => {
                            uploadShotIdRef.current = s.id
                            tailUploadRef.current?.click()
                          }}
                          className="inline-flex items-center gap-1 rounded-lg border border-line bg-white/[0.04] px-2 py-0.5 text-[11px] text-gray-200 hover:border-lineLight"
                          title="上传本镜尾帧参考图用于首尾帧精准衔接"
                        >
                          <Upload className="h-3 w-3" /> {s.tail_image_url ? '已设尾帧' : '传尾帧'}
                        </button>
                        {s.tail_image_url && (
                          <button
                            type="button"
                            onClick={async () => {
                              const prevTail = s.tail_image_url
                              patchOneShot(s.id, { tail_image_url: '' })
                              try {
                                await api.updateShot(s.id, { tail_image_url: '' })
                                if (!onPatchShots) await onRefresh()
                              } catch {
                                patchOneShot(s.id, { tail_image_url: prevTail })
                              }
                            }}
                            className="text-gray-400 hover:text-red-400"
                            title="清空尾帧"
                          >
                            ✕
                          </button>
                        )}
                      </div>
                    </div>

                    <div className="space-y-2">
                      <div>
                        <label className="mb-1 block text-[11px] text-gray-400">台词 / 旁白（同步用于字幕与配音）</label>
                        <textarea
                          rows={2}
                          value={draft.dialogue}
                          onChange={(e) => setDrafts((prev) => ({ ...prev, [s.id]: { ...draft, dialogue: e.target.value } }))}
                          onBlur={async () => {
                            try {
                              const changed = await flushShotDraft(s)
                              if (changed && !onPatchShots) await onRefresh()
                            } catch (e: any) {
                              onToast(e.message || '保存台词失败', true)
                            }
                          }}
                          className="w-full rounded-xl border border-line bg-[#090c14] px-3 py-2 text-xs text-white outline-none focus:border-sky-400/60"
                        />
                      </div>
                      <div>
                        <label className="mb-1 block text-[11px] text-gray-400">画面导演提示词</label>
                        <textarea
                          rows={2}
                          value={draft.visual_prompt}
                          onChange={(e) => setDrafts((prev) => ({ ...prev, [s.id]: { ...draft, visual_prompt: e.target.value } }))}
                          onBlur={async () => {
                            try {
                              const changed = await flushShotDraft(s)
                              if (changed && !onPatchShots) await onRefresh()
                            } catch (e: any) {
                              onToast(e.message || '保存提示词失败', true)
                            }
                          }}
                          className="w-full rounded-xl border border-line bg-[#090c14] px-3 py-2 text-xs text-gray-200 outline-none focus:border-sky-400/60"
                        />
                      </div>
                      <div>
                        <button
                          type="button"
                          onClick={() => setOpenNegMap((p) => ({ ...p, [s.id]: !p[s.id] }))}
                          className="text-[11px] text-gray-400 hover:text-white"
                        >
                          {openNegMap[s.id] ? '▾ 收起反向提示词' : '▸ 反向提示词（点击展开）'}
                        </button>
                        {openNegMap[s.id] && (
                          <input
                            defaultValue={s.negative_prompt || ''}
                            onBlur={async (e) => {
                              const val = e.target.value
                              if (val === (s.negative_prompt || '')) return
                              patchOneShot(s.id, { negative_prompt: val })
                              try {
                                await api.updateShot(s.id, { negative_prompt: val })
                                if (!onPatchShots) await onRefresh()
                              } catch {
                                // 忽略
                              }
                            }}
                            placeholder="例如：模糊, 手指畸形, 画面抖动, 水印文字"
                            className="mt-1.5 w-full rounded-xl border border-line bg-[#090c14] px-3 py-1.5 text-xs text-gray-200 outline-none"
                          />
                        )}
                      </div>
                    </div>

                    <div className="flex flex-wrap items-center gap-2 pt-1">
                      {characterAssets.length > 0 && (
                        <select
                          value={s.speaker_asset_id || 0}
                          onChange={async (e) => {
                            const nextSpeaker = Number(e.target.value)
                            const prevSpeaker = s.speaker_asset_id || 0
                            patchOneShot(s.id, { speaker_asset_id: nextSpeaker })
                            try {
                              await api.updateShot(s.id, { speaker_asset_id: nextSpeaker })
                              if (!onPatchShots) await onRefresh()
                            } catch (err: any) {
                              patchOneShot(s.id, { speaker_asset_id: prevSpeaker })
                              onToast(err.message || '切换说话角色失败', true)
                            }
                          }}
                          className="rounded-xl border border-line bg-[#090c14] px-2.5 py-1.5 text-[11px] text-gray-200 outline-none focus:border-amber-400/60"
                          title="指定本镜台词由哪位角色配音（优先使用该角色绑定的专属音色）"
                        >
                          <option value={0}>自动音色（{resolveVoiceLabel(s)}）</option>
                          {characterAssets.map((c) => (
                            <option key={c.id} value={c.id}>
                              {c.name}
                              {c.voice_name ? ` · ${(voiceNameMap[c.voice_name] || c.voice_name).split('（')[0]}` : '（未绑音色）'}
                            </option>
                          ))}
                        </select>
                      )}
                      <button
                        disabled={!!busyKey}
                        onClick={async () => {
                          setBusyKey(`aud-${s.id}`)
                          try {
                            await flushShotDraft(s)
                            await api.generateShotAudio(s.id, { model_config_id: ttsModelId ? Number(ttsModelId) : null })
                            await onRefresh()
                            onToast(`「${s.title}」配音合成完成（${resolveVoiceLabel(s)}）`)
                          } catch (e: any) {
                            onToast(e.message, true)
                          } finally {
                            setBusyKey('')
                          }
                        }}
                        className="inline-flex items-center gap-1.5 rounded-xl border border-amber-400/35 bg-amber-500/15 px-3 py-1.5 text-[11px] font-medium text-amber-100 transition hover:bg-amber-500/25 disabled:opacity-50"
                      >
                        <Sparkles className="h-3 w-3" /> {busyKey === `aud-${s.id}` ? '配音中...' : s.audio_url ? '重配音' : '生成 AI 配音'}
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          uploadShotIdRef.current = s.id
                          audioUploadRef.current?.click()
                        }}
                        className="inline-flex items-center gap-1.5 rounded-xl border border-line bg-white/[0.04] px-3 py-1.5 text-[11px] text-gray-200 transition hover:border-lineLight"
                      >
                        <Upload className="h-3 w-3" /> 上传真人配音
                      </button>
                      {s.audio_url && <audio src={s.audio_url} controls className="h-8 max-w-[220px]" />}
                      {s.audio_duration_sec > 0 && (
                        <span className="rounded-full bg-white/[0.06] px-2 py-0.5 text-[10px] text-gray-300 tabular-nums">
                          {s.audio_duration_sec}s
                        </span>
                      )}
                      {s.error_message && <span className="truncate text-[11px] text-red-400">{s.error_message}</span>}
                    </div>
                  </div>
                </div>
              </div>
            )
          })
        )}
      </div>

      <Director3DModal
        open={director3DShotId !== null}
        shotId={director3DShotId}
        shots={shots.map((s) => ({ id: s.id, order_index: s.order_index, title: s.title, shot_type: s.shot_type }))}
        onClose={() => setDirector3DShotId(null)}
        onToast={onToast}
        onExported={async () => {
          await onRefresh()
        }}
      />
    </div>
  )
}
