import React, { useEffect, useRef, useState } from 'react'
import { Check, ChevronDown, ChevronUp, Copy, Cpu, Loader2, Plus, RefreshCw, Search, Sparkles, Trash2, Wifi, X } from 'lucide-react'
import { api } from '../api'
import { appConfirm } from './AppDialog'
import type { ModelCapability, ModelConfig, ModelPreset } from '../types'

interface Props {
  open: boolean
  onClose: () => void
  models: ModelConfig[]
  presets: ModelPreset[]
  onRefresh: () => Promise<void>
}

interface DiscoveredModel {
  id: string
  capability: ModelCapability
}

const CAP_LABELS: Record<ModelCapability, string> = {
  llm: '文本拆解 / 对话',
  image: '文生图 / 图生图',
  video: '文生视频 / 图生视频',
  tts: '语音配音 (TTS)',
}

const CAP_SHORT: Record<ModelCapability, string> = {
  llm: '文本',
  image: '生图',
  video: '视频',
  tts: '配音',
}

const CAP_COLORS: Record<ModelCapability, string> = {
  llm: 'bg-sky-500/15 text-sky-300 border-sky-400/30',
  image: 'bg-emerald-500/15 text-emerald-300 border-emerald-400/30',
  video: 'bg-violet-500/15 text-violet-300 border-violet-400/30',
  tts: 'bg-amber-500/15 text-amber-300 border-amber-400/30',
}

function guessPrefixFromUrl(url: string): string {
  const low = (url || '').toLowerCase()
  if (low.includes('googleapis')) return 'Gemini'
  if (low.includes('deepseek')) return 'DeepSeek'
  if (low.includes('volces') || low.includes('ark.')) return '豆包'
  if (low.includes('dashscope')) return '通义'
  if (low.includes('moonshot')) return 'Kimi'
  if (low.includes('bigmodel')) return '智谱'
  if (low.includes('siliconflow')) return '硅基'
  if (low.includes('minimax')) return '海螺'
  if (low.includes('kling')) return '可灵'
  if (low.includes('meta.ai')) return 'Muse'
  if (low.includes('openai.com')) return 'OpenAI'
  if (low.includes('localhost') || low.includes('127.0.0.1')) return '本地'
  return '中转'
}

