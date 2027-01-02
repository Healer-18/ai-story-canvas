import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import {
  AlertTriangle,
  BookmarkPlus,
  Box,
  Camera,
  Check,
  Copy,
  Layers,
  Loader2,
  Play,
  Plus,
  Redo2,
  Save,
  Sparkles,
  Square,
  Trash2,
  Undo2,
  UserPlus,
  Video,
  X,
} from 'lucide-react'
import { api } from '../api'
import type {
  Director3DCamera,
  Director3DElement,
  Director3DSceneState,
  Director3DShotDetail,
  Director3DTemplate,
} from '../types'

interface Props {
  open: boolean
  shotId?: number | null
  shots?: { id: number; order_index: number; title: string; shot_type: string }[]
  aspectRatio?: string
  onClose: () => void
  onExported?: (shotId: number) => Promise<void> | void
  onConfirm?: (file: File, metaText: string) => Promise<void>
  onToast?: (msg: string, isError?: boolean) => void
}

type Vec3 = [number, number, number]

const SHOT_SIZE_PRESETS: Record<
  Director3DCamera['shot_size'],
  { dist: number; focal: number; pitch: number; target_y: number }
> = {
  远景: { dist: 9.6, focal: 24, pitch: 12, target_y: 1.05 },
  全景: { dist: 6.4, focal: 35, pitch: 8, target_y: 0.98 },
  中景: { dist: 3.8, focal: 50, pitch: 6, target_y: 1.24 },
  近景: { dist: 2.35, focal: 68, pitch: 4, target_y: 1.46 },
  特写: { dist: 1.48, focal: 85, pitch: 2, target_y: 1.6 },
}

const MOTION_TYPES: Director3DSceneState['motion_track']['motion_type'][] = ['推', '拉', '摇', '移', '跟', '环绕', '静止']
const ACTOR_COLORS = ['#38bdf8', '#f59e0b', '#34d399', '#f472b6', '#a78bfa', '#fb7185']
const PROP_SHAPES = [
  { id: 'table', label: '长桌' },
  { id: 'chair', label: '座椅' },
  { id: 'lamp', label: '灯光/路灯' },
  { id: 'car', label: '车辆' },
  { id: 'product', label: '展示产品' },
  { id: 'podium', label: '舞台/底座' },
  { id: 'wall', label: '背景墙' },
  { id: 'pillar', label: '立柱' },
  { id: 'box', label: '立方体' },
]

const FALLBACK_STATE = (ratio: '9:16' | '16:9' = '9:16'): Director3DSceneState => ({
  version: 2,
  template: 'indoor',
  aspect_ratio: ratio,
  elements: [
    { id: 'char-1', kind: 'character', name: '主角 A', asset_id: 0, color: '#38bdf8', x: -0.75, y: 0, z: 0.15, yaw: 24, scale: 1, shape: 'mannequin' },
    { id: 'char-2', kind: 'character', name: '角色 B', asset_id: 0, color: '#f59e0b', x: 0.85, y: 0, z: -0.25, yaw: -28, scale: 1, shape: 'mannequin' },
    { id: 'prop-table', kind: 'prop', name: '长桌', asset_id: 0, color: '#94a3b8', x: 0.05, y: 0, z: 0.85, yaw: 0, scale: 1, shape: 'table' },
    { id: 'scene-wall', kind: 'scenery', name: '室内后墙', asset_id: 0, color: '#475569', x: 0, y: 0, z: -2.8, yaw: 0, scale: 1.2, shape: 'wall' },
  ],
  camera: { shot_size: '中景', yaw: 16, pitch: 8, dist: 4.6, focal: 50, target_x: 0, target_y: 1.18, target_z: 0 },
  motion_track: {
    enabled: false,
    motion_type: '推',
    start_camera: { shot_size: '中景', yaw: 16, pitch: 8, dist: 4.6, focal: 50, target_x: 0, target_y: 1.18, target_z: 0 },
    end_camera: { shot_size: '近景', yaw: 16, pitch: 5, dist: 2.5, focal: 65, target_x: 0, target_y: 1.42, target_z: 0 },
  },
  export_mode: 'both',
})

const cloneState = <T,>(v: T): T => JSON.parse(JSON.stringify(v))

function detectWebGLSupport(): boolean {
  try {
    const c = document.createElement('canvas')
    const gl = c.getContext('webgl2') || c.getContext('webgl') || c.getContext('experimental-webgl')
    return Boolean(gl)
  } catch {
    return false
  }
}

function getCameraBasis(cam: Director3DCamera) {
  const yawRad = (cam.yaw * Math.PI) / 180
  const pitchRad = (cam.pitch * Math.PI) / 180
  const camX = cam.target_x + cam.dist * Math.cos(pitchRad) * Math.sin(yawRad)
  const camY = Math.max(0.2, cam.target_y + cam.dist * Math.sin(pitchRad))
  const camZ = cam.target_z + cam.dist * Math.cos(pitchRad) * Math.cos(yawRad)

  const fx = cam.target_x - camX
  const fy = cam.target_y - camY
  const fz = cam.target_z - camZ
  const fLen = Math.hypot(fx, fy, fz) || 1
  const fwd: Vec3 = [fx / fLen, fy / fLen, fz / fLen]

  const rx = -fwd[2]
  const rz = fwd[0]
  const rLen = Math.hypot(rx, rz)
  const right: Vec3 = rLen < 1e-6 ? [1, 0, 0] : [rx / rLen, 0, rz / rLen]
  const up: Vec3 = [
    right[1] * fwd[2] - right[2] * fwd[1],
    right[2] * fwd[0] - right[0] * fwd[2],
    right[0] * fwd[1] - right[1] * fwd[0],
  ]
  return { camPos: [camX, camY, camZ] as Vec3, right, up, fwd }
}

function projectPt(pt: Vec3, cam: Director3DCamera, W: number, H: number) {
  const { camPos, right, up, fwd } = getCameraBasis(cam)
  const dx = pt[0] - camPos[0]
  const dy = pt[1] - camPos[1]
  const dz = pt[2] - camPos[2]
  const cx = dx * right[0] + dy * right[1] + dz * right[2]
  const cy = dx * up[0] + dy * up[1] + dz * up[2]
  const cz = dx * fwd[0] + dy * fwd[1] + dz * fwd[2]
  if (cz <= 0.2) return null
  const scale = (cam.focal / 36) * Math.min(W, H) * 0.92
  return {
    x: W / 2 + (cx / cz) * scale,
    y: H / 2 - (cy / cz) * scale,
    z: cz,
    scale,
  }
}

function screenRayToGround(sx: number, sy: number, cam: Director3DCamera, W: number, H: number): { x: number; z: number } | null {
  const { camPos, right, up, fwd } = getCameraBasis(cam)
  const scale = (cam.focal / 36) * Math.min(W, H) * 0.92
  const ndcX = (sx - W / 2) / scale
  const ndcY = (H / 2 - sy) / scale
  const dir: Vec3 = [
    fwd[0] + right[0] * ndcX + up[0] * ndcY,
    fwd[1] + right[1] * ndcX + up[1] * ndcY,
    fwd[2] + right[2] * ndcX + up[2] * ndcY,
  ]
  if (Math.abs(dir[1]) < 1e-4) return null
  const t = -camPos[1] / dir[1]
  if (t <= 0 || t > 40) return null
  return {
    x: Math.max(-5.5, Math.min(5.5, Math.round((camPos[0] + dir[0] * t) * 100) / 100)),
    z: Math.max(-5.5, Math.min(5.5, Math.round((camPos[2] + dir[2] * t) * 100) / 100)),
  }
}

function describeAngle(pitch: number): string {
  if (pitch <= -12) return '极低机位强仰拍'
  if (pitch <= -5) return '低机位仰拍'
  if (pitch >= 28) return '高机位大俯拍'
  if (pitch >= 14) return '高角度俯拍'
  return '标准平视机位'
}

