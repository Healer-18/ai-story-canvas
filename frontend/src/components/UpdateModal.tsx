import React, { useEffect, useState } from 'react'
import {
  AlertCircle,
  ArrowUpCircle,
  CheckCircle2,
  ExternalLink,
  Loader2,
  RefreshCw,
  ShieldCheck,
  X,
} from 'lucide-react'
import { api } from '../api'
import type { UpdateCheckInfo, UpdateStatusInfo } from '../types'

interface Props {
  open: boolean
  onClose: () => void
  info: UpdateCheckInfo | null
  onInfoChange: (next: UpdateCheckInfo) => void
  onToast: (text: string, isErr?: boolean) => void
}

export const UpdateModal: React.FC<Props> = ({ open, onClose, info, onInfoChange, onToast }) => {
  const [status, setStatus] = useState<UpdateStatusInfo | null>(null)
  const [checking, setChecking] = useState(false)
  const [phase, setPhase] = useState<'idle' | 'applying' | 'restarting' | 'done' | 'error'>('idle')
  const [progressText, setProgressText] = useState('')
  const [errorText, setErrorText] = useState('')

  useEffect(() => {
    if (!open) return
    setPhase('idle')
    setProgressText('')
    setErrorText('')
    api.getUpdaterStatus().then(setStatus).catch(() => {})
    if (!info) {
      handleCheck(false)
    }
  }, [open])

  if (!open) return null

  const handleCheck = async (force = true) => {
    setChecking(true)
    setErrorText('')
    try {
      const res = await api.checkUpdate(force)
      onInfoChange(res)
      if (force) {
        if (res.error) onToast(res.error, true)
        else if (res.has_update) onToast(`发现新版本 v${res.latest_version}，可一键覆盖更新`)
        else onToast(`当前已是最新版本（v${res.current_version}）`)
      }
    } catch (err: any) {
      setErrorText(err.message || '检查更新失败')
    } finally {
      setChecking(false)
    }
  }

  const handleApply = async () => {
    setPhase('applying')
    setErrorText('')
    setProgressText('正在备份数据库、下载最新程序包并执行安全覆盖更新...')
    try {
      const res = await api.applyUpdate(info?.download_url || undefined)
      setPhase('restarting')
      setProgressText(`已更新 ${res.updated_files} 个程序文件，全部资料与密钥原样保留，正在平滑重启服务...`)

      // 轮询等待新服务启动完毕后自动强刷页面
      let recovered = false
      for (let i = 0; i < 30; i++) {
        await new Promise((r) => window.setTimeout(r, 1500))
        try {
          const h = await api.health()
          if (h.status === 'ok') {
            recovered = true
            break
          }
        } catch {
          // 服务重启瞬间短暂断连属于正常现象
        }
      }

      if (recovered) {
        setPhase('done')
        setProgressText(`已成功升级至 v${res.new_version}，即将自动刷新界面...`)
        window.setTimeout(() => {
          window.location.replace(`/?v=${Date.now()}`)
        }, 900)
      } else {
        setPhase('done')
        setProgressText('文件覆盖已完成！若页面未自动恢复，请重新双击桌面「星幕工坊」启动图标。')
      }
    } catch (err: any) {
      setPhase('error')
      setErrorText(err.message || '覆盖更新失败（你的资料未受影响）')
    }
  }

  const currentVer = info?.current_version || status?.current_version || '3.0.0'
  const latestVer = info?.latest_version || currentVer
  const hasUpdate = Boolean(info?.has_update)
  const busy = phase === 'applying' || phase === 'restarting'
  const autoOn = Boolean(status?.auto_update ?? info?.auto_update)

  const handleToggleAuto = async () => {
    try {
      const res = await api.setUpdaterPrefs(!autoOn)
      setStatus((prev) => (prev ? { ...prev, auto_update: res.auto_update } : prev))
      if (info) onInfoChange({ ...info, auto_update: res.auto_update })
      onToast(res.auto_update ? '已开启自动拉取静默更新' : '已切换为手动确认更新')
    } catch (err: any) {
      onToast(err.message || '保存失败', true)
    }
  }

  return (
    <div className="fixed inset-0 z-[65] flex items-center justify-center bg-black/75 p-4 backdrop-blur-md">
      <div className="glass-card w-full max-w-xl animate-modalIn overflow-hidden rounded-3xl shadow-2xl">
        {/* 顶栏 */}
        <div className="flex items-center justify-between border-b border-line px-6 py-4">
          <div className="flex items-center gap-2.5">
            <div className="flex h-9 w-9 items-center justify-center rounded-2xl bg-gradient-to-br from-teal-500/20 via-sky-500/20 to-violet-500/20 text-teal-400 ring-1 ring-sky-400/30">
              <ArrowUpCircle className="h-5 w-5" />
            </div>
            <div>
              <h3 className="text-base font-semibold text-white">软件更新中心 · 纯覆盖无损升级</h3>
              <p className="text-[11px] text-gray-400">更新时只覆盖程序代码与界面，绝不修改你的任何个人资料</p>
            </div>
          </div>
          <button
            onClick={onClose}
            disabled={busy}
            className="rounded-xl p-1.5 text-gray-400 transition hover:bg-white/[0.08] hover:text-white disabled:opacity-40"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="space-y-4 p-6 text-xs">
          {/* 版本对比卡 */}
          <div className="grid grid-cols-2 gap-3">
            <div className="rounded-2xl border border-line bg-[#0b0e16] p-3.5">
              <div className="text-[11px] text-gray-400">当前安装版本</div>
              <div className="mt-1 font-mono text-lg font-bold text-white">v{currentVer}</div>
            </div>
            <div
              className={`rounded-2xl border p-3.5 ${
                hasUpdate ? 'border-emerald-400/45 bg-emerald-500/10' : 'border-line bg-[#0b0e16]'
              }`}
            >
              <div className="flex items-center justify-between text-[11px] text-gray-400">
                <span>官方最新版本</span>
                {hasUpdate && (
                  <span className="rounded-full bg-emerald-400 px-2 py-0.5 text-[10px] font-bold text-black">有更新</span>
                )}
              </div>
              <div className="mt-1 font-mono text-lg font-bold text-white">
                {checking ? '检测中...' : `v${latestVer}`}
              </div>
              {info?.asset_size_kb ? (
                <div className="mt-0.5 text-[10px] text-gray-400">更新包大小：{(info.asset_size_kb / 1024).toFixed(2)} MB</div>
              ) : null}
            </div>
          </div>

          {/* 资料安全保护承诺卡 */}
          <div className="rounded-2xl border border-emerald-400/30 bg-emerald-500/[0.07] p-3.5">
            <div className="flex items-center gap-1.5 font-semibold text-emerald-300">
              <ShieldCheck className="h-4 w-4 shrink-0" /> 资料 100% 安全保护机制（已开启）
            </div>
            <ul className="mt-2 space-y-1 text-[11px] leading-relaxed text-gray-300">
              {(
                status?.protected_data || [
                  'backend/data/studio.db（全部项目、分镜、API 密钥、公共素材库）',
                  'backend/data/storage（全部生成的图片、视频、配音与成片）',
                  'backend/.env（你的本地环境与代理设置）',
                ]
              ).map((item) => (
                <li key={item}>• 永不覆盖：{item}</li>
              ))}
              <li>• 双保险策略：每次更新前自动备份一份数据库至本地 `backend/data/backups/`（保留最近 5 份）。</li>
            </ul>
            {status?.backups && status.backups.length > 0 && (
              <div className="mt-2 border-t border-emerald-400/15 pt-2 text-[10px] text-gray-400">
                最近自动备份：{status.backups[0].name}（{status.backups[0].size_kb} KB）
              </div>
            )}
          </div>

          {/* 自动更新偏好开关 */}
          <label className="flex cursor-pointer items-center justify-between gap-3 rounded-2xl border border-line bg-white/[0.03] px-4 py-3 text-xs">
            <div>
              <div className="font-medium text-white">启动时自动拉取并静默覆盖更新</div>
              <div className="mt-0.5 text-[11px] text-gray-400">自动备份数据库、保留全部资料与密钥，完成后无黑框自动重启</div>
            </div>
            <input
              type="checkbox"
              checked={autoOn}
              disabled={busy}
              onChange={handleToggleAuto}
              className="h-4 w-4 accent-emerald-400"
            />
          </label>

          {/* 更新说明 */}
          {info?.release_notes && (
            <div className="rounded-2xl border border-line bg-[#090c14] p-3.5">
              <div className="mb-1.5 font-semibold text-white">
                {info.release_name || `v${latestVer}`} 更新内容
              </div>
              <pre className="max-h-36 overflow-y-auto whitespace-pre-wrap font-sans text-[11px] leading-relaxed text-gray-300">
                {info.release_notes}
              </pre>
            </div>
          )}

          {/* 错误或检查失败提示 */}
          {(info?.error || errorText) && (
            <div className="flex items-start gap-2 rounded-2xl border border-red-400/35 bg-red-500/10 p-3 text-[11px] text-red-200">
              <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-red-400" />
              <div className="break-words">{errorText || info?.error}</div>
            </div>
          )}

          {/* 进度或成功状态 */}
          {(busy || phase === 'done') && (
            <div className="flex items-center gap-2.5 rounded-2xl border border-sky-400/35 bg-sky-500/10 p-3 text-sky-100">
              {phase === 'done' ? (
                <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-400" />
              ) : (
                <Loader2 className="h-4 w-4 shrink-0 animate-spin text-sky-400" />
              )}
              <span className="leading-relaxed">{progressText}</span>
            </div>
          )}

          {/* 底部操作按钮 */}
          <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
            <div className="flex items-center gap-2">
              <button
                onClick={() => handleCheck(true)}
                disabled={checking || busy}
                className="inline-flex items-center gap-1.5 rounded-xl border border-line bg-white/[0.05] px-3.5 py-2 text-xs text-gray-200 transition hover:bg-white/[0.1] disabled:opacity-50"
              >
                <RefreshCw className={`h-3.5 w-3.5 ${checking ? 'animate-spin' : ''}`} />
                {checking ? '检查中...' : '重新检查更新'}
              </button>
              {info?.release_url && (
                <a
                  href={info.release_url}
                  target="_blank"
                  rel="noreferrer"
                  className="inline-flex items-center gap-1 rounded-xl border border-line bg-white/[0.03] px-3 py-2 text-xs text-gray-300 transition hover:text-white"
                >
                  <ExternalLink className="h-3.5 w-3.5" /> 前往 GitHub 下载
                </a>
              )}
            </div>

            {hasUpdate ? (
              <button
                onClick={handleApply}
                disabled={busy || checking}
                className="btn-aurora inline-flex items-center gap-1.5 rounded-xl px-4 py-2 text-xs font-semibold"
              >
                {busy ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <ArrowUpCircle className="h-3.5 w-3.5" />}
                {busy ? '正在覆盖更新...' : `一键覆盖升级到 v${latestVer}`}
              </button>
            ) : (
              <button
                onClick={onClose}
                disabled={busy}
                className="rounded-xl border border-line bg-white/[0.08] px-4 py-2 text-xs font-medium text-white transition hover:bg-white/[0.14]"
              >
                已是最新版
              </button>
            )}
          </div>
        </div>
      </div>
    </div>
  )
}
