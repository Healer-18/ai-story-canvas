import React, { useCallback, useEffect, useState } from 'react'
import {
  Background,
  BackgroundVariant,
  Controls,
  Handle,
  MiniMap,
  Position,
  ReactFlow,
  useEdgesState,
  useNodesState,
  type NodeProps,
} from '@xyflow/react'
import { Clapperboard, Film, Image as ImageIcon, LayoutGrid, Loader2, RefreshCw, Sparkles, User, Wand2, X } from 'lucide-react'
import { api } from '../api'
import type { ActiveView, ModelConfig } from '../types'

interface Props {
  projectId: number
  refreshToken: number
  models: ModelConfig[]
  onRefresh: () => Promise<void>
  onSwitchView: (v: ActiveView) => void
  onToast: (t: string, isErr?: boolean) => void
}

const KIND_STYLE: Record<string, { border: string; bar: string; badge: string }> = {
  script: { border: 'border-amber-400/35', bar: 'from-amber-400 to-orange-500', badge: 'bg-amber-500/20 text-amber-200' },
  style: { border: 'border-pink-400/35', bar: 'from-pink-400 to-fuchsia-500', badge: 'bg-pink-500/20 text-pink-200' },
  character: { border: 'border-sky-400/35', bar: 'from-sky-400 to-blue-500', badge: 'bg-sky-500/20 text-sky-200' },
  scene: { border: 'border-emerald-400/35', bar: 'from-emerald-400 to-teal-500', badge: 'bg-emerald-500/20 text-emerald-200' },
  prop: { border: 'border-cyan-400/35', bar: 'from-cyan-400 to-sky-500', badge: 'bg-cyan-500/20 text-cyan-200' },
  image: { border: 'border-indigo-400/35', bar: 'from-indigo-400 to-sky-500', badge: 'bg-indigo-500/20 text-indigo-200' },
  video: { border: 'border-violet-400/35', bar: 'from-violet-400 to-purple-500', badge: 'bg-violet-500/20 text-violet-200' },
  shot_image: { border: 'border-blue-400/35', bar: 'from-blue-400 to-sky-500', badge: 'bg-blue-500/20 text-blue-200' },
  shot_video: { border: 'border-violet-400/35', bar: 'from-violet-400 to-fuchsia-500', badge: 'bg-violet-500/20 text-violet-200' },
  export: { border: 'border-white/40', bar: 'from-sky-300 via-white to-violet-300', badge: 'bg-white/15 text-white' },
}

const StudioNode: React.FC<NodeProps> = ({ data, selected }) => {
  const d = data as any
  const style = KIND_STYLE[d.kind] || {
    border: 'border-line',
    bar: 'from-gray-500 to-gray-600',
    badge: 'bg-surfaceHover text-gray-300',
  }

  return (
    <div
      className={`w-[272px] overflow-hidden rounded-2xl border bg-[#11141e]/95 shadow-[0_14px_34px_rgba(0,0,0,0.65)] backdrop-blur-md transition-all ${style.border} ${
        selected ? 'ring-2 ring-sky-400 shadow-[0_0_28px_rgba(56,189,248,0.28)]' : ''
      }`}
    >
      <div className={`h-1 w-full bg-gradient-to-r ${style.bar}`} />
      <Handle type="target" position={Position.Left} className="!h-2.5 !w-2.5 !border-2 !border-[#0a0c12] !bg-sky-400" />

      <div className="flex items-center justify-between border-b border-line px-3 py-2">
        <span className={`rounded-md px-2 py-0.5 text-[10px] font-medium ${style.badge}`}>{d.badge}</span>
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

      {(d.mediaUrl || d.imageUrl) && (
        <div className="h-32 w-full overflow-hidden bg-[#080a0f]">
          {d.mediaUrl ? (
            <video src={d.mediaUrl} className="h-full w-full object-contain" muted loop playsInline />
          ) : (
            <img src={d.imageUrl} alt={d.title} className="h-full w-full object-contain" />
          )}
        </div>
      )}

      {!(d.mediaUrl || d.imageUrl) && ['character', 'scene', 'prop', 'shot_image', 'shot_video', 'export'].includes(d.kind) && (
        <div className="flex h-16 items-center justify-center bg-[#0d1018] text-gray-600">
          {d.kind === 'character' ? (
            <User className="h-6 w-6 opacity-70" />
          ) : d.kind === 'shot_video' ? (
            <Film className="h-6 w-6 opacity-70" />
          ) : d.kind === 'export' ? (
            <Clapperboard className="h-6 w-6 opacity-70" />
          ) : (
            <ImageIcon className="h-6 w-6 opacity-70" />
          )}
        </div>
      )}

      <div className="p-3">
        <div className="truncate text-xs font-semibold text-white">{d.title}</div>
        <div className="mt-1 line-clamp-2 text-[11px] leading-relaxed text-gray-400">{d.subtitle}</div>
      </div>

      <Handle type="source" position={Position.Right} className="!h-2.5 !w-2.5 !border-2 !border-[#0a0c12] !bg-sky-400" />
    </div>
  )
}