function computeLocalPromptPreview(state: Director3DSceneState): { composition: string; motion: string } {
  const cam = state.camera
  const W = state.aspect_ratio === '16:9' ? 1280 : 720
  const H = state.aspect_ratio === '16:9' ? 720 : 1280
  const { camPos } = getCameraBasis(cam)
  const chars = state.elements.filter((e) => e.kind === 'character')
  const charLines = chars.map((el) => {
    const p = projectPt([el.x, el.y + 1.15 * el.scale, el.z], cam, W, H)
    let pos = '画面中央'
    if (p) {
      const u = p.x / W
      pos = u < 0.34 ? '画面左侧' : u < 0.44 ? '画面中左' : u <= 0.56 ? '画面中央' : u <= 0.66 ? '画面中右' : '画面右侧'
    }
    const tx = camPos[0] - el.x
    const tz = camPos[2] - el.z
    const tl = Math.hypot(tx, tz) || 1
    const rad = (el.yaw * Math.PI) / 180
    const fx = Math.sin(rad)
    const fz = Math.cos(rad)
    const dot = (fx * tx + fz * tz) / tl
    const crossY = (fx * tz - fz * tx) / tl
    const facing = dot > 0.68 ? '正面朝向镜头' : dot < -0.68 ? '背对镜头' : crossY > 0 ? '侧身朝右' : '侧身朝左'
    return `「${el.name}」位于${pos}且${facing}`
  })
  const parts = [
    `${state.aspect_ratio === '16:9' ? '横屏 16:9' : '竖屏 9:16'}，${cam.shot_size}，${describeAngle(cam.pitch)}，${Math.round(cam.focal)}mm（环绕${Math.round(cam.yaw)}°/俯仰${Math.round(cam.pitch)}°）`,
  ]
  if (charLines.length) parts.push(`人物站位：${charLines.join('，')}`)
  let motion = ''
  if (state.motion_track.enabled) {
    const sc = state.motion_track.start_camera
    const ec = state.motion_track.end_camera
    motion = `运镜轨迹：${state.motion_track.motion_type}，起幅${sc.shot_size}(${Math.round(sc.focal)}mm) → 落幅${ec.shot_size}(${Math.round(ec.focal)}mm)`
    parts.push(motion)
  }
  return { composition: `【3D导演台构图】${parts.join('；')}。`, motion }
}

function hexToRgb(hex: string): [number, number, number] {
  const clean = (hex || '#38bdf8').replace('#', '')
  if (clean.length === 6) {
    return [parseInt(clean.slice(0, 2), 16), parseInt(clean.slice(2, 4), 16), parseInt(clean.slice(4, 6), 16)]
  }
  return [56, 189, 248]
}

