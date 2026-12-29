import React, { useEffect, useRef, useState } from 'react'
import { Camera, Check, Loader2, RotateCcw, Users, X } from 'lucide-react'

interface Props {
  open: boolean
  onClose: () => void
  onConfirm: (file: File, metaText: string) => Promise<void>
}

interface Preset {
  id: string
  label: string
  yaw: number
  pitch: number
  dist: number
  focal: number
  ax: number
  az: number
  showB: boolean
  bx: number
  bz: number
  desc: string
}

const PRESETS: Preset[] = [
  { id: 'eye', label: '平视中景', yaw: 18, pitch: 8, dist: 5.2, focal: 50, ax: 0, az: 0, showB: false, bx: 1.5, bz: -1.1, desc: '标准平视中景构图，人物居中稳重' },
  { id: 'low', label: '仰拍压迫', yaw: -22, pitch: -14, dist: 4.1, focal: 35, ax: 0.2, az: 0, showB: false, bx: 1.6, bz: -1.2, desc: '低机位仰拍广角，增强反派或主角压迫气场' },
  { id: 'high', label: '俯拍全景', yaw: 32, pitch: 34, dist: 7.4, focal: 28, ax: -0.6, az: 0.2, showB: true, bx: 1.2, bz: -0.7, desc: '高角度俯拍全景，交代空间关系与人物处境' },
  { id: 'ots', label: '过肩反打', yaw: 42, pitch: 6, dist: 4.3, focal: 50, ax: -1.0, az: 1.2, showB: true, bx: 0.9, bz: -1.0, desc: '经典双人对话过肩反打机位，前景肩部形成纵深' },
  { id: 'versus', label: '双人对峙', yaw: 4, pitch: 9, dist: 5.8, focal: 35, ax: -1.35, az: 0, showB: true, bx: 1.35, bz: 0, desc: '左右对称双人对峙构图，适合冲突摊牌戏' },
]

type Vec3 = [number, number, number]