export const ModelManagerModal: React.FC<Props> = ({ open, onClose, models, presets, onRefresh }) => {
  const [activeCap, setActiveCap] = useState<ModelCapability | 'all'>('all')
  const [name, setName] = useState('')
  const [capability, setCapability] = useState<ModelCapability>('image')
  const [providerType, setProviderType] = useState<'openai_compatible' | 'edge_tts' | 'demo' | 'musetalk_local' | 'comfyui_local' | 'local_tts'>('openai_compatible')
  const [baseUrl, setBaseUrl] = useState('')
  const [apiKey, setApiKey] = useState('')
  const [modelName, setModelName] = useState('')
  const [extraText, setExtraText] = useState('{}')
  const [isDefault, setIsDefault] = useState(true)
  const [busy, setBusy] = useState(false)
  const [editId, setEditId] = useState<number | null>(null)
  const [testResult, setTestResult] = useState<Record<number, { ok: boolean; message: string }>>({})
  const [msg, setMsg] = useState('')
  const [diagBusy, setDiagBusy] = useState(false)

  // 可折叠面板，确保表单默认一屏可见、底部保存按钮永不截断
  const [presetsOpen, setPresetsOpen] = useState(false)
  const [advancedOpen, setAdvancedOpen] = useState(false)

  // 自动拉取可用模型列表
  const [discoverBusy, setDiscoverBusy] = useState(false)
  const [discovered, setDiscovered] = useState<DiscoveredModel[]>([])
  const [discoverQuery, setDiscoverQuery] = useState('')
  const [discoverOnlyCap, setDiscoverOnlyCap] = useState(false)
  const lastAutoKeyRef = useRef('')
  const formScrollRef = useRef<HTMLDivElement>(null)
  const keyRef = useRef<HTMLInputElement>(null)

  const handleDiscover = async (overrideUrl?: string, overrideKey?: string, silent = false) => {
    const url = (overrideUrl ?? baseUrl).trim()
    const key = (overrideKey ?? apiKey).trim()
    if (!url.startsWith('http')) {
      if (!silent) setMsg('请先填写以 http:// 或 https:// 开头的接口地址')
      return
    }
    setDiscoverBusy(true)
    try {
      const res = await api.discoverModels({ base_url: url, api_key: key })
      if (res.ok && res.models.length > 0) {
        setDiscovered(res.models)
        setDiscoverQuery('')
        if (!silent) setMsg(res.message)
        else setMsg(`已自动拉取 ${res.count} 个可用模型，点击下面任意一个就能直接填入！`)
      } else {
        setDiscovered([])
        if (!silent) setMsg(res.message)
      }
    } catch (err: any) {
      if (!silent) setMsg(err.message || '自动拉取模型列表失败')
    } finally {
      setDiscoverBusy(false)
    }
  }

  // 当接口地址与密钥填好时，防抖 700ms 自动拉取该账号下全部可用模型
  useEffect(() => {
    if (!open || providerType !== 'openai_compatible') return
    const url = baseUrl.trim()
    const key = apiKey.trim()
    if (!url.startsWith('http') || key.length < 8) return
    const sig = `${url}|${key}`
    if (sig === lastAutoKeyRef.current) return
    const timer = window.setTimeout(() => {
      lastAutoKeyRef.current = sig
      void handleDiscover(url, key, true)
    }, 700)
    return () => window.clearTimeout(timer)
  }, [open, providerType, baseUrl, apiKey])

  if (!open) return null

  const filtered = activeCap === 'all' ? models : models.filter((m) => m.capability === activeCap)

  const filteredDiscovered = discovered.filter((it) => {
    if (discoverOnlyCap && it.capability !== capability) return false
    if (discoverQuery.trim() && !it.id.toLowerCase().includes(discoverQuery.trim().toLowerCase())) return false
    return true
  })

  const resetForm = () => {
    setEditId(null)
    setName('')
    setApiKey('')
    setBaseUrl('')
    setModelName('')
    setExtraText('{}')
    setDiscovered([])
    setDiscoverQuery('')
    lastAutoKeyRef.current = ''
  }

  const scrollFormTop = () => {
    window.setTimeout(() => {
      formScrollRef.current?.scrollTo({ top: 0, behavior: 'smooth' })
      keyRef.current?.focus({ preventScroll: true })
    }, 0)
  }

  const startEdit = (m: ModelConfig) => {
    setEditId(m.id)
    setName(m.name)
    setCapability(m.capability)
    setProviderType(m.provider_type)
    setBaseUrl(m.base_url)
    setApiKey('')
    setModelName(m.model_name)
    setExtraText(JSON.stringify(m.extra || {}))
    setIsDefault(m.is_default)
    setPresetsOpen(false)
    setDiscovered([])
    setMsg(`正在修改「${m.name}」，密钥留空表示保持原有密钥不变。`)
    scrollFormTop()
  }

  const applyPreset = (p: ModelPreset) => {
    setEditId(null)
    setApiKey('')
    setName(p.label)
    setCapability(p.capability)
    setProviderType(p.provider_type)
    setBaseUrl(p.base_url)
    setModelName(p.model_name)
    setPresetsOpen(false)
    setDiscovered([])
    lastAutoKeyRef.current = ''
    setIsDefault(true)
    if (/[\u4e00-\u9fff]/.test(p.base_url || '')) {
      setMsg(`已填入「${p.label}」模板：请先把接口地址里的中文占位符（例如「你的业务空间ID」）替换成真实地址，再贴密钥拉取模型。`)
    } else {
      setMsg(`已填入「${p.label}」，粘贴密钥后会自动拉取可用模型并可一键保存。`)
    }
    scrollFormTop()
  }

  const pickDiscoveredModel = (it: DiscoveredModel) => {
    setModelName(it.id)
    if (editId === null) {
      setCapability(it.capability)
    }
    const prefix = guessPrefixFromUrl(baseUrl)
    setName(`${prefix} · ${it.id}`)
    setMsg(`已自动填入「${it.id}」（归类为${CAP_LABELS[editId === null ? it.capability : capability]}），点下方按钮即可保存！`)
  }

  const handleAdd = async (e: React.FormEvent) => {
    e.preventDefault()
    const autoName = name.trim() || (modelName.trim() ? `${guessPrefixFromUrl(baseUrl)} · ${modelName.trim()}` : '')
    if (!autoName) {
      setMsg('请先填模型标识符，或点击「拉取模型」选一个')
      return
    }
    let extra = {}
    try {
      extra = extraText.trim() ? JSON.parse(extraText) : {}
    } catch {
      setMsg('扩展参数必须是合法的 JSON 格式')
      return
    }
    setBusy(true)
    setMsg('')
    try {
      const data = {
        name: autoName,
        capability,
        provider_type: providerType,
        base_url: baseUrl.trim(),
        api_key: apiKey.trim(),
        model_name: modelName.trim(),
        extra,
        is_default: isDefault,
      }
      if (editId === null) await api.createModel(data)
      else await api.updateModel(editId, data)
      const wasCreate = editId === null
      resetForm()
      setMsg(wasCreate ? '模型已添加并即时生效！' : '修改已保存并即时生效！')
      await onRefresh()
    } catch (err: any) {
      setMsg(err.message || '保存失败')
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4 backdrop-blur-md">
      <div className="glass-card flex h-[88vh] max-h-[88vh] w-full max-w-5xl animate-modalIn flex-col overflow-hidden rounded-3xl shadow-2xl">
        {/* 头部 */}
        <div className="flex shrink-0 items-center justify-between border-b border-line px-6 py-3.5">
          <div className="flex items-center gap-3">
            <div className="flex h-9 w-9 items-center justify-center rounded-2xl bg-sky-500/15 text-sky-400">
              <Cpu className="h-5 w-5" />
            </div>
            <div>
              <h2 className="text-base font-semibold text-white">多模型调度中心</h2>
              <p className="text-[11px] text-gray-400">贴上接口地址和密钥，自动拉取可用模型，一点即填、保存即用</p>
            </div>
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              disabled={diagBusy}
              onClick={async () => {
                setDiagBusy(true)
                try {
                  const res = await api.detectSystemProxy()
                  setMsg(res.message)
                } catch (err: any) {
                  setMsg(err.message || '探测代理失败')
                } finally {
                  setDiagBusy(false)
                }
              }}
              className="inline-flex items-center gap-1 rounded-full border border-line bg-white/[0.04] px-3 py-1.5 text-[11px] text-gray-200 transition hover:border-lineLight hover:text-white disabled:opacity-50"
              title="自动检测本机 7890 / 7897 / 10808 等常见代理端口"
            >
              <Wifi className="h-3 w-3 text-teal-400" /> 自动测代理
            </button>
            <button
              type="button"
              disabled={diagBusy}
              onClick={async () => {
                setDiagBusy(true)
                try {
                  const d = await api.getSystemDiagnostics()
                  if (navigator.clipboard?.writeText) {
                    await navigator.clipboard.writeText(d.text)
                  }
                  setMsg('已复制脱敏诊断信息（不含任何密钥与隐私），可直接粘贴发给协助排查的人。')
                } catch (err: any) {
                  setMsg(err.message || '获取诊断信息失败')
                } finally {
                  setDiagBusy(false)
                }
              }}
              className="inline-flex items-center gap-1 rounded-full border border-line bg-white/[0.04] px-3 py-1.5 text-[11px] text-gray-200 transition hover:border-lineLight hover:text-white disabled:opacity-50"
              title="一键复制不含任何密钥的系统诊断信息"
            >
              <Copy className="h-3 w-3 text-sky-400" /> 复制诊断信息
            </button>
            <button
              type="button"
              disabled={diagBusy}
              onClick={async () => {
                setDiagBusy(true)
                try {
                  const res = await api.exportSystemLogs()
                  const blob = new Blob([JSON.stringify(res, null, 2)], { type: 'application/json;charset=utf-8' })
                  const url = URL.createObjectURL(blob)
                  const a = document.createElement('a')
                  a.href = url
                  a.download = `xingmu-diagnostics-v${res.version}.json`
                  a.click()
                  URL.revokeObjectURL(url)
                  setMsg('已导出脱敏运行日志与模型失败率统计 JSON（不含密钥）。')
                } catch (err: unknown) {
                  setMsg(err instanceof Error ? err.message : '导出日志失败')
                } finally {
                  setDiagBusy(false)
                }
              }}
              className="inline-flex items-center gap-1 rounded-full border border-line bg-white/[0.04] px-3 py-1.5 text-[11px] text-gray-200 transition hover:border-lineLight hover:text-white disabled:opacity-50"
              title="导出脱敏本地日志与失败统计"
            >
              导出日志
            </button>
            <button onClick={onClose} className="rounded-xl p-2 text-gray-400 transition hover:bg-white/[0.08] hover:text-white">
              <X className="h-5 w-5" />
            </button>
          </div>
        </div>

        {/* 主体双栏：关键是加 min-h-0，左右各自独立流畅滚动 */}
        <div className="grid min-h-0 flex-1 grid-cols-1 gap-0 overflow-hidden lg:grid-cols-[1.1fr_0.9fr]">
          {/* 左侧：已配置模型列表 */}
          <div className="flex min-h-0 flex-col overflow-hidden border-r border-line p-4">
            <div className="mb-3 flex shrink-0 flex-wrap gap-1.5">
              {(['all', 'llm', 'image', 'video', 'tts'] as const).map((cap) => (
                <button
                  key={cap}
                  onClick={() => setActiveCap(cap)}
                  className={`rounded-full px-3 py-1 text-xs transition ${
                    activeCap === cap
                      ? 'theme-pill-active shadow'
                      : 'border border-line bg-white/[0.03] text-gray-300 hover:border-lineLight hover:text-white'
                  }`}
                >
                  {cap === 'all' ? `全部 ${models.length}` : `${CAP_SHORT[cap]} ${models.filter((m) => m.capability === cap).length}`}
                </button>
              ))}
            </div>

            <div className="min-h-0 flex-1 space-y-2.5 overflow-y-auto pr-1">
              {filtered.map((m) => (
                <div key={m.id} className="rounded-2xl border border-line bg-[#0f121b] p-3.5 transition hover:border-lineLight">
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <span className="truncate text-sm font-semibold text-white">{m.name}</span>
                        <span className={`rounded-md border px-2 py-0.5 text-[10px] font-medium ${CAP_COLORS[m.capability]}`}>
                          {CAP_SHORT[m.capability]}
                        </span>
                        {m.is_default && (
                          <span className="theme-pill-active inline-flex items-center gap-0.5 rounded-md px-1.5 py-0.5 text-[10px]">
                            <Check className="h-3 w-3" /> 默认
                          </span>
                        )}
                      </div>
                      <div className="mt-1 space-y-0.5 text-[11px] text-gray-400">
                        <div className="truncate">
                          模型：<span className="text-gray-200">{m.model_name || '-'}</span> ·{' '}
                          {m.provider_type === 'demo'
                            ? '内置演示'
                            : m.provider_type === 'edge_tts'
                              ? 'Edge 配音'
                              : m.provider_type === 'musetalk_local'
                                ? '本地 MuseTalk'
                                : '兼容接口'}
                        </div>
                        {m.base_url && <div className="truncate">地址：{m.base_url}</div>}
                        {m.has_api_key && <div>密钥：{m.api_key_masked}</div>}
                      </div>
                    </div>
                    <div className="flex shrink-0 items-center gap-1">
                      {!m.is_default && (
                        <button
                          onClick={async () => {
                            try {
                              await api.setDefaultModel(m.id)
                              await onRefresh()
                            } catch (err: any) {
                              setMsg(err.message || '设置默认失败')
                            }
                          }}
                          className="rounded-lg border border-line bg-white/[0.03] px-2 py-1 text-[11px] text-gray-300 transition hover:border-lineLight hover:text-white"
                        >
                          设为默认
                        </button>
                      )}
                      <button
                        onClick={() => startEdit(m)}
                        className="rounded-lg px-2 py-1 text-[11px] text-gray-300 transition hover:bg-white/[0.08] hover:text-white"
                      >
                        修改
                      </button>
                      <button
                        onClick={async () => {
                          try {
                            const r = await api.testModel(m.id)
                            setTestResult((prev) => ({ ...prev, [m.id]: r }))
                          } catch (err: any) {
                            setTestResult((prev) => ({ ...prev, [m.id]: { ok: false, message: err.message || '测试失败' } }))
                          }
                        }}
                        className="inline-flex items-center gap-1 rounded-lg bg-sky-500/15 px-2 py-1 text-[11px] text-sky-300 transition hover:bg-sky-500/25"
                      >
                        <Wifi className="h-3 w-3" /> 测试
                      </button>
                      {m.provider_type !== 'demo' && (
                        <button
                          onClick={async () => {
                            if (!(await appConfirm(`确定删除模型「${m.name}」吗？`, { danger: true }))) return
                            try {
                              await api.deleteModel(m.id)
                              await onRefresh()
                            } catch (err: any) {
                              setMsg(err.message || '删除失败')
                            }
                          }}
                          className="rounded-lg p-1.5 text-gray-500 transition hover:bg-red-500/15 hover:text-red-400"
                          title="删除"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      )}
                    </div>
                  </div>
                  {testResult[m.id] && (
                    <div
                      className={`mt-2 rounded-xl px-3 py-1.5 text-xs ${
                        testResult[m.id].ok ? 'bg-emerald-500/10 text-emerald-300' : 'bg-red-500/10 text-red-300'
                      }`}
                    >
                      {testResult[m.id].message}
                    </div>
                  )}
                </div>
              ))}
            </div>
          </div>

          {/* 右侧：可滚动智能表单 + 底部固定保存栏（永不截断） */}
          <form onSubmit={handleAdd} className="flex min-h-0 flex-col overflow-hidden">
            <div ref={formScrollRef} className="min-h-0 flex-1 space-y-3 overflow-y-auto p-4 text-xs">
              {/* 折叠式平台模板（默认收起，打开就能直接看到完整表单） */}
              <div className="rounded-2xl border border-line bg-white/[0.02]">
                <button
                  type="button"
                  onClick={() => setPresetsOpen((v) => !v)}
                  className="flex w-full items-center justify-between px-3 py-2 text-left text-xs font-semibold text-white"
                >
                  <span className="inline-flex items-center gap-1.5">
                    <Sparkles className="h-3.5 w-3.5 text-sky-400" /> 快速套用平台模板（点一下自动填地址）
                  </span>
                  {presetsOpen ? <ChevronUp className="h-4 w-4 text-gray-400" /> : <ChevronDown className="h-4 w-4 text-gray-400" />}
                </button>
                {presetsOpen && (
                  <div className="space-y-2 border-t border-line px-3 py-2.5">
                    {(['llm', 'image', 'video', 'tts'] as const).map((cap) => (
                      <div key={cap}>
                        <div className="mb-1 text-[10px] text-gray-500">{CAP_LABELS[cap]}</div>
                        <div className="flex flex-wrap gap-1.5">
                          {presets
                            .filter((p) => p.capability === cap)
                            .map((p) => (
                              <button
                                key={p.label}
                                type="button"
                                onClick={() => applyPreset(p)}
                                className="rounded-lg border border-line bg-white/[0.03] px-2 py-1 text-[11px] text-gray-300 transition hover:border-sky-400/50 hover:bg-sky-500/10 hover:text-white"
                              >
                                {p.label}
                              </button>
                            ))}
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>

              {/* ① 协议与接口地址（最先填，填完自动拉模型） */}
              {providerType === 'openai_compatible' && (
                <>
                  <div>
                    <label className="mb-1 block text-gray-400">1. 接口地址（Base URL）</label>
                    <input
                      value={baseUrl}
                      onChange={(e) => setBaseUrl(e.target.value)}
                      placeholder="https://api.deepseek.com/v1 或中转站地址"
                      className="w-full rounded-xl border border-line bg-[#0e1118] px-3 py-2 text-xs text-white outline-none focus:border-sky-400/60"
                    />
                  </div>
                  <div>
                    <label className="mb-1 block text-gray-400">2. 接口密钥（API Key）{editId !== null ? '（留空则保持原密钥）' : ''}</label>
                    <input
                      type="password"
                      value={apiKey}
                      ref={keyRef}
                      onChange={(e) => setApiKey(e.target.value)}
                      placeholder="粘贴密钥后会自动拉取可用模型..."
                      className="w-full rounded-xl border border-line bg-[#0e1118] px-3 py-2 text-xs text-white outline-none focus:border-sky-400/60"
                    />
                  </div>
                </>
              )}

              {(providerType === 'musetalk_local' || providerType === 'comfyui_local' || providerType === 'local_tts') && (
                <div>
                  <label className="mb-1 block text-gray-400">
                    {providerType === 'musetalk_local'
                      ? '本地 MuseTalk 目录路径'
                      : providerType === 'comfyui_local'
                        ? '本地 ComfyUI 服务地址（默认 8188）'
                        : '本地 TTS 服务地址（如 http://127.0.0.1:9880）'}
                  </label>
                  <input
                    value={baseUrl}
                    onChange={(e) => setBaseUrl(e.target.value)}
                    placeholder={
                      providerType === 'musetalk_local'
                        ? 'D:\\MuseTalk'
                        : providerType === 'comfyui_local'
                          ? 'http://127.0.0.1:8188'
                          : 'http://127.0.0.1:9880'
                    }
                    className="w-full rounded-xl border border-line bg-[#0e1118] px-3 py-2 text-xs text-white outline-none focus:border-sky-400/60"
                  />
                </div>
              )}

              {/* ③ 模型标识符 + 一键自动拉取可用模型 */}
              <div>
                <div className="mb-1 flex items-center justify-between">
                  <label className="text-gray-400">3. 模型标识符（Model Name）</label>
                  {providerType === 'openai_compatible' && (
                    <button
                      type="button"
                      disabled={discoverBusy}
                      onClick={() => void handleDiscover()}
                      className="inline-flex items-center gap-1 text-[11px] font-semibold text-sky-400 hover:underline disabled:opacity-50"
                    >
                      {discoverBusy ? <Loader2 className="h-3 w-3 animate-spin" /> : <RefreshCw className="h-3 w-3" />}
                      {discoverBusy ? '拉取中...' : '自动拉取模型'}
                    </button>
                  )}
                </div>
                <input
                  value={modelName}
                  onChange={(e) => setModelName(e.target.value)}
                  placeholder="可直接点下面拉取到的模型，或手输模型名"
                  className="w-full rounded-xl border border-line bg-[#0e1118] px-3 py-2 text-xs text-white outline-none focus:border-sky-400/60"
                />

                {/* 拉取到的可用模型快选区 */}
                {discovered.length > 0 && (
                  <div className="mt-2 space-y-1.5 rounded-xl border border-sky-400/30 bg-sky-500/[0.06] p-2.5">
                    <div className="flex items-center gap-1.5">
                      <div className="relative flex-1">
                        <Search className="pointer-events-none absolute left-2 top-1/2 h-3 w-3 -translate-y-1/2 text-gray-400" />
                        <input
                          value={discoverQuery}
                          onChange={(e) => setDiscoverQuery(e.target.value)}
                          placeholder={`搜 ${discovered.length} 个可用模型...`}
                          className="w-full rounded-lg border border-line bg-[#0b0e16] py-1 pl-6 pr-2 text-[11px] text-white outline-none"
                        />
                      </div>
                      <button
                        type="button"
                        onClick={() => setDiscoverOnlyCap((v) => !v)}
                        className={`shrink-0 rounded-lg border px-2 py-1 text-[10px] transition ${
                          discoverOnlyCap ? 'theme-pill-active border-transparent' : 'border-line text-gray-300'
                        }`}
                      >
                        {discoverOnlyCap ? `仅${CAP_SHORT[capability]}` : `全部 ${discovered.length}`}
                      </button>
                    </div>
                    <div className="flex max-h-32 flex-wrap gap-1 overflow-y-auto pr-0.5">
                      {filteredDiscovered.slice(0, 80).map((it) => (
                        <button
                          key={it.id}
                          type="button"
                          onClick={() => pickDiscoveredModel(it)}
                          className={`inline-flex items-center gap-1 rounded-lg border px-2 py-0.5 text-[10px] transition ${
                            modelName === it.id
                              ? 'theme-pill-active border-transparent'
                              : 'border-line bg-white/[0.04] text-gray-200 hover:border-sky-400/50 hover:text-white'
                          }`}
                        >
                          <span className="max-w-[170px] truncate">{it.id}</span>
                          <span className="opacity-65">·{CAP_SHORT[it.capability]}</span>
                        </button>
                      ))}
                    </div>
                  </div>
                )}
              </div>

              {/* ④ 用途分类 & 协议类型 */}
              <div className="grid grid-cols-2 gap-2.5">
                <div>
                  <label className="mb-1 block text-gray-400">用途分类</label>
                  <select
                    value={capability}
                    disabled={editId !== null}
                    onChange={(e) => setCapability(e.target.value as ModelCapability)}
                    className="w-full rounded-xl border border-line bg-[#0e1118] px-2.5 py-2 text-xs text-white outline-none focus:border-sky-400/60 disabled:opacity-60"
                  >
                    <option value="llm">文本拆解 / 对话</option>
                    <option value="image">文生图 / 图生图</option>
                    <option value="video">文生视频 / 图生视频</option>
                    <option value="tts">语音配音 (TTS)</option>
                  </select>
                </div>
                <div>
                  <label className="mb-1 block text-gray-400">协议类型</label>
                  <select
                    value={providerType}
                    onChange={(e) => setProviderType(e.target.value as 'openai_compatible' | 'edge_tts' | 'demo' | 'musetalk_local' | 'comfyui_local' | 'local_tts')}
                    className="w-full rounded-xl border border-line bg-[#0e1118] px-2.5 py-2 text-xs text-white outline-none focus:border-sky-400/60"
                  >
                    <option value="openai_compatible">通用兼容接口</option>
                    <option value="comfyui_local">本地 ComfyUI</option>
                    <option value="local_tts">本地 TTS 配音</option>
                    <option value="musetalk_local">本地 MuseTalk</option>
                    <option value="edge_tts">免费 Edge 配音</option>
                    <option value="demo">内置演示</option>
                  </select>
                </div>
              </div>

              {/* ⑤ 显示名称（可留空，自动生成） */}
              <div>
                <label className="mb-1 block text-gray-400">显示名称（可留空，自动生成）</label>
                <input
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  placeholder="留空则按「平台 · 模型名」自动命名"
                  className="w-full rounded-xl border border-line bg-[#0e1118] px-3 py-2 text-xs text-white outline-none focus:border-sky-400/60"
                />
              </div>

              {/* 折叠式高级扩展参数 */}
              <div className="rounded-xl border border-line bg-white/[0.02]">
                <button
                  type="button"
                  onClick={() => setAdvancedOpen((v) => !v)}
                  className="flex w-full items-center justify-between px-3 py-1.5 text-[11px] text-gray-400 hover:text-white"
                >
                  <span>高级扩展参数（一般不用动）</span>
                  {advancedOpen ? <ChevronUp className="h-3.5 w-3.5" /> : <ChevronDown className="h-3.5 w-3.5" />}
                </button>
                {advancedOpen && (
                  <div className="border-t border-line p-2.5">
                    <textarea
                      rows={2}
                      value={extraText}
                      onChange={(e) => setExtraText(e.target.value)}
                      className="w-full rounded-lg border border-line bg-[#0e1118] px-2.5 py-1.5 font-mono text-[11px] text-gray-200 outline-none focus:border-sky-400/60"
                    />
                  </div>
                )}
              </div>

              <label className="flex cursor-pointer items-center gap-2 text-gray-300">
                <input
                  type="checkbox"
                  checked={isDefault}
                  onChange={(e) => setIsDefault(e.target.checked)}
                  className="rounded border-line bg-surface"
                />
                保存后设为该分类默认模型
              </label>

              {msg && <div className="rounded-xl border border-sky-400/25 bg-sky-500/10 px-3 py-2 text-xs leading-relaxed text-sky-200">{msg}</div>}
            </div>

            {/* 底部固定操作栏：不管表单多长，保存按钮永远稳稳停在这里 */}
            <div className="flex shrink-0 items-center gap-2 border-t border-line px-4 py-3">
              <button
                type="submit"
                disabled={busy}
                className="btn-aurora flex flex-1 items-center justify-center gap-1.5 rounded-xl py-2.5 text-xs font-semibold disabled:opacity-50"
              >
                <Plus className="h-4 w-4" /> {busy ? '保存中...' : editId === null ? '添加模型配置' : '保存修改'}
              </button>
              {editId !== null && (
                <button
                  type="button"
                  onClick={() => {
                    resetForm()
                    setMsg('')
                  }}
                  className="rounded-xl border border-line px-3.5 py-2.5 text-xs text-gray-300 hover:border-lineLight hover:text-white"
                >
                  取消修改
                </button>
              )}
            </div>
          </form>
        </div>
      </div>
    </div>
  )
}
