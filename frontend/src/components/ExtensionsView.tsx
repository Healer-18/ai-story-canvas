import React, { useEffect, useState } from 'react'
import {
  ArrowUpCircle,
  Check,
  Code2,
  Copy,
  Download,
  RefreshCw,
  ShieldCheck,
  Terminal,
} from 'lucide-react'
import { api } from '../api'
import type { ExtensionsInfo, UpdateCheckInfo, UpdateStatusInfo } from '../types'

interface Props {
  updateInfo: UpdateCheckInfo | null
  onOpenUpdateModal: () => void
  onUpdateInfoChange: (next: UpdateCheckInfo) => void
  onToast: (text: string, isErr?: boolean) => void
}

const CLI_EXAMPLES = [
  { cmd: 'xingmu health', desc: '检查本地工作台服务与 FFmpeg 状态' },
  { cmd: 'xingmu projects', desc: '列出本地全部短剧项目' },
  { cmd: 'xingmu parse ./剧本.txt', desc: '导入剧本并一键拆解资产库与分镜' },
  { cmd: 'xingmu grid 4', desc: '生成四宫格低成本多视角选镜图' },
  { cmd: 'xingmu batch 1 assets', desc: '批量生成指定项目全部资产定妆图' },
  { cmd: 'xingmu export 1', desc: '合成配音字幕并导出 MP4 成片' },
  { cmd: 'xingmu update --apply', desc: '自动备份并执行零数据覆盖更新' },
]

