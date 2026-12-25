import React, { useEffect, useRef, useState } from 'react'
import { Download, Film, Image as ImageIcon, Loader2, Mic, Sparkles, Upload, Wand2 } from 'lucide-react'
import { api } from '../api'
import type { Asset, ModelConfig } from '../types'

interface Props {
  projectId: number
  assets: Asset[]
  models: ModelConfig[]
  defaultAspectRatio: string
  onRefresh: () => Promise<void>
  onToast: (t: string, isErr?: boolean) => void
}

type StudioMode = 'text_to_image' | 'image_to_image' | 'text_to_video' | 'image_to_video' | 'lipsync'

const MODES: { key: StudioMode; label: string; desc: string }[] = [
  { key: 'text_to_image', label: '文生图', desc: '输入提示词，调任意生图模型出图' },
  { key: 'image_to_image', label: '图生图', desc: '选参考图或上传图片，改风格/扩图' },
  { key: 'text_to_video', label: '文生视频', desc: '纯文字直接调视频模型出动态片段' },
  { key: 'image_to_video', label: '图生视频', desc: '以首帧图驱动生成动态视频片段' },
  { key: 'lipsync', label: 'Muse 对口型', desc: '调用本地 MuseTalk v1.5 音频驱动真人口型' },
]

export const StudioView: React.FC<Props> = ({ projectId, assets, models, defaultAspectRatio, onRefresh, onToast }) => {
  const [mode, setMode] = useState<StudioMode>('text_to_image')
  const [title, setTitle] = useState('自由创作素材')
  const [prompt, setPrompt] = useState('')
  const [aspectRatio, setAspectRatio] = useState(defaultAspectRatio || '9:16')
  const [durationSec, setDurationSec] = useState(4)
  const [modelId, setModelId] = useState('')
  const [refImageUrl, setRefImageUrl] = useState('')
  const [audioUrl, setAudioUrl] = useState('')
  const [saveToAssets, setSaveToAssets] = useState(true)
  const [useProjectStyle, setUseProjectStyle] = useState(true)
  const [busy, setBusy] = useState(false)
  const [mtStatus, setMtStatus] = useState<{ ready: boolean; message: string } | null>(null)
  const [result, setResult] = useState<{ kind: 'image' | 'video'; url: string; model_used: string } | null>(null)
  const fileRef = useRef<HTMLInputElement | null>(null)
  const audioRef = useRef<HTMLInputElement | null>(null)

  // 切换项目或默认比例时同步清理旧项目的参考素材与预览结果
  useEffect(() => {
    setRefImageUrl('')
    setAudioUrl('')
    setResult(null)
    setAspectRatio(defaultAspectRatio || '9:16')
  }, [projectId, defaultAspectRatio])

  const isLipsync = mode === 'lipsync'
  const isVideo = mode === 'text_to_video' || mode === 'image_to_video' || isLipsync
  const needRef = mode === 'image_to_image' || mode === 'image_to_video' || isLipsync
  const candidateModels = models.filter((m) => m.capability === (isVideo ? 'video' : 'image') && m.provider_type !== 'musetalk_local')
  const ttsModels = models.filter((m) => m.capability === 'tts')
  const assetVisuals = assets.filter((a) => !!(a.image_url || a.media_url))

  useEffect(() => {
    if (isLipsync) {
      api
        .musetalkStatus()
        .then((st) => setMtStatus({ ready: st.ready, message: st.message }))
        .catch(() => setMtStatus({ ready: false, message: '无法连接 MuseTalk 状态接口' }))
    }
  }, [isLipsync])

  const handleGenerate = async () => {
    if (isLipsync) {
      if (!refImageUrl) return onToast('请先上传或选择一张人物图片或视频', true)
      if (!audioUrl && !prompt.trim()) return onToast('请上传驱动音频，或在下方输入口播台词（自动合成配音）', true)
      setBusy(true)
      try {
        const res = await api.studioLipsync({
          project_id: projectId,
          title: title.trim() || 'MuseTalk 对口型视频',
          visual_url: refImageUrl,
          audio_url: audioUrl,
          dialogue_text: prompt.trim(),
          save_to_assets: saveToAssets,
          tts_model_config_id: modelId ? Number(modelId) : null,
        })
        setResult(res)
        if (saveToAssets) await onRefresh()
        onToast('MuseTalk 对口型视频生成完成！已同步到资产与画布')
      } catch (err: any) {
        onToast(err.message || 'MuseTalk 推理失败', true)
      } finally {
        setBusy(false)
      }
      return
    }

    if (!prompt.trim()) {
      onToast('请先输入提示词', true)
      return
    }
    if (needRef && !refImageUrl) {
      onToast('当前模式需要上传或选择一张参考图', true)
      return
    }
    setBusy(true)
    try {
      const res = await api.studioGenerate({
        project_id: projectId,
        mode,
        prompt: prompt.trim(),
        title: title.trim() || '自由生成作品',
        aspect_ratio: aspectRatio,
        duration_sec: durationSec,
        ref_image_url: needRef ? refImageUrl : '',
        model_config_id: modelId ? Number(modelId) : null,
        save_to_assets: saveToAssets,
        use_project_style: useProjectStyle,
      })
      setResult(res)
      if (saveToAssets) await onRefresh()
      onToast(`生成成功（使用：${res.model_used}）${saveToAssets ? '，已同步入库到资产与画布' : ''}`)
    } catch (err: any) {
      onToast(err.message || '生成失败', true)
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="flex h-full flex-col overflow-hidden">
      <div className="border-b border-line px-8 py-5">
        <h1 className="flex items-center gap-2 text-2xl font-semibold tracking-tight text-white">
          <Wand2 className="h-5 w-5 text-sky-400" /> 自由生成台
        </h1>
        <p className="mt-1 text-xs text-gray-400">
          支持文生图、图生图、文生视频、图生视频与本地 MuseTalk v1.5 音频驱动对口型，结果可一键入库并流转至下一步
        </p>
      </div>

      <div className="grid flex-1 grid-cols-1 gap-6 overflow-y-auto px-8 py-6 lg:grid-cols-[440px_1fr]">
        {/* 左侧创作控制台 */}
        <div className="glass-card space-y-4 rounded-3xl p-5">
          <div className="grid grid-cols-2 gap-2">
            {MODES.map((m) => (
              <button
                key={m.key}
                onClick={() => {
                  setMode(m.key)
                  setModelId('')
                }}
                className={`rounded-2xl border p-3 text-left transition-all ${
                  m.key === 'lipsync' ? 'col-span-2' : ''
                } ${
                  mode === m.key
                    ? m.key === 'lipsync'
                      ? 'border-emerald-400/70 bg-emerald-500/15 text-white shadow-[0_0_20px_rgba(16,185,129,0.15)]'
                      : 'border-sky-400/70 bg-sky-500/15 text-white shadow-[0_0_20px_rgba(56,189,248,0.15)]'
                    : 'border-line bg-[#0e1118] text-gray-300 hover:border-lineLight hover:text-white'
                }`}
              >
                <div className="text-xs font-semibold">{m.label}</div>
                <div className="mt-0.5 text-[10px] text-gray-400">{m.desc}</div>
              </button>
            ))}
          </div>

          {isLipsync && mtStatus && (
            <div
              className={`rounded-xl border px-3 py-2 text-[11px] ${
                mtStatus.ready
                  ? 'border-emerald-400/35 bg-emerald-500/10 text-emerald-200'
                  : 'border-amber-400/35 bg-amber-500/10 text-amber-200'
              }`}
            >
              {mtStatus.message}
            </div>
          )}

          <div className="space-y-3 text-xs">
            <div>
              <label className="mb-1 block text-gray-400">
                {isLipsync ? '配音模型（未上传音频、用台词合成时生效）' : '选择模型（随时切换）'}
              </label>
              <select
                value={modelId}
                onChange={(e) => setModelId(e.target.value)}
                className="w-full rounded-xl border border-line bg-[#0e1118] px-3 py-2 text-sm text-white outline-none focus:border-sky-400/60"
              >
                <option value="">{isLipsync ? '默认配音模型' : `跟随默认${isVideo ? '视频' : '生图'}模型`}</option>
                {(isLipsync ? ttsModels : candidateModels).map((m) => (
                  <option key={m.id} value={String(m.id)}>
                    {m.name} ({m.model_name || m.provider_type})
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="mb-1 block text-gray-400">作品名称（入库后显示在资产库与画布）</label>
              <input
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                className="w-full rounded-xl border border-line bg-[#0e1118] px-3 py-2 text-sm text-white outline-none focus:border-sky-400/60"
              />
            </div>

            {needRef && (
              <div>
                <div className="mb-1 flex items-center justify-between text-gray-400">
                  <span>{isLipsync ? '人物底图 / 底视频（必填）' : '参考图 / 首帧图（必填）'}</span>
                  <button onClick={() => fileRef.current?.click()} className="inline-flex items-center gap-1 text-sky-400 hover:underline">
                    <Upload className="h-3 w-3" /> {isLipsync ? '上传图片/视频' : '上传本地图'}
                  </button>
                  <input
                    ref={fileRef}
                    type="file"
                    accept={isLipsync ? 'image/*,video/*' : 'image/*'}
                    className="hidden"
                    onChange={async (e) => {
                      const f = e.target.files?.[0]
                      if (!f) return
                      try {
                        const res = f.type.startsWith('video/')
                          ? await api.uploadVideo(projectId, f)
                          : await api.uploadImage(projectId, f)
                        setRefImageUrl(res.url)
                        onToast(`已上传素材：${res.filename}`)
                      } catch (err: any) {
                        onToast(err.message || '上传失败', true)
                      } finally {
                        e.target.value = ''
                      }
                    }}
                  />
                </div>
                {refImageUrl ? (
                  <div className="relative mb-2 h-36 overflow-hidden rounded-xl border border-sky-400/40 bg-black">
                    {/\.(mp4|mov|webm|mkv|avi)$/i.test(refImageUrl) ? (
                      <video src={refImageUrl} controls className="h-full w-full object-contain" />
                    ) : (
                      <img src={refImageUrl} className="h-full w-full object-contain" />
                    )}
                    <button
                      onClick={() => setRefImageUrl('')}
                      className="absolute right-2 top-2 rounded-full bg-black/75 px-2.5 py-0.5 text-[10px] text-white backdrop-blur hover:bg-black"
                    >
                      更换
                    </button>
                  </div>
                ) : (
                  <div className="mb-2 rounded-xl border border-dashed border-line bg-[#0c0e15] py-4 text-center text-[11px] text-gray-500">
                    上传本地素材，或点击下方已有资产快速选取
                  </div>
                )}

                {assetVisuals.length > 0 && (
                  <div className="flex gap-2 overflow-x-auto pb-1">
                    {assetVisuals.map((a) => {
                      const pickUrl = isLipsync ? a.media_url || a.image_url : a.image_url
                      if (!pickUrl) return null
                      return (
                        <button
                          key={a.id}
                          onClick={() => setRefImageUrl(pickUrl)}
                          className={`relative h-14 w-14 shrink-0 overflow-hidden rounded-xl border transition ${
                            refImageUrl === pickUrl ? 'border-sky-400 ring-2 ring-sky-400/40' : 'border-line opacity-80 hover:opacity-100'
                          }`}
                          title={`选用「${a.name}」`}
                        >
                          {pickUrl.endsWith('.mp4') ? (
                            <video src={pickUrl} className="h-full w-full object-cover" muted />
                          ) : (
                            <img src={pickUrl} className="h-full w-full object-cover" />
                          )}
                        </button>
                      )
                    })}
                  </div>
                )}
              </div>
            )}

            {isLipsync && (
              <div className="rounded-xl border border-line bg-[#0e1118] p-3">
                <div className="mb-1.5 flex items-center justify-between text-gray-300">
                  <span className="inline-flex items-center gap-1">
                    <Mic className="h-3.5 w-3.5 text-amber-400" /> 驱动音频（可选，不传则按台词配音）
                  </span>
                  <button onClick={() => audioRef.current?.click()} className="text-sky-400 hover:underline">
                    上传音频
                  </button>
                  <input
                    ref={audioRef}
                    type="file"
                    accept="audio/*"
                    className="hidden"
                    onChange={async (e) => {
                      const f = e.target.files?.[0]
                      if (!f) return
                      try {
                        const res = await api.uploadAudio(projectId, f)
                        setAudioUrl(res.url)
                        onToast(`已上传驱动音频：${res.filename}`)
                      } catch (err: any) {
                        onToast(err.message || '上传失败', true)
                      } finally {
                        e.target.value = ''
                      }
                    }}
                  />
                </div>
                {audioUrl ? (
                  <div className="flex items-center gap-2">
                    <audio src={audioUrl} controls className="h-8 flex-1" />
                    <button onClick={() => setAudioUrl('')} className="text-[11px] text-gray-400 hover:text-white">
                      清除
                    </button>
                  </div>
                ) : (
                  <div className="text-[11px] text-gray-500">未上传音频，将在下方填写台词后自动合成语音驱动对口型</div>
                )}
              </div>
            )}

            <div>
              <label className="mb-1 block text-gray-400">{isLipsync ? '口播台词（未上传音频时必填）' : '画面 / 运镜提示词'}</label>
              <textarea
                rows={4}
                value={prompt}
                onChange={(e) => setPrompt(e.target.value)}
                placeholder={
                  isLipsync
                    ? '输入要让人物说出的台词，系统会先合成中文配音再驱动 MuseTalk 对口型...'
                    : isVideo
                      ? '描述画面内容与运镜动作，例如：镜头缓慢推进，主角缓缓抬头看向镜头...'
                      : '描述画面主体、光影、构图与细节...'
                }
                className="w-full rounded-xl border border-line bg-[#0e1118] px-3 py-2 text-sm text-white outline-none focus:border-sky-400/60"
              />
            </div>

            {!isLipsync && (
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="mb-1 block text-gray-400">画面比例</label>
                  <select
                    value={aspectRatio}
                    onChange={(e) => setAspectRatio(e.target.value)}
                    className="w-full rounded-xl border border-line bg-[#0e1118] px-3 py-2 text-sm text-white outline-none"
                  >
                    <option value="9:16">9:16 竖屏短剧</option>
                    <option value="16:9">16:9 横屏影视</option>
                    <option value="1:1">1:1 方形</option>
                    <option value="3:4">3:4 竖版海报</option>
                  </select>
                </div>
                {isVideo && (
                  <div>
                    <label className="mb-1 block text-gray-400">视频时长（秒）</label>
                    <input
                      type="number"
                      min={2}
                      max={15}
                      value={durationSec}
                      onChange={(e) => setDurationSec(Number(e.target.value) || 4)}
                      className="w-full rounded-xl border border-line bg-[#0e1118] px-3 py-2 text-sm text-white outline-none"
                    />
                  </div>
                )}
              </div>
            )}

            <div className="flex flex-wrap gap-4 pt-1 text-gray-300">
              {!isLipsync && (
                <label className="flex cursor-pointer items-center gap-2">
                  <input type="checkbox" checked={useProjectStyle} onChange={(e) => setUseProjectStyle(e.target.checked)} />
                  叠加当前项目画风词
                </label>
              )}
              <label className="flex cursor-pointer items-center gap-2">
                <input type="checkbox" checked={saveToAssets} onChange={(e) => setSaveToAssets(e.target.checked)} />
                自动入库并同步画布
              </label>
            </div>

            <button
              onClick={handleGenerate}
              disabled={busy}
              className="sticky bottom-0 z-10 flex w-full items-center justify-center gap-2 rounded-xl bg-white py-3 text-sm font-semibold text-black shadow-glow transition hover:bg-gray-200 active:scale-[0.99] disabled:opacity-60"
            >
              {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : <Sparkles className="h-4 w-4" />}
              {busy ? (isLipsync ? 'MuseTalk 正在推理对口型...' : '正在调用模型生成...') : `立即${MODES.find((x) => x.key === mode)?.label}`}
            </button>
          </div>
        </div>

        {/* 右侧暗房展示舞台 */}
        <div className="glass-card relative flex flex-col items-center justify-center overflow-hidden rounded-3xl p-6">
          <div className="pointer-events-none absolute inset-0 bg-[radial-gradient(circle_at_50%_30%,rgba(56,189,248,0.08),transparent_65%)]" />
          {result ? (
            <div className="relative flex w-full max-w-2xl animate-fadeIn flex-col items-center gap-4">
              {result.kind === 'video' ? (
                <video src={result.url} controls autoPlay className="max-h-[62vh] w-full rounded-2xl border border-line bg-black shadow-2xl" />
              ) : (
                <img src={result.url} alt={title} className="max-h-[62vh] rounded-2xl border border-line bg-black object-contain shadow-2xl" />
              )}
              <div className="flex flex-wrap items-center justify-center gap-2.5 text-xs text-gray-400">
                <span className="rounded-full border border-line bg-white/[0.04] px-3 py-1 text-gray-300">模型：{result.model_used}</span>
                <a
                  href={result.url}
                  download
                  className="inline-flex items-center gap-1 rounded-full border border-line bg-white/[0.06] px-3.5 py-1 text-white transition hover:bg-white/[0.12]"
                >
                  <Download className="h-3.5 w-3.5" /> 下载原文件
                </a>
                {result.kind === 'image' && (
                  <>
                    <button
                      onClick={() => {
                        setRefImageUrl(result.url)
                        setMode('image_to_video')
                        setModelId('')
                        onToast('已填入首帧图，可直接开始图生视频')
                      }}
                      className="rounded-full bg-violet-600 px-3.5 py-1 font-medium text-white transition hover:bg-violet-500"
                    >
                      去图生视频 →
                    </button>
                    <button
                      onClick={() => {
                        setRefImageUrl(result.url)
                        setMode('lipsync')
                        setModelId('')
                        onToast('已填入人物底图，可直接用 MuseTalk 对口型')
                      }}
                      className="rounded-full bg-emerald-600 px-3.5 py-1 font-medium text-white transition hover:bg-emerald-500"
                    >
                      去 Muse 对口型 →
                    </button>
                  </>
                )}
              </div>
            </div>
          ) : (
            <div className="relative flex flex-col items-center text-center text-gray-500">
              <div className="mb-4 flex h-16 w-16 items-center justify-center rounded-3xl border border-line bg-white/[0.03] text-gray-500">
                {isVideo ? <Film className="h-8 w-8" /> : <ImageIcon className="h-8 w-8" />}
              </div>
              <p className="text-sm font-medium text-gray-300">在左侧选择创作模式与模型，作品将在这里高清呈现</p>
              <p className="mt-1.5 text-xs text-gray-500">支持文生图 · 图生图 · 文生视频 · 图生视频 · 本地对口型</p>
            </div>
          )}
        </div>
      </div>
    </div>
  )
}