function drawSceneToCanvas(
  canvas: HTMLCanvasElement,
  state: Director3DSceneState,
  activeCam: Director3DCamera,
  selectedId: string | null,
  quality: 'high' | 'low',
  showSelectionGizmo: boolean,
) {
  const ctx = canvas.getContext('2d')
  if (!ctx) return
  const scaleFactor = quality === 'low' ? 0.65 : 1.0
  const baseW = state.aspect_ratio === '16:9' ? 960 : 540
  const baseH = state.aspect_ratio === '16:9' ? 540 : 960
  const W = Math.round(baseW * scaleFactor)
  const H = Math.round(baseH * scaleFactor)
  if (canvas.width !== W || canvas.height !== H) {
    canvas.width = W
    canvas.height = H
  }

  // 影棚深蓝背景渐变
  const bg = ctx.createLinearGradient(0, 0, 0, H)
  bg.addColorStop(0, '#0a101d')
  bg.addColorStop(0.55, '#131d31')
  bg.addColorStop(1, '#080c15')
  ctx.fillStyle = bg
  ctx.fillRect(0, 0, W, H)

  const { camPos } = getCameraBasis(activeCam)
  const drawSeg = (a: Vec3, b: Vec3, color: string, width = 1.4) => {
    const pa = projectPt(a, activeCam, W, H)
    const pb = projectPt(b, activeCam, W, H)
    if (!pa || !pb) return
    ctx.beginPath()
    ctx.moveTo(pa.x, pa.y)
    ctx.lineTo(pb.x, pb.y)
    ctx.strokeStyle = color
    ctx.lineWidth = width * scaleFactor
    ctx.stroke()
  }

  // 地面透视网格
  for (let i = -6; i <= 6; i++) {
    const c = i === 0 ? 'rgba(56,189,248,0.48)' : 'rgba(148,163,184,0.18)'
    drawSeg([i, 0, -6], [i, 0, 6], c, i === 0 ? 1.8 : 1)
    drawSeg([-6, 0, i], [6, 0, i], c, i === 0 ? 1.8 : 1)
  }

  const drawBox = (el: Director3DElement, isSelected: boolean) => {
    const dimMap: Record<string, [number, number, number]> = {
      table: [1.6, 0.78, 0.8],
      wall: [4.6, 2.7, 0.22],
      lamp: [0.28, 2.1, 0.28],
      car: [1.8, 1.25, 3.4],
      podium: [2.2, 0.35, 2.0],
      pillar: [0.55, 2.9, 0.55],
      product: [0.55, 0.82, 0.55],
      chair: [0.55, 0.9, 0.55],
    }
    const [dx0, dy0, dz0] = dimMap[el.shape] || [0.85, 0.85, 0.85]
    const sx = dx0 * el.scale
    const sy = dy0 * el.scale
    const sz = dz0 * el.scale
    const rad = (el.yaw * Math.PI) / 180
    const cos = Math.cos(rad)
    const sin = Math.sin(rad)
    const hx = sx / 2
    const hz = sz / 2
    const corners: Vec3[] = [
      [-hx, 0, -hz], [hx, 0, -hz], [hx, 0, hz], [-hx, 0, hz],
      [-hx, sy, -hz], [hx, sy, -hz], [hx, sy, hz], [-hx, sy, hz],
    ]
    const pts = corners.map(([lx, ly, lz]) =>
      projectPt([el.x + lx * cos + lz * sin, el.y + ly, el.z - lx * sin + lz * cos], activeCam, W, H),
    )
    if (pts.some((p) => !p)) return
    const faces: [number, number, number, number, number][] = [
      [0, 1, 2, 3, 0.55],
      [4, 5, 6, 7, 1.08],
      [0, 1, 5, 4, 0.78],
      [2, 3, 7, 6, 0.9],
      [1, 2, 6, 5, 0.72],
      [3, 0, 4, 7, 0.82],
    ]
    const [r, g, b] = hexToRgb(el.color)
    faces
      .map((f) => ({ f, avgZ: (pts[f[0]]!.z + pts[f[1]]!.z + pts[f[2]]!.z + pts[f[3]]!.z) / 4 }))
      .sort((u, v) => v.avgZ - u.avgZ)
      .forEach(({ f }) => {
        ctx.beginPath()
        ctx.moveTo(pts[f[0]]!.x, pts[f[0]]!.y)
        ctx.lineTo(pts[f[1]]!.x, pts[f[1]]!.y)
        ctx.lineTo(pts[f[2]]!.x, pts[f[2]]!.y)
        ctx.lineTo(pts[f[3]]!.x, pts[f[3]]!.y)
        ctx.closePath()
        ctx.fillStyle = `rgba(${Math.min(255, Math.round(r * f[4]))},${Math.min(255, Math.round(g * f[4]))},${Math.min(255, Math.round(b * f[4]))},0.84)`
        ctx.fill()
        ctx.strokeStyle = isSelected && showSelectionGizmo ? '#38bdf8' : 'rgba(226,232,240,0.45)'
        ctx.lineWidth = (isSelected && showSelectionGizmo ? 2.2 : 1) * scaleFactor
        ctx.stroke()
      })
    const topP = projectPt([el.x, el.y + sy + 0.18, el.z], activeCam, W, H)
    if (topP) {
      ctx.font = `600 ${Math.round(13 * scaleFactor)}px "Microsoft YaHei", sans-serif`
      ctx.fillStyle = isSelected && showSelectionGizmo ? '#7dd3fc' : 'rgba(226,232,240,0.88)'
      ctx.textAlign = 'center'
      ctx.fillText(el.name, topP.x, topP.y)
    }
  }

  const drawMannequin = (el: Director3DElement, isSelected: boolean) => {
    const base = projectPt([el.x, el.y, el.z], activeCam, W, H)
    const head = projectPt([el.x, el.y + 1.66 * el.scale, el.z], activeCam, W, H)
    if (!base || !head) return
    const rScale = Math.max(7, Math.min(72, (0.27 * el.scale / Math.max(head.z, 0.3)) * head.scale))
    const rad = (el.yaw * Math.PI) / 180
    const shX = Math.cos(rad) * 0.28 * el.scale
    const shZ = -Math.sin(rad) * 0.28 * el.scale
    const hipX = Math.cos(rad) * 0.13 * el.scale
    const hipZ = -Math.sin(rad) * 0.13 * el.scale

    // 站位环与选中高亮圈
    ctx.save()
    ctx.beginPath()
    ctx.ellipse(base.x, base.y, rScale * 1.45, rScale * 0.44, 0, 0, Math.PI * 2)
    ctx.fillStyle = 'rgba(0,0,0,0.48)'
    ctx.fill()
    ctx.strokeStyle = isSelected && showSelectionGizmo ? '#ffffff' : el.color
    ctx.lineWidth = (isSelected && showSelectionGizmo ? 2.6 : 1.5) * scaleFactor
    ctx.stroke()
    ctx.restore()

    // 朝向指示箭头
    const arrowTip = projectPt([el.x + Math.sin(rad) * 0.65 * el.scale, el.y + 0.03, el.z + Math.cos(rad) * 0.65 * el.scale], activeCam, W, H)
    if (arrowTip) {
      ctx.beginPath()
      ctx.moveTo(base.x, base.y)
      ctx.lineTo(arrowTip.x, arrowTip.y)
      ctx.strokeStyle = 'rgba(255,255,255,0.85)'
      ctx.lineWidth = 2.4 * scaleFactor
      ctx.stroke()
    }

    // 身体骨骼
    const bodyW = rScale * 1.05
    ctx.lineCap = 'round'
    drawSeg([el.x - hipX, el.y, el.z - hipZ], [el.x - hipX * 0.9, el.y + 0.9 * el.scale, el.z - hipZ * 0.9], el.color, Math.max(4, bodyW * 0.42))
    drawSeg([el.x + hipX, el.y, el.z + hipZ], [el.x + hipX * 0.9, el.y + 0.9 * el.scale, el.z + hipZ * 0.9], el.color, Math.max(4, bodyW * 0.42))
    drawSeg([el.x, el.y + 0.9 * el.scale, el.z], [el.x, el.y + 1.46 * el.scale, el.z], el.color, Math.max(8, bodyW * 1.08))
    drawSeg([el.x - shX, el.y + 1.38 * el.scale, el.z - shZ], [el.x + shX, el.y + 1.38 * el.scale, el.z + shZ], el.color, Math.max(5, bodyW * 0.44))
    drawSeg([el.x - shX, el.y + 1.38 * el.scale, el.z - shZ], [el.x - shX * 1.15, el.y + 0.88 * el.scale, el.z - shZ * 1.15], el.color, Math.max(3.5, bodyW * 0.32))
    drawSeg([el.x + shX, el.y + 1.38 * el.scale, el.z + shZ], [el.x + shX * 1.15, el.y + 0.88 * el.scale, el.z + shZ * 1.15], el.color, Math.max(3.5, bodyW * 0.32))

    // 头部球体高光 + 面部朝向点
    const grad = ctx.createRadialGradient(head.x - rScale * 0.25, head.y - rScale * 0.25, rScale * 0.08, head.x, head.y, rScale * 0.72)
    grad.addColorStop(0, '#ffffff')
    grad.addColorStop(0.55, el.color)
    grad.addColorStop(1, '#0f172a')
    ctx.beginPath()
    ctx.arc(head.x, head.y, rScale * 0.68, 0, Math.PI * 2)
    ctx.fillStyle = grad
    ctx.fill()
    const nose = projectPt([el.x + Math.sin(rad) * 0.24 * el.scale, el.y + 1.66 * el.scale, el.z + Math.cos(rad) * 0.24 * el.scale], activeCam, W, H)
    if (nose) {
      ctx.beginPath()
      ctx.arc(nose.x, nose.y, Math.max(2.5, rScale * 0.16), 0, Math.PI * 2)
      ctx.fillStyle = '#ffffff'
      ctx.fill()
    }

    // 角色铭牌
    const fontSize = Math.round(14 * scaleFactor)
    ctx.font = `bold ${fontSize}px "Microsoft YaHei", sans-serif`
    const label = el.name
    const tw = ctx.measureText(label).width
    const ty = Math.max(46 * scaleFactor, head.y - rScale * 1.05)
    ctx.fillStyle = 'rgba(8,13,24,0.85)'
    ctx.strokeStyle = isSelected && showSelectionGizmo ? '#ffffff' : el.color
    ctx.lineWidth = 1.5 * scaleFactor
    ctx.beginPath()
    ctx.roundRect(head.x - tw / 2 - 8 * scaleFactor, ty - fontSize * 0.85, tw + 16 * scaleFactor, fontSize * 1.35, 6 * scaleFactor)
    ctx.fill()
    ctx.stroke()
    ctx.fillStyle = '#ffffff'
    ctx.textAlign = 'center'
    ctx.fillText(label, head.x, ty + fontSize * 0.12)
  }

  // 按深度由远及近绘制所有元素
  const sorted = [...state.elements].sort((a, b) => {
    const da = Math.hypot(a.x - camPos[0], a.z - camPos[2])
    const db = Math.hypot(b.x - camPos[0], b.z - camPos[2])
    return db - da
  })
  for (const el of sorted) {
    const isSel = el.id === selectedId
    if (el.kind === 'character') drawMannequin(el, isSel)
    else drawBox(el, isSel)
  }

  // 三分构图线
  ctx.strokeStyle = 'rgba(255,255,255,0.14)'
  ctx.lineWidth = 1
  ctx.setLineDash([4, 4])
  ctx.beginPath()
  ctx.moveTo(W / 3, 0); ctx.lineTo(W / 3, H)
  ctx.moveTo((2 * W) / 3, 0); ctx.lineTo((2 * W) / 3, H)
  ctx.moveTo(0, H / 3); ctx.lineTo(W, H / 3)
  ctx.moveTo(0, (2 * H) / 3); ctx.lineTo(W, (2 * H) / 3)
  ctx.stroke()
  ctx.setLineDash([])

  // 目标画幅安全框（90% 动作安全区 + 80% 标题安全区）
  const mx1 = Math.round(W * 0.05)
  const my1 = Math.round(H * 0.05)
  const mx2 = Math.round(W * 0.1)
  const my2 = Math.round(H * 0.1)
  ctx.strokeStyle = 'rgba(56,189,248,0.52)'
  ctx.lineWidth = 1.6 * scaleFactor
  ctx.strokeRect(mx1, my1, W - mx1 * 2, H - my1 * 2)
  ctx.strokeStyle = 'rgba(255,255,255,0.28)'
  ctx.lineWidth = 1
  ctx.setLineDash([5, 4])
  ctx.strokeRect(mx2, my2, W - mx2 * 2, H - my2 * 2)
  ctx.setLineDash([])

  // 顶部取景 HUD 条
  const pad = Math.round(10 * scaleFactor)
  const barH = Math.round(28 * scaleFactor)
  ctx.fillStyle = 'rgba(6,10,20,0.75)'
  ctx.fillRect(pad, pad, W - pad * 2, barH)
  ctx.fillStyle = '#e2e8f0'
  ctx.font = `${Math.round(12 * scaleFactor)}px "Microsoft YaHei", sans-serif`
  ctx.textAlign = 'left'
  const mtStr = state.motion_track.enabled ? ` · 运镜:${state.motion_track.motion_type}` : ''
  ctx.fillText(
    `3D 导演取景 · ${state.aspect_ratio} · ${activeCam.shot_size} · ${describeAngle(activeCam.pitch)} · ${Math.round(activeCam.focal)}mm${mtStr}`,
    pad + 10 * scaleFactor,
    pad + barH * 0.66,
  )
}

