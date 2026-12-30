import React, { useState } from 'react'
import { Handle, Position, type NodeProps } from '@xyflow/react'
import {
  Camera,
  Clapperboard,
  FileText,
  Film,
  FolderKanban,
  Grid2x2,
  Image as ImageIcon,
  Play,
  User,
} from 'lucide-react'

export const KIND_STYLE: Record<string, { border: string; bar: string; badge: string }> = {
  script: { border: 'border-amber-400/40', bar: 'from-amber-400 to-orange-500', badge: 'bg-amber-500/20 text-amber-200' },
  style: { border: 'border-pink-400/40', bar: 'from-pink-400 to-fuchsia-500', badge: 'bg-pink-500/20 text-pink-200' },
  character: { border: 'border-sky-400/40', bar: 'from-teal-400 to-sky-500', badge: 'bg-sky-500/20 text-sky-200' },
  scene: { border: 'border-emerald-400/40', bar: 'from-emerald-400 to-teal-500', badge: 'bg-emerald-500/20 text-emerald-200' },
  prop: { border: 'border-cyan-400/40', bar: 'from-cyan-400 to-blue-500', badge: 'bg-cyan-500/20 text-cyan-200' },
  text: { border: 'border-slate-400/40', bar: 'from-slate-400 to-zinc-500', badge: 'bg-slate-500/20 text-slate-200' },
  image: { border: 'border-indigo-400/40', bar: 'from-indigo-400 to-sky-500', badge: 'bg-indigo-500/20 text-indigo-200' },
  video: { border: 'border-violet-400/40', bar: 'from-violet-400 to-purple-500', badge: 'bg-violet-500/20 text-violet-200' },
  audio: { border: 'border-amber-400/40', bar: 'from-amber-400 to-yellow-500', badge: 'bg-amber-500/20 text-amber-200' },
  camera3d: { border: 'border-fuchsia-400/45', bar: 'from-fuchsia-400 to-sky-400', badge: 'bg-fuchsia-500/20 text-fuchsia-200' },
  storyboard_grid: { border: 'border-teal-400/45', bar: 'from-teal-400 via-sky-400 to-indigo-400', badge: 'bg-teal-500/20 text-teal-200' },
  shot_image: { border: 'border-blue-400/40', bar: 'from-blue-400 to-cyan-400', badge: 'bg-blue-500/20 text-blue-200' },
  shot_video: { border: 'border-violet-400/40', bar: 'from-violet-400 to-fuchsia-500', badge: 'bg-violet-500/20 text-violet-200' },
  export: { border: 'border-white/45', bar: 'from-teal-300 via-sky-300 to-violet-300', badge: 'bg-white/15 text-white' },
}

