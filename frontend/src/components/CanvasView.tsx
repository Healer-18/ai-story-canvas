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
  MessageSquarePlus,
  Play,
  Plus,
  RefreshCw,
  Rewind,
  Sparkles,
  SwitchCamera,
  Trash2,
  Undo2,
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
  onSendToAgent?: (text: string) => void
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
  onSendToAgent,
  onSwitchView,
  onToast,
}) => {
  const { screenToFlowPosition, setCenter } = useReactFlow()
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
  const [tplModalOpen, setTplModalOpen] = useState(false)
  const [tplMode, setTplMode] = useState<'custom' | 'from_canvas'>('custom')
  const [tplName, setTplName] = useState('')
  const [tplCategory, setTplCategory] = useState('个人模板')
  const [tplDesc, setTplDesc] = useState('')
  const [tplSteps, setTplSteps] = useState<{ kind: string; title: string; prompt: string }[]>([
    { kind: 'text', title: '剧情提示词', prompt: '写上核心冲突与氛围关键词' },
    { kind: 'storyboard_grid', title: '四宫格选镜', prompt: '一次出 4 张备选构图' },
    { kind: 'shot', title: '正式分镜 01', prompt: '挑选满意画面转成正式分镜视频' },
  ])
  const [loading, setLoading] = useState(false)
  const [selectedNode, setSelectedNode] = useState<any | null>(null)
  const [nodeModelId, setNodeModelId] = useState<string>('')
  const [nodeMode, setNodeMode] = useState<string>('')
  const [splitTargetShotId, setSplitTargetShotId] = useState<string>('')
  const [quickPrompt, setQuickPrompt] = useState('')
  const [quickDialogue, setQuickDialogue] = useState('')
  const [quickTitle, setQuickTitle] = useState('')
  const [gridModalOpen, setGridModalOpen] = useState(false)
  const [gridModalSize, setGridModalSize] = useState<4 | 9>(4)
  const [gridModalTitle, setGridModalTitle] = useState('四宫格选镜板')
  const [gridModalPrompt, setGridModalPrompt] = useState('')
  const [gridModalRefUrl, setGridModalRefUrl] = useState('')
  const [gridModalPos, setGridModalPos] = useState<{ x: number; y: number } | null>(null)
  const [quickPlotOpen, setQuickPlotOpen] = useState(false)
  const [quickPlotDialogue, setQuickPlotDialogue] = useState('')
  const [quickPlotVisual, setQuickPlotVisual] = useState('')
  const [quickPlotAutoGen, setQuickPlotAutoGen] = useState(true)
  const [tailModalOpen, setTailModalOpen] = useState(false)
  const [tailCount, setTailCount] = useState<1 | 2 | 3>(2)
  const [tailPrompt, setTailPrompt] = useState('')
  const [tailAutoVideo, setTailAutoVideo] = useState(true)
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

  const computeCleanSpawnPos = useCallback(
    (x?: number, y?: number) => {
      if (x !== undefined && y !== undefined) return { x, y }
      if (canvasMode === 'free') {
        const offset = (nodes.length % 6) * 32
        return { x: 220 + offset, y: 140 + offset }
      }
      const col1Nodes = nodes.filter((n) => n.type !== 'groupNode' && (n.position?.x ?? 0) < 260)
      const maxCol1Y = col1Nodes.length ? Math.max(...col1Nodes.map((n) => n.position?.y ?? 0)) : 380
      return { x: 40, y: Math.max(660, Math.round(maxCol1Y + 260)) }
    },
    [canvasMode, nodes],
  )

  const openGridModal = useCallback(
    (size: 4 | 9, x?: number, y?: number) => {
      setQuickMenu(null)
      setGridModalSize(size)
      setGridModalTitle(size === 9 ? '九宫格选镜板' : '四宫格选镜板')
      setGridModalPrompt(quickPrompt.trim())
      setGridModalRefUrl('')
      setGridModalPos(x !== undefined && y !== undefined ? { x, y } : null)
      setGridModalOpen(true)
    },
    [quickPrompt],
  )

  const handleConfirmGenerateGrid = async () => {
    const desc = gridModalPrompt.trim()
    if (!desc) {
      onToast('请先填写这段宫格想表现的剧情或画面描述', true)
      return
    }
    const pos = computeCleanSpawnPos(gridModalPos?.x, gridModalPos?.y)
    setBusy(true)
    try {
      const res = await api.generateCanvasGrid(projectId, {
        grid_size: gridModalSize,
        title: gridModalTitle.trim() || (gridModalSize === 9 ? '九宫格选镜板' : '四宫格选镜板'),
        prompt: desc,
        ref_image_url: gridModalRefUrl || '',
        model_config_id: nodeModelId ? Number(nodeModelId) : null,
        canvas_x: pos.x,
        canvas_y: pos.y,
      })
      if (canvasMode === 'free' && res.asset) {
        const nn = {
          id: `free-${Date.now().toString(36)}`,
          type: 'studioNode',
          position: pos,
          data: {
            kind: 'storyboard_grid',
            entityId: res.asset.id,
            title: res.asset.name,
            badge: res.asset.badge || (gridModalSize === 9 ? '九宫格选镜' : '四宫格选镜'),
            subtitle: desc,
            prompt: desc,
            imageUrl: res.asset.image_url,
            gridSize: gridModalSize,
            status: 'done',
          },
        }
        const nextNodes = [...nodes, nn]
        setNodes(nextNodes)
        await persistFreeBoard(nextNodes, edges)
      }
      setGridModalOpen(false)
      setQuickPrompt(desc)
      await onRefresh()
      if (canvasMode === 'pipeline') {
        await loadGraph()
      }
      onToast(`已按你的剧情生成${gridModalSize === 9 ? '九' : '四'}宫格选镜节点，点击任意一格即可免费切图！`)
    } catch (err: any) {
      onToast(err.message || '生成宫格失败', true)
    } finally {
      setBusy(false)
    }
  }

  const handleDeleteNodes = async (targetNodes: any[], requireConfirm = false) => {
    if (!targetNodes.length) return
    const isFree = canvasMode === 'free'

    if (isFree) {
      if (requireConfirm) {
        const label = targetNodes.length === 1 ? `「${targetNodes[0].data?.title || '该节点'}」` : `${targetNodes.length} 个节点`
        if (!window.confirm(`确定从当前自由画板删除${label}吗？`)) return
      }
      const delIds = new Set(targetNodes.map((n) => n.id))
      const nextNodes = nodes.filter((n) => !delIds.has(n.id))
      const nextEdges = edges.filter((e) => !delIds.has(e.source) && !delIds.has(e.target))
      setNodes(nextNodes)
      setEdges(nextEdges)
      setSelectedNode((prev: any) => (prev && delIds.has(prev.id) ? null : prev))
      await persistFreeBoard(nextNodes, nextEdges)
      onToast(`已永久删除 ${targetNodes.length} 个自由节点`)
      return
    }

    const protectedIds = new Set(['script-main', 'style-lock', 'export-final'])
    const hasProtected = targetNodes.some((n) => protectedIds.has(n.id))
    const deletable = targetNodes.filter((n) => !protectedIds.has(n.id))

    if (!deletable.length) {
      onToast('系统主节点（剧本/画风/成片）不可删除', true)
      await loadGraph()
      return
    }

    if (requireConfirm) {
      const label =
        deletable.length === 1
          ? `「${deletable[0].type === 'groupNode' ? deletable[0].data?.label : deletable[0].data?.title || '该节点'}」`
          : `${deletable.length} 个节点`
      if (!window.confirm(`确定永久删除${label}吗？删除后将从画布与数据库中移除，刷新不会再出现。`)) return
    }

    const deletedAssetIds = new Set<number>()
    const deletedShotIds = new Set<number>()
    const deletedGroupIds = new Set<string>()
    let deletedCount = 0

    setBusy(true)
    try {
      for (const n of deletable) {
        if (n.type === 'groupNode') {
          deletedGroupIds.add(n.id)
        } else if (typeof n.id === 'string' && n.id.startsWith('asset-') && n.data?.entityId) {
          const aid = Number(n.data.entityId)
          if (!deletedAssetIds.has(aid)) {
            await api.deleteAsset(aid)
            deletedAssetIds.add(aid)
            deletedCount += 1
          }
        } else if (
          typeof n.id === 'string' &&
          (n.id.startsWith('shot-img-') || n.id.startsWith('shot-vid-')) &&
          n.data?.entityId
        ) {
          const sid = Number(n.data.entityId)
          if (!deletedShotIds.has(sid)) {
            if (!requireConfirm && !window.confirm(`要同时删除分镜「${n.data?.title || sid}」及其首帧和视频吗？`)) {
              continue
            }
            await api.deleteShot(sid)
            deletedShotIds.add(sid)
            deletedCount += 1
          }
        }
      }

      if (deletedGroupIds.size > 0) {
        const nextGroups = groups.filter((g) => !deletedGroupIds.has(g.id))
        await api.saveCanvasGroups(projectId, nextGroups)
        deletedCount += deletedGroupIds.size
      }

      setSelectedNode(null)
      await onRefresh()
      await loadGraph()
      if (hasProtected) {
        onToast('已删除选中节点（系统主节点已自动保留）')
      } else if (deletedCount > 0) {
        onToast(`已永久删除 ${deletedCount} 个节点`)
      }
    } catch (err: any) {
      await loadGraph()
      onToast(err.message || '删除节点失败', true)
    } finally {
      setBusy(false)
    }
  }

  const handleSaveNodeDescription = async () => {
    if (!selectedNode) return
    const d = selectedNode.data
    const isFreeNode = typeof selectedNode.id === 'string' && selectedNode.id.startsWith('free-')
    setBusy(true)
    try {
      if (isFreeNode) {
        const nextNodes = nodes.map((n) =>
          n.id === selectedNode.id
            ? {
                ...n,
                data: {
                  ...n.data,
                  title: quickTitle.trim() || n.data.title,
                  prompt: quickPrompt,
                  subtitle: quickPrompt || n.data.subtitle,
                },
              }
            : n,
        )
        setNodes(nextNodes)
        const updated = nextNodes.find((n) => n.id === selectedNode.id) || null
        setSelectedNode(updated)
        await persistFreeBoard(nextNodes, edges)
        onToast('自由节点内容已保存')
        return
      }
      if (d.kind === 'shot_image' || d.kind === 'shot_video') {
        await api.updateShot(d.entityId, {
          dialogue: quickDialogue,
          visual_prompt: quickPrompt,
        })
      } else if (d.entityId && typeof selectedNode.id === 'string' && selectedNode.id.startsWith('asset-')) {
        await api.updateAsset(d.entityId, {
          prompt: quickPrompt,
          description: quickPrompt,
        })
      } else {
        return
      }
      await onRefresh()
      await loadGraph()
      onToast('剧情与画面描述已保存')
    } catch (err: any) {
      onToast(err.message || '保存失败', true)
    } finally {
      setBusy(false)
    }
  }

  const handleQuickAddShot = async () => {
    const dialogue = quickPlotDialogue.trim()
    const visual = quickPlotVisual.trim()
    if (!dialogue && !visual) {
      onToast('台词或画面描述至少写一句就行', true)
      return
    }
    setBusy(true)
    try {
      const nextNum = String(shots.length + 1).padStart(2, '0')
      const created = await api.createShot(projectId, {
        title: `分镜 ${nextNum}`,
        dialogue: dialogue || visual,
        visual_prompt: visual || dialogue,
        shot_type: '中景叙事',
        duration_sec: 4.0,
      })
      if (quickPlotAutoGen && created?.id) {
        try {
          await api.generateShotImage(created.id, {
            model_config_id: nodeModelId ? Number(nodeModelId) : null,
            mode: 'image_to_image',
            prompt_override: visual || dialogue,
          })
        } catch (err: any) {
          onToast(`分镜已加入画布，首帧图稍后再生成：${err.message || ''}`, true)
        }
      }
      setQuickPlotOpen(false)
      setQuickPlotDialogue('')
      setQuickPlotVisual('')
      await onRefresh()
      if (canvasMode === 'pipeline') {
        await loadGraph()
      }
      onToast(`已将「分镜 ${nextNum}」直接加入画布${quickPlotAutoGen ? '并开始出图' : ''}！`)
    } catch (err: any) {
      onToast(err.message || '添加分镜失败', true)
    } finally {
      setBusy(false)
    }
  }

  const handleCreateQuickNode = async (asset_type: string, x?: number, y?: number) => {
    if (asset_type === 'grid4' || asset_type === 'grid9') {
      openGridModal(asset_type === 'grid9' ? 9 : 4, x, y)
      return
    }
    const { x: posX, y: posY } = computeCleanSpawnPos(x, y)
    setQuickMenu(null)
    if (canvasMode === 'free' && asset_type !== 'camera3d') {
      const labelMap: Record<string, string> = { text: '自由文本积木', image: '自由图片节点', video: '自由视频节点', shot: '自由分镜草稿' }
      const newNode = {
        id: `free-${Date.now().toString(36)}`,
        type: 'studioNode',
        position: { x: posX, y: posY },
        data: {
          kind: asset_type === 'shot' ? 'text' : asset_type,
          title: labelMap[asset_type] || '自由节点',
          badge: '自由节点',
          subtitle: '独立试验节点，点击右侧即可编辑剧情描述',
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

  const selectedShotIds = Array.from(
    new Set(
      nodes
        .filter((n) => n.selected && typeof n.id === 'string' && (n.id.startsWith('shot-img-') || n.id.startsWith('shot-vid-')) && n.data?.entityId)
        .map((n) => Number(n.data.entityId)),
    ),
  )

  const handleExportSelectedShots = async () => {
    if (!selectedShotIds.length) return
    setBusy(true)
    try {
      const job = await api.createExport(projectId, {
        resolution: '1080x1920',
        burn_subtitles: true,
        transition: 'fade',
        bgm_volume: 0.18,
        shot_ids: selectedShotIds,
      })
      await onRefresh()
      onToast(`已合成选中的 ${selectedShotIds.length} 段成片（${job.duration_sec}s）！`)
      onSwitchView('editor')
    } catch (err: any) {
      onToast(err.message || '选段合成失败', true)
    } finally {
      setBusy(false)
    }
  }

  const handleRestoreSnapshot = async () => {
    try {
      const snaps = await api.listCanvasSnapshots(projectId)
      if (!snaps.length) {
        onToast('当前没有可撤回的画布快照')
        return
      }
      const latest = snaps[0]
      if (!window.confirm(`要恢复到 ${latest.created_at}「${latest.reason}」的画布状态吗？`)) return
      setBusy(true)
      const res = await api.restoreCanvasSnapshot(projectId, latest.id)
      setSelectedNode(null)
      await onRefresh()
      if (canvasMode === 'free') {
        await loadFreeBoards()
      } else {
        await loadGraph()
      }
      onToast(`已恢复到「${res.restored_reason}」（找回 ${res.restored_assets} 个节点 / ${res.restored_shots} 个分镜）`)
    } catch (err: any) {
      onToast(err.message || '恢复画布失败', true)
    } finally {
      setBusy(false)
    }
  }

  const handleConfirmContinueTail = async () => {
    if (!selectedNode) return
    setBusy(true)
    try {
      const res = await api.continueCanvasTail(projectId, {
        source_node_id: selectedNode.id,
        count: tailCount,
        prompt: tailPrompt.trim(),
        model_config_id: nodeModelId ? Number(nodeModelId) : null,
        auto_video: tailAutoVideo,
      })
      setTailModalOpen(false)
      setTailPrompt('')
      await onRefresh()
      await loadGraph()
      onToast(`尾帧连续续拍完成，已串联新增 ${res.created_count} 段分镜！`)
    } catch (err: any) {
      onToast(err.message || '尾帧续拍失败', true)
    } finally {
      setBusy(false)
    }
  }

  const handleSaveNewTemplate = async () => {
    const cleanName = tplName.trim()
    if (!cleanName) {
      onToast('请先填写模板名称', true)
      return
    }
    setBusy(true)
    try {
      let tplNodes: any[] = []
      let tplEdges: any[] = []
      if (tplMode === 'from_canvas') {
        const picked = nodes.filter((n) => n.selected && n.type !== 'groupNode' && !['script-main', 'style-lock', 'export-final'].includes(n.id))
        const pool = picked.length >= 2 ? picked : nodes.filter((n) => n.type !== 'groupNode' && !['script-main', 'style-lock', 'export-final'].includes(n.id))
        if (!pool.length) {
          onToast('当前画布没有可保存的节点', true)
          return
        }
        const baseX = Math.min(...pool.map((n) => n.position?.x || 0))
        const baseY = Math.min(...pool.map((n) => n.position?.y || 0))
        tplNodes = pool.map((n) => ({
          key: n.id,
          kind: n.data.kind === 'shot_image' || n.data.kind === 'shot_video' ? 'shot' : n.data.kind || 'text',
          title: n.data.title || '节点',
          badge: n.data.badge || '',
          prompt: n.data.prompt || n.data.subtitle || '',
          dx: Math.round((n.position?.x || 0) - baseX),
          dy: Math.round((n.position?.y || 0) - baseY),
        }))
        const idSet = new Set(pool.map((n) => n.id))
        tplEdges = edges.filter((e) => idSet.has(e.source) && idSet.has(e.target)).map((e) => ({ source: e.source, target: e.target }))
      } else {
        const validSteps = tplSteps.filter((st) => st.title.trim())
        if (!validSteps.length) {
          onToast('至少保留一个步骤节点', true)
          return
        }
        tplNodes = validSteps.map((st, idx) => ({
          key: `s${idx}`,
          kind: st.kind,
          title: st.title.trim(),
          badge: st.kind === 'shot' ? '分镜' : st.kind === 'storyboard_grid' ? '四宫格' : st.kind === 'image' ? '生图' : st.kind === 'video' ? '视频' : '文本',
          prompt: st.prompt.trim(),
          dx: idx * 330,
          dy: 0,
        }))
        tplEdges = validSteps.slice(0, -1).map((_, idx) => ({ source: `s${idx}`, target: `s${idx + 1}` }))
      }
      await api.createWorkflowTemplate({
        name: cleanName,
        description: tplDesc.trim() || `包含 ${tplNodes.length} 个步骤节点的工作流模板`,
        category: tplCategory,
        nodes: tplNodes,
        edges: tplEdges,
      })
      setTplModalOpen(false)
      setTplName('')
      setTplDesc('')
      await loadTemplates()
      onToast(`已新增模板「${cleanName}」，随时可一键展开到画布空白区！`)
    } catch (err: any) {
      onToast(err.message || '新增模板失败', true)
    } finally {
      setBusy(false)
    }
  }

  const handleApplyTemplate = async (t: WorkflowTemplate) => {
    try {
      if (canvasMode === 'free') {
        const newBoardId = `bd-${Date.now().toString(36)}`
        const newNodes = (t.nodes || []).map((tn: any, idx: number) => ({
          id: `free-${newBoardId}-${idx}`,
          type: 'studioNode',
          position: { x: 140 + Number(tn.dx ?? idx * 320), y: 180 + Number(tn.dy ?? 0) },
          data: {
            kind: tn.kind === 'shot' ? 'text' : tn.kind || 'text',
            title: tn.title || '模板节点',
            badge: tn.badge || '模板',
            subtitle: tn.prompt || tn.description || '',
            prompt: tn.prompt || '',
            status: 'idle',
          },
        }))
        const keyToId: Record<string, string> = {}
        ;(t.nodes || []).forEach((tn: any, idx: number) => {
          keyToId[String(tn.key ?? idx)] = newNodes[idx].id
        })
        const newEdges = (t.edges || [])
          .map((te: any, idx: number) => ({
            id: `fe-${newBoardId}-${idx}`,
            source: keyToId[String(te.source)],
            target: keyToId[String(te.target)],
            animated: true,
          }))
          .filter((e: any) => e.source && e.target)
        const nb: FreeCanvasBoard = { id: newBoardId, name: t.name, nodes: newNodes, edges: newEdges }
        const nextBoards = [...freeBoards, nb]
        setFreeBoards(nextBoards)
        setActiveBoardId(newBoardId)
        setNodes(newNodes)
        setEdges(newEdges)
        await api.saveFreeCanvas(projectId, { active_board_id: newBoardId, boards: nextBoards })
        onToast(`已在新自由画板「${t.name}」展开模板，未影响原有画板！`)
        return
      }
      const res = await api.applyWorkflowTemplate(projectId, t.id)
      await onRefresh()
      await loadGraph()
      if (res.focus) {
        window.setTimeout(() => {
          setCenter(res.focus!.x, res.focus!.y, { zoom: 0.78, duration: 450 })
        }, 120)
      }
      onToast(`已在画布下方空白区展开模板「${t.name}」（+${res.created_count} 节点）`)
    } catch (err: any) {
      onToast(err.message || '套用模板失败', true)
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
        const promptText = quickPrompt.trim() || d.prompt || d.subtitle
        const res = await api.generateCanvasGrid(projectId, {
          grid_size: d.gridSize === 9 ? 9 : 4,
          title: d.title,
          prompt: promptText,
          model_config_id,
          source_node_id: selectedNode.id,
          target_asset_id: d.entityId ? Number(d.entityId) : null,
        })
        if (canvasMode === 'free' && res.asset) {
          const nextNodes = nodes.map((n) =>
            n.id === selectedNode.id
              ? { ...n, data: { ...n.data, prompt: promptText, subtitle: promptText, imageUrl: res.asset.image_url, status: 'done' } }
              : n,
          )
          setNodes(nextNodes)
          await persistFreeBoard(nextNodes, edges)
        }
      } else if (['character', 'scene', 'prop', 'image', 'video'].includes(d.kind)) {
        if (d.entityId && quickPrompt.trim()) {
          await api.updateAsset(d.entityId, { prompt: quickPrompt.trim(), description: quickPrompt.trim() })
        }
        await api.generateAsset(d.entityId, {
          model_config_id,
          mode: nodeMode || undefined,
          prompt_override: quickPrompt.trim() || undefined,
        })
      } else if (d.kind === 'shot_image') {
        if (d.entityId) {
          await api.updateShot(d.entityId, {
            dialogue: quickDialogue,
            visual_prompt: quickPrompt.trim() || d.prompt,
          })
        }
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
        if (d.entityId) {
          await api.updateShot(d.entityId, {
            dialogue: quickDialogue,
            visual_prompt: quickPrompt.trim() || d.prompt,
          })
        }
        await api.generateShotVideo(d.entityId, {
          model_config_id,
          mode: nodeMode || (d.imageUrl ? 'image_to_video' : 'text_to_video'),
          prompt_override: quickPrompt.trim() || undefined,
        })
      } else if (d.kind === 'export') {
        onSwitchView('editor')
        return
      }
      await onRefresh()
      if (canvasMode === 'pipeline') {
        await loadGraph()
      }
      onToast(`节点「${d.title}」已按最新剧情执行完成`)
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
          <div className="text-sm font-semibold">松开鼠标，将图片 / 视频 / 音频 / 脚本文档（TXT / MD / DOCX / PDF）直接落点为画布节点</div>
        </div>
      )}

      <ReactFlow
        nodes={nodes}
        edges={edges}
        onNodesChange={onNodesChange}
        onEdgesChange={onEdgesChange}
        onNodesDelete={(deleted) => {
          void handleDeleteNodes(deleted, false)
        }}
        onNodeDragStop={handleNodeDragStop}
        onConnect={handleConnect}
        onEdgeClick={handleEdgeClick}
        onPaneClick={handlePaneClick}
        onNodeClick={(_, node) => {
          setQuickMenu(null)
          setSelectedNode(node)
          setNodeModelId('')
          setQuickTitle(node.data.title || '')
          setQuickPrompt(node.data.prompt || node.data.subtitle || '')
          setQuickDialogue(node.data.dialogue || '')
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
            <div className="flex items-center gap-1.5">
              <button
                onClick={() => {
                  setTplMode('custom')
                  setTplModalOpen(true)
                }}
                className="inline-flex items-center gap-1 rounded-full border border-sky-400/40 bg-sky-500/15 px-2.5 py-1 text-[11px] font-semibold text-sky-300 transition hover:bg-sky-500/25"
              >
                <Plus className="h-3 w-3" /> 新增
              </button>
              <button onClick={() => setTemplatesOpen(false)} className="rounded-lg p-1 text-gray-400 hover:text-white">
                <X className="h-3.5 w-3.5" />
              </button>
            </div>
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
                    onClick={() => void handleApplyTemplate(t)}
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
      <div className="glass-panel absolute bottom-5 left-1/2 z-10 flex max-w-[96%] -translate-x-1/2 items-center gap-1 overflow-x-auto whitespace-nowrap rounded-full border border-lineLight px-3 py-1.5 shadow-2xl">
        <button
          disabled={busy}
          onClick={() => setQuickPlotOpen(true)}
          className="btn-aurora inline-flex shrink-0 items-center gap-1 rounded-full px-3 py-1 text-xs font-semibold transition disabled:opacity-50"
          title="不用懂连线，写一句话直接往画布加一个新分镜"
        >
          <Plus className="h-3 w-3" /> 写剧情
        </button>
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
          onClick={handleRestoreSnapshot}
          disabled={busy}
          className="inline-flex shrink-0 items-center gap-1 rounded-full px-2.5 py-1 text-xs text-gray-300 transition hover:bg-white/[0.08] hover:text-white disabled:opacity-50"
          title="误删节点或改乱布局时，一键恢复上一次自动留底的画布"
        >
          <Undo2 className="h-3 w-3" /> 撤回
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
        {selectedShotIds.length > 0 && (
          <button
            disabled={busy}
            onClick={() => void handleExportSelectedShots()}
            className="inline-flex shrink-0 items-center gap-1 rounded-full border border-emerald-400/50 bg-emerald-500/20 px-3 py-1 text-[11px] font-semibold text-emerald-200 transition hover:bg-emerald-500/30 disabled:opacity-50"
            title="只把你按 Shift 选中的这几段分镜合成一条 MP4"
          >
            <Film className="h-3 w-3" /> 合成选中 {selectedShotIds.length} 段
          </button>
        )}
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
                  {['shot_image', 'shot_video', 'image', 'video'].includes(selectedNode.data.kind) && (
                    <button
                      disabled={busy}
                      onClick={() => {
                        setTailPrompt(quickPrompt.trim() || '')
                        setTailModalOpen(true)
                      }}
                      className="mt-1 flex w-full items-center justify-center gap-1.5 rounded-xl border border-emerald-400/35 bg-emerald-500/12 py-1.5 text-[11px] font-medium text-emerald-200 transition hover:bg-emerald-500/20 disabled:opacity-50"
                    >
                      <Film className="h-3 w-3" /> 尾帧接着往下拍（续 1～3 段）
                    </button>
                  )}
                </div>
              )}

              {/* 全节点统一剧情 / 画面描述编辑区（含自由节点与分镜台词） */}
              {((typeof selectedNode.id === 'string' && selectedNode.id.startsWith('free-')) ||
                ['text', 'storyboard_grid', 'shot_image', 'shot_video', 'character', 'scene', 'prop', 'image', 'video', 'camera3d'].includes(
                  selectedNode.data.kind,
                )) && (
                <div className="mb-3 space-y-2 rounded-2xl border border-line bg-white/[0.03] p-3 text-xs">
                  {typeof selectedNode.id === 'string' && selectedNode.id.startsWith('free-') && (
                    <div>
                      <label className="mb-1 block text-[11px] font-medium text-gray-400">节点标题</label>
                      <input
                        value={quickTitle}
                        onChange={(e) => setQuickTitle(e.target.value)}
                        placeholder="给这个节点起个名字..."
                        className="w-full rounded-xl border border-line bg-[#0b0e16] px-2.5 py-1.5 text-xs text-white outline-none focus:border-sky-400/60"
                      />
                    </div>
                  )}
                  {(selectedNode.data.kind === 'shot_image' || selectedNode.data.kind === 'shot_video') && (
                    <div>
                      <label className="mb-1 block text-[11px] font-medium text-gray-400">台词 / 旁白</label>
                      <textarea
                        rows={2}
                        value={quickDialogue}
                        onChange={(e) => setQuickDialogue(e.target.value)}
                        placeholder="输入本镜头的人物台词或旁白..."
                        className="w-full rounded-xl border border-line bg-[#0b0e16] p-2 text-xs text-white outline-none focus:border-sky-400/60"
                      />
                    </div>
                  )}
                  <div>
                    <label className="mb-1 block text-[11px] font-medium text-gray-400">
                      {selectedNode.data.kind === 'storyboard_grid'
                        ? '宫格剧情与镜头描述'
                        : selectedNode.data.kind === 'text'
                          ? '提示词 / 剧情文本'
                          : '剧情 / 画面描述'}
                    </label>
                    <textarea
                      rows={3}
                      value={quickPrompt}
                      onChange={(e) => setQuickPrompt(e.target.value)}
                      placeholder={
                        selectedNode.data.kind === 'storyboard_grid'
                          ? '描述这段剧情冲突、人物动作与镜头节奏，点下方「执行本节点」即按新剧情原地重绘...'
                          : '输入剧情、动作、情绪、景别或画面细节...'
                      }
                      className="w-full rounded-xl border border-line bg-[#0b0e16] p-2 text-xs text-white outline-none focus:border-sky-400/60"
                    />
                  </div>
                  <div className="grid grid-cols-2 gap-1.5">
                    <button
                      disabled={busy}
                      onClick={handleSaveNodeDescription}
                      className="rounded-xl border border-sky-400/40 bg-sky-500/15 py-1.5 text-[11px] font-semibold text-sky-200 transition hover:bg-sky-500/25 disabled:opacity-50"
                    >
                      保存剧情描述
                    </button>
                    {onSendToAgent && (
                      <button
                        type="button"
                        onClick={() => {
                          const name = selectedNode.data.title || '当前节点'
                          const content = [quickDialogue, quickPrompt || selectedNode.data.subtitle].filter(Boolean).join('｜')
                          const msg = content
                            ? `请结合画布节点「${name}」的剧情：${content}\n帮我把画面描述润色得更具体，或顺便续写下一镜。`
                            : `请帮我为画布节点「${name}」构思一段吸引人的剧情和画面描述。`
                          onSendToAgent(msg)
                        }}
                        className="inline-flex items-center justify-center gap-1 rounded-xl border border-line bg-white/[0.04] py-1.5 text-[11px] font-medium text-gray-200 transition hover:border-lineLight hover:text-white"
                        title="把该节点剧情一键带入右侧 AI 导演对话"
                      >
                        <MessageSquarePlus className="h-3 w-3 text-teal-400" /> 发给AI导演
                      </button>
                    )}
                  </div>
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

              {/* 永久删除当前节点按钮（系统主节点不可删） */}
              {!['script-main', 'style-lock', 'export-final'].includes(selectedNode.id) && (
                <button
                  disabled={busy}
                  onClick={() => void handleDeleteNodes([selectedNode], true)}
                  className="mt-3 flex w-full items-center justify-center gap-1.5 rounded-xl border border-red-400/35 bg-red-500/10 py-2 text-xs font-medium text-red-400 transition hover:bg-red-500/20 disabled:opacity-50"
                >
                  <Trash2 className="h-3.5 w-3.5" /> 删除此节点
                </button>
              )}
            </>
          )}
        </div>
      )}

      {/* 新增工作流模板弹窗 */}
      {tplModalOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/55 p-4 backdrop-blur-sm"
          onClick={() => !busy && setTplModalOpen(false)}
        >
          <div
            className="glass-card w-full max-w-lg animate-modalIn rounded-3xl p-5 shadow-2xl text-xs"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="mb-3 flex items-center justify-between border-b border-line pb-3">
              <div className="flex items-center gap-2">
                <Bookmark className="h-4 w-4 text-teal-400" />
                <span className="text-sm font-semibold text-white">新增工作流模板</span>
              </div>
              <button
                disabled={busy}
                onClick={() => setTplModalOpen(false)}
                className="rounded-lg p-1 text-gray-400 hover:bg-white/[0.08] hover:text-white"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <div className="space-y-3">
              <div className="flex gap-2">
                <button
                  type="button"
                  onClick={() => setTplMode('custom')}
                  className={`flex-1 rounded-xl border py-2 font-semibold transition ${
                    tplMode === 'custom' ? 'theme-pill-active border-transparent' : 'border-line bg-white/[0.03] text-gray-300'
                  }`}
                >
                  快速新建步骤流
                </button>
                <button
                  type="button"
                  onClick={() => setTplMode('from_canvas')}
                  className={`flex-1 rounded-xl border py-2 font-semibold transition ${
                    tplMode === 'from_canvas' ? 'theme-pill-active border-transparent' : 'border-line bg-white/[0.03] text-gray-300'
                  }`}
                >
                  从当前画布保存
                </button>
              </div>

              <div className="grid grid-cols-[1fr_130px] gap-2">
                <div>
                  <label className="mb-1 block text-[11px] font-medium text-gray-400">模板名称</label>
                  <input
                    autoFocus
                    value={tplName}
                    onChange={(e) => setTplName(e.target.value)}
                    placeholder="例如：我的悬疑反转三镜流"
                    className="w-full rounded-xl border border-line bg-[#0b0e16] px-3 py-2 text-xs text-white outline-none focus:border-sky-400/60"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-[11px] font-medium text-gray-400">分类</label>
                  <select
                    value={tplCategory}
                    onChange={(e) => setTplCategory(e.target.value)}
                    className="w-full rounded-xl border border-line bg-[#0b0e16] px-2.5 py-2 text-xs text-white outline-none"
                  >
                    <option value="个人模板">个人模板</option>
                    <option value="悬疑短剧">悬疑短剧</option>
                    <option value="短剧流水线">短剧流水线</option>
                    <option value="商业带货">商业带货</option>
                    <option value="动漫绘本">动漫绘本</option>
                  </select>
                </div>
              </div>

              <div>
                <label className="mb-1 block text-[11px] font-medium text-gray-400">简介（可不填）</label>
                <input
                  value={tplDesc}
                  onChange={(e) => setTplDesc(e.target.value)}
                  placeholder="简单写一下适合什么剧情场景..."
                  className="w-full rounded-xl border border-line bg-[#0b0e16] px-3 py-2 text-xs text-white outline-none focus:border-sky-400/60"
                />
              </div>

              {tplMode === 'custom' ? (
                <div className="space-y-2 rounded-2xl border border-line bg-white/[0.02] p-3">
                  <div className="flex items-center justify-between">
                    <span className="text-[11px] font-medium text-gray-400">流程步骤（会自动从左到右连线）</span>
                    <button
                      type="button"
                      onClick={() => setTplSteps((prev) => [...prev, { kind: 'shot', title: `分镜步骤 ${prev.length + 1}`, prompt: '' }])}
                      className="text-[11px] font-semibold text-sky-400 hover:underline"
                    >
                      + 加一步
                    </button>
                  </div>
                  <div className="max-h-44 space-y-1.5 overflow-y-auto pr-1">
                    {tplSteps.map((st, idx) => (
                      <div key={idx} className="flex items-center gap-1.5">
                        <select
                          value={st.kind}
                          onChange={(e) =>
                            setTplSteps((prev) => prev.map((it, i) => (i === idx ? { ...it, kind: e.target.value } : it)))
                          }
                          className="w-24 rounded-lg border border-line bg-[#0b0e16] px-1.5 py-1.5 text-[11px] text-white outline-none"
                        >
                          <option value="text">文本</option>
                          <option value="image">生图</option>
                          <option value="storyboard_grid">四宫格</option>
                          <option value="shot">分镜视频</option>
                          <option value="video">视频</option>
                        </select>
                        <input
                          value={st.title}
                          onChange={(e) =>
                            setTplSteps((prev) => prev.map((it, i) => (i === idx ? { ...it, title: e.target.value } : it)))
                          }
                          placeholder="步骤标题"
                          className="w-32 rounded-lg border border-line bg-[#0b0e16] px-2 py-1.5 text-[11px] text-white outline-none"
                        />
                        <input
                          value={st.prompt}
                          onChange={(e) =>
                            setTplSteps((prev) => prev.map((it, i) => (i === idx ? { ...it, prompt: e.target.value } : it)))
                          }
                          placeholder="默认提示词（可选）"
                          className="min-w-0 flex-1 rounded-lg border border-line bg-[#0b0e16] px-2 py-1.5 text-[11px] text-white outline-none"
                        />
                        {tplSteps.length > 1 && (
                          <button
                            type="button"
                            onClick={() => setTplSteps((prev) => prev.filter((_, i) => i !== idx))}
                            className="p-1 text-gray-400 hover:text-red-400"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </button>
                        )}
                      </div>
                    ))}
                  </div>
                </div>
              ) : (
                <p className="rounded-2xl border border-line bg-white/[0.02] p-3 text-[11px] leading-relaxed text-gray-400">
                  会自动打包你当前画布里按住 Shift 选中的节点（若没选 2 个以上，则打包当前画布全部创作节点及其连线），保存后可在任意项目里一键展开到下方空白区。
                </p>
              )}

              <div className="flex items-center justify-end gap-2 pt-1">
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => setTplModalOpen(false)}
                  className="rounded-xl border border-line px-4 py-2 text-gray-300 hover:border-lineLight hover:text-white"
                >
                  取消
                </button>
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => void handleSaveNewTemplate()}
                  className="btn-aurora inline-flex items-center gap-1.5 rounded-xl px-4 py-2 font-semibold disabled:opacity-50"
                >
                  {busy ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Bookmark className="h-3.5 w-3.5" />}
                  保存到模板库
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* 尾帧连续续拍弹窗 */}
      {tailModalOpen && selectedNode && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/55 p-4 backdrop-blur-sm"
          onClick={() => !busy && setTailModalOpen(false)}
        >
          <div
            className="glass-card w-full max-w-md animate-modalIn rounded-3xl p-5 shadow-2xl text-xs"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="mb-3 flex items-center justify-between border-b border-line pb-3">
              <div className="flex items-center gap-2">
                <Film className="h-4 w-4 text-emerald-400" />
                <span className="text-sm font-semibold text-white">尾帧一键接着往下拍</span>
              </div>
              <button
                disabled={busy}
                onClick={() => setTailModalOpen(false)}
                className="rounded-lg p-1 text-gray-400 hover:bg-white/[0.08] hover:text-white"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <div className="space-y-3">
              <div>
                <div className="mb-1.5 text-[11px] text-gray-400">从「{selectedNode.data.title}」最后一帧开始续拍几段？</div>
                <div className="grid grid-cols-3 gap-2">
                  {([1, 2, 3] as const).map((cnt) => (
                    <button
                      key={cnt}
                      type="button"
                      onClick={() => setTailCount(cnt)}
                      className={`rounded-xl border py-2 font-semibold transition ${
                        tailCount === cnt ? 'theme-pill-active border-transparent' : 'border-line bg-white/[0.03] text-gray-300'
                      }`}
                    >
                      续拍 {cnt} 段
                    </button>
                  ))}
                </div>
              </div>
              <div>
                <label className="mb-1 block text-[11px] font-medium text-gray-400">接下来发生什么剧情？（可不填，默认自然延续）</label>
                <textarea
                  rows={3}
                  value={tailPrompt}
                  onChange={(e) => setTailPrompt(e.target.value)}
                  placeholder="例如：主角转身推开仓库大门，逆光中看到支援人员赶到..."
                  className="w-full rounded-xl border border-line bg-[#0b0e16] p-2.5 text-xs leading-relaxed text-white outline-none focus:border-sky-400/60"
                />
              </div>
              <label className="flex cursor-pointer items-center gap-2 text-[11px] text-gray-300">
                <input
                  type="checkbox"
                  checked={tailAutoVideo}
                  onChange={(e) => setTailAutoVideo(e.target.checked)}
                  className="rounded border-line"
                />
                同时直接生成每段动态视频（取消则先落分镜首帧）
              </label>
              <div className="flex items-center justify-end gap-2 pt-1">
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => setTailModalOpen(false)}
                  className="rounded-xl border border-line px-4 py-2 text-gray-300 hover:border-lineLight hover:text-white disabled:opacity-50"
                >
                  取消
                </button>
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => void handleConfirmContinueTail()}
                  className="btn-aurora inline-flex items-center gap-1.5 rounded-xl px-4 py-2 font-semibold disabled:opacity-50"
                >
                  {busy ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Play className="h-3.5 w-3.5 fill-current" />}
                  {busy ? '正在续拍...' : `开始续拍 ${tailCount} 段`}
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* 一句话快速加分镜弹窗 */}
      {quickPlotOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/55 p-4 backdrop-blur-sm"
          onClick={() => !busy && setQuickPlotOpen(false)}
        >
          <div
            className="glass-card w-full max-w-md animate-modalIn rounded-3xl p-5 shadow-2xl text-xs"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="mb-3 flex items-center justify-between border-b border-line pb-3">
              <div className="flex items-center gap-2">
                <Clapperboard className="h-4 w-4 text-sky-400" />
                <span className="text-sm font-semibold text-white">写一句话，直接加分镜</span>
              </div>
              <button
                disabled={busy}
                onClick={() => setQuickPlotOpen(false)}
                className="rounded-lg p-1 text-gray-400 hover:bg-white/[0.08] hover:text-white"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <div className="space-y-3">
              <div>
                <label className="mb-1 block text-[11px] font-medium text-gray-400">人物台词 / 旁白（可不填）</label>
                <input
                  autoFocus
                  value={quickPlotDialogue}
                  onChange={(e) => setQuickPlotDialogue(e.target.value)}
                  placeholder="例如：别动！真正的提单根本不在这个箱子里！"
                  className="w-full rounded-xl border border-line bg-[#0b0e16] px-3 py-2 text-xs text-white outline-none focus:border-sky-400/60"
                />
              </div>
              <div>
                <label className="mb-1 block text-[11px] font-medium text-gray-400">画面 / 剧情描述</label>
                <textarea
                  rows={3}
                  value={quickPlotVisual}
                  onChange={(e) => setQuickPlotVisual(e.target.value)}
                  placeholder="例如：昏暗仓库灯光闪烁，男主突然转身把手机亮向镜头，对手脸色一变。"
                  className="w-full rounded-xl border border-line bg-[#0b0e16] p-2.5 text-xs leading-relaxed text-white outline-none focus:border-sky-400/60"
                />
              </div>
              <label className="flex cursor-pointer items-center gap-2 text-[11px] text-gray-300">
                <input
                  type="checkbox"
                  checked={quickPlotAutoGen}
                  onChange={(e) => setQuickPlotAutoGen(e.target.checked)}
                  className="rounded border-line"
                />
                添加后马上顺手生成首帧图
              </label>
              <div className="flex items-center justify-end gap-2 pt-1">
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => setQuickPlotOpen(false)}
                  className="rounded-xl border border-line px-4 py-2 text-gray-300 hover:border-lineLight hover:text-white disabled:opacity-50"
                >
                  取消
                </button>
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => void handleQuickAddShot()}
                  className="btn-aurora inline-flex items-center gap-1.5 rounded-xl px-4 py-2 font-semibold disabled:opacity-50"
                >
                  {busy ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Plus className="h-3.5 w-3.5" />}
                  {busy ? '正在添加...' : '添加到画布'}
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* 新建四/九宫格剧情描述弹窗 */}
      {gridModalOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/55 p-4 backdrop-blur-sm"
          onClick={() => !busy && setGridModalOpen(false)}
        >
          <div
            className="glass-card w-full max-w-lg animate-modalIn rounded-3xl p-5 shadow-2xl text-xs"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="mb-3 flex items-center justify-between border-b border-line pb-3">
              <div className="flex items-center gap-2">
                <Grid2x2 className="h-4 w-4 text-teal-400" />
                <span className="text-sm font-semibold text-white">生成宫格选镜板</span>
              </div>
              <button
                disabled={busy}
                onClick={() => setGridModalOpen(false)}
                className="rounded-lg p-1 text-gray-400 hover:bg-white/[0.08] hover:text-white"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="space-y-3">
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => {
                    setGridModalSize(4)
                    if (!gridModalTitle || gridModalTitle === '九宫格选镜板') setGridModalTitle('四宫格选镜板')
                  }}
                  className={`flex-1 rounded-xl border py-2 font-semibold transition ${
                    gridModalSize === 4 ? 'theme-pill-active border-transparent' : 'border-line bg-white/[0.03] text-gray-300'
                  }`}
                >
                  四宫格 (2×2 省算力)
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setGridModalSize(9)
                    if (!gridModalTitle || gridModalTitle === '四宫格选镜板') setGridModalTitle('九宫格选镜板')
                  }}
                  className={`flex-1 rounded-xl border py-2 font-semibold transition ${
                    gridModalSize === 9 ? 'theme-pill-active border-transparent' : 'border-line bg-white/[0.03] text-gray-300'
                  }`}
                >
                  九宫格 (3×3 细推演)
                </button>
              </div>

              <div>
                <label className="mb-1 block text-[11px] font-medium text-gray-400">节点标题</label>
                <input
                  value={gridModalTitle}
                  onChange={(e) => setGridModalTitle(e.target.value)}
                  placeholder="例如：仓库对峙四宫格"
                  className="w-full rounded-xl border border-line bg-[#0b0e16] px-3 py-2 text-xs text-white outline-none focus:border-sky-400/60"
                />
              </div>

              <div>
                <label className="mb-1 block text-[11px] font-medium text-gray-400">剧情与画面描述（必填）</label>
                <textarea
                  rows={4}
                  autoFocus
                  value={gridModalPrompt}
                  onChange={(e) => setGridModalPrompt(e.target.value)}
                  placeholder="描述这段剧情冲突、出场角色、动作变化与景别节奏。例如：昏暗仓库内绑匪逼问货代交出手机，货代冷静举起提单反击，从远景对峙推到近景眼神特写..."
                  className="w-full rounded-xl border border-line bg-[#0b0e16] p-2.5 text-xs leading-relaxed text-white outline-none focus:border-sky-400/60"
                />
              </div>

              {shots.length > 0 && (
                <div>
                  <div className="mb-1 text-[11px] text-gray-400">快速带入已有分镜剧情</div>
                  <div className="flex flex-wrap gap-1.5">
                    {shots.slice(0, 6).map((s) => (
                      <button
                        key={s.id}
                        type="button"
                        onClick={() => {
                          const combined = [s.dialogue, s.visual_prompt].filter(Boolean).join('｜')
                          setGridModalPrompt(combined)
                          setGridModalTitle(`${s.title} · ${gridModalSize === 9 ? '九' : '四'}宫格`)
                        }}
                        className="rounded-full border border-line bg-white/[0.04] px-2.5 py-1 text-[11px] text-gray-300 transition hover:border-sky-400/50 hover:text-white"
                      >
                        {s.title}
                      </button>
                    ))}
                  </div>
                </div>
              )}

              {assets.some((a) => !!a.image_url && ['character', 'scene', 'prop'].includes(a.asset_type)) && (
                <div>
                  <label className="mb-1 block text-[11px] font-medium text-gray-400">参考角色 / 场景图（可选，用于锁脸锁景）</label>
                  <select
                    value={gridModalRefUrl}
                    onChange={(e) => setGridModalRefUrl(e.target.value)}
                    className="w-full rounded-xl border border-line bg-[#0b0e16] px-3 py-2 text-xs text-white outline-none focus:border-sky-400/60"
                  >
                    <option value="">不使用参考图</option>
                    {assets
                      .filter((a) => !!a.image_url && ['character', 'scene', 'prop'].includes(a.asset_type))
                      .map((a) => (
                        <option key={a.id} value={a.image_url}>
                          [{a.badge || a.asset_type}] {a.name}
                        </option>
                      ))}
                  </select>
                </div>
              )}

              <div className="flex items-center justify-end gap-2 pt-2">
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => setGridModalOpen(false)}
                  className="rounded-xl border border-line px-4 py-2 text-gray-300 hover:border-lineLight hover:text-white disabled:opacity-50"
                >
                  取消
                </button>
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => void handleConfirmGenerateGrid()}
                  className="btn-aurora inline-flex items-center gap-1.5 rounded-xl px-4 py-2 font-semibold disabled:opacity-50"
                >
                  {busy ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Sparkles className="h-3.5 w-3.5" />}
                  {busy ? '正在生成...' : `开始生成${gridModalSize === 9 ? '九' : '四'}宫格`}
                </button>
              </div>
            </div>
          </div>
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