export const Director3DModal: React.FC<Props> = ({
  open,
  shotId,
  shots: propShots,
  aspectRatio,
  onClose,
  onExported,
  onConfirm,
  onToast,
}) => {
  const canvasRef = useRef<HTMLCanvasElement | null>(null)
  const dragRef = useRef<{
    mode: 'none' | 'orbit' | 'move_el'
    startX: number
    startY: number
    elId: string | null
    moved: boolean
    snapshotBefore: Director3DSceneState | null
  }>({ mode: 'none', startX: 0, startY: 0, elId: null, moved: false, snapshotBefore: null })

  const [webglReady] = useState<boolean>(() => detectWebGLSupport())
  const [quality, setQuality] = useState<'high' | 'low'>(() =>
    typeof navigator !== 'undefined' && (navigator.hardwareConcurrency || 8) <= 4 ? 'low' : 'high',
  )

  const [activeShotId, setActiveShotId] = useState<number | null>(shotId ?? null)
  const [detail, setDetail] = useState<Director3DShotDetail | null>(null)
  const [templates, setTemplates] = useState<{ builtin: Director3DTemplate[]; custom: Director3DTemplate[] }>({
    builtin: [],
    custom: [],
  })
  const [state, setState] = useState<Director3DSceneState>(() =>
    FALLBACK_STATE(aspectRatio === '16:9' ? '16:9' : '9:16'),
  )
  const [selectedId, setSelectedId] = useState<string | null>('char-1')
  const [historyPast, setHistoryPast] = useState<Director3DSceneState[]>([])
  const [historyFuture, setHistoryFuture] = useState<Director3DSceneState[]>([])

  const [loading, setLoading] = useState(false)
  const [busy, setBusy] = useState(false)
  const [savingTpl, setSavingTpl] = useState(false)
  const [tplNameInput, setTplNameInput] = useState('')
  const [showSaveTplBox, setShowSaveTplBox] = useState(false)
  const [copyTargetId, setCopyTargetId] = useState<string>('')
  const [keepTargetCam, setKeepTargetCam] = useState(true)
  const [previewPlaying, setPreviewPlaying] = useState(false)
  const [previewCam, setPreviewCam] = useState<Director3DCamera | null>(null)

  const notify = useCallback(
    (msg: string, isError = false) => {
      if (onToast) onToast(msg, isError)
    },
    [onToast],
  )

  const commitState = useCallback((updater: (prev: Director3DSceneState) => Director3DSceneState) => {
    setState((prev) => {
      const next = updater(cloneState(prev))
      setHistoryPast((h) => [...h.slice(-29), cloneState(prev)])
      setHistoryFuture([])
      return next
    })
  }, [])

  const undo = useCallback(() => {
    setHistoryPast((past) => {
      if (!past.length) return past
      const prev = past[past.length - 1]
      setHistoryFuture((fut) => [cloneState(state), ...fut.slice(0, 29)])
      setState(prev)
      return past.slice(0, -1)
    })
  }, [state])

  const redo = useCallback(() => {
    setHistoryFuture((fut) => {
      if (!fut.length) return fut
      const next = fut[0]
      setHistoryPast((past) => [...past.slice(-29), cloneState(state)])
      setState(next)
      return fut.slice(1)
    })
  }, [state])

  // 打开时同步目标分镜 ID 与模板库
  useEffect(() => {
    if (!open) return
    const initialId = shotId ?? (propShots && propShots.length ? propShots[0].id : null)
    setActiveShotId(initialId)
    api
      .listDirector3DTemplates()
      .then((res) => setTemplates({ builtin: res.builtin || [], custom: res.custom || [] }))
      .catch(() => {})
  }, [open, shotId, propShots])

  // 加载分镜落库快照
  useEffect(() => {
    if (!open) return
    if (!activeShotId) {
      setDetail(null)
      setState(FALLBACK_STATE(aspectRatio === '16:9' ? '16:9' : '9:16'))
      setHistoryPast([])
      setHistoryFuture([])
      return
    }
    let cancelled = false
    setLoading(true)
    api
      .getShotDirector3D(activeShotId)
      .then((res) => {
        if (cancelled) return
        setDetail(res)
        setState(res.state)
        setSelectedId(res.state.elements[0]?.id || null)
        setHistoryPast([])
        setHistoryFuture([])
        const other = res.project_shots.find((s) => s.id !== activeShotId)
        setCopyTargetId(other ? String(other.id) : '')
      })
      .catch((err: any) => notify(err.message || '加载 3D 场景快照失败', true))
      .finally(() => {
        if (!cancelled) setLoading(false)
      })
    return () => {
      cancelled = true
    }
  }, [open, activeShotId, aspectRatio, notify])

  // 键盘撤销/重做快捷键
  useEffect(() => {
    if (!open) return
    const onKey = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'z') {
        e.preventDefault()
        if (e.shiftKey) redo()
        else undo()
      } else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'y') {
        e.preventDefault()
        redo()
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [open, undo, redo])

  // 起落幅运镜动画预览
  useEffect(() => {
    if (!previewPlaying) {
      setPreviewCam(null)
      return
    }
    const sc = state.motion_track.start_camera
    const ec = state.motion_track.end_camera
    let raf = 0
    const startTs = performance.now()
    const duration = 2200
    const lerp = (a: number, b: number, t: number) => a + (b - a) * t
    const tick = (now: number) => {
      const t = Math.min(1, (now - startTs) / duration)
      const ease = t < 0.5 ? 2 * t * t : 1 - Math.pow(-2 * t + 2, 2) / 2
      setPreviewCam({
        shot_size: ease < 0.5 ? sc.shot_size : ec.shot_size,
        yaw: lerp(sc.yaw, ec.yaw, ease),
        pitch: lerp(sc.pitch, ec.pitch, ease),
        dist: lerp(sc.dist, ec.dist, ease),
        focal: lerp(sc.focal, ec.focal, ease),
        target_x: lerp(sc.target_x, ec.target_x, ease),
        target_y: lerp(sc.target_y, ec.target_y, ease),
        target_z: lerp(sc.target_z, ec.target_z, ease),
      })
      if (t < 1) raf = requestAnimationFrame(tick)
      else setPreviewPlaying(false)
    }
    raf = requestAnimationFrame(tick)
    return () => cancelAnimationFrame(raf)
  }, [previewPlaying, state.motion_track])

  // 实时渲染主画布
  useEffect(() => {
    if (!open || !canvasRef.current) return
    drawSceneToCanvas(canvasRef.current, state, previewCam || state.camera, selectedId, quality, true)
  }, [open, state, previewCam, selectedId, quality])

  const selectedEl = useMemo(
    () => state.elements.find((e) => e.id === selectedId) || null,
    [state.elements, selectedId],
  )
  const localPrompt = useMemo(() => computeLocalPromptPreview(state), [state])
  const projectCharacters = useMemo(
    () => (detail?.project_assets || []).filter((a) => a.asset_type === 'character'),
    [detail],
  )
  const shotOptions = detail?.project_shots || propShots || []

  if (!open) return null

  const applyShotSizePreset = (sz: Director3DCamera['shot_size']) => {
    const p = SHOT_SIZE_PRESETS[sz]
    commitState((st) => {
      const focus =
        st.elements.find((e) => e.id === selectedId) ||
        st.elements.find((e) => e.kind === 'character') ||
        st.elements[0]
      st.camera.shot_size = sz
      st.camera.dist = p.dist
      st.camera.focal = p.focal
      st.camera.pitch = p.pitch
      if (focus) {
        st.camera.target_x = focus.x
        st.camera.target_z = focus.z
        st.camera.target_y = Math.round(p.target_y * focus.scale * 100) / 100
      } else {
        st.camera.target_y = p.target_y
      }
      return st
    })
  }

  const applyTemplate = (tpl: Director3DTemplate) => {
    commitState((st) => {
      if (tpl.state) {
        const next = cloneState(tpl.state)
        next.aspect_ratio = st.aspect_ratio
        next.export_mode = st.export_mode
        return next
      }
      st.template = tpl.id
      if (tpl.camera) st.camera = cloneState(tpl.camera)
      if (tpl.elements) {
        const nextEls = cloneState(tpl.elements)
        // 自动保留项目角色绑定
        const charEls = nextEls.filter((e) => e.kind === 'character')
        projectCharacters.slice(0, charEls.length).forEach((ch, idx) => {
          charEls[idx].name = ch.name
          charEls[idx].asset_id = ch.id
        })
        st.elements = nextEls
      }
      return st
    })
    notify(`已载入场景模板「${tpl.name}」`)
  }

  const addElement = (kind: 'character' | 'prop' | 'scenery') => {
    const idx = state.elements.length + 1
    const newId = `${kind}-${Date.now().toString(36)}`
    const charAsset = kind === 'character' ? projectCharacters[state.elements.filter((e) => e.kind === 'character').length] : null
    const newEl: Director3DElement = {
      id: newId,
      kind,
      name: kind === 'character' ? charAsset?.name || `角色 ${idx}` : kind === 'prop' ? `道具 ${idx}` : `布景 ${idx}`,
      asset_id: charAsset?.id || 0,
      color: kind === 'character' ? ACTOR_COLORS[idx % ACTOR_COLORS.length] : kind === 'prop' ? '#94a3b8' : '#475569',
      x: Math.round(((idx % 3) - 1) * 1.1 * 100) / 100,
      y: 0,
      z: Math.round((((idx % 2) - 0.5) * 0.8) * 100) / 100,
      yaw: 0,
      scale: 1,
      shape: kind === 'character' ? 'mannequin' : kind === 'prop' ? 'table' : 'pillar',
    }
    commitState((st) => {
      st.elements.push(newEl)
      return st
    })
    setSelectedId(newId)
  }

  const removeElement = (id: string) => {
    commitState((st) => {
      st.elements = st.elements.filter((e) => e.id !== id)
      return st
    })
    if (selectedId === id) setSelectedId(null)
  }

  const updateSelectedEl = (patch: Partial<Director3DElement>, pushHistory = false) => {
    if (!selectedId) return
    const fn = (st: Director3DSceneState) => {
      const target = st.elements.find((e) => e.id === selectedId)
      if (target) Object.assign(target, patch)
      return st
    }
    if (pushHistory) commitState(fn)
    else setState((prev) => fn(cloneState(prev)))
  }

  const updateCamera = (patch: Partial<Director3DCamera>, pushHistory = false) => {
    const fn = (st: Director3DSceneState) => {
      Object.assign(st.camera, patch)
      return st
    }
    if (pushHistory) commitState(fn)
    else setState((prev) => fn(cloneState(prev)))
  }

  // 画布鼠标交互：点击命中元素可拖放地面位置，空白处拖拽旋转机位，滚轮缩放距离
  const handleCanvasMouseDown = (e: React.MouseEvent<HTMLCanvasElement>) => {
    const canvas = canvasRef.current
    if (!canvas) return
    const rect = canvas.getBoundingClientRect()
    const sx = ((e.clientX - rect.left) / rect.width) * canvas.width
    const sy = ((e.clientY - rect.top) / rect.height) * canvas.height

    let hitId: string | null = null
    let bestDist = 34 * (quality === 'low' ? 0.65 : 1)
    for (const el of state.elements) {
      const cy = el.y + (el.kind === 'character' ? 1.15 : 0.45) * el.scale
      const p = projectPt([el.x, cy, el.z], state.camera, canvas.width, canvas.height)
      if (!p) continue
      const d = Math.hypot(p.x - sx, p.y - sy)
      if (d < bestDist) {
        bestDist = d
        hitId = el.id
      }
    }

    if (hitId) {
      setSelectedId(hitId)
      dragRef.current = {
        mode: 'move_el',
        startX: e.clientX,
        startY: e.clientY,
        elId: hitId,
        moved: false,
        snapshotBefore: cloneState(state),
      }
    } else {
      dragRef.current = {
        mode: 'orbit',
        startX: e.clientX,
        startY: e.clientY,
        elId: null,
        moved: false,
        snapshotBefore: cloneState(state),
      }
    }
  }

  const handleCanvasMouseMove = (e: React.MouseEvent<HTMLCanvasElement>) => {
    const d = dragRef.current
    if (d.mode === 'none') return
    const canvas = canvasRef.current
    if (!canvas) return

    if (d.mode === 'move_el' && d.elId) {
      const rect = canvas.getBoundingClientRect()
      const sx = ((e.clientX - rect.left) / rect.width) * canvas.width
      const sy = ((e.clientY - rect.top) / rect.height) * canvas.height
      const hit = screenRayToGround(sx, sy, state.camera, canvas.width, canvas.height)
      if (hit) {
        d.moved = true
        setState((prev) => {
          const next = cloneState(prev)
          const el = next.elements.find((item) => item.id === d.elId)
          if (el) {
            el.x = hit.x
            el.z = hit.z
          }
          return next
        })
      }
    } else if (d.mode === 'orbit') {
      const dx = e.clientX - d.startX
      const dy = e.clientY - d.startY
      d.startX = e.clientX
      d.startY = e.clientY
      if (Math.abs(dx) + Math.abs(dy) > 0) d.moved = true
      setState((prev) => {
        const next = cloneState(prev)
        next.camera.yaw = Math.max(-180, Math.min(180, Math.round((next.camera.yaw - dx * 0.45) * 10) / 10))
        next.camera.pitch = Math.max(-45, Math.min(60, Math.round((next.camera.pitch + dy * 0.32) * 10) / 10))
        return next
      })
    }
  }

  const handleCanvasMouseUp = () => {
    const d = dragRef.current
    if (d.moved && d.snapshotBefore) {
      setHistoryPast((past) => [...past.slice(-29), d.snapshotBefore!])
      setHistoryFuture([])
    }
    dragRef.current = { mode: 'none', startX: 0, startY: 0, elId: null, moved: false, snapshotBefore: null }
  }

  const handleCanvasWheel = (e: React.WheelEvent<HTMLCanvasElement>) => {
    e.preventDefault()
    const delta = e.deltaY > 0 ? 0.35 : -0.35
    updateCamera({ dist: Math.max(1.2, Math.min(16, Math.round((state.camera.dist + delta) * 100) / 100)) })
  }

  const handleSaveSnapshot = async () => {
    if (!activeShotId) return
    setBusy(true)
    try {
      await api.saveShotDirector3D(activeShotId, state)
      notify('3D 场景快照已保存到数据库，关闭重开也会完整恢复')
    } catch (err: any) {
      notify(err.message || '保存快照失败', true)
    } finally {
      setBusy(false)
    }
  }

  const handleCopyToShot = async () => {
    if (!activeShotId || !copyTargetId) return
    setBusy(true)
    try {
      await api.saveShotDirector3D(activeShotId, state)
      await api.copyShotDirector3D(activeShotId, Number(copyTargetId), keepTargetCam)
      notify(keepTargetCam ? '已复制站位快照到目标分镜（保留目标机位）' : '已连同机位复制快照到目标分镜')
    } catch (err: any) {
      notify(err.message || '复制快照失败', true)
    } finally {
      setBusy(false)
    }
  }

  const handleSaveAsTemplate = async () => {
    const name = tplNameInput.trim()
    if (!name) return notify('请先填写场景模板名称', true)
    setSavingTpl(true)
    try {
      await api.saveDirector3DTemplate({ name, state })
      const res = await api.listDirector3DTemplates()
      setTemplates({ builtin: res.builtin || [], custom: res.custom || [] })
      setTplNameInput('')
      setShowSaveTplBox(false)
      notify(`已保存场景模板「${name}」到全局资产库，可跨项目复用`)
    } catch (err: any) {
      notify(err.message || '保存模板失败', true)
    } finally {
      setSavingTpl(false)
    }
  }

  const renderExportPngDataUrl = (): string => {
    const off = document.createElement('canvas')
    drawSceneToCanvas(off, state, state.camera, null, 'high', false)
    return off.toDataURL('image/png')
  }

  const handleExport = async () => {
    setBusy(true)
    try {
      if (activeShotId) {
        const dataUrl = state.export_mode === 'prompt_only' ? undefined : renderExportPngDataUrl()
        const res = await api.exportShotDirector3D(activeShotId, {
          state,
          mode: state.export_mode,
          ref_image_base64: dataUrl,
        })
        if (onExported) await onExported(activeShotId)
        notify(`已导出并回填「${res.shot.title}」（模式：${state.export_mode === 'both' ? '参考图+提示词' : state.export_mode === 'prompt_only' ? '仅提示词' : '仅参考图'}）`)
        onClose()
      } else if (onConfirm && canvasRef.current) {
        const blob = await new Promise<Blob | null>((resolve) => canvasRef.current!.toBlob(resolve, 'image/png'))
        if (!blob) throw new Error('无法导出 3D 取景画面')
        const file = new File([blob], `camera3d_${Date.now()}.png`, { type: 'image/png' })
        await onConfirm(file, localPrompt.composition)
        onClose()
      }
    } catch (err: any) {
      notify(err.message || '导出 3D 构图失败', true)
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="fixed inset-0 z-[70] flex items-center justify-center bg-black/80 p-3 backdrop-blur-md">
      <div className="glass-card flex h-[92vh] w-full max-w-[1380px] flex-col overflow-hidden rounded-3xl border border-line shadow-2xl">
        {/* 顶栏：目标分镜选择 + 模板栏 + 撤销重做 + 精度切换 */}
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-line px-4 py-2.5">
          <div className="flex flex-wrap items-center gap-2.5">
            <div className="flex h-8 w-8 items-center justify-center rounded-xl bg-sky-500/20 text-sky-400">
              <Camera className="h-4 w-4" />
            </div>
            <div>
              <div className="flex items-center gap-2 text-sm font-bold text-white">
                3D 导演台
                {detail?.composition_source === 'director_3d' && (
                  <span className="rounded-full bg-emerald-500/20 px-2 py-0.5 text-[10px] font-medium text-emerald-300">
                    已绑定分镜构图
                  </span>
                )}
              </div>
              <div className="text-[10px] text-gray-400">拖放元素调站位 · 拖空白处转机位 · 滚轮推拉 · 数据自动落库</div>
            </div>

            {shotOptions.length > 0 && (
              <select
                value={activeShotId ?? ''}
                onChange={(e) => setActiveShotId(Number(e.target.value))}
                className="ml-2 rounded-xl border border-line bg-white/[0.05] px-2.5 py-1.5 text-xs font-medium text-white outline-none"
                title="切换当前编辑的目标分镜"
              >
                {shotOptions.map((s) => (
                  <option key={s.id} value={s.id} className="bg-slate-900 text-white">
                    镜 {s.order_index} · {s.title}（{s.shot_type}）
                  </option>
                ))}
              </select>
            )}
          </div>

          <div className="flex flex-wrap items-center gap-1.5">
            <button
              type="button"
              onClick={undo}
              disabled={!historyPast.length}
              className="inline-flex items-center gap-1 rounded-xl border border-line px-2.5 py-1.5 text-[11px] text-gray-300 hover:bg-white/[0.08] disabled:opacity-35"
              title="撤销 (Ctrl+Z)"
            >
              <Undo2 className="h-3.5 w-3.5" /> 撤销
            </button>
            <button
              type="button"
              onClick={redo}
              disabled={!historyFuture.length}
              className="inline-flex items-center gap-1 rounded-xl border border-line px-2.5 py-1.5 text-[11px] text-gray-300 hover:bg-white/[0.08] disabled:opacity-35"
              title="重做 (Ctrl+Y)"
            >
              <Redo2 className="h-3.5 w-3.5" /> 重做
            </button>
            <button
              type="button"
              onClick={() => setQuality((q) => (q === 'high' ? 'low' : 'high'))}
              className="rounded-xl border border-line px-2.5 py-1.5 text-[11px] text-gray-300 hover:bg-white/[0.08]"
              title="切换渲染精度（低配设备自动使用流畅档）"
            >
              {quality === 'high' ? '画质：高清' : '画质：低配流畅'}
            </button>
            {activeShotId && (
              <button
                type="button"
                disabled={busy}
                onClick={handleSaveSnapshot}
                className="inline-flex items-center gap-1 rounded-xl border border-sky-400/40 bg-sky-500/15 px-3 py-1.5 text-[11px] font-medium text-sky-200 hover:bg-sky-500/25 disabled:opacity-50"
              >
                <Save className="h-3.5 w-3.5" /> 保存快照
              </button>
            )}
            <button onClick={onClose} className="rounded-xl p-1.5 text-gray-400 hover:bg-white/[0.08] hover:text-white">
              <X className="h-4 w-4" />
            </button>
          </div>
        </div>

        {/* WebGL 不可用时的显式提示（绝不静默失败或白屏） */}
        {!webglReady && (
          <div className="flex items-center gap-2 border-b border-amber-400/30 bg-amber-500/15 px-4 py-1.5 text-[11px] text-amber-200">
            <AlertTriangle className="h-3.5 w-3.5 shrink-0" />
            当前运行环境未检测到 WebGL 硬件加速，已自动切换为兼容 2D 透视软渲染引擎（不卡顿、不白屏，导出参考图与参数完全一致）。
          </div>
        )}

        {/* 场景模板快捷条 */}
        <div className="flex flex-wrap items-center gap-1.5 border-b border-line bg-white/[0.02] px-4 py-2 text-[11px]">
          <span className="inline-flex items-center gap-1 text-gray-400">
            <Layers className="h-3.5 w-3.5" /> 场景模板：
          </span>
          {templates.builtin.map((tpl) => (
            <button
              key={tpl.id}
              type="button"
              onClick={() => applyTemplate(tpl)}
              className={`rounded-lg border px-2.5 py-1 transition ${
                state.template === tpl.id
                  ? 'border-sky-400/60 bg-sky-500/20 font-semibold text-white'
                  : 'border-line bg-white/[0.03] text-gray-300 hover:border-lineLight hover:text-white'
              }`}
              title={tpl.description}
            >
              {tpl.category} · {tpl.name}
            </button>
          ))}
          {templates.custom.map((tpl) => (
            <span key={tpl.id} className="inline-flex items-center rounded-lg border border-violet-400/40 bg-violet-500/15">
              <button
                type="button"
                onClick={() => applyTemplate(tpl)}
                className="px-2 py-1 text-violet-200 hover:text-white"
              >
                资产库 · {tpl.name}
              </button>
              {tpl.library_item_id && (
                <button
                  type="button"
                  onClick={async () => {
                    await api.deleteDirector3DTemplate(tpl.library_item_id!)
                    const res = await api.listDirector3DTemplates()
                    setTemplates({ builtin: res.builtin || [], custom: res.custom || [] })
                    notify('已删除自定义场景模板')
                  }}
                  className="pr-1.5 text-violet-300/70 hover:text-red-300"
                  title="删除此模板"
                >
                  ×
                </button>
              )}
            </span>
          ))}
          <button
            type="button"
            onClick={() => setShowSaveTplBox((v) => !v)}
            className="ml-auto inline-flex items-center gap-1 rounded-lg border border-dashed border-sky-400/40 px-2.5 py-1 text-sky-300 hover:bg-sky-500/15"
          >
            <BookmarkPlus className="h-3.5 w-3.5" /> 存为跨项目模板
          </button>
          {showSaveTplBox && (
            <div className="flex items-center gap-1.5">
              <input
                value={tplNameInput}
                onChange={(e) => setTplNameInput(e.target.value)}
                placeholder="输入模板名称..."
                className="w-36 rounded-lg border border-line bg-white/[0.04] px-2 py-1 text-[11px] text-white outline-none"
              />
              <button
                type="button"
                disabled={savingTpl}
                onClick={handleSaveAsTemplate}
                className="rounded-lg bg-sky-500 px-2.5 py-1 font-semibold text-white hover:bg-sky-400 disabled:opacity-50"
              >
                {savingTpl ? '保存中' : '确认'}
              </button>
            </div>
          )}
        </div>

        {/* 主体三栏：左（场景元素与属性） / 中（无遮挡取景预览） / 右（机位、运镜与导出） */}
        <div className="grid min-h-0 flex-1 grid-cols-1 lg:grid-cols-[270px_1fr_320px]">
          {/* 左栏：场景元素编辑 */}
          <div className="flex min-h-0 flex-col border-r border-line">
            <div className="flex items-center justify-between border-b border-line px-3 py-2">
              <span className="text-xs font-semibold text-gray-200">场景元素 ({state.elements.length})</span>
              <div className="flex gap-1">
                <button
                  type="button"
                  onClick={() => addElement('character')}
                  className="inline-flex items-center gap-0.5 rounded-lg border border-sky-400/40 bg-sky-500/15 px-2 py-1 text-[10px] text-sky-200 hover:bg-sky-500/25"
                  title="添加人物占位体"
                >
                  <UserPlus className="h-3 w-3" /> 人物
                </button>
                <button
                  type="button"
                  onClick={() => addElement('prop')}
                  className="inline-flex items-center gap-0.5 rounded-lg border border-line bg-white/[0.04] px-2 py-1 text-[10px] text-gray-200 hover:bg-white/[0.08]"
                >
                  <Box className="h-3 w-3" /> 道具
                </button>
                <button
                  type="button"
                  onClick={() => addElement('scenery')}
                  className="inline-flex items-center gap-0.5 rounded-lg border border-line bg-white/[0.04] px-2 py-1 text-[10px] text-gray-200 hover:bg-white/[0.08]"
                >
                  <Plus className="h-3 w-3" /> 景物
                </button>
              </div>
            </div>

            <div className="min-h-0 flex-1 space-y-1.5 overflow-y-auto p-3">
              {state.elements.map((el) => {
                const active = el.id === selectedId
                return (
                  <div
                    key={el.id}
                    onClick={() => setSelectedId(el.id)}
                    className={`flex cursor-pointer items-center justify-between rounded-xl border px-2.5 py-2 text-xs transition ${
                      active
                        ? 'border-sky-400/60 bg-sky-500/15 text-white'
                        : 'border-line bg-white/[0.02] text-gray-300 hover:border-lineLight'
                    }`}
                  >
                    <div className="flex min-w-0 items-center gap-2">
                      <span className="h-2.5 w-2.5 shrink-0 rounded-full" style={{ backgroundColor: el.color }} />
                      <span className="truncate font-medium">{el.name}</span>
                      <span className="rounded bg-white/[0.07] px-1 text-[9px] text-gray-400">
                        {el.kind === 'character' ? '角色' : el.kind === 'prop' ? '道具' : '景物'}
                      </span>
                    </div>
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation()
                        removeElement(el.id)
                      }}
                      className="rounded p-1 text-gray-500 hover:bg-red-500/15 hover:text-red-400"
                      title="删除元素"
                    >
                      <Trash2 className="h-3 w-3" />
                    </button>
                  </div>
                )
              })}

              {selectedEl && (
                <div className="mt-3 space-y-2.5 rounded-2xl border border-line bg-white/[0.03] p-3 text-[11px]">
                  <div className="font-semibold text-white">选中属性：{selectedEl.name}</div>
                  {selectedEl.kind === 'character' && projectCharacters.length > 0 && (
                    <label className="block space-y-1">
                      <span className="text-gray-400">绑定资产库角色</span>
                      <select
                        value={selectedEl.asset_id || 0}
                        onChange={(e) => {
                          const aid = Number(e.target.value)
                          const ch = projectCharacters.find((c) => c.id === aid)
                          updateSelectedEl({ asset_id: aid, name: ch ? ch.name : selectedEl.name }, true)
                        }}
                        className="w-full rounded-lg border border-line bg-white/[0.04] px-2 py-1.5 text-xs text-white outline-none"
                      >
                        <option value={0} className="bg-slate-900">未绑定（自定义名称）</option>
                        {projectCharacters.map((c) => (
                          <option key={c.id} value={c.id} className="bg-slate-900">
                            @{c.name}
                          </option>
                        ))}
                      </select>
                    </label>
                  )}

                  <label className="block space-y-1">
                    <span className="text-gray-400">标识名称</span>
                    <input
                      value={selectedEl.name}
                      onChange={(e) => updateSelectedEl({ name: e.target.value })}
                      className="w-full rounded-lg border border-line bg-white/[0.04] px-2 py-1 text-xs text-white outline-none"
                    />
                  </label>

                  {selectedEl.kind !== 'character' && (
                    <label className="block space-y-1">
                      <span className="text-gray-400">占位外形</span>
                      <select
                        value={selectedEl.shape}
                        onChange={(e) => updateSelectedEl({ shape: e.target.value }, true)}
                        className="w-full rounded-lg border border-line bg-white/[0.04] px-2 py-1 text-xs text-white outline-none"
                      >
                        {PROP_SHAPES.map((sh) => (
                          <option key={sh.id} value={sh.id} className="bg-slate-900">
                            {sh.label}
                          </option>
                        ))}
                      </select>
                    </label>
                  )}

                  <div className="grid grid-cols-2 gap-2">
                    <label className="space-y-1">
                      <div className="flex justify-between text-gray-400"><span>左右 X</span><span>{selectedEl.x}m</span></div>
                      <input type="range" min={-5} max={5} step={0.05} value={selectedEl.x} onChange={(e) => updateSelectedEl({ x: Number(e.target.value) })} className="w-full accent-sky-400" />
                    </label>
                    <label className="space-y-1">
                      <div className="flex justify-between text-gray-400"><span>前后 Z</span><span>{selectedEl.z}m</span></div>
                      <input type="range" min={-5} max={5} step={0.05} value={selectedEl.z} onChange={(e) => updateSelectedEl({ z: Number(e.target.value) })} className="w-full accent-sky-400" />
                    </label>
                  </div>

                  <div className="grid grid-cols-2 gap-2">
                    <label className="space-y-1">
                      <div className="flex justify-between text-gray-400"><span>朝向</span><span>{Math.round(selectedEl.yaw)}°</span></div>
                      <input type="range" min={-180} max={180} step={5} value={selectedEl.yaw} onChange={(e) => updateSelectedEl({ yaw: Number(e.target.value) })} className="w-full accent-amber-400" />
                    </label>
                    <label className="space-y-1">
                      <div className="flex justify-between text-gray-400"><span>缩放</span><span>{selectedEl.scale.toFixed(2)}x</span></div>
                      <input type="range" min={0.4} max={2.2} step={0.05} value={selectedEl.scale} onChange={(e) => updateSelectedEl({ scale: Number(e.target.value) })} className="w-full accent-emerald-400" />
                    </label>
                  </div>
                </div>
              )}

              {/* 复制快照到同场景其他分镜 */}
              {activeShotId && shotOptions.length > 1 && (
                <div className="mt-3 space-y-2 rounded-2xl border border-line bg-white/[0.02] p-3 text-[11px]">
                  <div className="flex items-center gap-1 font-semibold text-gray-200">
                    <Copy className="h-3.5 w-3.5 text-sky-400" /> 复制快照到同场景其他分镜
                  </div>
                  <select
                    value={copyTargetId}
                    onChange={(e) => setCopyTargetId(e.target.value)}
                    className="w-full rounded-lg border border-line bg-white/[0.04] px-2 py-1.5 text-xs text-white outline-none"
                  >
                    {shotOptions
                      .filter((s) => s.id !== activeShotId)
                      .map((s) => (
                        <option key={s.id} value={s.id} className="bg-slate-900">
                          复制到 镜 {s.order_index} · {s.title}
                        </option>
                      ))}
                  </select>
                  <label className="flex cursor-pointer items-center gap-1.5 text-gray-300">
                    <input
                      type="checkbox"
                      checked={keepTargetCam}
                      onChange={(e) => setKeepTargetCam(e.target.checked)}
                      className="accent-sky-400"
                    />
                    只换机位不换站位（保持多镜头连贯）
                  </label>
                  <button
                    type="button"
                    disabled={busy || !copyTargetId}
                    onClick={handleCopyToShot}
                    className="w-full rounded-xl border border-sky-400/40 bg-sky-500/15 py-1.5 font-medium text-sky-200 hover:bg-sky-500/25 disabled:opacity-40"
                  >
                    一键复制场景快照
                  </button>
                </div>
              )}
            </div>
          </div>

          {/* 中栏：无遮挡实时取景框 */}
          <div className="relative flex min-h-0 flex-col items-center justify-center bg-[#070b14] p-4">
            {loading ? (
              <div className="flex items-center gap-2 text-xs text-gray-300">
                <Loader2 className="h-4 w-4 animate-spin text-sky-400" /> 正在恢复该分镜的 3D 场景快照...
              </div>
            ) : (
              <canvas
                ref={canvasRef}
                onMouseDown={handleCanvasMouseDown}
                onMouseMove={handleCanvasMouseMove}
                onMouseUp={handleCanvasMouseUp}
                onMouseLeave={handleCanvasMouseUp}
                onWheel={handleCanvasWheel}
                className="max-h-full max-w-full cursor-grab rounded-2xl border border-white/15 shadow-2xl active:cursor-grabbing"
                style={{ aspectRatio: state.aspect_ratio === '16:9' ? '16 / 9' : '9 / 16' }}
              />
            )}
            <div className="mt-2.5 flex flex-wrap items-center justify-center gap-3 text-[11px] text-gray-400">
              <span>蓝框：90% 动作安全区</span>
              <span>虚线：80% 标题安全区</span>
              <span>点中人物/道具直接拖放站位</span>
            </div>
          </div>

          {/* 右栏：机位系统、运镜轨迹与导出回填 */}
          <div className="flex min-h-0 flex-col border-l border-line">
            <div className="min-h-0 flex-1 space-y-3.5 overflow-y-auto p-3.5 text-xs">
              {/* 景别预设 */}
              <div className="space-y-1.5">
                <div className="text-[11px] font-semibold text-gray-200">景别预设（自动对准主体）</div>
                <div className="grid grid-cols-5 gap-1">
                  {(['远景', '全景', '中景', '近景', '特写'] as const).map((sz) => (
                    <button
                      key={sz}
                      type="button"
                      onClick={() => applyShotSizePreset(sz)}
                      className={`rounded-lg border py-1.5 text-[11px] font-medium transition ${
                        state.camera.shot_size === sz
                          ? 'border-sky-400 bg-sky-500/25 text-white'
                          : 'border-line bg-white/[0.03] text-gray-300 hover:border-lineLight'
                      }`}
                    >
                      {sz}
                    </button>
                  ))}
                </div>
              </div>

              {/* 目标画幅 */}
              <div className="flex items-center justify-between gap-2">
                <span className="text-[11px] font-semibold text-gray-200">目标画幅安全框</span>
                <div className="flex gap-1.5">
                  {(['9:16', '16:9'] as const).map((r) => (
                    <button
                      key={r}
                      type="button"
                      onClick={() => commitState((st) => ({ ...st, aspect_ratio: r }))}
                      className={`rounded-lg border px-2.5 py-1 text-[11px] ${
                        state.aspect_ratio === r
                          ? 'border-sky-400 bg-sky-500/20 font-semibold text-white'
                          : 'border-line text-gray-400 hover:text-white'
                      }`}
                    >
                      {r === '9:16' ? '竖屏 9:16' : '横屏 16:9'}
                    </button>
                  ))}
                </div>
              </div>

              {/* 机位参数（与画面双向同步） */}
              <div className="space-y-2 rounded-2xl border border-line bg-white/[0.03] p-3 text-[11px]">
                <div className="font-semibold text-gray-200">机位与镜头参数</div>
                <label className="block space-y-1">
                  <div className="flex justify-between text-gray-400"><span>镜头焦距（广角↔长焦）</span><span className="text-sky-300">{Math.round(state.camera.focal)}mm</span></div>
                  <input type="range" min={16} max={135} step={1} value={state.camera.focal} onChange={(e) => updateCamera({ focal: Number(e.target.value) })} className="w-full accent-sky-400" />
                </label>
                <label className="block space-y-1">
                  <div className="flex justify-between text-gray-400"><span>水平环绕角</span><span className="text-sky-300">{Math.round(state.camera.yaw)}°</span></div>
                  <input type="range" min={-180} max={180} step={1} value={state.camera.yaw} onChange={(e) => updateCamera({ yaw: Number(e.target.value) })} className="w-full accent-sky-400" />
                </label>
                <label className="block space-y-1">
                  <div className="flex justify-between text-gray-400"><span>俯仰机位（仰拍↔俯拍）</span><span className="text-sky-300">{Math.round(state.camera.pitch)}°</span></div>
                  <input type="range" min={-40} max={55} step={1} value={state.camera.pitch} onChange={(e) => updateCamera({ pitch: Number(e.target.value) })} className="w-full accent-sky-400" />
                </label>
                <label className="block space-y-1">
                  <div className="flex justify-between text-gray-400"><span>机位距离</span><span className="text-sky-300">{state.camera.dist.toFixed(2)}m</span></div>
                  <input type="range" min={1.2} max={15} step={0.05} value={state.camera.dist} onChange={(e) => updateCamera({ dist: Number(e.target.value) })} className="w-full accent-sky-400" />
                </label>
              </div>

              {/* 运镜轨迹编辑器 */}
              <div className="space-y-2 rounded-2xl border border-line bg-white/[0.03] p-3 text-[11px]">
                <div className="flex items-center justify-between">
                  <span className="inline-flex items-center gap-1 font-semibold text-gray-200">
                    <Video className="h-3.5 w-3.5 text-violet-400" /> 运镜轨迹（视频生成生效）
                  </span>
                  <label className="flex cursor-pointer items-center gap-1 text-gray-300">
                    <input
                      type="checkbox"
                      checked={state.motion_track.enabled}
                      onChange={(e) =>
                        commitState((st) => {
                          st.motion_track.enabled = e.target.checked
                          return st
                        })
                      }
                      className="accent-violet-400"
                    />
                    启用
                  </label>
                </div>

                {state.motion_track.enabled && (
                  <>
                    <div className="grid grid-cols-4 gap-1">
                      {MOTION_TYPES.map((mt) => (
                        <button
                          key={mt}
                          type="button"
                          onClick={() =>
                            commitState((st) => {
                              st.motion_track.motion_type = mt
                              return st
                            })
                          }
                          className={`rounded-lg border py-1 text-[10px] ${
                            state.motion_track.motion_type === mt
                              ? 'border-violet-400 bg-violet-500/25 font-semibold text-white'
                              : 'border-line text-gray-400 hover:text-white'
                          }`}
                        >
                          {mt}
                        </button>
                      ))}
                    </div>
                    <div className="grid grid-cols-3 gap-1.5">
                      <button
                        type="button"
                        onClick={() => {
                          commitState((st) => {
                            st.motion_track.start_camera = cloneState(st.camera)
                            return st
                          })
                          notify('已将当前机位设为起幅')
                        }}
                        className="rounded-lg border border-line bg-white/[0.04] py-1 text-[10px] text-gray-200 hover:bg-white/[0.09]"
                      >
                        设为起幅
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          commitState((st) => {
                            st.motion_track.end_camera = cloneState(st.camera)
                            return st
                          })
                          notify('已将当前机位设为落幅')
                        }}
                        className="rounded-lg border border-line bg-white/[0.04] py-1 text-[10px] text-gray-200 hover:bg-white/[0.09]"
                      >
                        设为落幅
                      </button>
                      <button
                        type="button"
                        onClick={() => setPreviewPlaying((v) => !v)}
                        className="inline-flex items-center justify-center gap-1 rounded-lg border border-violet-400/50 bg-violet-500/20 py-1 text-[10px] font-medium text-violet-200 hover:bg-violet-500/30"
                      >
                        {previewPlaying ? <Square className="h-3 w-3" /> : <Play className="h-3 w-3" />}
                        {previewPlaying ? '停止' : '预览'}
                      </button>
                    </div>
                    <div className="rounded-lg bg-white/[0.04] px-2 py-1.5 text-[10px] text-violet-200">
                      起幅：{state.motion_track.start_camera.shot_size}({Math.round(state.motion_track.start_camera.focal)}mm) → 落幅：{state.motion_track.end_camera.shot_size}({Math.round(state.motion_track.end_camera.focal)}mm)
                    </div>
                  </>
                )}
              </div>

              {/* 导出模式选择（按模型能力自动推荐） */}
              <div className="space-y-1.5 rounded-2xl border border-line bg-white/[0.03] p-3 text-[11px]">
                <div className="flex items-center justify-between">
                  <span className="font-semibold text-gray-200">导出与回填模式</span>
                  {detail?.recommended_mode && (
                    <span className="inline-flex items-center gap-0.5 text-[10px] text-emerald-300">
                      <Sparkles className="h-3 w-3" /> 推荐：{detail.recommended_mode.mode === 'both' ? '双导出' : detail.recommended_mode.mode === 'prompt_only' ? '仅提示词' : '仅参考图'}
                    </span>
                  )}
                </div>
                <div className="grid grid-cols-3 gap-1">
                  {[
                    { id: 'both' as const, label: '参考图+提示词' },
                    { id: 'prompt_only' as const, label: '仅提示词' },
                    { id: 'ref_only' as const, label: '仅参考图' },
                  ].map((m) => (
                    <button
                      key={m.id}
                      type="button"
                      onClick={() => setState((prev) => ({ ...prev, export_mode: m.id }))}
                      className={`rounded-lg border py-1.5 text-[10px] font-medium ${
                        state.export_mode === m.id
                          ? 'border-sky-400 bg-sky-500/25 text-white'
                          : 'border-line text-gray-400 hover:text-white'
                      }`}
                    >
                      {m.label}
                    </button>
                  ))}
                </div>
                {detail?.recommended_mode?.reason && (
                  <p className="text-[10px] leading-relaxed text-gray-400">{detail.recommended_mode.reason}</p>
                )}
              </div>

              {/* 结构化提示词实时预览 */}
              <div className="space-y-1 rounded-2xl border border-line bg-white/[0.03] p-2.5 text-[10px] leading-relaxed text-gray-300">
                <div className="font-semibold text-sky-300">实时结构化构图提示词预览</div>
                <p>{localPrompt.composition}</p>
              </div>
            </div>

            {/* 底部固定操作条 */}
            <div className="flex items-center justify-end gap-2 border-t border-line px-3.5 py-3">
              <button
                type="button"
                onClick={onClose}
                className="rounded-xl border border-line px-3.5 py-2 text-xs text-gray-300 hover:text-white"
              >
                取消
              </button>
              <button
                type="button"
                disabled={busy}
                onClick={handleExport}
                className="btn-aurora inline-flex flex-1 items-center justify-center gap-1.5 rounded-xl px-4 py-2 text-xs font-semibold disabled:opacity-50"
              >
                {busy ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Check className="h-3.5 w-3.5" />}
                {activeShotId ? '一键导出并回填分镜' : '导出构图到画布'}
              </button>
            </div>
          </div>
        </div>
      </div>
    </div>
  )
}
