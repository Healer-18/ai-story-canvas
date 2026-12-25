import React, { useEffect, useState } from 'react'
import { Loader2 } from 'lucide-react'

export const BusyBar: React.FC = () => {
  const [jobs, setJobs] = useState(0)
  const [sec, setSec] = useState(0)

  useEffect(() => {
    const onJob = (e: Event) => setJobs((n) => Math.max(0, n + (e as CustomEvent<number>).detail))
    window.addEventListener('job', onJob)
    return () => window.removeEventListener('job', onJob)
  }, [])

  const busy = jobs > 0
  useEffect(() => {
    setSec(0)
    if (!busy) return
    const t = setInterval(() => setSec((s) => s + 1), 1000)
    return () => clearInterval(t)
  }, [busy])

  if (!busy) return null
  return (
    <div className="pointer-events-none fixed bottom-5 left-1/2 z-[60] flex -translate-x-1/2 animate-fadeIn items-center gap-2.5 whitespace-nowrap rounded-full border border-sky-400/35 bg-[#0e1320]/95 px-4 py-2 text-xs font-medium text-sky-50 shadow-[0_12px_36px_rgba(0,0,0,0.65),0_0_24px_rgba(56,189,248,0.2)] backdrop-blur-xl">
      <span className="relative flex h-4 w-4 items-center justify-center">
        <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-sky-400/40" />
        <Loader2 className="relative h-3.5 w-3.5 animate-spin text-sky-400" />
      </span>
      <span>
        正在执行生成任务，已等待 {Math.floor(sec / 60)} 分 {String(sec % 60).padStart(2, '0')} 秒，请勿关闭窗口
      </span>
    </div>
  )
}