export const Director3DModal: React.FC<Props> = ({ open, onClose, onConfirm }) => {
  const canvasRef = useRef<HTMLCanvasElement | null>(null)
  const dragRef = useRef<{ active: boolean; x: number; y: number }>({ active: false, x: 0, y: 0 })

  const [yaw, setYaw] = useState(18)
  const [pitch, setPitch] = useState(8)
  const [dist, setDist] = useState(5.2)
  const [focal, setFocal] = useState(50)
  const [ax, setAx] = useState(0)
  const [az, setAz] = useState(0)
  const [showB, setShowB] = useState(true)
  const [bx, setBx] = useState(1.35)
  const [bz, setBz] = useState(-0.7)
  const [ratio, setRatio] = useState<'9:16' | '16:9'>('9:16')
  const [activePreset, setActivePreset] = useState('ots')
  const [busy, setBusy] = useState(false)

  const applyPreset = (p: Preset) => {
    setActivePreset(p.id)
    setYaw(p.yaw)
    setPitch(p.pitch)
    setDist(p.dist)
    setFocal(p.focal)
    setAx(p.ax)
    setAz(p.az)
    setShowB(p.showB)
    setBx(p.bx)
    setBz(p.bz)
  }

  useEffect(() => {
    if (!open) return
    const canvas = canvasRef.current
    if (!canvas) return
    const ctx = canvas.getContext('2d')
    if (!ctx) return

    const W = ratio === '9:16' ? 405 : 640
    const H = ratio === '9:16' ? 540 : 360
    canvas.width = W
    canvas.height = H

    // 背景深灰影棚渐变
    const bg = ctx.createLinearGradient(0, 0, 0, H)
    bg.addColorStop(0, '#0c1220')
    bg.addColorStop(0.58, '#131b2c')
    bg.addColorStop(1, '#090d16')
    ctx.fillStyle = bg
    ctx.fillRect(0, 0, W, H)

    const yawRad = (yaw * Math.PI) / 180
    const pitchRad = (pitch * Math.PI) / 180
    const targetY = 1.05
    const camX = dist * Math.cos(pitchRad) * Math.sin(yawRad)
    const camY = targetY + dist * Math.sin(pitchRad)
    const camZ = dist * Math.cos(pitchRad) * Math.cos(yawRad)

    // 相机坐标系基底
    const fLen = Math.hypot(0 - camX, targetY - camY, 0 - camZ) || 1
    const fwd: Vec3 = [-camX / fLen, (targetY - camY) / fLen, -camZ / fLen]
    const up0: Vec3 = [0, 1, 0]
    const cross = (a: Vec3, b: Vec3): Vec3 => [
      a[1] * b[2] - a[2] * b[1],
      a[2] * b[0] - a[0] * b[2],
      a[0] * b[1] - a[1] * b[0],
    ]
    const norm = (v: Vec3): Vec3 => {
      const l = Math.hypot(v[0], v[1], v[2]) || 1
      return [v[0] / l, v[1] / l, v[2] / l]
    }
    const right = norm(cross(fwd, up0))
    const up = cross(right, fwd)
    const scale = (focal / 36) * Math.min(W, H) * 0.92

    const project = (pt: Vec3): { x: number; y: number; z: number } | null => {
      const dx = pt[0] - camX
      const dy = pt[1] - camY
      const dz = pt[2] - camZ
      const cx = dx * right[0] + dy * right[1] + dz * right[2]
      const cy = dx * up[0] + dy * up[1] + dz * up[2]
      const cz = dx * fwd[0] + dy * fwd[1] + dz * fwd[2]
      if (cz <= 0.25) return null
      return {
        x: W / 2 + (cx / cz) * scale,
        y: H / 2 - (cy / cz) * scale,
        z: cz,
      }
    }

    const drawSeg = (a: Vec3, b: Vec3, color: string, width = 1.2) => {
      const pa = project(a)
      const pb = project(b)
      if (!pa || !pb) return
      ctx.beginPath()
      ctx.moveTo(pa.x, pa.y)
      ctx.lineTo(pb.x, pb.y)
      ctx.strokeStyle = color
      ctx.lineWidth = width
      ctx.stroke()
    }

    // 地面 3D 透视网格
    for (let i = -5; i <= 5; i++) {
      const c = i === 0 ? 'rgba(56,189,248,0.45)' : 'rgba(148,163,184,0.18)'
      drawSeg([i, 0, -5], [i, 0, 5], c, i === 0 ? 1.4 : 1)
      drawSeg([-5, 0, i], [5, 0, i], c, i === 0 ? 1.4 : 1)
    }

    // 绘制 3D 素模人偶（头、躯干、四肢、脚底阴影圈）
    const drawMannequin = (mx: number, mz: number, color: string, label: string) => {
      const base = project([mx, 0, mz])
      const hip = project([mx, 0.92, mz])
      const chest = project([mx, 1.42, mz])
      const head = project([mx, 1.66, mz])
      if (!base || !hip || !chest || !head) return

      const rScale = Math.max(6, Math.min(48, (0.28 / head.z) * scale))

      // 地面定位椭圆
      ctx.save()
      ctx.beginPath()
      ctx.ellipse(base.x, base.y, rScale * 1.45, rScale * 0.45, 0, 0, Math.PI * 2)
      ctx.fillStyle = 'rgba(0,0,0,0.45)'
      ctx.fill()
      ctx.strokeStyle = color
      ctx.lineWidth = 1.2
      ctx.stroke()
      ctx.restore()

      // 骨骼与立体剪影
      const bodyW = rScale * 1.15
      ctx.lineCap = 'round'
      drawSeg([mx - 0.14, 0, mz], [mx - 0.12, 0.92, mz], color, Math.max(4, bodyW * 0.42))
      drawSeg([mx + 0.14, 0, mz], [mx + 0.12, 0.92, mz], color, Math.max(4, bodyW * 0.42))
      drawSeg([mx, 0.92, mz], [mx, 1.46, mz], color, Math.max(8, bodyW * 1.05))
      drawSeg([mx - 0.34, 1.38, mz], [mx + 0.34, 1.38, mz], color, Math.max(5, bodyW * 0.42))
      drawSeg([mx - 0.34, 1.38, mz], [mx - 0.38, 0.88, mz], color, Math.max(3.5, bodyW * 0.34))
      drawSeg([mx + 0.34, 1.38, mz], [mx + 0.38, 0.88, mz], color, Math.max(3.5, bodyW * 0.34))

      // 头部球体高光
      const grad = ctx.createRadialGradient(head.x - rScale * 0.25, head.y - rScale * 0.25, rScale * 0.1, head.x, head.y, rScale * 0.72)
      grad.addColorStop(0, '#ffffff')
      grad.addColorStop(0.55, color)
      grad.addColorStop(1, '#0f172a')
      ctx.beginPath()
      ctx.arc(head.x, head.y, rScale * 0.68, 0, Math.PI * 2)
      ctx.fillStyle = grad
      ctx.fill()

      // 标签
      ctx.font = 'bold 12px "Microsoft YaHei", sans-serif'
      ctx.fillStyle = '#ffffff'
      ctx.textAlign = 'center'
      ctx.fillText(label, head.x, head.y - rScale * 0.95)
    }

    // 按景深从远到近绘制人偶
    const actors = [{ x: ax, z: az, color: '#38bdf8', label: '角色 A' }]
    if (showB) actors.push({ x: bx, z: bz, color: '#f59e0b', label: '角色 B' })
    actors.sort((u, v) => {
      const du = Math.hypot(u.x - camX, u.z - camZ)
      const dv = Math.hypot(v.x - camX, v.z - camZ)
      return dv - du
    })
    for (const ac of actors) drawMannequin(ac.x, ac.z, ac.color, ac.label)

    // 电影三分线取景框叠加层
    ctx.strokeStyle = 'rgba(255,255,255,0.14)'
    ctx.lineWidth = 1
    ctx.setLineDash([4, 4])
    ctx.beginPath()
    ctx.moveTo(W / 3, 0)
    ctx.lineTo(W / 3, H)
    ctx.moveTo((2 * W) / 3, 0)
    ctx.lineTo((2 * W) / 3, H)
    ctx.moveTo(0, H / 3)
    ctx.lineTo(W, H / 3)
    ctx.moveTo(0, (2 * H) / 3)
    ctx.lineTo(W, (2 * H) / 3)
    ctx.stroke()
    ctx.setLineDash([])

    // 顶部相机取景 HUD 参数条
    const angleTag = pitch < -6 ? '仰拍' : pitch > 18 ? '俯拍' : '平视'
    ctx.fillStyle = 'rgba(5,8,15,0.68)'
    ctx.fillRect(10, 10, W - 20, 28)
    ctx.fillStyle = '#e2e8f0'
    ctx.font = '12px "Microsoft YaHei", sans-serif'
    ctx.textAlign = 'left'
    ctx.fillText(`3D 导演取景 · ${angleTag} · ${focal}mm · 环绕 ${yaw}° · 俯仰 ${pitch}°`, 18, 28)
  }, [open, yaw, pitch, dist, focal, ax, az, showB, bx, bz, ratio])

  if (!open) return null

  const angleLabel = pitch < -6 ? '低机位仰拍' : pitch > 18 ? '高机位俯拍' : '平视机位'
  const metaSummary = `3D 机位参考：${angleLabel}，镜头焦段 ${focal}mm，环绕角 ${yaw}°，俯仰角 ${pitch}°，${showB ? '双人构图' : '单人主体构图'}，请严格遵循参考图的人物透视、站位与镜头角度`

  const handleCapture = async () => {
    const canvas = canvasRef.current
    if (!canvas) return
    setBusy(true)
    try {
      const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, 'image/png'))
      if (!blob) throw new Error('无法导出 3D 取景画面')
      const file = new File([blob], `camera3d_${Date.now()}.png`, { type: 'image/png' })
      await onConfirm(file, metaSummary)
      onClose()
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="fixed inset-0 z-[60] flex items-center justify-center bg-black/80 p-4 backdrop-blur-md">
      <div className="glass-card w-full max-w-4xl animate-modalIn overflow-hidden rounded-3xl shadow-2xl">
        <div className="flex items-center justify-between border-b border-line px-6 py-4">
          <div>
            <h3 className="flex items-center gap-2 text-base font-semibold text-white">
              <Camera className="h-4 w-4 text-sky-400" /> 轻量级 3D 导演取景器（纯本地离线）
            </h3>
            <p className="text-[11px] text-gray-400">
              在画布上按住鼠标左键自由旋转机位，摆放双人站位与焦段，一键截图作为下游生图的精准构图参考
            </p>
          </div>
          <button onClick={onClose} className="rounded-xl p-1.5 text-gray-400 hover:bg-white/[0.08] hover:text-white">
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="grid grid-cols-1 gap-5 p-6 md:grid-cols-[1fr_290px]">
          {/* 左侧 3D 实时画布舞台 */}
          <div className="flex flex-col items-center justify-center gap-3">
            <div className="flex flex-wrap items-center justify-center gap-1.5">
              {PRESETS.map((p) => (
                <button
                  key={p.id}
                  onClick={() => applyPreset(p)}
                  className={`rounded-full border px-3 py-1 text-xs transition ${
                    activePreset === p.id
                      ? 'border-sky-400 bg-sky-500/20 font-semibold text-white'
                      : 'border-line bg-white/[0.04] text-gray-300 hover:text-white'
                  }`}
                >
                  {p.label}
                </button>
              ))}
              <button
                onClick={() => setRatio((r) => (r === '9:16' ? '16:9' : '9:16'))}
                className="rounded-full border border-line bg-white/[0.04] px-3 py-1 text-xs text-teal-300 hover:border-teal-400/50"
              >
                画幅：{ratio}
              </button>
            </div>

            <div className="studio-stage flex w-full items-center justify-center overflow-hidden rounded-2xl border border-line p-3">
              <canvas
                ref={canvasRef}
                onMouseDown={(e) => {
                  dragRef.current = { active: true, x: e.clientX, y: e.clientY }
                }}
                onMouseMove={(e) => {
                  if (!dragRef.current.active) return
                  const dx = e.clientX - dragRef.current.x
                  const dy = e.clientY - dragRef.current.y
                  dragRef.current = { active: true, x: e.clientX, y: e.clientY }
                  setYaw((v) => Math.max(-180, Math.min(180, Math.round(v + dx * 0.6))))
                  setPitch((v) => Math.max(-25, Math.min(60, Math.round(v + dy * 0.4))))
                }}
                onMouseUp={() => (dragRef.current.active = false)}
                onMouseLeave={() => (dragRef.current.active = false)}
                className="max-h-[400px] max-w-full cursor-grab rounded-xl border border-white/10 shadow-2xl active:cursor-grabbing"
              />
            </div>
          </div>

          {/* 右侧精密机位参数 */}
          <div className="flex flex-col justify-between gap-4 text-xs">
            <div className="space-y-3">
              <div>
                <div className="mb-1 flex justify-between text-gray-300">
                  <span>水平环绕（机位角度）</span>
                  <span className="font-mono">{yaw}°</span>
                </div>
                <input type="range" min={-180} max={180} value={yaw} onChange={(e) => setYaw(Number(e.target.value))} className="w-full accent-sky-400" />
              </div>
              <div>
                <div className="mb-1 flex justify-between text-gray-300">
                  <span>俯仰角度（仰拍 / 俯拍）</span>
                  <span className="font-mono">{pitch}°</span>
                </div>
                <input type="range" min={-25} max={60} value={pitch} onChange={(e) => setPitch(Number(e.target.value))} className="w-full accent-sky-400" />
              </div>
              <div>
                <div className="mb-1 flex justify-between text-gray-300">
                  <span>机位距离（景别远近）</span>
                  <span className="font-mono">{dist.toFixed(1)}m</span>
                </div>
                <input type="range" min={2.4} max={10} step={0.2} value={dist} onChange={(e) => setDist(Number(e.target.value))} className="w-full accent-sky-400" />
              </div>
              <div>
                <div className="mb-1 flex justify-between text-gray-300">
                  <span>镜头焦段（透视感）</span>
                  <span className="font-mono">{focal}mm</span>
                </div>
                <div className="grid grid-cols-4 gap-1">
                  {[24, 35, 50, 85].map((f) => (
                    <button
                      key={f}
                      onClick={() => setFocal(f)}
                      className={`rounded-lg border py-1 font-mono text-[11px] ${
                        focal === f ? 'border-sky-400 bg-sky-500/20 font-semibold text-white' : 'border-line bg-white/[0.03] text-gray-400'
                      }`}
                    >
                      {f}mm
                    </button>
                  ))}
                </div>
              </div>

              <div className="rounded-xl border border-line bg-[#090c14] p-3 space-y-2">
                <div className="flex items-center justify-between">
                  <span className="inline-flex items-center gap-1 font-medium text-sky-300">
                    <Users className="h-3.5 w-3.5" /> 角色站位微调
                  </span>
                  <label className="flex cursor-pointer items-center gap-1 text-[11px] text-gray-300">
                    <input type="checkbox" checked={showB} onChange={(e) => setShowB(e.target.checked)} /> 双人同框
                  </label>
                </div>
                <div>
                  <div className="flex justify-between text-[11px] text-gray-400"><span>角色 A 左右</span><span>{ax.toFixed(1)}</span></div>
                  <input type="range" min={-2.5} max={2.5} step={0.1} value={ax} onChange={(e) => setAx(Number(e.target.value))} className="w-full accent-sky-400" />
                </div>
                {showB && (
                  <>
                    <div>
                      <div className="flex justify-between text-[11px] text-gray-400"><span>角色 B 左右</span><span>{bx.toFixed(1)}</span></div>
                      <input type="range" min={-2.5} max={2.5} step={0.1} value={bx} onChange={(e) => setBx(Number(e.target.value))} className="w-full accent-amber-400" />
                    </div>
                    <div>
                      <div className="flex justify-between text-[11px] text-gray-400"><span>角色 B 前后景深</span><span>{bz.toFixed(1)}</span></div>
                      <input type="range" min={-2.5} max={2.5} step={0.1} value={bz} onChange={(e) => setBz(Number(e.target.value))} className="w-full accent-amber-400" />
                    </div>
                  </>
                )}
              </div>
            </div>

            <div className="space-y-2">
              <div className="rounded-xl border border-line bg-white/[0.03] p-2.5 text-[11px] leading-relaxed text-gray-400">
                {metaSummary}
              </div>
              <div className="flex items-center gap-2">
                <button
                  onClick={() => applyPreset(PRESETS[0])}
                  className="inline-flex items-center gap-1 rounded-xl border border-line bg-white/[0.04] px-3 py-2 text-xs text-gray-300 hover:text-white"
                >
                  <RotateCcw className="h-3.5 w-3.5" /> 重置
                </button>
                <button
                  onClick={handleCapture}
                  disabled={busy}
                  className="btn-aurora flex flex-1 items-center justify-center gap-1.5 rounded-xl py-2.5 text-xs font-semibold"
                >
                  {busy ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Check className="h-3.5 w-3.5" />}
                  {busy ? '保存中...' : '生成 3D 机位图到画布'}
                </button>
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
  )
}
