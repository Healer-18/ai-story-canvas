import React, { useCallback, useEffect, useRef, useState } from 'react'
import {
  Background,
  BackgroundVariant,
  Controls,
  Handle,
  MiniMap,
  Position,
  ReactFlow,
  ReactFlowProvider,
  useEdgesState,
  useNodesState,
  useReactFlow,
  type Connection,
  type NodeProps,
} from '@xyflow/react'
import {
  Bookmark,
  Box,
  Camera,
  Clapperboard,
  FastForward,
  FileText,
  Film,
  FolderKanban,
  Grid2x2,
  Image as ImageIcon,
  LayoutGrid,
  Loader2,
  Play,
  Plus,
  RefreshCw,
  Rewind,
  Sparkles,
  SwitchCamera,
  Trash2,
  Upload,
  User,
  X,
} from 'lucide-react'
import { api } from '../api'
import type { ActiveView, AppTheme, Asset, CanvasGroup, CanvasLaunchIntent, FreeCanvasBoard, LibraryItem, ModelConfig, Shot, WorkflowTemplate } from '../types'
import { Director3DModal } from './Director3DModal'

interface Props {
  projectId: number
  refreshToken: number
  models: ModelConfig[]
  shots: Shot[]
  assets?: Asset[]
  libraryItems?: LibraryItem[]
  theme: AppTheme
  launchIntent?: CanvasLaunchIntent
  onClearLaunchIntent?: () => void
  onRefresh: () => Promise<void>
  onSwitchView: (v: ActiveView) => void
  onToast: (t: string, isErr?: boolean) => void
}