export const ExtensionsView: React.FC<Props> = ({
  updateInfo,
  onOpenUpdateModal,
  onUpdateInfoChange,
  onToast,
}) => {
  const [extInfo, setExtInfo] = useState<ExtensionsInfo | null>(null)
  const [status, setStatus] = useState<UpdateStatusInfo | null>(null)
  const [copiedKey, setCopiedKey] = useState<string>('')
  const [checking, setChecking] = useState(false)
  const [savingPref, setSavingPref] = useState(false)

  useEffect(() => {
    api.getExtensionsInfo().then(setExtInfo).catch(() => {})
    api.getUpdaterStatus().then(setStatus).catch(() => {})
  }, [])

  const copyText = (text: string, key: string, label: string) => {
    navigator.clipboard?.writeText(text).catch(() => {})
    setCopiedKey(key)
    onToast(`已复制${label}`)
    window.setTimeout(() => setCopiedKey(''), 1600)
  }

  const handleToggleAutoUpdate = async () => {
    const next = !(status?.auto_update ?? updateInfo?.auto_update ?? false)
    setSavingPref(true)
    try {
      const res = await api.setUpdaterPrefs(next)
      setStatus((prev) => (prev ? { ...prev, auto_update: res.auto_update } : prev))
      if (updateInfo) onUpdateInfoChange({ ...updateInfo, auto_update: res.auto_update })
      onToast(res.auto_update ? '已开启启动时自动拉取并静默覆盖更新' : '已切换为手动确认更新')
    } catch (err: any) {
      onToast(err.message || '保存设置失败', true)
    } finally {
      setSavingPref(false)
    }
  }

  const handleCheck = async () => {
    setChecking(true)
    try {
      const res = await api.checkUpdate(true)
      onUpdateInfoChange(res)
      if (res.error) onToast(res.error, true)
      else if (res.has_update) onToast(`发现新版本 v${res.latest_version}，点击打开更新中心即可升级`)
      else onToast(`当前已是最新版本 v${res.current_version}`)
    } catch (err: any) {
      onToast(err.message || '检查更新失败', true)
    } finally {
      setChecking(false)
    }
  }

  const currentVer = updateInfo?.current_version || status?.current_version || extInfo?.version || '3.0.0'
  const autoOn = Boolean(status?.auto_update ?? updateInfo?.auto_update)

  return (
    <div className="flex h-full flex-col overflow-y-auto px-7 py-6">
      <div className="mx-auto w-full max-w-6xl space-y-6 pb-8">
        {/* 顶眉 */}
        <div className="flex flex-wrap items-end justify-between gap-4 border-b border-line pb-4">
          <div>
            <h1 className="text-2xl font-semibold tracking-tight text-white">扩展与更新中心</h1>
            <p className="mt-1 text-xs text-gray-400">
              标准 MCP 外部智能体协议、原生命令行 `xingmu` 工具，以及全站唯一的零数据覆盖更新中心
            </p>
          </div>
          <a
            href="/api/download/source"
            download
            className="inline-flex items-center gap-1.5 rounded-full border border-line bg-white/[0.04] px-4 py-2 text-xs font-medium text-gray-200 transition hover:border-lineLight hover:text-white"
          >
            <Download className="h-3.5 w-3.5" /> 下载 Win / macOS 双版开箱包
          </a>
        </div>

        <div className="grid grid-cols-1 gap-5 lg:grid-cols-2">
          {/* 左：MCP 标准协议工具集 */}
          <section className="glass-card flex flex-col gap-4 rounded-2xl p-5">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2">
                <Code2 className="h-4 w-4 text-sky-400" />
                <div>
                  <h2 className="text-sm font-semibold text-white">MCP 协议工具集</h2>
                  <p className="text-xs text-gray-400">外部智能体可直接接入调用星幕工坊的 9 项标准能力</p>
                </div>
              </div>
              <span className="rounded-full border border-line bg-white/[0.04] px-2.5 py-0.5 font-mono text-xs text-gray-300">
                {extInfo?.tools.length || 9} 项就绪
              </span>
            </div>

            <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
              {(extInfo?.tools || []).map((t) => (
                <div key={t.name} className="rounded-xl border border-line bg-white/[0.03] px-3 py-2 text-xs">
                  <div className="font-mono font-semibold text-white">{t.name}</div>
                  <div className="mt-0.5 text-gray-400">{t.desc}</div>
                </div>
              ))}
            </div>

            <div className="mt-auto space-y-2 pt-2">
              <div className="flex items-center justify-between text-xs">
                <span className="font-mono text-gray-400">mcp_config.json</span>
                <button
                  onClick={() => copyText(extInfo?.mcp_config_json || '', 'mcp', ' MCP 配置 JSON')}
                  className="inline-flex items-center gap-1 rounded-lg border border-line bg-white/[0.04] px-2.5 py-1 text-gray-200 transition hover:border-lineLight hover:text-white"
                >
                  {copiedKey === 'mcp' ? <Check className="h-3.5 w-3.5 text-emerald-400" /> : <Copy className="h-3.5 w-3.5" />}
                  {copiedKey === 'mcp' ? '已复制' : '复制配置'}
                </button>
              </div>
              <pre className="overflow-x-auto rounded-xl border border-line bg-[#08090c] p-3.5 font-mono text-xs leading-relaxed text-gray-200">
                {extInfo?.mcp_config_json || '正在加载本机 MCP 配置...'}
              </pre>
            </div>
          </section>

          {/* 右：CLI 工具 + 唯一更新中心 */}
          <div className="flex flex-col gap-5">
            <section className="glass-card space-y-3.5 rounded-2xl p-5">
              <div className="flex items-center gap-2">
                <Terminal className="h-4 w-4 text-teal-400" />
                <div>
                  <h2 className="text-sm font-semibold text-white">命令行工具 `xingmu`</h2>
                  <p className="text-xs text-gray-400">点击任意命令即可复制，支持 Windows 与 macOS</p>
                </div>
              </div>
              <div className="space-y-1.5 text-xs">
                {CLI_EXAMPLES.map((item) => (
                  <button
                    key={item.cmd}
                    onClick={() => copyText(item.cmd, item.cmd, `命令：${item.cmd}`)}
                    className="flex w-full items-center justify-between gap-3 rounded-xl border border-line bg-white/[0.03] px-3 py-2 text-left transition hover:border-lineLight hover:bg-white/[0.06]"
                  >
                    <div className="min-w-0">
                      <div className="truncate font-mono font-medium text-white">{item.cmd}</div>
                      <div className="text-gray-400">{item.desc}</div>
                    </div>
                    {copiedKey === item.cmd ? (
                      <Check className="h-3.5 w-3.5 shrink-0 text-emerald-400" />
                    ) : (
                      <Copy className="h-3.5 w-3.5 shrink-0 text-gray-400" />
                    )}
                  </button>
                ))}
              </div>
            </section>

            <section className="glass-card mt-auto space-y-4 rounded-2xl p-5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <ArrowUpCircle className="h-4 w-4 text-emerald-400" />
                  <h2 className="text-sm font-semibold text-white">软件更新中心（唯一入口）</h2>
                </div>
                <span className="rounded-full border border-line bg-white/[0.04] px-2.5 py-0.5 font-mono text-xs text-gray-200">
                  当前 v{currentVer}
                </span>
              </div>

              <div className="rounded-xl border border-emerald-400/25 bg-emerald-500/[0.07] p-3 text-xs">
                <div className="flex items-center gap-1.5 font-semibold text-emerald-300">
                  <ShieldCheck className="h-4 w-4" /> 纯覆盖无损升级 · 自动备份数据库
                </div>
                <p className="mt-1.5 leading-relaxed text-gray-300">
                  更新仅覆盖程序代码与界面，严格保留 <span className="font-mono">backend/data/</span>、<span className="font-mono">studio.db</span>、<span className="font-mono">storage/</span> 与 <span className="font-mono">.env</span>。
                </p>
              </div>

              <label className="flex cursor-pointer items-center justify-between gap-3 rounded-xl border border-line bg-white/[0.03] px-3.5 py-2.5 text-xs">
                <div>
                  <div className="font-medium text-white">启动时自动拉取并静默覆盖更新</div>
                  <div className="mt-0.5 text-gray-400">开启后检测到新版本会自动备份资料、覆盖升级并无黑框重启</div>
                </div>
                <input
                  type="checkbox"
                  checked={autoOn}
                  disabled={savingPref}
                  onChange={handleToggleAutoUpdate}
                  className="h-4 w-4 accent-emerald-400"
                />
              </label>

              <div className="flex flex-wrap items-center justify-between gap-2 pt-1 text-xs">
                <button
                  onClick={handleCheck}
                  disabled={checking}
                  className="inline-flex items-center gap-1.5 rounded-full border border-line bg-white/[0.04] px-3.5 py-2 text-gray-200 transition hover:border-lineLight hover:text-white disabled:opacity-50"
                >
                  <RefreshCw className={`h-3.5 w-3.5 ${checking ? 'animate-spin' : ''}`} />
                  {checking ? '检查中...' : '立即检查新版本'}
                </button>
                <button
                  onClick={onOpenUpdateModal}
                  className="btn-aurora inline-flex items-center gap-1.5 rounded-full px-4 py-2 font-semibold"
                >
                  <ArrowUpCircle className="h-3.5 w-3.5" />
                  {updateInfo?.has_update ? `查看并升级 v${updateInfo.latest_version}` : '打开更新详情'}
                </button>
              </div>
            </section>
          </div>
        </div>
      </div>
    </div>
  )
}
