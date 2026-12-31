import React, { useEffect, useRef, useState } from 'react'
import { ArrowUp, Check, Cpu, FileUp, Loader2, Sparkles, Wand2 } from 'lucide-react'
import { api } from '../api'
import type { ChatMessage, ModelConfig, Project, StyleOption } from '../types'
import { AgentConsolePanel } from './AgentConsolePanel'

interface Props {
  project: Project
  messages: ChatMessage[]
  models: ModelConfig[]
  prefillText?: string
  onConsumedPrefill?: () => void
  onUpdated: () => Promise<void>
  onOpenModels: () => void
  onToast: (t: string, isErr?: boolean) => void
}

const STYLE_SWATCHES: Record<string, string> = {
  国产都市写实: 'from-slate-600 via-sky-500 to-amber-200',
  现实悬疑冷调风: 'from-slate-900 via-cyan-600 to-slate-300',
  蓝橙色调影视风格: 'from-blue-900 via-sky-500 to-orange-500',
  冷色调电影风格: 'from-slate-900 via-indigo-500 to-slate-200',
}

export const RightAgentPanel: React.FC<Props> = ({
  project,
  messages,
  models,
  prefillText,
  onConsumedPrefill,
  onUpdated,
  onOpenModels,
  onToast,
}) => {
  const [input, setInput] = useState('')
  const [panelTab, setPanelTab] = useState<'chat' | 'console'>('chat')
  const [busy, setBusy] = useState(false)
  const [dragging, setDragging] = useState(false)
  const [selectedStyle, setSelectedStyle] = useState<string>(project.selected_style || '')
  const [selectedLlmId, setSelectedLlmId] = useState<string>('')
  const fileRef = useRef<HTMLInputElement | null>(null)
  const scrollRef = useRef<HTMLDivElement | null>(null)

  const llmModels = models.filter((m) => m.capability === 'llm')

  useEffect(() => {
    setSelectedStyle(project.selected_style || project.style_options?.[0]?.name || '')
  }, [project.id, project.selected_style, project.style_options])

  useEffect(() => {
    scrollRef.current?.scrollTo({ top: scrollRef.current.scrollHeight, behavior: 'smooth' })
  }, [messages.length])

  useEffect(() => {
    if (!prefillText) return
    setInput(prefillText)
    onConsumedPrefill?.()
  }, [prefillText, onConsumedPrefill])

  const handleUploadScript = async (file: File) => {
    setBusy(true)
    try {
      await api.uploadScript(project.id, file)
      await api.parseScript(project.id, { model_config_id: selectedLlmId ? Number(selectedLlmId) : null })
      await onUpdated()
      onToast(`已完成《${file.name}》自动拆解，并同步到资产库与画布`)
    } catch (err: any) {
      onToast(err.message || '上传或拆解失败', true)
    } finally {
      setBusy(false)
    }
  }

  const handleConfirmStyle = async (styles: StyleOption[]) => {
    const chosen = styles.find((s) => s.name === selectedStyle) || styles[0]
    if (!chosen) return
    setBusy(true)
    try {
      await api.confirmStyle(project.id, {
        style_name: chosen.name,
        style_prompt: chosen.prompt,
        aspect_ratio: project.aspect_ratio,
      })
      await onUpdated()
      onToast(`画风已锁定：${chosen.name}`)
    } catch (err: any) {
      onToast(err.message, true)
    } finally {
      setBusy(false)
    }
  }

  const handleSend = async () => {
    const text = input.trim()
    if (!text || busy) return
    setInput('')
    setBusy(true)
    try {
      await api.sendChat(project.id, {
        content: text,
        model_config_id: selectedLlmId ? Number(selectedLlmId) : null,
      })
      await onUpdated()
    } catch (err: any) {
      onToast(err.message || '发送失败', true)
    } finally {
      setBusy(false)
    }
  }

  return (
    <aside
      onDragOver={(e) => {
        e.preventDefault()
        setDragging(true)
      }}
      onDragLeave={() => setDragging(false)}
      onDrop={(e) => {
        e.preventDefault()
        setDragging(false)
        const f = e.dataTransfer.files?.[0]
        if (f) handleUploadScript(f)
      }}
      className={`glass-panel relative flex h-full w-[328px] shrink-0 flex-col border-l transition ${
        dragging ? 'border-teal-400 bg-teal-950/20' : 'border-line'
      }`}
    >
      {dragging && (
        <div className="pointer-events-none absolute inset-3 z-20 flex flex-col items-center justify-center rounded-2xl border-2 border-dashed border-teal-400 bg-[#08121f]/90 text-teal-100 backdrop-blur">
          <FileUp className="mb-2 h-8 w-8 text-teal-400" />
          <div className="text-xs font-semibold">松开即可自动拆解提词器文档</div>
          <div className="mt-1 text-[10px] text-teal-300/75">支持 .txt / .md / .docx / .srt</div>
        </div>
      )}

      {/* 顶部栏 */}
      <div className="flex items-center justify-between border-b border-line px-4 py-3">
        <div className="min-w-0">
          <div className="flex items-center gap-1.5">
            <span className="h-2 w-2 rounded-full bg-gradient-to-r from-teal-400 to-sky-400" />
            <span className="truncate text-xs font-semibold text-white">AI 导演助手</span>
          </div>
          <div className="mt-0.5 truncate text-[10px] text-gray-500">{project.script_title || project.name}</div>
        </div>
        <button
          onClick={() => fileRef.current?.click()}
          disabled={busy}
          className="inline-flex shrink-0 items-center gap-1 rounded-full bg-white px-3 py-1 text-[11px] font-semibold text-black transition hover:bg-gray-200 disabled:opacity-50"
        >
          <FileUp className="h-3 w-3" /> 上传文案
        </button>
        <input
          ref={fileRef}
          type="file"
          accept=".txt,.md,.docx,.srt"
          className="hidden"
          onChange={(e) => {
            const f = e.target.files?.[0]
            if (f) handleUploadScript(f)
            e.target.value = ''
          }}
        />
      </div>

      {/* 极简双档切换：对话 / 拆剧 ⇄ 智能体操控台 */}
      <div className="flex shrink-0 gap-1 border-b border-line px-3 py-2 text-[11px]">
        <button
          type="button"
          onClick={() => setPanelTab('chat')}
          className={`flex-1 rounded-full py-1 font-medium transition ${
            panelTab === 'chat' ? 'theme-pill-active' : 'theme-pill-idle'
          }`}
        >
          对话 / 拆剧
        </button>
        <button
          type="button"
          onClick={() => setPanelTab('console')}
          className={`flex-1 rounded-full py-1 font-medium transition ${
            panelTab === 'console' ? 'theme-pill-active' : 'theme-pill-idle'
          }`}
        >
          智能体操控台
        </button>
      </div>

      {panelTab === 'console' ? (
        <AgentConsolePanel projectId={project.id} onUpdated={onUpdated} onToast={onToast} />
      ) : (
        <>
      {/* 对话与画风色卡流 */}
      <div ref={scrollRef} className="flex-1 space-y-3.5 overflow-y-auto px-4 py-4 text-xs">
        {messages.map((m) => {
          if (m.role === 'user') {
            return (
              <div key={m.id} className="flex justify-end">
                <div className="max-w-[88%] break-words [overflow-wrap:anywhere] rounded-2xl rounded-tr-sm border border-lineLight bg-white/[0.08] px-3.5 py-2 text-white">
                  {m.content}
                </div>
              </div>
            )
          }

          if (m.message_type === 'style_picker') {
            const opts: StyleOption[] = m.meta?.style_options || project.style_options || []
            return (
              <div key={m.id} className="space-y-2.5">
                <div className="leading-relaxed text-gray-300">{m.content}</div>
                <div className="space-y-2">
                  {opts.map((opt) => {
                    const active = selectedStyle === opt.name
                    const swatch = STYLE_SWATCHES[opt.name] || 'from-teal-500 via-blue-500 to-violet-500'
                    return (
                      <button
                        key={opt.name}
                        onClick={() => setSelectedStyle(opt.name)}
                        className={`w-full overflow-hidden rounded-2xl border p-2.5 text-left transition-all ${
                          active
                            ? 'border-lineLight bg-white/[0.08]'
                            : 'border-line bg-[#0d1018] hover:border-lineLight'
                        }`}
                      >
                        <div className="flex items-center justify-between gap-2">
                          <div className="flex items-center gap-2">
                            <span className={`h-3.5 w-8 rounded-full bg-gradient-to-r ${swatch} ring-1 ring-white/20`} />
                            <span className="text-xs font-semibold text-white">{opt.name}</span>
                          </div>
                          <span
                            className={`flex h-4 w-4 items-center justify-center rounded-full border ${
                              active ? 'border-teal-400 bg-teal-400 text-black' : 'border-gray-600'
                            }`}
                          >
                            {active && <Check className="h-2.5 w-2.5 stroke-[3]" />}
                          </span>
                        </div>
                        <p className="mt-1.5 text-[11px] leading-relaxed text-gray-400">{opt.description}</p>
                      </button>
                    )
                  })}
                </div>
                <button
                  disabled={busy}
                  onClick={() => handleConfirmStyle(opts)}
                  className="btn-aurora inline-flex w-full items-center justify-center gap-1.5 rounded-xl py-2 text-xs font-semibold"
                >
                  <Sparkles className="h-3.5 w-3.5" /> {project.style_confirmed ? '更新已锁定画风' : '确认锁定该画风'}
                </button>
              </div>
            )
          }

          return (
            <div key={m.id} className="overflow-hidden break-words [overflow-wrap:anywhere] rounded-2xl border border-line bg-white/[0.03] px-3.5 py-2.5 leading-relaxed text-gray-200 whitespace-pre-wrap">
              {m.content}
            </div>
          )
        })}
        {busy && (
          <div className="flex items-center gap-2 rounded-xl border border-sky-400/25 bg-sky-500/10 px-3 py-2 text-sky-200">
            <Loader2 className="h-3.5 w-3.5 animate-spin text-teal-400" /> 正在处理并同步画布...
          </div>
        )}
      </div>

      {/* 底部输入控制区（含 AI 导演直操画布快捷指令） */}
      <div className="border-t border-line p-3">
        <div className="mb-2 flex flex-wrap gap-1">
          {[
            { label: '+ 特写分镜', cmd: '加一个特写分镜，突出人物眼神冲突' },
            { label: '四宫格选镜', cmd: '生成四宫格选镜板' },
            { label: '全员连第1镜', cmd: '把全员关联到第1镜' },
            { label: '套用模板', cmd: '套用工作流模板' },
          ].map((q) => (
            <button
              key={q.label}
              disabled={busy}
              onClick={async () => {
                setBusy(true)
                try {
                  await api.sendChat(project.id, {
                    content: q.cmd,
                    model_config_id: selectedLlmId ? Number(selectedLlmId) : null,
                  })
                  await onUpdated()
                } catch (err: any) {
                  onToast(err.message || '执行失败', true)
                } finally {
                  setBusy(false)
                }
              }}
              className="rounded-full border border-line bg-white/[0.04] px-2.5 py-0.5 text-[10px] text-gray-300 transition hover:border-sky-400/50 hover:text-white disabled:opacity-50"
            >
              {q.label}
            </button>
          ))}
        </div>
        <div className="rounded-2xl border border-line bg-[#090c14] p-2.5 transition focus-within:border-sky-400/55">
          <textarea
            rows={3}
            value={input}
            onChange={(e) => setInput(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && !e.shiftKey) {
                e.preventDefault()
                handleSend()
              }
            }}
            placeholder="输入想法、直接粘贴提词器文案，或拖入文档自动拆解资产..."
            className="w-full resize-none bg-transparent text-xs leading-relaxed text-gray-100 outline-none placeholder:text-gray-500"
          />
          <div className="mt-2 flex items-center justify-between gap-2">
            <div className="flex items-center gap-1">
              <button onClick={() => fileRef.current?.click()} className="inline-flex items-center gap-1 rounded-lg px-2 py-1 text-[11px] text-gray-400 hover:bg-white/[0.06] hover:text-white">
                <FileUp className="h-3.5 w-3.5" /> 文档
              </button>
              <button
                onClick={async () => {
                  if (!project.raw_script) return onToast('请先上传或粘贴提词器文案', true)
                  setBusy(true)
                  try {
                    await api.parseScript(project.id, { model_config_id: selectedLlmId ? Number(selectedLlmId) : null })
                    await onUpdated()
                    onToast('已重新拆解资产并同步画布')
                  } catch (err: any) {
                    onToast(err.message, true)
                  } finally {
                    setBusy(false)
                  }
                }}
                className="inline-flex items-center gap-1 rounded-lg px-2 py-1 text-[11px] text-gray-400 hover:bg-white/[0.06] hover:text-white"
              >
                <Wand2 className="h-3.5 w-3.5" /> 重拆解
              </button>
              <button onClick={onOpenModels} className="inline-flex items-center gap-1 rounded-lg px-2 py-1 text-[11px] text-sky-400 hover:bg-sky-500/10">
                <Cpu className="h-3.5 w-3.5" /> 模型
              </button>
            </div>
            <button
              onClick={handleSend}
              disabled={busy || !input.trim()}
              className="btn-aurora flex h-7 w-7 items-center justify-center rounded-full disabled:opacity-35"
            >
              <ArrowUp className="h-4 w-4" />
            </button>
          </div>
          {llmModels.length > 0 && (
            <div className="mt-2 flex items-center justify-between border-t border-line pt-2 text-[10px] text-gray-500">
              <span>拆解模型</span>
              <select value={selectedLlmId} onChange={(e) => setSelectedLlmId(e.target.value)} className="max-w-[190px] bg-transparent text-right text-gray-300 outline-none">
                <option value="">默认拆解模型</option>
                {llmModels.map((m) => (
                  <option key={m.id} value={String(m.id)}>
                    {m.name}
                  </option>
                ))}
              </select>
            </div>
          )}
        </div>
      </div>
        </>
      )}
    </aside>
  )
}