const StudioNodeImpl: React.FC<NodeProps> = ({ data, selected }) => {
  const d = data as any
  const [hovered, setHovered] = useState(false)
  const style = KIND_STYLE[d.kind] || {
    border: 'border-line',
    bar: 'from-gray-500 to-gray-600',
    badge: 'bg-surfaceHover text-gray-300',
  }

  return (
    <div
      className={`w-[272px] overflow-hidden rounded-2xl border bg-[#0e111b] shadow-lg transition-shadow duration-150 ${style.border} ${
        selected ? 'ring-2 ring-sky-400/80 shadow-[0_0_20px_rgba(56,189,248,0.22)]' : ''
      }`}
    >
      <div className={`h-[2px] w-full bg-gradient-to-r ${style.bar}`} />
      <Handle type="target" position={Position.Left} className="!h-3 !w-3 !border-2 !border-[#080a10] !bg-teal-400" />

      <div className="flex items-center justify-between border-b border-line px-3 py-2">
        <span className={`rounded-full px-2 py-0.5 text-[10px] font-medium ${style.badge}`}>{d.badge}</span>
        <span className="inline-flex items-center gap-1.5 text-[10px] text-gray-400">
          <span
            className={`h-1.5 w-1.5 rounded-full ${
              d.status === 'done'
                ? 'bg-emerald-400'
                : d.status === 'running'
                  ? 'animate-ping bg-sky-400'
                  : d.status === 'failed'
                    ? 'bg-red-400'
                    : 'bg-gray-600'
            }`}
          />
          {d.status === 'done' ? '已就绪' : d.status === 'running' ? '生成中' : d.status === 'failed' ? '失败' : '待生成'}
        </span>
      </div>

      {d.kind === 'audio' && d.mediaUrl ? (
        <div className="flex h-16 items-center justify-center bg-[#06080d] px-3" onClick={(e) => e.stopPropagation()}>
          <audio src={d.mediaUrl} controls className="h-8 w-full" />
        </div>
      ) : (d.mediaUrl || d.imageUrl) ? (
        <div
          className="relative h-32 w-full overflow-hidden bg-[#06080d]"
          onMouseEnter={() => {
            if (d.mediaUrl) setHovered(true)
          }}
          onMouseLeave={() => {
            if (d.mediaUrl) setHovered(false)
          }}
        >
          {d.mediaUrl ? (
            hovered || !d.imageUrl ? (
              <video
                src={d.imageUrl ? d.mediaUrl : `${d.mediaUrl}#t=0.1`}
                poster={d.imageUrl || undefined}
                preload="metadata"
                autoPlay={hovered}
                muted
                loop
                playsInline
                className="h-full w-full object-cover"
              />
            ) : (
              <img
                src={d.imageUrl}
                alt={d.title}
                loading="lazy"
                decoding="async"
                className={`h-full w-full object-cover ${d.kind === 'character' ? 'object-[50%_18%]' : 'object-center'}`}
              />
            )
          ) : (
            <img
              src={d.imageUrl}
              alt={d.title}
              loading="lazy"
              decoding="async"
              className={`h-full w-full object-cover ${d.kind === 'character' ? 'object-[50%_18%]' : 'object-center'}`}
            />
          )}
          {d.mediaUrl && !hovered && (
            <span className="poster-keep-white pointer-events-none absolute bottom-1.5 left-1.5 inline-flex items-center gap-1 rounded-md bg-black/75 px-1.5 py-0.5 text-[9px] font-medium text-white">
              <Play className="h-2.5 w-2.5 fill-current" /> 悬停预览
            </span>
          )}
          {d.kind === 'storyboard_grid' && (
            <span className="poster-keep-white absolute bottom-1.5 right-1.5 rounded-md bg-black/75 px-1.5 py-0.5 text-[9px] font-semibold text-teal-200">
              点击节点可选格切图
            </span>
          )}
          {d.turnaroundUrl && (
            <span className="poster-keep-white absolute left-1.5 top-1.5 rounded-md bg-emerald-500/90 px-1.5 py-0.5 text-[9px] font-semibold text-white">
              3视角锁
            </span>
          )}
        </div>
      ) : null}

      {!(d.mediaUrl || d.imageUrl) && ['character', 'scene', 'prop', 'shot_image', 'shot_video', 'export', 'camera3d', 'storyboard_grid', 'text'].includes(d.kind) && (
        <div className="flex h-16 items-center justify-center bg-[#0a0d16] text-gray-500">
          {d.kind === 'character' ? (
            <User className="h-6 w-6 opacity-70" />
          ) : d.kind === 'shot_video' ? (
            <Film className="h-6 w-6 opacity-70" />
          ) : d.kind === 'export' ? (
            <Clapperboard className="h-6 w-6 opacity-70" />
          ) : d.kind === 'camera3d' ? (
            <Camera className="h-6 w-6 text-fuchsia-400 opacity-80" />
          ) : d.kind === 'storyboard_grid' ? (
            <Grid2x2 className="h-6 w-6 text-teal-400 opacity-80" />
          ) : d.kind === 'text' ? (
            <FileText className="h-6 w-6 opacity-70" />
          ) : (
            <ImageIcon className="h-6 w-6 opacity-70" />
          )}
        </div>
      )}

      <div className="p-3">
        <div className="truncate text-xs font-semibold text-white">{d.title}</div>
        <div className="mt-1 line-clamp-2 text-[11px] leading-relaxed text-gray-400">{d.subtitle}</div>
      </div>

      <Handle type="source" position={Position.Right} className="!h-3 !w-3 !border-2 !border-[#080a10] !bg-violet-400" />
    </div>
  )
}

const GroupNodeImpl: React.FC<NodeProps> = ({ data, selected }) => {
  const d = data as any
  return (
    <div
      className={`h-full w-full rounded-3xl border-2 border-dashed bg-sky-500/[0.04] transition-colors ${
        selected ? 'border-sky-400 shadow-[0_0_18px_rgba(56,189,248,0.18)]' : 'border-sky-400/35'
      }`}
    >
      <div className="inline-flex items-center gap-1.5 rounded-br-2xl rounded-tl-2xl border-b border-r border-sky-400/30 bg-sky-500/20 px-3 py-1 text-[11px] font-semibold text-sky-200">
        <FolderKanban className="h-3 w-3" />
        <span>{d.label || '工作流模板组'}</span>
      </div>
    </div>
  )
}

export const StudioNode = React.memo(StudioNodeImpl)
export const GroupNode = React.memo(GroupNodeImpl)

export const canvasNodeTypes = { studioNode: StudioNode, groupNode: GroupNode }
