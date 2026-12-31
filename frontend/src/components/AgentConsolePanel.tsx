import React, { useCallback, useEffect, useState } from 'react'
import {
  AlertTriangle,
  CheckCircle2,
  Coins,
  Loader2,
  Pause,
  Play,
  RefreshCw,
  ShieldCheck,
  Sparkles,
  Square,
  XCircle,
} from 'lucide-react'
import { api } from '../api'
import type { AgentSummary, JobRun, QcReport } from '../types'

interface Props {
  projectId: number
  onUpdated: () => Promise<void>
  onToast: (t: string, isErr?: boolean) => void
}

const JOB_STATUS_LABEL: Record<string, string> = {
  queued: '排队中',
  running: '执行中',
  paused: '已暂停',
  completed: '已完成',
  failed: '失败',
  cancelled: '已取消',
  awaiting_confirm: '待确认费用',
}

export const AgentConsolePanel: React.FC<Props> = ({ projectId, onUpdated, onToast }) => {
  const [prompt, setPrompt] = useState('')
  const [budget, setBudget] = useState('20')
  const [busy, setBusy] = useState(false)
  const [summary, setSummary] = useState<AgentSummary | null>(null)
  const [qc, setQc] = useState<QcReport | null>(null)
  const [awaitingInfo, setAwaitingInfo] = useState<{ cost: number; limit: number; msg: string } | null>(null)

  const loadSummary = useCallback(async () => {
    try {
      const s = await api.getAgentSummary(projectId)
      setSummary(s)
      if (s.qc_report && s.qc_report.checked_at) {
        setQc(s.qc_report)
      }
    } catch {
      // 忽略偶发刷新异常
    }
  }, [projectId])

  useEffect(() => {
    void loadSummary()
  }, [loadSummary])

  // 若存在运行中任务，每 2 秒自动刷新一次进度
  const hasRunning = (summary?.jobs || []).some((j) => j.status === 'running' || j.status === 'queued')
  useEffect(() => {
    if (!hasRunning) return
    const timer = window.setInterval(() => {
      void loadSummary()
    }, 2000)
    return () => window.clearInterval(timer)
  }, [hasRunning, loadSummary])

  const runAutopilot = async (confirmOverLimit = false) => {
    const text = prompt.trim()
    if (!text) {
      onToast('先写一句想拍的剧情或创意吧', true)
      return
    }
    setBusy(true)
    setAwaitingInfo(null)
    try {
      const res = await api.agentAutopilot({
        prompt: text,
        cost_limit_cny: Number(budget) || 20,
        confirm_over_limit: confirmOverLimit,
      })
      if (res.status === 'awaiting_confirm' && res.estimate) {
        setAwaitingInfo({
          cost: res.estimate.estimated_cost_cny,
          limit: res.estimate.cost_limit_cny,
          msg: res.message || '预估费用超过设定上限，请确认后继续',
        })
        onToast('预估花费超过预算上限，已暂停等你确认', true)
        return
      }
      if (res.qc) setQc(res.qc)
      await loadSummary()
      await onUpdated()
      onToast('一句话全自动完成：建流 → 生成 → 导出 → 验收！')
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : '全自动执行失败'
      onToast(msg, true)
    } finally {
      setBusy(false)
    }
  }

  const handleSchedule = async () => {
    setBusy(true)
    try {
      const job = await api.agentSchedule({
        project_id: projectId,
        target: 'all',
        only_missing: true,
        cost_limit_cny: Number(budget) || 20,
      })
      await loadSummary()
      if (job.status === 'awaiting_confirm') {
        onToast(`预估花费 ¥${job.estimated_cost_cny} 超过上限 ¥${job.cost_limit_cny}，请在任务列表中确认继续`, true)
      } else {
        onToast(`已提交后台任务 ${job.id}`)
      }
    } catch (err: unknown) {
      onToast(err instanceof Error ? err.message : '调度失败', true)
    } finally {
      setBusy(false)
    }
  }

  const handleVerify = async () => {
    setBusy(true)
    try {
      const report = await api.agentVerify(projectId)
      setQc(report)
      await loadSummary()
      await onUpdated()
      onToast(`验收完成：通过 ${report.summary.pass} / 警告 ${report.summary.warn} / 失败 ${report.summary.fail}`)
    } catch (err: unknown) {
      onToast(err instanceof Error ? err.message : '验收失败', true)
    } finally {
      setBusy(false)
    }
  }

  const handleRetryQc = async () => {
    setBusy(true)
    try {
      const job = await api.qcRetryFailed(projectId)
      await loadSummary()
      onToast(`已创建重跑任务：${job.id}`)
    } catch (err: unknown) {
      onToast(err instanceof Error ? err.message : '重跑失败', true)
    } finally {
      setBusy(false)
    }
  }

  const handleJobAction = async (job: JobRun, action: 'pause' | 'cancel' | 'resume', confirmOver = false) => {
    try {
      if (action === 'cancel') await api.cancelJob(job.id)
      else if (action === 'pause') await api.pauseJob(job.id)
      else await api.resumeJob(job.id, confirmOver)
      await loadSummary()
      onToast(`任务已${action === 'cancel' ? '取消' : action === 'pause' ? '暂停' : '恢复续跑'}`)
    } catch (err: unknown) {
      onToast(err instanceof Error ? err.message : '操作失败', true)
    }
  }

  const activeJob = summary?.jobs?.[0]

  return (
    <div className="flex min-h-0 flex-1 flex-col gap-3 overflow-y-auto p-3.5 text-xs">
      {/* 一句话全自动派活 */}
      <div className="rounded-2xl border border-line bg-white/[0.03] p-3">
        <div className="mb-1.5 flex items-center justify-between">
          <span className="inline-flex items-center gap-1.5 font-semibold text-white">
            <Sparkles className="h-3.5 w-3.5 text-sky-400" /> 一句话全自动出片
          </span>
          <span className="text-[10px] text-gray-400">建流→生成→导出→验收</span>
        </div>
        <textarea
          rows={3}
          value={prompt}
          onChange={(e) => setPrompt(e.target.value)}
          placeholder="例如：雨夜仓库里主角亮出真实提单反转的 3 镜悬疑短剧..."
          className="w-full rounded-xl border border-line bg-[#0b0e16] p-2 text-xs text-white outline-none focus:border-sky-400/60"
        />
        <div className="mt-2 flex items-center gap-2">
          <label className="inline-flex items-center gap-1 text-[10px] text-gray-400">
            <Coins className="h-3 w-3 text-amber-400" /> 预算上限¥
            <input
              type="number"
              min={0}
              step={1}
              value={budget}
              onChange={(e) => setBudget(e.target.value)}
              className="w-14 rounded-lg border border-line bg-[#0b0e16] px-1.5 py-0.5 text-[11px] text-white outline-none"
            />
          </label>
          <button
            disabled={busy}
            onClick={() => void runAutopilot(false)}
            className="btn-aurora ml-auto inline-flex items-center gap-1 rounded-full px-3.5 py-1.5 text-[11px] font-semibold disabled:opacity-50"
          >
            {busy ? <Loader2 className="h-3 w-3 animate-spin" /> : <Play className="h-3 w-3 fill-current" />}
            {busy ? '执行中...' : '全自动跑完'}
          </button>
        </div>

        {awaitingInfo && (
          <div className="mt-2 rounded-xl border border-amber-400/40 bg-amber-500/10 p-2 text-[11px] text-amber-200">
            <div>{awaitingInfo.msg}</div>
            <button
              onClick={() => void runAutopilot(true)}
              className="mt-1.5 rounded-lg bg-amber-400 px-2.5 py-1 font-semibold text-black"
            >
              已知晓（预估 ¥{awaitingInfo.cost}），确认继续
            </button>
          </div>
        )}
      </div>

      {/* 快捷调度与验收 */}
      <div className="grid grid-cols-2 gap-2">
        <button
          disabled={busy}
          onClick={() => void handleSchedule()}
          className="inline-flex items-center justify-center gap-1 rounded-xl border border-line bg-white/[0.04] py-2 text-[11px] font-medium text-gray-200 hover:border-lineLight disabled:opacity-50"
        >
          <Play className="h-3 w-3 text-sky-400" /> 后台补齐缺失
        </button>
        <button
          disabled={busy}
          onClick={() => void handleVerify()}
          className="inline-flex items-center justify-center gap-1 rounded-xl border border-line bg-white/[0.04] py-2 text-[11px] font-medium text-gray-200 hover:border-lineLight disabled:opacity-50"
        >
          <ShieldCheck className="h-3 w-3 text-emerald-400" /> 逐镜抽帧验收
        </button>
      </div>

      {/* 费用与进度简报 */}
      {summary && (
        <div className="grid grid-cols-3 gap-1.5 rounded-2xl border border-line bg-white/[0.02] p-2.5 text-center text-[10px]">
          <div>
            <div className="text-gray-400">资产就绪</div>
            <div className="mt-0.5 text-xs font-semibold text-white">
              {summary.assets_done}/{summary.assets_total}
            </div>
          </div>
          <div>
            <div className="text-gray-400">累计调用</div>
            <div className="mt-0.5 text-xs font-semibold text-white">
              {summary.cost_summary.total_calls} 次
            </div>
          </div>
          <div>
            <div className="text-gray-400">估算花费</div>
            <div className="mt-0.5 text-xs font-semibold text-emerald-400">
              ¥{summary.cost_summary.total_cost_cny.toFixed(2)}
            </div>
          </div>
        </div>
      )}

      {/* 最新任务进度与控制 */}
      {activeJob && (
        <div className="space-y-2 rounded-2xl border border-line bg-white/[0.03] p-3">
          <div className="flex items-center justify-between">
            <span className="truncate font-semibold text-white">{activeJob.title}</span>
            <span className="rounded-full bg-white/[0.08] px-2 py-0.5 text-[10px] text-gray-300">
              {JOB_STATUS_LABEL[activeJob.status] || activeJob.status}
            </span>
          </div>
          <div className="h-1.5 overflow-hidden rounded-full bg-white/[0.08]">
            <div className="h-full rounded-full bg-sky-400 transition-all" style={{ width: `${activeJob.progress_pct}%` }} />
          </div>
          <div className="text-[11px] text-gray-400">{activeJob.current_step}</div>
          {activeJob.error_message && <div className="rounded-lg bg-red-500/10 p-1.5 text-[10px] text-red-300">{activeJob.error_message}</div>}
          <div className="flex items-center gap-1.5">
            {activeJob.status === 'running' && (
              <>
                <button
                  onClick={() => void handleJobAction(activeJob, 'pause')}
                  className="inline-flex items-center gap-1 rounded-lg border border-line px-2 py-1 text-[10px] text-gray-300 hover:text-white"
                >
                  <Pause className="h-3 w-3" /> 暂停
                </button>
                <button
                  onClick={() => void handleJobAction(activeJob, 'cancel')}
                  className="inline-flex items-center gap-1 rounded-lg border border-red-400/30 px-2 py-1 text-[10px] text-red-300 hover:bg-red-500/15"
                >
                  <Square className="h-3 w-3" /> 取消
                </button>
              </>
            )}
            {(activeJob.status === 'paused' || activeJob.status === 'failed' || activeJob.status === 'awaiting_confirm') && (
              <button
                onClick={() => void handleJobAction(activeJob, 'resume', activeJob.status === 'awaiting_confirm')}
                className="inline-flex items-center gap-1 rounded-lg bg-sky-500/20 px-2.5 py-1 text-[10px] font-semibold text-sky-300"
              >
                <RefreshCw className="h-3 w-3" /> 断点续跑
              </button>
            )}
          </div>
        </div>
      )}

      {/* 逐镜验收结果 & 抽帧接触表 */}
      {qc && (
        <div className="space-y-2 rounded-2xl border border-line bg-white/[0.03] p-3">
          <div className="flex items-center justify-between">
            <span className="font-semibold text-white">验收报告</span>
            <span className="text-[10px] text-gray-400">{qc.checked_at}</span>
          </div>
          <div className="flex items-center gap-3 text-[11px]">
            <span className="inline-flex items-center gap-1 text-emerald-400">
              <CheckCircle2 className="h-3 w-3" /> 通过 {qc.summary.pass}
            </span>
            <span className="inline-flex items-center gap-1 text-amber-400">
              <AlertTriangle className="h-3 w-3" /> 警告 {qc.summary.warn}
            </span>
            <span className="inline-flex items-center gap-1 text-red-400">
              <XCircle className="h-3 w-3" /> 失败 {qc.summary.fail}
            </span>
          </div>
          {qc.contact_sheet_url && (
            <a href={qc.contact_sheet_url} target="_blank" rel="noreferrer" className="block overflow-hidden rounded-xl border border-line">
              <img src={qc.contact_sheet_url} alt="抽帧接触表" className="w-full object-cover" />
            </a>
          )}
          {qc.summary.fail > 0 && (
            <button
              disabled={busy}
              onClick={() => void handleRetryQc()}
              className="w-full rounded-xl bg-red-500/20 py-1.5 text-[11px] font-semibold text-red-200 hover:bg-red-500/30 disabled:opacity-50"
            >
              一键重跑 {qc.summary.fail} 个不合格镜头
            </button>
          )}
        </div>
      )}
    </div>
  )
}
