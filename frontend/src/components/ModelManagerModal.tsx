import React, { useRef, useState } from 'react'
import { Check, Copy, Cpu, Plus, Sparkles, Trash2, Wifi, X } from 'lucide-react'
import { api } from '../api'
import type { ModelCapability, ModelConfig, ModelPreset } from '../types'

interface Props {
  open: boolean
  onClose: () => void
  models: ModelConfig[]
  presets: ModelPreset[]
  onRefresh: () => Promise<void>
}

const CAP_LABELS: Record<ModelCapability, string> = {
  llm: '文本拆解 / 对话',
  image: '文生图 / 图生图',
  video: '文生视频 / 图生视频',
  tts: '语音配音 (TTS)',
}

const CAP_COLORS: Record<ModelCapability, string> = {
  llm: 'bg-sky-500/15 text-sky-300 border-sky-400/30',
  image: 'bg-emerald-500/15 text-emerald-300 border-emerald-400/30',
  video: 'bg-violet-500/15 text-violet-300 border-violet-400/30',
  tts: 'bg-amber-500/15 text-amber-300 border-amber-400/30',
}

export const ModelManagerModal: React.FC<Props> = ({ open, onClose, models, presets, onRefresh }) => {
  const [activeCap, setActiveCap] = useState<ModelCapability | 'all'>('all')
  const [name, setName] = useState('')
  const [capability, setCapability] = useState<ModelCapability>('image')
  const [providerType, setProviderType] = useState<'openai_compatible' | 'edge_tts' | 'demo' | 'musetalk_local'>('openai_compatible')
  const [baseUrl, setBaseUrl] = useState('')
  const [apiKey, setApiKey] = useState('')
  const [modelName, setModelName] = useState('')
  const [extraText, setExtraText] = useState('{}')
  const [isDefault, setIsDefault] = useState(true)
  const [busy, setBusy] = useState(false)
  const keyRef = useRef<HTMLInputElement>(null)
  const showForm = () =>
    window.setTimeout(() => {
      keyRef.current?.scrollIntoView({ block: 'center', behavior: 'smooth' })
      keyRef.current?.focus({ preventScroll: true })
    }, 0)
  const [editId, setEditId] = useState<number | null>(null)
  const [testResult, setTestResult] = useState<Record<number, { ok: boolean; message: string }>>({})
  const [msg, setMsg] = useState('')
  const [diagBusy, setDiagBusy] = useState(false)

  if (!open) return null

  const filtered = activeCap === 'all' ? models : models.filter((m) => m.capability === activeCap)

  const resetForm = () => {
    setEditId(null)
    setName('')
    setApiKey('')
    setBaseUrl('')
    setModelName('')
    setExtraText('{}')
  }

  const startEdit = (m: ModelConfig) => {
    showForm()
    setEditId(m.id)
    setName(m.name)
    setCapability(m.capability)
    setProviderType(m.provider_type)
    setBaseUrl(m.base_url)
    setApiKey('')
    setModelName(m.model_name)
    setExtraText(JSON.stringify(m.extra || {}))
    setIsDefault(m.is_default)
    setMsg(`正在修改「${m.name}」，密钥留空表示保持原有密钥不变。`)
  }

  const applyPreset = (p: ModelPreset) => {
    showForm()
    setEditId(null)
    setApiKey('')
    setName(p.label)
    setCapability(p.capability)
    setProviderType(p.provider_type)
    setBaseUrl(p.base_url)
    setModelName(p.model_name)
    setIsDefault(true)
    setMsg(`已填入模板「${p.label}」，补全密钥后点击下方按钮即可生效。`)
  }

  const handleAdd = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!name.trim()) {
      setMsg('请填写模型显示名称')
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
        name: name.trim(),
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

  const handleTest = async (id: number) => {
    setTestResult((prev) => ({ ...prev, [id]: { ok: true, message: '正在检测连接...' } }))
    try {
      const res = await api.testModel(id)
      setTestResult((prev) => ({ ...prev, [id]: res }))
    } catch (err: any) {
      setTestResult((prev) => ({ ...prev, [id]: { ok: false, message: err.message } }))
    }
  }

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4 backdrop-blur-md">
      <div className="glass-card flex max-h-[88vh] w-full max-w-5xl animate-modalIn flex-col overflow-hidden rounded-3xl shadow-2xl">
        {/* 头部 */}
        <div className="flex items-center justify-between border-b border-line px-6 py-4">
          <div className="flex items-center gap-3">
            <div className="flex h-10 w-10 items-center justify-center rounded-2xl bg-sky-500/15 text-sky-400">
              <Cpu className="h-5 w-5" />
            </div>
            <div>
              <h2 className="text-base font-semibold text-white">多模型调度中心</h2>
              <p className="text-xs text-gray-400">自由接入任意兼容接口（豆包 / DeepSeek / 通义 / 可灵 / 海螺 / 本地 Ollama / 本地 MuseTalk）</p>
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
            <button onClick={onClose} className="rounded-xl p-2 text-gray-400 transition hover:bg-white/[0.08] hover:text-white">
              <X className="h-5 w-5" />
            </button>
          </div>
        </div>

        <div className="grid flex-1 grid-cols-1 gap-0 overflow-hidden lg:grid-cols-[1.15fr_0.85fr]">
          {/* 左侧：已配置模型列表 */}
          <div className="flex flex-col overflow-hidden border-r border-line p-5">
            <div className="mb-4 flex flex-wrap gap-1.5">
              {(['all', 'llm', 'image', 'video', 'tts'] as const).map((cap) => (
                <button
                  key={cap}
                  onClick={() => setActiveCap(cap)}
                  className={`rounded-full px-3 py-1.5 text-xs transition ${
                    activeCap === cap
                      ? 'bg-white font-semibold text-black shadow'
                      : 'border border-line bg-white/[0.03] text-gray-300 hover:border-lineLight hover:text-white'
                  }`}
                >
                  {cap === 'all' ? `全部 ${models.length}` : `${CAP_LABELS[cap]} ${models.filter((m) => m.capability === cap).length}`}
                </button>
              ))}
            </div>

            <div className="flex-1 space-y-3 overflow-y-auto pr-1">
              {filtered.map((m) => (
                <div key={m.id} className="rounded-2xl border border-line bg-[#0f121b] p-4 transition hover:border-lineLight">
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="truncate text-sm font-semibold text-white">{m.name}</span>
                        <span className={`rounded-md border px-2 py-0.5 text-[10px] font-medium ${CAP_COLORS[m.capability]}`}>
                          {CAP_LABELS[m.capability]}
                        </span>
                        {m.is_default && (
                          <span className="inline-flex items-center gap-1 rounded-md bg-white/10 px-2 py-0.5 text-[10px] text-white">
                            <Check className="h-3 w-3 text-emerald-400" /> 默认
                          </span>
                        )}
                      </div>
                      <div className="mt-1.5 space-y-0.5 text-xs text-gray-400">
                        <div>
                          模型名：<span className="text-gray-200">{m.model_name || '-'}</span> · 类型：
                          {m.provider_type === 'demo'
                            ? '内置演示'
                            : m.provider_type === 'edge_tts'
                              ? '免费 Edge 配音'
                              : m.provider_type === 'musetalk_local'
                                ? '本地 MuseTalk 对口型'
                                : '通用兼容接口'}
                        </div>
                        {m.base_url && <div className="truncate">地址：{m.base_url}</div>}
                        {m.has_api_key && <div>密钥：{m.api_key_masked}</div>}
                      </div>
                    </div>
                    <div className="flex shrink-0 items-center gap-1.5">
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
                          className="rounded-lg border border-line px-2.5 py-1 text-xs text-gray-300 transition hover:bg-white/[0.08] hover:text-white"
                        >
                          设为默认
                        </button>
                      )}
                      {m.provider_type !== 'demo' && (
                        <button
                          onClick={() => startEdit(m)}
                          className="rounded-lg border border-line px-2.5 py-1 text-xs text-gray-300 transition hover:bg-white/[0.08] hover:text-white"
                        >
                          修改
                        </button>
                      )}
                      <button
                        onClick={() => handleTest(m.id)}
                        className="inline-flex items-center gap-1 rounded-lg border border-sky-400/30 bg-sky-500/10 px-2.5 py-1 text-xs text-sky-300 transition hover:bg-sky-500/20"
                      >
                        <Wifi className="h-3 w-3" /> 测试
                      </button>
                      {m.provider_type !== 'demo' && (
                        <button
                          onClick={async () => {
                            if (!window.confirm(`确定删除模型「${m.name}」吗？`)) return
                            try {
                              await api.deleteModel(m.id)
                              if (editId === m.id) resetForm()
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
                      className={`mt-2.5 rounded-xl px-3 py-1.5 text-xs ${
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

          {/* 右侧：快速模板与表单 */}
          <div className="flex flex-col overflow-y-auto p-5">
            <div className="mb-3 flex items-center gap-1.5 text-sm font-semibold text-white">
              <Sparkles className="h-4 w-4 text-sky-400" /> 快速套用平台模板
            </div>
            {(['llm', 'image', 'video', 'tts'] as const).map((cap) => (
              <div key={cap} className="mb-3">
                <div className="mb-1 text-[11px] text-gray-500">{CAP_LABELS[cap]}</div>
                <div className="flex flex-wrap gap-1.5">
                  {presets
                    .filter((p) => p.capability === cap)
                    .map((p) => (
                      <button
                        key={p.label}
                        type="button"
                        onClick={() => applyPreset(p)}
                        className="rounded-lg border border-line bg-white/[0.03] px-2.5 py-1 text-[11px] text-gray-300 transition hover:border-sky-400/50 hover:bg-sky-500/10 hover:text-white"
                      >
                        {p.label}
                      </button>
                    ))}
                </div>
              </div>
            ))}

            <form onSubmit={handleAdd} className="mt-1 space-y-3 text-xs">
              <div>
                <label className="mb-1 block text-gray-400">显示名称</label>
                <input
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  placeholder="例如：我的 Flux 生图 / 可灵视频"
                  className="w-full rounded-xl border border-line bg-[#0e1118] px-3 py-2 text-sm text-white outline-none focus:border-sky-400/60"
                />
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="mb-1 block text-gray-400">用途分类</label>
                  <select
                    value={capability}
                    disabled={editId !== null}
                    onChange={(e) => setCapability(e.target.value as ModelCapability)}
                    className="w-full rounded-xl border border-line bg-[#0e1118] px-3 py-2 text-sm text-white outline-none focus:border-sky-400/60 disabled:opacity-60"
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
                    onChange={(e) => setProviderType(e.target.value as any)}
                    className="w-full rounded-xl border border-line bg-[#0e1118] px-3 py-2 text-sm text-white outline-none focus:border-sky-400/60"
                  >
                    <option value="openai_compatible">通用兼容接口</option>
                    <option value="musetalk_local">本地 MuseTalk 对口型</option>
                    <option value="edge_tts">免费 Edge 配音</option>
                    <option value="demo">内置演示</option>
                  </select>
                </div>
              </div>

              {providerType === 'musetalk_local' && (
                <div>
                  <label className="mb-1 block text-gray-400">本地 MuseTalk 目录路径（修改后立即生效）</label>
                  <input
                    value={baseUrl}
                    onChange={(e) => setBaseUrl(e.target.value)}
                    placeholder="D:\MuseTalk"
                    className="w-full rounded-xl border border-line bg-[#0e1118] px-3 py-2 text-sm text-white outline-none focus:border-sky-400/60"
                  />
                </div>
              )}

              {providerType === 'openai_compatible' && (
                <>
                  <div>
                    <label className="mb-1 block text-gray-400">接口地址（Base URL）</label>
                    <input
                      value={baseUrl}
                      onChange={(e) => setBaseUrl(e.target.value)}
                      placeholder="https://api.deepseek.com/v1"
                      className="w-full rounded-xl border border-line bg-[#0e1118] px-3 py-2 text-sm text-white outline-none focus:border-sky-400/60"
                    />
                  </div>
                  <div>
                    <label className="mb-1 block text-gray-400">接口密钥（API Key）</label>
                    <input
                      type="password"
                      value={apiKey}
                      ref={keyRef}
                      onChange={(e) => setApiKey(e.target.value)}
                      placeholder="sk-..."
                      className="w-full rounded-xl border border-line bg-[#0e1118] px-3 py-2 text-sm text-white outline-none focus:border-sky-400/60"
                    />
                  </div>
                </>
              )}

              <div>
                <label className="mb-1 block text-gray-400">模型标识符（Model Name）</label>
                <input
                  value={modelName}
                  onChange={(e) => setModelName(e.target.value)}
                  placeholder="例如：deepseek-chat / gpt-image-1 / kling-3.0"
                  className="w-full rounded-xl border border-line bg-[#0e1118] px-3 py-2 text-sm text-white outline-none focus:border-sky-400/60"
                />
              </div>

              <div>
                <label className="mb-1 block text-gray-400">扩展参数（可选 JSON，如图生视频字段名 image_field）</label>
                <textarea
                  rows={2}
                  value={extraText}
                  onChange={(e) => setExtraText(e.target.value)}
                  className="w-full rounded-xl border border-line bg-[#0e1118] px-3 py-2 font-mono text-xs text-gray-200 outline-none focus:border-sky-400/60"
                />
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

              {msg && <div className="rounded-xl border border-sky-400/25 bg-sky-500/10 px-3 py-2 text-xs text-sky-200">{msg}</div>}

              <button
                type="submit"
                disabled={busy}
                className="flex w-full items-center justify-center gap-1.5 rounded-xl bg-white py-2.5 text-sm font-semibold text-black shadow-glow transition hover:bg-gray-200 disabled:opacity-50"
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
                  className="w-full py-1 text-gray-400 hover:text-white"
                >
                  取消修改
                </button>
              )}
            </form>
          </div>
        </div>
      </div>
    </div>
  )
}
