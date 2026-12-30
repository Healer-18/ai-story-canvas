import React, { useEffect, useRef, useState } from 'react'
import {
  ArrowRight,
  Check,
  Clapperboard,
  Copy,
  FileText,
  FolderOpen,
  Image as ImageIcon,
  Loader2,
  Scan,
  Sparkles,
  Upload,
  Wand2,
  X,
} from 'lucide-react'
import { api } from '../api'
import type {
  ActiveView,
  Asset,
  LibraryItem,
  ModelConfig,
  ProductScriptResult,
  ReversePromptResult,
  ViralBreakdownResult,
} from '../types'

interface Props {
  projectId: number | null
  assets: Asset[]
  libraryItems: LibraryItem[]
  models: ModelConfig[]
  onSendToStudio: (prompt: string) => void
  onRefreshProject: () => Promise<void>
  onSwitchView: (view: ActiveView) => void
  onToast: (text: string, isErr?: boolean) => void
}

type LabTab = 'reverse' | 'viral' | 'script'

const DIM_LABELS: Record<string, string> = {
  subject: '主体外观',
  composition: '构图景别',
  lighting: '光影色彩',
  style: '风格材质',
  motion: '镜头运动',
}

export const PromptLabView: React.FC<Props> = ({
  projectId,
  assets,
  libraryItems,
  models,
  onSendToStudio,
  onRefreshProject,
  onSwitchView,
  onToast,
}) => {
  const [tab, setTab] = useState<LabTab>('reverse')
  const [copied, setCopied] = useState(false)
  const [busy, setBusy] = useState(false)
  const [pickerOpen, setPickerOpen] = useState(false)
  const [modelId, setModelId] = useState('')

  // 标签 1：图片/视频反推
  const [revUrl, setRevUrl] = useState('')
  const [revKind, setRevKind] = useState<'image' | 'video'>('image')
  const [revLang, setRevLang] = useState<'zh' | 'en' | 'both'>('zh')
  const [revFocus, setRevFocus] = useState('')
  const [revRes, setRevRes] = useState<ReversePromptResult | null>(null)

  // 标签 2：爆款拆解
  const [viralUrl, setViralUrl] = useState('')
  const [viralText, setViralText] = useState('')
  const [viralRes, setViralRes] = useState<ViralBreakdownResult | null>(null)

  // 标签 3：商品生成脚本
  const [prodName, setProdName] = useState('')
  const [prodAudience, setProdAudience] = useState('')
  const [prodPoints, setProdPoints] = useState('')
  const [prodStyle, setProdStyle] = useState('痛点反转')
  const [prodDur, setProdDur] = useState(30)
  const [prodRes, setProdRes] = useState<ProductScriptResult | null>(null)

  const fileRef = useRef<HTMLInputElement | null>(null)
  const viralFileRef = useRef<HTMLInputElement | null>(null)
  const llmModels = models.filter((m) => m.capability === 'llm')

  const handleCopy = (text: string, label = '提示词') => {
    navigator.clipboard?.writeText(text).catch(() => {})
    setCopied(true)
    onToast(`已复制${label}`)
    window.setTimeout(() => setCopied(false), 1600)
  }

  const handleUploadReverse = async (file: File) => {
    setBusy(true)
    try {
      const res = await api.uploadToolMedia(file)
      setRevUrl(res.url)
      setRevKind(res.kind)
      onToast(res.kind === 'video' ? `视频已上传并抽取 ${res.frames.length} 帧` : '参考图已就绪')
    } catch (err: any) {
      onToast(err.message || '上传失败', true)
    } finally {
      setBusy(false)
    }
  }

  // 支持 Ctrl/Cmd+V 直接粘贴剪贴板截图
  useEffect(() => {
    const onPaste = (e: ClipboardEvent) => {
      if (tab !== 'reverse') return
      const items = e.clipboardData?.items
      if (!items) return
      for (const it of items) {
        if (it.type.startsWith('image/')) {
          const f = it.getAsFile()
          if (f) {
            handleUploadReverse(f)
            break
          }
        }
      }
    }
    window.addEventListener('paste', onPaste)
    return () => window.removeEventListener('paste', onPaste)
  }, [tab])

  const handleRunReverse = async () => {
    if (!revUrl) return onToast('请先上传、粘贴或选择一张图片或视频', true)
    setBusy(true)
    try {
      const res = await api.reversePrompt({
        media_url: revUrl,
        media_kind: revKind,
        language: revLang,
        focus: revFocus.trim(),
        model_config_id: modelId ? Number(modelId) : null,
      })
      setRevRes(res)
      onToast('提示词反推完成！')
    } catch (err: any) {
      onToast(err.message || '反推失败', true)
    } finally {
      setBusy(false)
    }
  }

  const handleRunViral = async () => {
    if (!viralUrl && !viralText.trim()) return onToast('请上传爆款视频或粘贴参考文案', true)
    setBusy(true)
    try {
      const res = await api.breakdownViral({
        video_url: viralUrl,
        script_text: viralText.trim(),
        model_config_id: modelId ? Number(modelId) : null,
      })
      setViralRes(res)
      onToast('爆款结构拆解完成！')
    } catch (err: any) {
      onToast(err.message || '拆解失败', true)
    } finally {
      setBusy(false)
    }
  }

  const handleRunProductScript = async () => {
    if (!prodName.trim()) return onToast('请输入商品或主题名称', true)
    setBusy(true)
    try {
      const res = await api.generateProductScript({
        product_name: prodName.trim(),
        target_audience: prodAudience.trim(),
        selling_points: prodPoints.trim(),
        style: prodStyle,
        duration_sec: prodDur,
        model_config_id: modelId ? Number(modelId) : null,
      })
      setProdRes(res)
      onToast('商品脚本生成完成！')
    } catch (err: any) {
      onToast(err.message || '生成脚本失败', true)
    } finally {
      setBusy(false)
    }
  }

  const handleSendToCanvasText = async (text: string) => {
    if (!projectId) return onToast('请先选择一个项目', true)
    try {
      await api.createQuickCanvasNode(projectId, {
        asset_type: 'text',
        name: '反推提示词',
        prompt: text,
        x: 420,
        y: 180,
      })
      await onRefreshProject()
      onToast('已发送到当前项目画布（文本积木）')
      onSwitchView('canvas')
    } catch (err: any) {
      onToast(err.message || '发送失败', true)
    }
  }

  const handleParseScriptToAssets = async (text: string, title: string) => {
    if (!projectId) return onToast('请先选择一个项目', true)
    try {
      await api.parseScript(projectId, { script_text: text, script_title: title })
      await onRefreshProject()
      onToast('已按脚本一键拆解生成角色、场景与分镜！')
      onSwitchView('assets')
    } catch (err: any) {
      onToast(err.message || '拆解失败', true)
    }
  }

  const mediaCandidates = [
    ...assets.filter((a) => a.image_url || a.media_url).map((a) => ({ label: a.name, url: a.media_url || a.image_url, kind: (a.media_url ? 'video' : 'image') as 'image' | 'video', src: '项目资产' })),
    ...libraryItems.filter((it) => it.image_url || it.media_url).map((it) => ({ label: it.name, url: it.media_url || it.image_url, kind: (it.media_url ? 'video' : 'image') as 'image' | 'video', src: '公共素材库' })),
  ]

  return (
    <div className="flex h-full flex-col overflow-hidden">
      <input
        ref={fileRef}
        type="file"
        accept="image/*,video/*"
        className="hidden"
        onChange={(e) => {
          const f = e.target.files?.[0]
          if (f) handleUploadReverse(f)
          e.target.value = ''
        }}
      />
      <input
        ref={viralFileRef}
        type="file"
        accept="video/*"
        className="hidden"
        onChange={async (e) => {
          const f = e.target.files?.[0]
          if (!f) return
          setBusy(true)
          try {
            const res = await api.uploadToolMedia(f)
            setViralUrl(res.url)
            onToast('参考视频已就绪')
          } catch (err: any) {
            onToast(err.message || '上传失败', true)
          } finally {
            setBusy(false)
            e.target.value = ''
          }
        }}
      />

      {/* 顶部 3 枚极简切换标签 */}
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-line px-6 py-3.5">
        <div className="flex flex-wrap items-center gap-1 rounded-full border border-line bg-white/[0.03] p-0.5 text-xs">
          {(
            [
              { id: 'reverse', label: '图片 / 视频反推', icon: Scan },
              { id: 'viral', label: '爆款拆解', icon: FileText },
              { id: 'script', label: '商品生成脚本', icon: Clapperboard },
            ] as const
          ).map((item) => {
            const Icon = item.icon
            return (
              <button
                key={item.id}
                onClick={() => setTab(item.id)}
                className={`inline-flex items-center gap-1.5 rounded-full px-3.5 py-1.5 transition ${
                  tab === item.id ? 'theme-pill-active' : 'theme-pill-idle'
                }`}
              >
                <Icon className="h-3.5 w-3.5" />
                {item.label}
              </button>
            )
          })}
        </div>

        {llmModels.length > 0 && (
          <select
            value={modelId}
            onChange={(e) => setModelId(e.target.value)}
            className="rounded-full border border-line bg-[#0b0e16] px-3 py-1.5 text-xs text-gray-200 outline-none"
          >
            <option value="">推理模型：跟随默认</option>
            {llmModels.map((m) => (
              <option key={m.id} value={String(m.id)}>
                {m.name}
              </option>
            ))}
          </select>
        )}
      </div>

      {/* 主体两栏工作区 */}
      <div className="flex-1 overflow-y-auto p-6">
        <div className="mx-auto grid min-h-[calc(100vh-190px)] max-w-6xl grid-cols-1 gap-6 lg:grid-cols-[360px_1fr]">
          {/* ========== 左栏输入卡片 ========== */}
          {tab === 'reverse' && (
            <div className="glass-card flex flex-col gap-4 rounded-2xl p-5">
              <div>
                <h2 className="text-sm font-semibold text-white">图片 / 视频反推</h2>
                <p className="mt-0.5 text-xs text-gray-400">从参考画面还原可复用的提示词与光影构图参数</p>
              </div>

              <div
                onDragOver={(e) => e.preventDefault()}
                onDrop={(e) => {
                  e.preventDefault()
                  const f = e.dataTransfer.files?.[0]
                  if (f) handleUploadReverse(f)
                }}
                onClick={() => fileRef.current?.click()}
                className="flex cursor-pointer flex-col items-center justify-center gap-2 rounded-2xl border border-dashed border-lineLight bg-white/[0.02] px-4 py-6 text-center transition hover:bg-white/[0.04]"
              >
                {revUrl ? (
                  revKind === 'video' ? (
                    <video src={revUrl} className="max-h-40 w-full rounded-xl bg-black object-contain" controls onClick={(e) => e.stopPropagation()} />
                  ) : (
                    <img src={revUrl} alt="参考" className="max-h-40 w-full rounded-xl object-contain" />
                  )
                ) : (
                  <Upload className="h-6 w-6 text-gray-400" />
                )}
                <div className="text-xs font-medium text-white">拖放、粘贴或点击上传</div>
                <div className="text-[11px] text-gray-500">图片 20MB / 视频 100MB · 支持 Ctrl+V 直接粘贴截图</div>
              </div>

              <button
                onClick={() => setPickerOpen(true)}
                className="flex w-full items-center justify-center gap-1.5 rounded-xl border border-line bg-white/[0.03] py-2 text-xs text-gray-200 transition hover:border-lineLight"
              >
                <FolderOpen className="h-3.5 w-3.5" /> 从资产库 / 素材库选择
              </button>

              <div className="flex items-center justify-between text-xs">
                <span className="text-gray-400">提示词语言</span>
                <div className="inline-flex rounded-lg border border-line bg-white/[0.03] p-0.5">
                  {(
                    [
                      { id: 'zh', label: '中文' },
                      { id: 'en', label: 'English' },
                      { id: 'both', label: '双语' },
                    ] as const
                  ).map((l) => (
                    <button
                      key={l.id}
                      onClick={() => setRevLang(l.id)}
                      className={`rounded-md px-2.5 py-1 transition ${revLang === l.id ? 'theme-pill-active' : 'theme-pill-idle'}`}
                    >
                      {l.label}
                    </button>
                  ))}
                </div>
              </div>

              <input
                value={revFocus}
                onChange={(e) => setRevFocus(e.target.value)}
                placeholder="可选：希望重点还原的元素（如光影、材质、运镜）"
                className="w-full rounded-xl border border-line bg-[#0b0e16] px-3 py-2 text-xs text-white outline-none"
              />

              <button disabled={busy || !revUrl} onClick={handleRunReverse} className="btn-aurora mt-auto flex w-full items-center justify-center gap-1.5 rounded-full py-2.5 text-xs font-semibold">
                {busy ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Sparkles className="h-3.5 w-3.5" />}
                {busy ? '正在反推...' : '开始反推'}
              </button>
            </div>
          )}

          {tab === 'viral' && (
            <div className="glass-card flex flex-col gap-4 rounded-2xl p-5">
              <div>
                <h2 className="text-sm font-semibold text-white">爆款拆解</h2>
                <p className="mt-0.5 text-xs text-gray-400">提取黄金 3 秒钩子、结构公式与情绪节奏</p>
              </div>
              <button
                onClick={() => viralFileRef.current?.click()}
                className="flex w-full items-center justify-center gap-1.5 rounded-xl border border-dashed border-lineLight bg-white/[0.02] py-4 text-xs text-gray-200 transition hover:bg-white/[0.05]"
              >
                <Upload className="h-4 w-4" /> {viralUrl ? '已上传参考视频（点击更换）' : '上传参考爆款视频（可选）'}
              </button>
              <textarea
                rows={7}
                value={viralText}
                onChange={(e) => setViralText(e.target.value)}
                placeholder="粘贴爆款视频的文案、台词或大纲，AI 将为你拆解可复用的结构模板……"
                className="w-full resize-none rounded-xl border border-line bg-[#0b0e16] p-3 text-xs leading-relaxed text-white outline-none"
              />
              <button disabled={busy || (!viralUrl && !viralText.trim())} onClick={handleRunViral} className="btn-aurora mt-auto flex w-full items-center justify-center gap-1.5 rounded-full py-2.5 text-xs font-semibold">
                {busy ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Sparkles className="h-3.5 w-3.5" />}
                {busy ? '正在拆解...' : '开始拆解爆款结构'}
              </button>
            </div>
          )}

          {tab === 'script' && (
            <div className="glass-card flex flex-col gap-3.5 rounded-2xl p-5 text-xs">
              <div>
                <h2 className="text-sm font-semibold text-white">商品生成脚本</h2>
                <p className="mt-0.5 text-xs text-gray-400">输入商品与核心卖点，一键生成带货口播与分镜提示词</p>
              </div>
              <input value={prodName} onChange={(e) => setProdName(e.target.value)} placeholder="商品 / 主题名称（必填）" className="w-full rounded-xl border border-line bg-[#0b0e16] px-3 py-2 text-white outline-none" />
              <input value={prodAudience} onChange={(e) => setProdAudience(e.target.value)} placeholder="目标人群（如：熬夜党上班族）" className="w-full rounded-xl border border-line bg-[#0b0e16] px-3 py-2 text-white outline-none" />
              <textarea rows={3} value={prodPoints} onChange={(e) => setProdPoints(e.target.value)} placeholder={'核心卖点（一行一个）'} className="w-full resize-none rounded-xl border border-line bg-[#0b0e16] px-3 py-2 text-white outline-none" />
              <div className="flex flex-wrap gap-1.5">
                {['痛点反转', '测评种草', '剧情植入', '极简高定'].map((st) => (
                  <button key={st} onClick={() => setProdStyle(st)} className={`rounded-lg border px-2.5 py-1 transition ${prodStyle === st ? 'theme-pill-active border-transparent' : 'border-line text-gray-300'}`}>
                    {st}
                  </button>
                ))}
              </div>
              <div className="flex items-center gap-2">
                <span className="text-gray-400">目标时长</span>
                {[15, 30, 60].map((d) => (
                  <button key={d} onClick={() => setProdDur(d)} className={`rounded-lg border px-2.5 py-1 font-mono transition ${prodDur === d ? 'theme-pill-active border-transparent' : 'border-line text-gray-300'}`}>
                    {d}s
                  </button>
                ))}
              </div>
              <button disabled={busy || !prodName.trim()} onClick={handleRunProductScript} className="btn-aurora mt-auto flex w-full items-center justify-center gap-1.5 rounded-full py-2.5 font-semibold">
                {busy ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Sparkles className="h-3.5 w-3.5" />}
                {busy ? '正在生成脚本...' : '一键生成带货脚本'}
              </button>
            </div>
          )}

          {/* ========== 右栏生成结果卡片 ========== */}
          <div className="glass-card flex min-h-[440px] flex-col rounded-2xl p-6">
            {tab === 'reverse' && !revRes && (
              <div className="flex flex-1 flex-col items-center justify-center text-center">
                <div className="flex h-12 w-12 items-center justify-center rounded-2xl border border-line bg-white/[0.04] text-gray-300">
                  <Scan className="h-5 w-5" />
                </div>
                <div className="mt-3 text-sm font-semibold text-white">等待一张图片或一段视频</div>
                <p className="mt-1.5 max-w-sm text-xs text-gray-400">反推完成后，可一键复制提示词，或直接带到自由生成台与节点画布继续创作。</p>
              </div>
            )}

            {tab === 'reverse' && revRes && (
              <div className="space-y-5 text-xs">
                <div className="flex flex-wrap items-center justify-between gap-2 border-b border-line pb-3">
                  <span className="text-sm font-semibold text-white">反推结果</span>
                  <div className="flex flex-wrap items-center gap-2">
                    <button onClick={() => handleCopy(revRes.prompt)} className="inline-flex items-center gap-1 rounded-full border border-line bg-white/[0.04] px-3 py-1.5 text-gray-200 hover:border-lineLight">
                      {copied ? <Check className="h-3.5 w-3.5 text-emerald-400" /> : <Copy className="h-3.5 w-3.5" />} 复制提示词
                    </button>
                    <button onClick={() => handleSendToCanvasText(revRes.prompt)} className="rounded-full border border-line bg-white/[0.04] px-3 py-1.5 text-gray-200 hover:border-lineLight">
                      发送到画布
                    </button>
                    <button onClick={() => onSendToStudio(revRes.prompt)} className="btn-aurora inline-flex items-center gap-1 rounded-full px-3.5 py-1.5 font-semibold">
                      <Wand2 className="h-3.5 w-3.5" /> 带到生成台
                    </button>
                  </div>
                </div>
                <div className="rounded-xl border border-line bg-[#0b0e16] p-4 leading-relaxed text-white whitespace-pre-wrap">{revRes.prompt}</div>
                <div className="space-y-1.5">
                  <div className="text-gray-400">反向提示词</div>
                  <div className="rounded-xl border border-line bg-white/[0.03] px-3.5 py-2.5 font-mono text-gray-300">{revRes.negative_prompt}</div>
                </div>
                <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
                  {Object.entries(revRes.dimensions || {}).map(([k, v]) => (
                    <div key={k} className="rounded-xl border border-line bg-white/[0.03] p-3">
                      <div className="font-semibold text-white">{DIM_LABELS[k] || k}</div>
                      <div className="mt-1 text-gray-400">{v}</div>
                    </div>
                  ))}
                </div>
              </div>
            )}

            {tab === 'viral' && !viralRes && (
              <div className="flex flex-1 flex-col items-center justify-center text-center">
                <div className="flex h-12 w-12 items-center justify-center rounded-2xl border border-line bg-white/[0.04] text-gray-300">
                  <FileText className="h-5 w-5" />
                </div>
                <div className="mt-3 text-sm font-semibold text-white">等待上传爆款视频或文案</div>
                <p className="mt-1.5 max-w-sm text-xs text-gray-400">为你提炼黄金 3 秒钩子、结构公式、情绪节奏曲线与可套用脚本。</p>
              </div>
            )}

            {tab === 'viral' && viralRes && (
              <div className="space-y-4 text-xs">
                <div className="flex flex-wrap items-center justify-between gap-2 border-b border-line pb-3">
                  <span className="text-sm font-semibold text-white">爆款结构拆解</span>
                  <button onClick={() => handleParseScriptToAssets(viralRes.reusable_script, '爆款拆解脚本')} className="btn-aurora inline-flex items-center gap-1 rounded-full px-3.5 py-1.5 font-semibold">
                    一键拆解成资产库 <ArrowRight className="h-3.5 w-3.5" />
                  </button>
                </div>
                <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
                  <div className="rounded-xl border border-line bg-white/[0.03] p-3"><div className="font-semibold text-white">黄金 3 秒钩子</div><div className="mt-1 text-gray-400">{viralRes.hook_3s}</div></div>
                  <div className="rounded-xl border border-line bg-white/[0.03] p-3"><div className="font-semibold text-white">情绪节奏曲线</div><div className="mt-1 text-gray-400">{viralRes.emotion_curve}</div></div>
                </div>
                <div className="rounded-xl border border-line bg-white/[0.03] p-3"><div className="font-semibold text-white">结构公式</div><div className="mt-1 text-gray-300">{viralRes.formula}</div></div>
                <div className="rounded-xl border border-line bg-[#0b0e16] p-3.5 whitespace-pre-wrap leading-relaxed text-white">{viralRes.reusable_script}</div>
                <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                  {(viralRes.segments || []).map((seg, i) => (
                    <div key={i} className="rounded-xl border border-line bg-white/[0.03] p-3 space-y-1">
                      <div className="flex justify-between font-semibold text-white"><span>{seg.stage}</span><span className="font-mono text-gray-400">{seg.timing}</span></div>
                      <div className="text-gray-400">{seg.prompt}</div>
                    </div>
                  ))}
                </div>
              </div>
            )}

            {tab === 'script' && !prodRes && (
              <div className="flex flex-1 flex-col items-center justify-center text-center">
                <div className="flex h-12 w-12 items-center justify-center rounded-2xl border border-line bg-white/[0.04] text-gray-300">
                  <Clapperboard className="h-5 w-5" />
                </div>
                <div className="mt-3 text-sm font-semibold text-white">填写商品信息，一键生成完整带货脚本</div>
                <p className="mt-1.5 max-w-sm text-xs text-gray-400">支持一键将生成脚本送到资产库，自动拆解出角色、场景、道具与分镜。</p>
              </div>
            )}

            {tab === 'script' && prodRes && (
              <div className="space-y-4 text-xs">
                <div className="flex flex-wrap items-center justify-between gap-2 border-b border-line pb-3">
                  <div>
                    <div className="text-sm font-semibold text-white">{prodRes.title}</div>
                    <div className="mt-0.5 text-gray-400">封面建议：{prodRes.cover_idea}</div>
                  </div>
                  <div className="flex items-center gap-2">
                    <button onClick={() => handleCopy(prodRes.full_script, '完整脚本')} className="rounded-full border border-line bg-white/[0.04] px-3 py-1.5 text-gray-200 hover:border-lineLight">
                      复制脚本
                    </button>
                    <button onClick={() => handleParseScriptToAssets(prodRes.full_script, prodRes.title)} className="btn-aurora inline-flex items-center gap-1 rounded-full px-3.5 py-1.5 font-semibold">
                      拆解并生成资产库 <ArrowRight className="h-3.5 w-3.5" />
                    </button>
                  </div>
                </div>
                <div className="space-y-2.5">
                  {(prodRes.shots || []).map((s, i) => (
                    <div key={i} className="rounded-xl border border-line bg-white/[0.03] p-3.5 space-y-1">
                      <div className="flex justify-between font-semibold text-white"><span>{s.title}</span><span className="font-mono text-gray-400">{s.duration_sec}s</span></div>
                      <div className="text-white">“{s.dialogue}”</div>
                      <div className="text-gray-400">画面：{s.visual_prompt}</div>
                    </div>
                  ))}
                </div>
              </div>
            )}
          </div>
        </div>
      </div>

      {/* 从资产库/公共素材库选择弹窗 */}
      {pickerOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4 backdrop-blur-sm" onClick={() => setPickerOpen(false)}>
          <div className="glass-card w-full max-w-md rounded-2xl p-5 shadow-2xl text-xs" onClick={(e) => e.stopPropagation()}>
            <div className="mb-3 flex items-center justify-between border-b border-line pb-2">
              <span className="font-semibold text-white">选择参考图片 / 视频</span>
              <button onClick={() => setPickerOpen(false)} className="text-gray-400 hover:text-white"><X className="h-4 w-4" /></button>
            </div>
            <div className="max-h-72 space-y-1.5 overflow-y-auto">
              {mediaCandidates.map((m, i) => (
                <button
                  key={`${m.url}-${i}`}
                  onClick={() => {
                    setRevUrl(m.url)
                    setRevKind(m.kind)
                    setPickerOpen(false)
                  }}
                  className="flex w-full items-center gap-2.5 rounded-xl border border-line bg-white/[0.03] p-2 text-left hover:border-lineLight"
                >
                  {m.kind === 'image' ? (
                    <img src={m.url} className="h-8 w-8 rounded-md object-cover" />
                  ) : (
                    <div className="flex h-8 w-8 items-center justify-center rounded-md bg-white/[0.06]"><ImageIcon className="h-4 w-4 text-gray-300" /></div>
                  )}
                  <div className="min-w-0 flex-1">
                    <div className="truncate font-medium text-white">{m.label}</div>
                    <div className="text-[10px] text-gray-400">{m.src} · {m.kind === 'video' ? '视频' : '图片'}</div>
                  </div>
                </button>
              ))}
              {mediaCandidates.length === 0 && <div className="py-8 text-center text-gray-500">暂无可选素材</div>}
            </div>
          </div>
        </div>
      )}
    </div>
  )
}