const KIND_STYLE: Record<string, { border: string; bar: string; badge: string }> = {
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

const StudioNode: React.FC<NodeProps> = ({ data, selected }) => {
  const d = data as any
  const style = KIND_STYLE[d.kind] || {
    border: 'border-line',
    bar: 'from-gray-500 to-gray-600',
    badge: 'bg-surfaceHover text-gray-300',
  }

  return (
    <div
      className={`w-[272px] overflow-hidden rounded-2xl border bg-[#0e111b]/95 shadow-[0_14px_32px_rgba(0,0,0,0.55)] backdrop-blur-xl transition-all ${style.border} ${
        selected ? 'ring-2 ring-sky-400/80 shadow-[0_0_24px_rgba(56,189,248,0.22)]' : ''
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
        <div className="relative h-32 w-full overflow-hidden bg-[#06080d]">
          {d.mediaUrl ? (
            <video src={d.mediaUrl} className="h-full w-full object-cover" muted loop playsInline />
          ) : (
            <img
              src={d.imageUrl}
              alt={d.title}
              className={`h-full w-full object-cover ${d.kind === 'character' ? 'object-[50%_18%]' : 'object-center'}`}
            />
          )}
          {d.kind === 'storyboard_grid' && (
            <span className="poster-keep-white absolute bottom-1.5 right-1.5 rounded-md bg-black/75 px-1.5 py-0.5 text-[9px] font-semibold text-teal-200">
              点击节点可选格切图
            </span>
          )}
          {d.turnaroundUrl && (
            <span className="poster-keep-white absolute left-1.5 top-1.5 rounded-md bg-emerald-500/85 px-1.5 py-0.5 text-[9px] font-semibold text-white">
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

const GroupNode: React.FC<NodeProps> = ({ data, selected }) => {
  const d = data as any
  return (
    <div
      className={`h-full w-full rounded-3xl border-2 border-dashed bg-sky-500/[0.04] transition ${
        selected ? 'border-sky-400 shadow-[0_0_24px_rgba(56,189,248,0.2)]' : 'border-sky-400/35'
      }`}
    >
      <div className="inline-flex items-center gap-1.5 rounded-br-2xl rounded-tl-2xl border-b border-r border-sky-400/30 bg-sky-500/15 px-3 py-1 text-[11px] font-semibold text-sky-200 backdrop-blur">
        <FolderKanban className="h-3 w-3" />
        <span>{d.label || '工作流模板组'}</span>
      </div>
    </div>
  )
}

const nodeTypes = { studioNode: StudioNode, groupNode: GroupNode }

const CanvasInner: React.FC<Props> = ({
  projectId,
  refreshToken,
  models,
  shots,
  assets = [],
  libraryItems = [],
  theme,
  launchIntent,
  onClearLaunchIntent,
  onRefresh,
  onSwitchView,
  onToast,
}) => {
  const { screenToFlowPosition } = useReactFlow()
  const [canvasMode, setCanvasMode] = useState<'pipeline' | 'free'>('pipeline')
  const [freeBoards, setFreeBoards] = useState<FreeCanvasBoard[]>([{ id: 'main', name: '主画板 · 灵感编排', nodes: [], edges: [] }])
  const [activeBoardId, setActiveBoardId] = useState('main')
  const [freePickerOpen, setFreePickerOpen] = useState(false)
  const [writebackShotId, setWritebackShotId] = useState<string>('')
  const [nodes, setNodes, onNodesChange] = useNodesState<any>([])
  const [edges, setEdges, onEdgesChange] = useEdgesState<any>([])
  const [groups, setGroups] = useState<CanvasGroup[]>([])
  const [templates, setTemplates] = useState<WorkflowTemplate[]>([])
  const [templatesOpen, setTemplatesOpen] = useState(false)
  const [loading, setLoading] = useState(false)
  const [selectedNode, setSelectedNode] = useState<any | null>(null)
  const [nodeModelId, setNodeModelId] = useState<string>('')
  const [nodeMode, setNodeMode] = useState<string>('')
  const [splitTargetShotId, setSplitTargetShotId] = useState<string>('')
  const [quickPrompt, setQuickPrompt] = useState('')
  const [busy, setBusy] = useState(false)
  const [draggingFile, setDraggingFile] = useState(false)
  const [director3DOpen, setDirector3DOpen] = useState(false)
  const [director3DTargetAssetId, setDirector3DTargetAssetId] = useState<number | null>(null)
  const [quickMenu, setQuickMenu] = useState<{ screenX: number; screenY: number; flowX: number; flowY: number } | null>(null)
  const lastPaneClickRef = useRef<number>(0)

  const loadTemplates = useCallback(async () => {
    try {
      const list = await api.listWorkflowTemplates()
      setTemplates(list)
    } catch {
      // 忽略
    }
  }, [])

  const loadGraph = useCallback(async () => {
    setLoading(true)
    try {
      const g = await api.getCanvas(projectId)
      setNodes(g.nodes)
      setEdges(g.edges)
      setGroups(g.groups || [])
      setSelectedNode((prev: any) => (prev ? g.nodes.find((n: any) => n.id === prev.id) || null : null))
    } catch (err: any) {
      onToast(err.message || '加载画布失败', true)
    } finally {
      setLoading(false)
    }
  }, [projectId, setNodes, setEdges, onToast])

  const loadFreeBoards = useCallback(async () => {
    try {
      const state = await api.getFreeCanvas(projectId)
      setFreeBoards(state.boards)
      setActiveBoardId(state.active_board_id)
      const active = state.boards.find((b) => b.id === state.active_board_id) || state.boards[0]
      if (canvasMode === 'free' && active) {
        setNodes(active.nodes || [])
        setEdges(active.edges || [])
      }
    } catch {
      // 忽略
    }
  }, [projectId, canvasMode, setNodes, setEdges])

  const persistFreeBoard = useCallback(
    async (nextNodes: any[], nextEdges: any[], nextBoardId = activeBoardId, baseBoards = freeBoards) => {
      const updatedBoards = baseBoards.map((b) => (b.id === nextBoardId ? { ...b, nodes: nextNodes, edges: nextEdges } : b))
      setFreeBoards(updatedBoards)
      try {
        await api.saveFreeCanvas(projectId, { active_board_id: nextBoardId, boards: updatedBoards })
      } catch {
        // 忽略保存异常
      }
    },
    [projectId, activeBoardId, freeBoards],
  )

  useEffect(() => {
    if (canvasMode === 'free') {
      loadFreeBoards()
    } else {
      loadGraph()
    }
  }, [canvasMode, loadFreeBoards, loadGraph, refreshToken])

  useEffect(() => {
    if (!launchIntent) return
    if (launchIntent === 'templates') {
      setTemplatesOpen(true)
    } else if (launchIntent === 'camera3d') {
      setDirector3DTargetAssetId(null)
      setDirector3DOpen(true)
    } else if (launchIntent === 'grid4') {
      setCanvasMode('pipeline')
      handleCreateQuickNode('grid4')
    }
    onClearLaunchIntent?.()
  }, [launchIntent])

  useEffect(() => {
    loadTemplates()
  }, [loadTemplates])

  useEffect(() => {
    setSelectedNode(null)
    setQuickMenu(null)
  }, [projectId])

  const handleNodeDragStop = async (_: any, node: any) => {
    if (canvasMode === 'free') {
      await persistFreeBoard(nodes, edges)
      return
    }
    try {
      await api.saveCanvasPositions(projectId, { [node.id]: node.position })
    } catch {
      // 忽略偶发保存错误
    }
  }

  const handleConnect = async (conn: Connection) => {
    if (!conn.source || !conn.target) return
    if (canvasMode === 'free') {
      const newEdge = { id: `fe-${Date.now().toString(36)}`, source: conn.source, target: conn.target, animated: true }
      const nextEdges = [...edges, newEdge]
      setEdges(nextEdges)
      await persistFreeBoard(nodes, nextEdges)
      onToast('已在自由画布建立连线')
      return
    }
    try {
      await api.createCanvasEdge(projectId, conn.source, conn.target)
      await onRefresh()
      await loadGraph()
      onToast('已连线并自动建立上下游参考关联')
    } catch (err: any) {
      onToast(err.message || '连线失败', true)
    }
  }

  const handleEdgeClick = async (_: any, edge: any) => {
    if (!window.confirm('要断开这条连线吗？')) return
    if (canvasMode === 'free') {
      const nextEdges = edges.filter((e) => e.id !== edge.id)
      setEdges(nextEdges)
      await persistFreeBoard(nodes, nextEdges)
      onToast('已断开连线')
      return
    }
    try {
      await api.deleteCanvasEdge(projectId, edge.id)
      await onRefresh()
      await loadGraph()
      onToast('已断开连线')
    } catch (err: any) {
      onToast(err.message || '断开连线失败', true)
    }
  }

  const handlePaneClick = (e: React.MouseEvent) => {
    setSelectedNode(null)
    const now = Date.now()
    if (now - lastPaneClickRef.current < 320) {
      const flowPos = screenToFlowPosition({ x: e.clientX, y: e.clientY })
      setQuickMenu({ screenX: e.clientX, screenY: e.clientY, flowX: flowPos.x, flowY: flowPos.y })
      lastPaneClickRef.current = 0
    } else {
      setQuickMenu(null)
      lastPaneClickRef.current = now
    }
  }

  const handleCreateQuickNode = async (asset_type: string, x?: number, y?: number) => {
    const posX = x ?? 280 + Math.round(Math.random() * 180)
    const posY = y ?? 120 + Math.round(Math.random() * 140)
    setQuickMenu(null)
    if (canvasMode === 'free' && asset_type !== 'camera3d' && asset_type !== 'grid4' && asset_type !== 'grid9') {
      const labelMap: Record<string, string> = { text: '自由文本积木', image: '自由图片节点', video: '自由视频节点', shot: '自由分镜草稿' }
      const newNode = {
        id: `free-${Date.now().toString(36)}`,
        type: 'studioNode',
        position: { x: posX, y: posY },
        data: {
          kind: asset_type === 'shot' ? 'text' : asset_type,
          title: labelMap[asset_type] || '自由节点',
          badge: '自由节点',
          subtitle: '独立试验节点，双击编辑或拖线组合',
          prompt: '',
          status: 'idle',
        },
      }
      const nextNodes = [...nodes, newNode]
      setNodes(nextNodes)
      await persistFreeBoard(nextNodes, edges)
      onToast('已在当前自由画板新建独立节点')
      return
    }
    if (asset_type === 'grid4' || asset_type === 'grid9') {
      setBusy(true)
      try {
        await api.generateCanvasGrid(projectId, {
          grid_size: asset_type === 'grid9' ? 9 : 4,
          title: asset_type === 'grid9' ? '九宫格选镜板' : '四宫格选镜板',
          prompt: quickPrompt.trim() || '电影级短剧关键冲突镜头推演，构图富有张力',
          model_config_id: nodeModelId ? Number(nodeModelId) : null,
          canvas_x: posX,
          canvas_y: posY,
        })
        await onRefresh()
        await loadGraph()
        onToast(`已生成${asset_type === 'grid9' ? '九' : '四'}宫格选镜节点，点开即可免费切图选镜！`)
      } catch (err: any) {
        onToast(err.message || '生成宫格失败', true)
      } finally {
        setBusy(false)
      }
      return
    }
    if (asset_type === 'camera3d') {
      try {
        const created = await api.createQuickCanvasNode(projectId, { asset_type: 'camera3d', name: '3D 机位构图', x: posX, y: posY })
        await onRefresh()
        await loadGraph()
        if (created.asset?.id) {
          setDirector3DTargetAssetId(created.asset.id)
          setDirector3DOpen(true)
        }
      } catch (err: any) {
        onToast(err.message || '创建 3D 节点失败', true)
      }
      return
    }
    try {
      await api.createQuickCanvasNode(projectId, { asset_type, x: posX, y: posY })
      await onRefresh()
      await loadGraph()
      onToast('已在画布新建节点，可拖动右端圆点连线到下游')
    } catch (err: any) {
      onToast(err.message || '新建节点失败', true)
    }
  }

  const handleGroupSelected = async () => {
    const picked = nodes.filter((n) => n.selected && n.type !== 'groupNode')
    if (picked.length < 2) {
      onToast('请按住 Shift 点选（或框选）至少 2 个节点，再点「打组」', true)
      return
    }
    const label = window.prompt('输入该工作流分组的名称：', '短剧核心流水线')
    if (!label) return
    const xs = picked.map((n) => n.position.x)
    const ys = picked.map((n) => n.position.y)
    const minX = Math.min(...xs) - 36
    const minY = Math.min(...ys) - 54
    const maxX = Math.max(...xs) + 310
    const maxY = Math.max(...ys) + 270
    const nextGroup: CanvasGroup = {
      id: `grp-${Date.now().toString(36)}`,
      label: label.trim(),
      x: minX,
      y: minY,
      width: Math.max(420, maxX - minX),
      height: Math.max(280, maxY - minY),
      color: 'sky',
      node_ids: picked.map((n) => n.id),
    }
    try {
      const next = [...groups, nextGroup]
      await api.saveCanvasGroups(projectId, next)
      await loadGraph()
      onToast(`已将 ${picked.length} 个节点打组为「${nextGroup.label}」，点分组框可存为复用模板`)
    } catch (err: any) {
      onToast(err.message || '打组失败', true)
    }
  }

  const handleSaveGroupAsTemplate = async (groupNode: any) => {
    const g = groups.find((x) => x.id === groupNode.id)
    if (!g) return
    const name = window.prompt('保存为跨项目工作流模板名称：', g.label || '我的短剧模板')
    if (!name) return
    const memberNodes = nodes.filter((n) => g.node_ids.includes(n.id) && n.type !== 'groupNode')
    const baseX = memberNodes.length ? Math.min(...memberNodes.map((n) => n.position.x)) : 0
    const baseY = memberNodes.length ? Math.min(...memberNodes.map((n) => n.position.y)) : 0
    const tplNodes = memberNodes.map((n) => ({
      key: n.id,
      kind: n.data.kind === 'shot_image' || n.data.kind === 'shot_video' ? 'shot' : n.data.kind,
      title: n.data.title,
      badge: n.data.badge,
      prompt: n.data.prompt || n.data.subtitle || '',
      dx: Math.round(n.position.x - baseX),
      dy: Math.round(n.position.y - baseY),
    }))
    const memberSet = new Set(memberNodes.map((n) => n.id))
    const tplEdges = edges
      .filter((e) => memberSet.has(e.source) && memberSet.has(e.target))
      .map((e) => ({ source: e.source, target: e.target }))

    try {
      await api.createWorkflowTemplate({
        name: name.trim(),
        description: `包含 ${tplNodes.length} 个节点、${tplEdges.length} 条连线的自定义流水线模板`,
        category: '个人模板',
        nodes: tplNodes,
        edges: tplEdges,
      })
      await loadTemplates()
      onToast(`模板「${name.trim()}」已存入模板库，新项目可一键套用！`)
    } catch (err: any) {
      onToast(err.message || '保存模板失败', true)
    }
  }

  const handleDeleteGroup = async (groupId: string) => {
    try {
      const next = groups.filter((g) => g.id !== groupId)
      await api.saveCanvasGroups(projectId, next)
      setSelectedNode(null)
      await loadGraph()
      onToast('已解散分组框（节点本身不受影响）')
    } catch (err: any) {
      onToast(err.message || '解散分组失败', true)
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
      if (d.kind === 'storyboard_grid') {
        await api.generateCanvasGrid(projectId, {
          grid_size: d.gridSize === 9 ? 9 : 4,
          title: d.title,
          prompt: quickPrompt.trim() || d.prompt || d.subtitle,
          model_config_id,
          source_node_id: selectedNode.id,
        })
      } else if (['character', 'scene', 'prop', 'image', 'video'].includes(d.kind)) {
        await api.generateAsset(d.entityId, {
          model_config_id,
          mode: nodeMode || undefined,
          prompt_override: quickPrompt.trim() || undefined,
        })
      } else if (d.kind === 'shot_image') {
        if (nodeMode === 'image_to_video' || nodeMode === 'text_to_video') {
          await api.generateShotVideo(d.entityId, { model_config_id, mode: nodeMode })
        } else {
          await api.generateShotImage(d.entityId, {
            model_config_id,
            mode: nodeMode || 'image_to_image',
            prompt_override: quickPrompt.trim() || undefined,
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

  const handleRunDownstream = async () => {
    if (!selectedNode) return
    setBusy(true)
    try {
      const res = await api.runCanvasDownstream(projectId, selectedNode.id, nodeModelId ? Number(nodeModelId) : null)
      await onRefresh()
      await loadGraph()
      onToast(
        `下游连跑完成：成功 ${res.executed_count} 个节点${res.failed_count ? `，失败 ${res.failed_count} 个` : ''}`,
        res.failed_count > 0,
      )
    } catch (err: any) {
      onToast(err.message || '连跑失败', true)
    } finally {
      setBusy(false)
    }
  }

  const handleExtrapolate = async (direction: 'next_3s' | 'prev_3s' | 'reverse_angle') => {
    if (!selectedNode?.data?.imageUrl) return
    setBusy(true)
    try {
      await api.extrapolateCanvasFrame(projectId, {
        source_image_url: selectedNode.data.imageUrl,
        direction,
        prompt: quickPrompt.trim() || selectedNode.data.prompt || selectedNode.data.subtitle || '',
        model_config_id: nodeModelId ? Number(nodeModelId) : null,
        source_node_id: selectedNode.id,
      })
      await onRefresh()
      await loadGraph()
      onToast('剧情推演画面已生成并自动连线到画布！')
    } catch (err: any) {
      onToast(err.message || '推演失败', true)
    } finally {
      setBusy(false)
    }
  }

  const handleDropLocalFile = async (e: React.DragEvent) => {
    e.preventDefault()
    setDraggingFile(false)
    const file = e.dataTransfer.files?.[0]
    if (!file) return
    const pos = screenToFlowPosition({ x: e.clientX, y: e.clientY })
    setBusy(true)
    try {
      await api.dropFileToCanvas(projectId, file, pos.x, pos.y)
      await onRefresh()
      await loadGraph()
      onToast(`已将本地素材「${file.name}」落点到画布`)
    } catch (err: any) {
      onToast(err.message || '拖入文件失败', true)
    } finally {
      setBusy(false)
    }
  }

  const isVideoNode = selectedNode?.data?.kind === 'shot_video' || selectedNode?.data?.kind === 'video'
  const useVideoModels = nodeMode === 'image_to_video' || nodeMode === 'text_to_video' || (!nodeMode && isVideoNode)
  const candidateModels = models.filter(
    (m) => m.capability === (useVideoModels ? 'video' : 'image') && m.provider_type !== 'musetalk_local',
  )

  const isLightTheme = theme === 'paper' || theme === 'glacier'
  const dotColor = isLightTheme ? 'rgba(15,23,42,0.14)' : theme === 'noir-gold' ? 'rgba(214,180,106,0.18)' : theme === 'jade' ? 'rgba(56,217,192,0.18)' : 'rgba(148,163,184,0.2)'
  const minimapNodeColor = theme === 'noir-gold' ? '#d6b46a' : theme === 'jade' ? '#38d9c0' : theme === 'paper' ? '#9a6b42' : theme === 'glacier' ? '#2563eb' : '#7dd3fc'
  const minimapMaskColor = isLightTheme ? 'rgba(241,245,249,0.72)' : 'rgba(7,9,12,0.76)'

  return (
    <div
      className="relative h-full w-full overflow-hidden"
      onDragOver={(e) => {
        if (e.dataTransfer.types.includes('Files')) {
          e.preventDefault()
          setDraggingFile(true)
        }
      }}
      onDragLeave={() => setDraggingFile(false)}
      onDrop={handleDropLocalFile}
    >
      {draggingFile && (
        <div className="pointer-events-none absolute inset-4 z-30 flex flex-col items-center justify-center rounded-3xl border-2 border-dashed border-teal-400 bg-black/75 text-white backdrop-blur">
          <Upload className="mb-2 h-9 w-9 text-teal-400" />
          <div className="text-sm font-semibold">松开鼠标，将本地图片 / 视频 / 音频直接落点为画布节点</div>
        </div>
      )}

      <ReactFlow
        nodes={nodes}
        edges={edges}
        onNodesChange={onNodesChange}
        onEdgesChange={onEdgesChange}
        onNodeDragStop={handleNodeDragStop}
        onConnect={handleConnect}
        onEdgeClick={handleEdgeClick}
        onPaneClick={handlePaneClick}
        onNodeClick={(_, node) => {
          setQuickMenu(null)
          setSelectedNode(node)
          setNodeModelId('')
          setQuickPrompt(node.data.prompt || '')
          if (node.data.kind === 'shot_video' || node.data.kind === 'video') {
            setNodeMode(node.data.imageUrl ? 'image_to_video' : 'text_to_video')
          } else {
            setNodeMode('image_to_image')
          }
        }}
        nodeTypes={nodeTypes}
        fitView
        fitViewOptions={{ padding: 0.14, minZoom: 0.35 }}
        minZoom={0.2}
        maxZoom={1.7}
      >
        <Background variant={BackgroundVariant.Dots} gap={24} size={1.3} color={dotColor} />
        <Controls />
        <MiniMap nodeColor={() => minimapNodeColor} maskColor={minimapMaskColor} />
      </ReactFlow>

      {/* 顶部双模切换胶囊（剧本流水线 ⇄ 自由节点） + 多画板切换 */}
      <div className="glass-panel absolute left-4 top-4 z-10 flex max-w-[calc(100%-32px)] flex-wrap items-center gap-2 rounded-2xl border border-line px-2 py-1.5 shadow-lg text-xs">
        <div className="inline-flex items-center gap-0.5 rounded-full border border-line bg-white/[0.04] p-0.5">
          <button
            onClick={() => setCanvasMode('pipeline')}
            className={`rounded-full px-3 py-1 transition ${canvasMode === 'pipeline' ? 'theme-pill-active' : 'theme-pill-idle'}`}
          >
            剧本流水线
          </button>
          <button
            onClick={() => setCanvasMode('free')}
            className={`rounded-full px-3 py-1 transition ${canvasMode === 'free' ? 'theme-pill-active' : 'theme-pill-idle'}`}
          >
            自由节点
          </button>
        </div>

        {canvasMode === 'free' && (
          <div className="flex flex-wrap items-center gap-1.5 border-l border-line pl-2">
            {freeBoards.map((b) => (
              <button
                key={b.id}
                onClick={() => {
                  setActiveBoardId(b.id)
                  setNodes(b.nodes || [])
                  setEdges(b.edges || [])
                  setSelectedNode(null)
                }}
                className={`rounded-lg px-2.5 py-1 transition ${
                  activeBoardId === b.id ? 'theme-pill-active' : 'theme-pill-idle hover:bg-white/[0.06]'
                }`}
              >
                {b.name}
              </button>
            ))}
            <button
              onClick={async () => {
                const name = window.prompt('新建自由画板名称：', `试验板 ${freeBoards.length + 1}`)?.trim()
                if (!name) return
                const nb: FreeCanvasBoard = { id: `bd-${Date.now().toString(36)}`, name, nodes: [], edges: [] }
                const nextBoards = [...freeBoards, nb]
                setFreeBoards(nextBoards)
                setActiveBoardId(nb.id)
                setNodes([])
                setEdges([])
                await api.saveFreeCanvas(projectId, { active_board_id: nb.id, boards: nextBoards })
                onToast(`已新建空白画板「${name}」`)
              }}
              className="rounded-lg border border-dashed border-lineLight px-2 py-1 text-gray-300 hover:text-white"
              title="新建纯净空白自由画板"
            >
              + 新画板
            </button>
            <button
              onClick={() => setFreePickerOpen((v) => !v)}
              className="rounded-lg border border-line bg-white/[0.04] px-2.5 py-1 text-gray-200 hover:border-lineLight"
            >
              + 引入资产
            </button>
          </div>
        )}

        {canvasMode === 'pipeline' && (
          <span className="hidden px-1 text-[11px] text-gray-400 md:inline">双击建节点 · 拖圆点连线 · 拖入本地文件直达</span>
        )}
      </div>

      {/* 自由节点模式：资产库/公共素材库快选引入浮窗 */}
      {canvasMode === 'free' && freePickerOpen && (
        <div className="glass-card absolute left-4 top-16 z-30 max-h-96 w-80 overflow-y-auto rounded-2xl p-3.5 shadow-2xl text-xs">
          <div className="mb-2 flex items-center justify-between border-b border-line pb-2">
            <span className="font-semibold text-white">引入到当前自由画板</span>
            <button onClick={() => setFreePickerOpen(false)} className="text-gray-400 hover:text-white"><X className="h-3.5 w-3.5" /></button>
          </div>
          <div className="space-y-1.5">
            {assets.filter((a) => a.asset_type !== 'script').slice(0, 12).map((a) => (
              <button
                key={`pa-${a.id}`}
                onClick={async () => {
                  const nn = {
                    id: `free-${Date.now().toString(36)}`,
                    type: 'studioNode',
                    position: { x: 180 + Math.round(Math.random() * 180), y: 120 + Math.round(Math.random() * 140) },
                    data: {
                      kind: a.asset_type,
                      entityId: a.id,
                      title: a.name,
                      badge: '项目资产',
                      subtitle: a.description || a.prompt,
                      prompt: a.prompt,
                      imageUrl: a.image_url,
                      mediaUrl: a.media_url,
                      status: a.image_url || a.media_url ? 'done' : 'idle',
                    },
                  }
                  const nextN = [...nodes, nn]
                  setNodes(nextN)
                  await persistFreeBoard(nextN, edges)
                  onToast(`已将「${a.name}」引入自由画板`)
                }}
                className="flex w-full items-center gap-2 rounded-xl border border-line bg-white/[0.03] p-2 text-left hover:border-lineLight"
              >
                {a.image_url && <img src={a.image_url} className="h-7 w-7 rounded-md object-cover" />}
                <div className="min-w-0 flex-1">
                  <div className="truncate font-medium text-white">{a.name}</div>
                  <div className="truncate text-[10px] text-gray-400">项目资产</div>
                </div>
                <Plus className="h-3.5 w-3.5 text-gray-400" />
              </button>
            ))}
            {libraryItems.slice(0, 8).map((it) => (
              <button
                key={`lib-${it.id}`}
                onClick={async () => {
                  const nn = {
                    id: `free-${Date.now().toString(36)}`,
                    type: 'studioNode',
                    position: { x: 220 + Math.round(Math.random() * 180), y: 140 + Math.round(Math.random() * 140) },
                    data: {
                      kind: it.asset_type,
                      title: it.name,
                      badge: '公共库',
                      subtitle: it.description || it.prompt,
                      prompt: it.prompt,
                      imageUrl: it.image_url,
                      mediaUrl: it.media_url,
                      status: it.image_url || it.media_url ? 'done' : 'idle',
                    },
                  }
                  const nextN = [...nodes, nn]
                  setNodes(nextN)
                  await persistFreeBoard(nextN, edges)
                  onToast(`已将公共素材「${it.name}」引入自由画板`)
                }}
                className="flex w-full items-center gap-2 rounded-xl border border-line bg-white/[0.03] p-2 text-left hover:border-lineLight"
              >
                {it.image_url && <img src={it.image_url} className="h-7 w-7 rounded-md object-cover" />}
                <div className="min-w-0 flex-1">
                  <div className="truncate font-medium text-white">{it.name}</div>
                  <div className="truncate text-[10px] text-gray-400">公共素材库</div>
                </div>
                <Plus className="h-3.5 w-3.5 text-gray-400" />
              </button>
            ))}
          </div>
        </div>
      )}

      {/* 自由画板空状态引导 */}
      {canvasMode === 'free' && nodes.length === 0 && (
        <div className="pointer-events-none absolute inset-0 z-10 flex items-center justify-center p-6">
          <div className="glass-card pointer-events-auto flex max-w-md flex-col items-center gap-3 rounded-3xl p-6 text-center shadow-2xl">
            <div className="text-sm font-semibold text-white">纯净自由节点画板</div>
            <p className="text-xs leading-relaxed text-gray-400">
              此画板与剧本流水线相互独立。双击任意空白处建节点、拖入本地图片或视频，或直接从资产库与公共素材库引入元素。
            </p>
            <div className="flex flex-wrap items-center justify-center gap-2 text-xs">
              <button onClick={() => setFreePickerOpen(true)} className="btn-aurora rounded-full px-4 py-1.5 font-semibold">
                + 引入资产 / 预置素材
              </button>
              <button onClick={() => handleCreateQuickNode('text')} className="rounded-full border border-line bg-white/[0.05] px-4 py-1.5 text-gray-200 hover:border-lineLight">
                + 新建文本积木
              </button>
            </div>
          </div>
        </div>
      )}

      {/* 双击画布弹出的极速新建菜单 */}
      {quickMenu && (
        <div
          style={{ left: Math.min(window.innerWidth - 260, quickMenu.screenX), top: Math.min(window.innerHeight - 320, quickMenu.screenY) }}
          className="glass-card fixed z-40 w-56 animate-modalIn rounded-2xl p-2 shadow-2xl text-xs"
        >
          <div className="flex items-center justify-between px-2 py-1 text-[10px] font-semibold text-gray-400">
            <span>在此处快速新建节点</span>
            <button onClick={() => setQuickMenu(null)} className="text-gray-400 hover:text-white"><X className="h-3 w-3" /></button>
          </div>
          {[
            { id: 'text', label: '文本 / 提示词积木', icon: FileText },
            { id: 'image', label: '图片生成节点', icon: ImageIcon },
            { id: 'grid4', label: '四宫格低价选镜板', icon: Grid2x2 },
            { id: 'grid9', label: '九宫格剧情推演板', icon: Grid2x2 },
            { id: 'camera3d', label: '3D 导演取景器', icon: Camera },
            { id: 'video', label: '动态视频节点', icon: Film },
            { id: 'shot', label: '新增正式分镜组', icon: Clapperboard },
          ].map((it) => {
            const Icon = it.icon
            return (
              <button
                key={it.id}
                onClick={() => handleCreateQuickNode(it.id, quickMenu.flowX, quickMenu.flowY)}
                className="flex w-full items-center gap-2 rounded-xl px-2.5 py-2 text-left text-gray-200 transition hover:bg-sky-500/15 hover:text-white"
              >
                <Icon className="h-3.5 w-3.5 text-sky-400" />
                <span>{it.label}</span>
              </button>
            )
          })}
        </div>
      )}

      {/* 左侧工作流模板库抽屉 */}
      {templatesOpen && (
        <div className="glass-card absolute bottom-20 left-5 top-14 z-20 flex w-72 animate-modalIn flex-col overflow-hidden rounded-3xl shadow-2xl">
          <div className="flex items-center justify-between border-b border-line px-4 py-3">
            <div className="flex items-center gap-1.5 text-xs font-semibold text-white">
              <Bookmark className="h-3.5 w-3.5 text-teal-400" /> 工作流模板库 ({templates.length})
            </div>
            <button onClick={() => setTemplatesOpen(false)} className="rounded-lg p-1 text-gray-400 hover:text-white">
              <X className="h-3.5 w-3.5" />
            </button>
          </div>
          <div className="flex-1 space-y-2.5 overflow-y-auto p-3 text-xs">
            {templates.map((t) => (
              <div key={t.id} className="rounded-2xl border border-line bg-white/[0.03] p-3">
                <div className="flex items-center justify-between gap-2">
                  <span className="font-semibold text-white">{t.name}</span>
                  <span className="rounded-full bg-sky-500/15 px-2 py-0.5 text-[10px] text-sky-300">{t.category}</span>
                </div>
                <p className="mt-1 text-[11px] leading-relaxed text-gray-400">{t.description || `${t.nodes.length} 个节点`}</p>
                <div className="mt-2.5 flex items-center gap-1.5">
                  <button
                    onClick={async () => {
                      try {
                        const res = await api.applyWorkflowTemplate(projectId, t.id)
                        await onRefresh()
                        await loadGraph()
                        onToast(`已在画布展开模板「${t.name}」（+${res.created_count} 节点）`)
                      } catch (err: any) {
                        onToast(err.message || '套用模板失败', true)
                      }
                    }}
                    className="btn-aurora flex-1 rounded-xl py-1.5 text-[11px] font-semibold"
                  >
                    一键展开到画布
                  </button>
                  <button
                    onClick={async () => {
                      if (!window.confirm(`确定删除模板「${t.name}」吗？`)) return
                      await api.deleteWorkflowTemplate(t.id)
                      await loadTemplates()
                    }}
                    className="rounded-xl border border-line p-1.5 text-gray-400 hover:border-red-400/40 hover:text-red-400"
                    title="删除模板"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* 底部居中极简悬浮操作坞（全主题高对比清晰可读） */}
      <div className="glass-panel absolute bottom-5 left-1/2 z-10 flex max-w-[96%] -translate-x-1/2 items-center gap-1.5 overflow-x-auto whitespace-nowrap rounded-full border border-lineLight px-3.5 py-2 shadow-2xl">
        <button
          onClick={() => handleCreateQuickNode('text')}
          className="inline-flex shrink-0 items-center gap-1 rounded-full border border-line bg-white/[0.05] px-2.5 py-1 text-xs font-medium text-white transition hover:border-lineLight"
          title="新建文本提示词积木"
        >
          <Plus className="h-3 w-3" /> 文本
        </button>
        <button
          disabled={busy}
          onClick={() => handleCreateQuickNode('grid4')}
          className="inline-flex shrink-0 items-center gap-1 rounded-full border border-line bg-white/[0.05] px-2.5 py-1 text-xs font-medium text-white transition hover:border-lineLight disabled:opacity-50"
          title="单次出图生成四宫格分镜，低成本先挑镜头再切图"
        >
          <Grid2x2 className="h-3 w-3 text-teal-500" /> 四宫格
        </button>
        <button
          onClick={() => handleCreateQuickNode('camera3d')}
          className="inline-flex shrink-0 items-center gap-1 rounded-full border border-line bg-white/[0.05] px-2.5 py-1 text-xs font-medium text-white transition hover:border-lineLight"
          title="打开轻量级 3D 导演取景器，精准控制机位与双人站位"
        >
          <Camera className="h-3 w-3 text-sky-500" /> 3D 机位
        </button>
        <span className="h-3.5 w-px shrink-0 bg-lineLight" />
        <button
          onClick={handleGroupSelected}
          className="inline-flex shrink-0 items-center gap-1 rounded-full px-2.5 py-1 text-xs text-gray-300 transition hover:bg-white/[0.08] hover:text-white"
          title="按住 Shift 选中多个节点后点击打组"
        >
          <Box className="h-3 w-3" /> 打组
        </button>
        <button
          onClick={() => setTemplatesOpen((v) => !v)}
          className={`inline-flex shrink-0 items-center gap-1 rounded-full px-2.5 py-1 text-xs transition ${
            templatesOpen ? 'theme-pill-active' : 'text-gray-300 hover:bg-white/[0.08] hover:text-white'
          }`}
        >
          <FolderKanban className="h-3 w-3" /> 模板库
        </button>
        <button
          onClick={handleResetLayout}
          className="inline-flex shrink-0 items-center gap-1 rounded-full px-2.5 py-1 text-xs text-gray-300 transition hover:bg-white/[0.08] hover:text-white"
        >
          <LayoutGrid className="h-3 w-3" /> 整理
        </button>
        <button
          onClick={() => (canvasMode === 'free' ? loadFreeBoards() : loadGraph())}
          className="inline-flex shrink-0 items-center gap-1 rounded-full px-2 py-1 text-xs text-gray-300 transition hover:bg-white/[0.08] hover:text-white"
          title="刷新画布"
        >
          <RefreshCw className={`h-3 w-3 ${loading ? 'animate-spin' : ''}`} />
        </button>
        <button
          onClick={() => onSwitchView('editor')}
          className="btn-aurora shrink-0 rounded-full px-3 py-1 text-[11px] font-semibold"
        >
          去剪辑成片
        </button>
      </div>

      {/* 右上角节点检查器浮窗（支持宫格切图 / 3秒推演 / 3D机位 / 一键连跑 / 分组存模板） */}
      {selectedNode && (
        <div className="glass-card absolute right-5 top-5 z-20 max-h-[calc(100%-96px)] w-80 animate-modalIn overflow-y-auto rounded-3xl p-4 shadow-2xl">
          <div className="mb-2.5 flex items-start justify-between gap-2">
            <div>
              <div className="text-[11px] font-medium text-teal-400">
                {selectedNode.type === 'groupNode' ? '工作流分组框' : selectedNode.data.badge}
              </div>
              <div className="text-sm font-semibold text-white">
                {selectedNode.type === 'groupNode' ? selectedNode.data.label : selectedNode.data.title}
              </div>
            </div>
            <button onClick={() => setSelectedNode(null)} className="rounded-lg p-1 text-gray-400 hover:bg-white/[0.08] hover:text-white">
              <X className="h-4 w-4" />
            </button>
          </div>

          {selectedNode.type === 'groupNode' ? (
            <div className="space-y-2.5 text-xs">
              <p className="text-gray-400">包含 {selectedNode.data.nodeIds?.length || 0} 个节点，可保存为跨项目复用模板。</p>
              <button
                onClick={() => handleSaveGroupAsTemplate(selectedNode)}
                className="btn-aurora flex w-full items-center justify-center gap-1.5 rounded-xl py-2.5 font-semibold"
              >
                <Bookmark className="h-3.5 w-3.5" /> 存为个人工作流模板
              </button>
              <button
                onClick={() => handleDeleteGroup(selectedNode.id)}
                className="flex w-full items-center justify-center gap-1.5 rounded-xl border border-red-400/30 bg-red-500/10 py-2 text-red-300 hover:bg-red-500/20"
              >
                <Trash2 className="h-3.5 w-3.5" /> 解散分组框
              </button>
            </div>
          ) : (
            <>
              <p className="mb-3 line-clamp-3 text-xs leading-relaxed text-gray-400">{selectedNode.data.subtitle}</p>

              {selectedNode.data.mediaUrl && selectedNode.data.kind !== 'audio' && (
                <video src={selectedNode.data.mediaUrl} controls className="mb-3 max-h-40 w-full rounded-2xl border border-line bg-black" />
              )}
              {!selectedNode.data.mediaUrl && selectedNode.data.imageUrl && (
                <img src={selectedNode.data.imageUrl} className="mb-3 max-h-44 w-full rounded-2xl border border-line bg-[#06080d] object-contain" />
              )}

              {/* 3D 导演取景器快捷入口 */}
              {selectedNode.data.kind === 'camera3d' && (
                <button
                  onClick={() => {
                    setDirector3DTargetAssetId(selectedNode.data.entityId)
                    setDirector3DOpen(true)
                  }}
                  className="btn-aurora mb-3 flex w-full items-center justify-center gap-1.5 rounded-xl py-2.5 text-xs font-semibold"
                >
                  <Camera className="h-3.5 w-3.5" /> 打开 3D 导演取景器调整机位
                </button>
              )}

              {/* 四宫格 / 九宫格无损裁切选镜 */}
              {selectedNode.data.kind === 'storyboard_grid' && selectedNode.data.imageUrl && (
                <div className="mb-3 space-y-2 rounded-2xl border border-teal-400/30 bg-teal-500/[0.06] p-3 text-xs">
                  <div className="flex items-center justify-between">
                    <span className="font-semibold text-teal-200">点击任意一格免费切图（0 算力）</span>
                  </div>
                  <select
                    value={splitTargetShotId}
                    onChange={(e) => setSplitTargetShotId(e.target.value)}
                    className="w-full rounded-xl border border-line bg-[#0b0e16] px-2.5 py-1.5 text-[11px] text-white outline-none"
                  >
                    <option value="">切出为画布新连线节点</option>
                    {shots.map((s) => (
                      <option key={s.id} value={String(s.id)}>直接设为「{s.title}」首帧图</option>
                    ))}
                  </select>
                  <div className={`grid gap-1.5 ${selectedNode.data.gridSize === 9 ? 'grid-cols-3' : 'grid-cols-2'}`}>
                    {Array.from({ length: selectedNode.data.gridSize === 9 ? 9 : 4 }, (_, i) => (
                      <button
                        key={i}
                        disabled={busy}
                        onClick={async () => {
                          setBusy(true)
                          try {
                            await api.splitCanvasGrid(projectId, selectedNode.data.entityId, {
                              grid_size: selectedNode.data.gridSize === 9 ? 9 : 4,
                              cell_index: i,
                              target_shot_id: splitTargetShotId ? Number(splitTargetShotId) : null,
                            })
                            await onRefresh()
                            await loadGraph()
                            onToast(`已无损切出第 #${i + 1} 格高清画面！`)
                          } catch (err: any) {
                            onToast(err.message || '切图失败', true)
                          } finally {
                            setBusy(false)
                          }
                        }}
                        className="rounded-xl border border-teal-400/35 bg-white/[0.05] py-1.5 text-[11px] font-semibold text-white transition hover:bg-teal-400 hover:text-black disabled:opacity-50"
                      >
                        选第 #{i + 1} 格
                      </button>
                    ))}
                  </div>
                </div>
              )}

              {/* 剧情前后推演（3秒前 / 3秒后 / 反打视角） */}
              {selectedNode.data.imageUrl && selectedNode.data.kind !== 'storyboard_grid' && (
                <div className="mb-3 space-y-1.5">
                  <div className="text-[11px] text-gray-400">基于当前画面做剧情连贯推演</div>
                  <div className="grid grid-cols-3 gap-1.5 text-[10px]">
                    <button
                      disabled={busy}
                      onClick={() => handleExtrapolate('prev_3s')}
                      className="inline-flex items-center justify-center gap-1 rounded-xl border border-line bg-white/[0.04] py-1.5 text-gray-200 hover:border-sky-400/50 hover:text-white disabled:opacity-50"
                    >
                      <Rewind className="h-3 w-3" /> 3秒前
                    </button>
                    <button
                      disabled={busy}
                      onClick={() => handleExtrapolate('next_3s')}
                      className="inline-flex items-center justify-center gap-1 rounded-xl border border-sky-400/35 bg-sky-500/15 py-1.5 font-medium text-sky-200 hover:bg-sky-500/25 disabled:opacity-50"
                    >
                      <FastForward className="h-3 w-3" /> 3秒后
                    </button>
                    <button
                      disabled={busy}
                      onClick={() => handleExtrapolate('reverse_angle')}
                      className="inline-flex items-center justify-center gap-1 rounded-xl border border-line bg-white/[0.04] py-1.5 text-gray-200 hover:border-violet-400/50 hover:text-white disabled:opacity-50"
                    >
                      <SwitchCamera className="h-3 w-3" /> 反打
                    </button>
                  </div>
                </div>
              )}

              {/* 文本节点编辑 */}
              {selectedNode.data.kind === 'text' && (
                <div className="mb-3 space-y-2 text-xs">
                  <textarea
                    rows={3}
                    value={quickPrompt}
                    onChange={(e) => setQuickPrompt(e.target.value)}
                    placeholder="输入提示词或台词，连线给下游节点即可自动叠加生效..."
                    className="w-full rounded-xl border border-line bg-[#0b0e16] p-2.5 text-xs text-white outline-none"
                  />
                  <button
                    onClick={async () => {
                      await api.updateAsset(selectedNode.data.entityId, { prompt: quickPrompt, description: quickPrompt })
                      await onRefresh()
                      await loadGraph()
                      onToast('文本积木已保存')
                    }}
                    className="btn-aurora w-full rounded-xl py-2 font-semibold"
                  >
                    保存文本内容
                  </button>
                </div>
              )}

              {['character', 'scene', 'prop', 'image', 'video', 'storyboard_grid', 'shot_image', 'shot_video'].includes(selectedNode.data.kind) && (
                <div className="space-y-2.5 text-xs">
                  {selectedNode.data.kind !== 'storyboard_grid' && (
                    <div>
                      <label className="mb-1 block text-gray-400">执行模式</label>
                      <select
                        value={nodeMode}
                        onChange={(e) => {
                          setNodeMode(e.target.value)
                          setNodeModelId('')
                        }}
                        className="w-full rounded-xl border border-line bg-[#0b0e16] px-3 py-2 text-xs text-white outline-none focus:border-sky-400/60"
                      >
                        {isVideoNode ? (
                          <>
                            <option value="image_to_video">图生视频</option>
                            <option value="text_to_video">文生视频</option>
                          </>
                        ) : (
                          <>
                            <option value="image_to_image">参考图生图（优先锁脸/3D构图）</option>
                            <option value="text_to_image">文生图</option>
                            <option value="image_to_video">图生视频</option>
                          </>
                        )}
                      </select>
                    </div>
                  )}
                  <div>
                    <label className="mb-1 block text-gray-400">指定{useVideoModels ? '视频' : '生图'}模型</label>
                    <select
                      value={nodeModelId}
                      onChange={(e) => setNodeModelId(e.target.value)}
                      className="w-full rounded-xl border border-line bg-[#0b0e16] px-3 py-2 text-xs text-white outline-none focus:border-sky-400/60"
                    >
                      <option value="">跟随默认{useVideoModels ? '视频' : '生图'}模型</option>
                      {candidateModels.map((m) => (
                        <option key={m.id} value={String(m.id)}>
                          {m.name}
                        </option>
                      ))}
                    </select>
                  </div>
                  <div className="grid grid-cols-2 gap-2">
                    <button
                      onClick={handleGenerateNode}
                      disabled={busy}
                      className="btn-aurora flex items-center justify-center gap-1 rounded-xl py-2.5 text-xs font-semibold"
                    >
                      {busy ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Sparkles className="h-3.5 w-3.5" />}
                      {busy ? '执行中' : '执行本节点'}
                    </button>
                    <button
                      onClick={handleRunDownstream}
                      disabled={busy}
                      className="inline-flex items-center justify-center gap-1 rounded-xl border border-sky-400/40 bg-sky-500/15 py-2.5 text-xs font-semibold text-sky-200 transition hover:bg-sky-500/25 disabled:opacity-50"
                      title="沿连线自动依次运行本节点及所有下游节点"
                    >
                      <Play className="h-3 w-3 fill-current" /> 向下游连跑
                    </button>
                  </div>
                </div>
              )}

              {(selectedNode.data.imageUrl || selectedNode.data.mediaUrl) && shots.length > 0 && (
                <div className="mt-3 space-y-2 border-t border-line pt-3 text-xs">
                  <div className="text-[11px] font-medium text-gray-400">回写本节点成果到分镜</div>
                  <select
                    value={writebackShotId || String(shots[0]?.id || '')}
                    onChange={(e) => setWritebackShotId(e.target.value)}
                    className="w-full rounded-xl border border-line bg-[#0b0e16] px-2.5 py-1.5 text-xs text-white outline-none"
                  >
                    {shots.map((s) => (
                      <option key={s.id} value={String(s.id)}>{s.title}</option>
                    ))}
                  </select>
                  <div className="grid grid-cols-3 gap-1.5 text-[11px]">
                    <button
                      disabled={!selectedNode.data.imageUrl}
                      onClick={async () => {
                        const tid = Number(writebackShotId || shots[0]?.id)
                        try {
                          await api.writebackCanvasToShot(projectId, { source_node_id: selectedNode.id, target_shot_id: tid, slot: 'image' })
                          await onRefresh()
                          onToast('已回写为目标分镜首帧图')
                        } catch (err: any) {
                          onToast(err.message || '回写失败', true)
                        }
                      }}
                      className="rounded-lg border border-line bg-white/[0.04] py-1 text-gray-200 hover:border-lineLight disabled:opacity-40"
                    >
                      首帧
                    </button>
                    <button
                      disabled={!selectedNode.data.imageUrl}
                      onClick={async () => {
                        const tid = Number(writebackShotId || shots[0]?.id)
                        try {
                          await api.writebackCanvasToShot(projectId, { source_node_id: selectedNode.id, target_shot_id: tid, slot: 'tail' })
                          await onRefresh()
                          onToast('已回写为目标分镜尾帧图')
                        } catch (err: any) {
                          onToast(err.message || '回写失败', true)
                        }
                      }}
                      className="rounded-lg border border-line bg-white/[0.04] py-1 text-gray-200 hover:border-lineLight disabled:opacity-40"
                    >
                      尾帧
                    </button>
                    <button
                      disabled={!selectedNode.data.mediaUrl}
                      onClick={async () => {
                        const tid = Number(writebackShotId || shots[0]?.id)
                        try {
                          await api.writebackCanvasToShot(projectId, { source_node_id: selectedNode.id, target_shot_id: tid, slot: 'video' })
                          await onRefresh()
                          onToast('已回写为目标分镜动态视频')
                        } catch (err: any) {
                          onToast(err.message || '回写失败', true)
                        }
                      }}
                      className="rounded-lg border border-line bg-white/[0.04] py-1 text-gray-200 hover:border-lineLight disabled:opacity-40"
                    >
                      视频
                    </button>
                  </div>
                </div>
              )}

              {selectedNode.data.kind === 'export' && (
                <button onClick={() => onSwitchView('editor')} className="btn-aurora w-full rounded-xl py-2.5 text-xs font-semibold">
                  前往剪辑器导出成片
                </button>
              )}
            </>
          )}
        </div>
      )}

      {/* 3D 导演取景器弹窗 */}
      <Director3DModal
        open={director3DOpen}
        onClose={() => setDirector3DOpen(false)}
        onConfirm={async (file, metaText) => {
          let targetId = director3DTargetAssetId
          if (!targetId) {
            const created = await api.createQuickCanvasNode(projectId, {
              asset_type: 'camera3d',
              name: '3D 机位构图',
              prompt: metaText,
              x: 560,
              y: 220,
            })
            targetId = created.asset?.id || null
          }
          if (targetId) {
            await api.uploadAssetImage(targetId, file)
            await api.updateAsset(targetId, { prompt: metaText, description: metaText })
          }
          await onRefresh()
          await loadGraph()
          onToast('3D 机位构图已生成到画布！把它的右端圆点连到任意分镜即可控图')
        }}
      />
    </div>
  )
}

export const CanvasView: React.FC<Props> = (props) => (
  <ReactFlowProvider>
    <CanvasInner {...props} />
  </ReactFlowProvider>
)