const nodeTypes = { studioNode: StudioNode }

export const CanvasView: React.FC<Props> = ({ projectId, refreshToken, models, onRefresh, onSwitchView, onToast }) => {
  const [nodes, setNodes, onNodesChange] = useNodesState<any>([])
  const [edges, setEdges, onEdgesChange] = useEdgesState<any>([])
  const [loading, setLoading] = useState(false)
  const [selectedNode, setSelectedNode] = useState<any | null>(null)
  const [nodeModelId, setNodeModelId] = useState<string>('')
  const [nodeMode, setNodeMode] = useState<string>('')
  const [busy, setBusy] = useState(false)

  const loadGraph = useCallback(async () => {
    setLoading(true)
    try {
      const g = await api.getCanvas(projectId)
      setNodes(g.nodes)
      setEdges(g.edges)
      setSelectedNode((prev: any) => (prev ? g.nodes.find((n: any) => n.id === prev.id) || null : null))
    } catch (err: any) {
      onToast(err.message || '加载画布失败', true)
    } finally {
      setLoading(false)
    }
  }, [projectId, setNodes, setEdges, onToast])

  useEffect(() => {
    loadGraph()
  }, [loadGraph, refreshToken])

  useEffect(() => {
    setSelectedNode(null)
  }, [projectId])

  const handleNodeDragStop = async (_: any, node: any) => {
    try {
      await api.saveCanvasPositions(projectId, { [node.id]: node.position })
    } catch {
      // 忽略偶发保存错误
    }
  }

  const handleResetLayout = async () => {
    try {
      await api.resetCanvasLayout(projectId)
      await loadGraph()
      onToast('已恢复自动对齐布局')
    } catch (err: any) {
      onToast(err.message || '重置布局失败', true)
    }
  }

  const handleGenerateNode = async () => {
    if (!selectedNode) return
    const d = selectedNode.data
    setBusy(true)
    try {
      const model_config_id = nodeModelId ? Number(nodeModelId) : null
      if (['character', 'scene', 'prop', 'image', 'video'].includes(d.kind)) {
        await api.generateAsset(d.entityId, {
          model_config_id,
          mode: nodeMode || undefined,
        })
      } else if (d.kind === 'shot_image') {
        if (nodeMode === 'image_to_video' || nodeMode === 'text_to_video') {
          await api.generateShotVideo(d.entityId, {
            model_config_id,
            mode: nodeMode,
          })
        } else {
          await api.generateShotImage(d.entityId, {
            model_config_id,
            mode: nodeMode || 'text_to_image',
          })
        }
      } else if (d.kind === 'shot_video') {
        await api.generateShotVideo(d.entityId, {
          model_config_id,
          mode: nodeMode || (d.imageUrl ? 'image_to_video' : 'text_to_video'),
        })
      } else if (d.kind === 'export') {
        onSwitchView('editor')
        return
      }
      await onRefresh()
      await loadGraph()
      onToast(`节点「${d.title}」执行完成`)
    } catch (err: any) {
      onToast(err.message || '节点生成失败', true)
    } finally {
      setBusy(false)
    }
  }

  const isVideoNode = selectedNode?.data?.kind === 'shot_video' || selectedNode?.data?.kind === 'video'
  // 依据当前所选生成模式动态筛选模型，避免图片节点切换图生视频时下拉框仍是生图模型
  const useVideoModels = nodeMode === 'image_to_video' || nodeMode === 'text_to_video' || (!nodeMode && isVideoNode)
  const candidateModels = models.filter(
    (m) => m.capability === (useVideoModels ? 'video' : 'image') && m.provider_type !== 'musetalk_local',
  )

  return (
    <div className="relative h-full w-full overflow-hidden">
      {/* 左上角悬浮控制条 */}
      <div className="glass-panel absolute left-4 top-4 z-10 flex items-center gap-2 rounded-full border border-line px-3.5 py-1.5 shadow-xl">
        <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-white">
          <Wand2 className="h-3.5 w-3.5 text-sky-400" /> 无限节点画布
        </span>
        <span className="h-3.5 w-px bg-line" />
        <button
          onClick={loadGraph}
          className="inline-flex items-center gap-1 rounded-full px-2.5 py-1 text-xs text-gray-300 transition hover:bg-white/[0.08] hover:text-white"
        >
          <RefreshCw className={`h-3 w-3 ${loading ? 'animate-spin' : ''}`} /> 刷新同步
        </button>
        <button
          onClick={handleResetLayout}
          className="inline-flex items-center gap-1 rounded-full px-2.5 py-1 text-xs text-gray-300 transition hover:bg-white/[0.08] hover:text-white"
        >
          <LayoutGrid className="h-3 w-3" /> 整理排版
        </button>
        <span className="rounded-full bg-white/[0.06] px-2 py-0.5 text-[11px] text-gray-400">{nodes.length} 节点</span>
      </div>

      <ReactFlow
        nodes={nodes}
        edges={edges}
        onNodesChange={onNodesChange}
        onEdgesChange={onEdgesChange}
        onNodeDragStop={handleNodeDragStop}
        onNodeClick={(_, node) => {
          setSelectedNode(node)
          setNodeModelId('')
          if (node.data.kind === 'shot_video' || node.data.kind === 'video') {
            setNodeMode(node.data.imageUrl ? 'image_to_video' : 'text_to_video')
          } else if (node.data.kind === 'shot_image') {
            setNodeMode('text_to_image')
          } else {
            setNodeMode('text_to_image')
          }
        }}
        nodeTypes={nodeTypes}
        fitView
        fitViewOptions={{ padding: 0.1, minZoom: 0.35 }}
        minZoom={0.22}
        maxZoom={1.65}
      >
        <Background variant={BackgroundVariant.Dots} gap={24} size={1.2} color="rgba(148,163,184,0.18)" />
        <Controls />
        <MiniMap nodeColor={() => '#38bdf8'} maskColor="rgba(7,8,12,0.78)" />
      </ReactFlow>

      {/* 右上角节点检查器浮窗 */}
      {selectedNode && (
        <div className="glass-card absolute right-4 top-4 z-10 w-80 animate-modalIn rounded-2xl p-4 shadow-2xl">
          <div className="mb-2.5 flex items-start justify-between gap-2">
            <div>
              <div className="text-[11px] font-medium text-sky-400">{selectedNode.data.badge}</div>
              <div className="text-sm font-semibold text-white">{selectedNode.data.title}</div>
            </div>
            <button onClick={() => setSelectedNode(null)} className="rounded-lg p-1 text-gray-400 hover:bg-white/[0.08] hover:text-white">
              <X className="h-4 w-4" />
            </button>
          </div>
          <p className="mb-3 line-clamp-3 text-xs leading-relaxed text-gray-400">{selectedNode.data.subtitle}</p>

          {selectedNode.data.mediaUrl && (
            <video src={selectedNode.data.mediaUrl} controls className="mb-3 max-h-44 w-full rounded-xl border border-line bg-black" />
          )}
          {!selectedNode.data.mediaUrl && selectedNode.data.imageUrl && (
            <img src={selectedNode.data.imageUrl} className="mb-3 max-h-44 w-full rounded-xl border border-line bg-[#080a0f] object-contain" />
          )}

          {['character', 'scene', 'prop', 'image', 'video', 'shot_image', 'shot_video'].includes(selectedNode.data.kind) && (
            <div className="space-y-2.5 text-xs">
              <div>
                <label className="mb-1 block text-gray-400">执行模式</label>
                <select
                  value={nodeMode}
                  onChange={(e) => {
                    setNodeMode(e.target.value)
                    setNodeModelId('')
                  }}
                  className="w-full rounded-xl border border-line bg-[#0e1118] px-3 py-2 text-xs text-white outline-none focus:border-sky-400/60"
                >
                  {isVideoNode ? (
                    <>
                      <option value="image_to_video">图生视频</option>
                      <option value="text_to_video">文生视频</option>
                    </>
                  ) : (
                    <>
                      <option value="text_to_image">文生图</option>
                      <option value="image_to_image">图生图</option>
                      <option value="image_to_video">图生视频</option>
                    </>
                  )}
                </select>
              </div>
              <div>
                <label className="mb-1 block text-gray-400">指定{useVideoModels ? '视频' : '生图'}模型</label>
                <select
                  value={nodeModelId}
                  onChange={(e) => setNodeModelId(e.target.value)}
                  className="w-full rounded-xl border border-line bg-[#0e1118] px-3 py-2 text-xs text-white outline-none focus:border-sky-400/60"
                >
                  <option value="">跟随默认{useVideoModels ? '视频' : '生图'}模型</option>
                  {candidateModels.map((m) => (
                    <option key={m.id} value={String(m.id)}>
                      {m.name}
                    </option>
                  ))}
                </select>
              </div>
              <button
                onClick={handleGenerateNode}
                disabled={busy}
                className="flex w-full items-center justify-center gap-1.5 rounded-xl bg-white py-2.5 text-xs font-semibold text-black shadow-glow transition hover:bg-gray-200 disabled:opacity-60"
              >
                {busy ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Sparkles className="h-3.5 w-3.5" />}
                {busy ? '正在执行...' : '立即执行该节点'}
              </button>
            </div>
          )}

          {selectedNode.data.kind === 'export' && (
            <button
              onClick={() => onSwitchView('editor')}
              className="w-full rounded-xl bg-white py-2.5 text-xs font-semibold text-black shadow-glow transition hover:bg-gray-200"
            >
              前往剪辑器导出成片
            </button>
          )}
        </div>
      )}
    </div>
  )
}
