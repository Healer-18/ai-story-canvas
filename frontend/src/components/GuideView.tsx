import React, { useMemo, useState } from 'react'
import {
  ArrowRight,
  BookOpen,
  Clapperboard,
  Code2,
  Cpu,
  GitBranch,
  HelpCircle,
  Printer,
  Repeat2,
  Rocket,
  Search,
  ShieldCheck,
  Users,
} from 'lucide-react'
import type { ActiveView } from '../types'

interface Props {
  onSwitchView: (view: ActiveView) => void
  onOpenModels: () => void
  onOpenUpdate: () => void
}

interface GuideSection {
  id: string
  title: string
  shortTitle: string
  badge: string
  icon: React.ComponentType<{ className?: string }>
  summary: string
  blocks: { heading: string; body: string; tips?: string[] }[]
  action?: { label: string; onRun: (props: Props) => void }
}

const SECTIONS: GuideSection[] = [
  {
    id: 'quickstart',
    title: '1. 快速上手：3 分钟拍出第一条短片',
    shortTitle: '快速上手',
    badge: '必读',
    icon: Rocket,
    summary: '打开软件默认进入创作首页，只需 4 步就能从一句话想法做到带字幕配音的 MP4 成片。',
    blocks: [
      {
        heading: '四步标准出片流程',
        body: '不需要任何剪辑或代码基础，按以下顺序操作即可跑通全流程：',
        tips: [
          '① 首页「万能灵感台」保持「剧本拆短剧」模式，粘贴剧本/大纲（或点快捷灵感 / 上传 .txt .docx .srt 文档）。',
          '② 点击「一键拆解生成资产库」，软件自动提取角色、场景、道具与分镜；到资产页点「一键批量生成」补齐定妆照。',
          '③ 进入「分镜」，核对台词与画面提示词，按需生成 AI 配音或上传真人配音，再点「图生 / 文生视频」。',
          '④ 进入「剪辑」，挑选字幕风格与背景音乐，点击导出即可保存高清 MP4 成片与 SRT 字幕文件。',
        ],
      },
      {
        heading: '快捷操作与主题换肤',
        body: '顶栏右侧内置 5 组高定配色（曜石 / 黑金 / 青玉 / 宣纸 / 冰川），点击即时切换并自动记住。',
        tips: [
          '随时按 Ctrl+K（macOS 为 Cmd+K）可打开全局命令面板，快速切页、换配色或新建项目。',
          '桌面无边框版支持按住顶栏空白处拖拽窗口、双击空白处最大化/还原。',
        ],
      },
    ],
    action: { label: '回到创作首页开始制作', onRun: (p) => p.onSwitchView('home') },
  },
  {
    id: 'models',
    title: '2. 模型配置指南（演示引擎 vs 真实接口）',
    shortTitle: '模型配置',
    badge: '基础',
    icon: Cpu,
    summary: '默认自带免费演示引擎，零配置即可体验全链路；接入真实模型后即可产出电影级实拍画面与动态视频。',
    blocks: [
      {
        heading: '四类能力独立调度',
        body: '你可以在顶栏「模型」面板中分别配置对话拆解（LLM）、生图（Image）、视频（Video）与配音（TTS），每类模型互不冲突。',
        tips: [
          '内置演示引擎：无需密钥、零费用，适合熟悉操作与验证流程。',
          '接入真实兼容接口：填写接口地址（Base URL）、密钥（API Key）和模型名称后，点击「测试连接」确认成功即可设为默认。',
          '内置免费中文语音：自带 8 种自然中文音色，开箱即用。',
        ],
      },
      {
        heading: '隐私与密钥安全',
        body: '你的所有接口密钥仅加密/本地保存在 backend/data/studio.db 中，软件绝不会把你的密钥上传给任何第三方。',
      },
    ],
    action: { label: '打开模型配置面板', onRun: (p) => p.onOpenModels() },
  },
  {
    id: 'assets-voice',
    title: '3. 剧本拆解、资产库与角色声音工坊',
    shortTitle: '资产与声音',
    badge: '锁脸',
    icon: Users,
    summary: '通过正/侧/背三视图锁定人物多角度形象，并为每位角色绑定专属声线与语速，杜绝短剧串脸串音。',
    blocks: [
      {
        heading: '角色三视图锁脸',
        body: '在角色卡片点击三视图按钮（或进入角色编辑弹窗），可基于正面定妆照一键生成正/侧/背三视图设定卡。后续分镜生成首帧时会自动携带正面照 + 三视图作为参考。',
      },
      {
        heading: '角色声音工坊（3 种音源模式）',
        body: '点击任意角色打开编辑弹窗即可调教角色声音：',
        tips: [
          '内置声线：8 种精选中文音色，点击「AI 匹配声线」会根据角色人设自动推荐。',
          '上传干声：支持上传 .mp3 / .wav / .m4a 干声样本作为复刻参考与在线播放。',
          '自定义 ID：直接填写你自己的专属音色编号。',
          '语速与试听：拖动 0.7x ~ 1.4x 滑块，点击「合成试听」现场听效果。',
        ],
      },
      {
        heading: '跨项目公共素材库（已预置 14 项）',
        body: '左侧「素材」页面已内置 5 位角色、5 个核心场景与 4 个高频道具，均带精细提示词与推荐配音。点击「补充开源预置素材」可随时幂等补齐，不会覆盖你自建的素材。',
      },
    ],
    action: { label: '前往资产与声音工坊', onRun: (p) => p.onSwitchView('assets') },
  },
  {
    id: 'canvas',
    title: '4. 双模创作画布（剧本流水线 ⇄ 自由节点）',
    shortTitle: '双模画布',
    badge: '核心',
    icon: GitBranch,
    summary: '整剧全局总览用「剧本流水线」，单镜灵感实验用独立「自由节点」多画板，两边素材互通并支持一键回写分镜。',
    blocks: [
      {
        heading: '两种模式随时切换',
        body: '进入画布后，左上角提供清晰切换胶囊：',
        tips: [
          '剧本流水线：自动串联剧本、画风、资产、分镜首帧、分镜视频与一键成片。',
          '自由节点：独立的纯净多画板工作区（支持新建空白画板、从项目资产库/公共素材库引入节点），完全不打乱剧本流水线。',
        ],
      },
      {
        heading: '画布高效率神器',
        body: '双击空白处即可极速建节点；直接把电脑里的图片、视频或音频拖进画布也能自动落点成节点。',
        tips: [
          '四 / 九宫格选镜：花 1 次出图成本一次生成多角度构图，点任意一格本地无损裁切高清首帧（0 额外算力）。',
          '离线 3D 导演取景器：纯本地旋转机位、调 24~85mm 焦段和双人站位，截图落点画布控图。',
          '打组存模板：按住 Shift 选中多个节点 → 点「打组」→ 点分组框存为跨项目模板（已预置 8 套常用流水线）。',
          '回写分镜：选中画布里有图或视频的节点，在右侧检查器一键回写到目标分镜的「首帧 / 尾帧 / 视频」。',
        ],
      },
    ],
    action: { label: '打开双模创作画布', onRun: (p) => p.onSwitchView('canvas') },
  },
  {
    id: 'remake-prompt',
    title: '5. 爆款复刻与提示词生成器',
    shortTitle: '复刻与反推',
    badge: '新功能',
    icon: Repeat2,
    summary: '拆解参考视频节奏并一键换成你的商品，支持粘贴截图直接反推提示词与生成带货脚本。',
    blocks: [
      {
        heading: '爆款复刻（左侧栏 → 复刻）',
        body: '上传参考爆款视频（支持 mp4 / mov / webm，最大 100 MB）或从资产库/素材库选择，软件会自动通过 FFmpeg 抽取关键帧并拆解镜头结构。',
        tips: [
          '提供 3 种模式：结构复刻 / 替换元素 / 高级替换。',
          '填入商品名、核心卖点（一行一个）及可选商品参考图，生成可逐镜编辑的复刻分镜表。',
          '点击「导入当前项目」或「新建项目并导入」即可直达分镜台批量出片，历史记录自动保存。',
        ],
      },
      {
        heading: '提示词生成器（左侧栏 → 提示词）',
        body: '内置三大实用标签页：',
        tips: [
          '图片 / 视频反推：支持拖放、点击上传、Ctrl+V 直接粘贴剪贴板截图，输出中文 / English / 双语提示词、反向提示词与 5 维拆解，可一键送到画布或生成台。',
          '爆款拆解：提取黄金 3 秒钩子、结构公式、情绪节奏曲线与可复用脚本。',
          '商品生成脚本：填入商品名、目标人群、卖点与时长，一键生成完整带货脚本并支持拆解成项目资产库。',
        ],
      },
    ],
    action: { label: '打开爆款复刻工作台', onRun: (p) => p.onSwitchView('remake') },
  },
  {
    id: 'storyboard-editor',
    title: '6. 分镜运镜、双轨配音与剪辑成片',
    shortTitle: '分镜与成片',
    badge: '出片',
    icon: Clapperboard,
    summary: '精确控制每一镜的首尾衔接、六向运镜、运动强度与配音轨，最后一键烧录字幕与配乐输出成片。',
    blocks: [
      {
        heading: '首尾帧双槽与六维运镜',
        body: '每个分镜卡除了首帧外，还支持上传尾帧图或从上一镜提取尾帧，实现连贯镜头无缝过渡。',
        tips: [
          '运镜快捷条支持：推近 / 拉远 / 横移 / 升降 / 环绕 / 固定。',
          '运动强度支持 1 ~ 10 滑块微调，反向提示词默认折叠以保持界面清爽。',
        ],
      },
      {
        heading: '双轨配音与成片导出',
        body: '每镜既可按绑定角色音色生成 AI 配音，也能点击「上传真人配音」直接替换本地录音。进入「剪辑」页面后选择分辨率、字幕样式、转场和背景音乐音量，一键导出 MP4 成片。',
      },
    ],
    action: { label: '前往分镜与运镜台', onRun: (p) => p.onSwitchView('storyboard') },
  },
  {
    id: 'ext-update',
    title: '7. MCP 协议、命令行与自动更新',
    shortTitle: '扩展与更新',
    badge: '进阶',
    icon: Code2,
    summary: '支持外部智能体通过标准 MCP 协议调用，内置跨平台命令行与纯覆盖零数据丢失自动更新。',
    blocks: [
      {
        heading: '标准 MCP 工具与命令行',
        body: '在「扩展」页可一键复制 mcp_config.json（暴露 9 项标准工具）及全部常用命令：',
        tips: [
          'xingmu health —— 检查本地工作台服务与 FFmpeg 状态',
          'xingmu parse ./剧本.txt —— 导入剧本一键拆解资产库',
          'xingmu grid 4 —— 生成四宫格选镜图',
          'xingmu export 1 —— 一键合成并导出 MP4 成片',
          'xingmu update --apply —— 自动备份数据库并执行纯覆盖更新',
        ],
      },
      {
        heading: '零数据丢失自动更新机制',
        body: '左下角「更新」按钮仅在真正发现新版本时亮起绿点。在更新弹窗中可开启「启动时自动拉取并静默覆盖更新」。每次升级前自动备份数据库至 backend/data/backups/（保留最近 5 份）。',
        tips: [
          '绝对保护目录：backend/data/studio.db、backend/data/storage/ 与 backend/.env 永不被覆盖。',
        ],
      },
    ],
    action: { label: '打开扩展与更新中心', onRun: (p) => p.onSwitchView('extensions') },
  },
  {
    id: 'faq',
    title: '8. 常见问题排查（FAQ）与数据安全',
    shortTitle: '常见问题',
    badge: '排查',
    icon: HelpCircle,
    summary: '遇到启动异常、换电脑迁移或端口问题时，先看这里就能 1 分钟自助解决。',
    blocks: [
      {
        heading: '双击后没有反应或提示错误？',
        body: '请确认压缩包已「全部解压缩」，且系统已安装 Python 3.10+。排查日志位于 backend\\data\\logs\\startup.log 与 server.err.log。',
      },
      {
        heading: '如何退出后台或重启服务？',
        body: 'Windows 双击项目根目录的「停止星幕工坊.vbs」即可安全停止后台服务；关闭桌面客户端窗口后，下次双击桌面图标仍会秒开。',
      },
      {
        heading: '如何换电脑或手动备份全部作品？',
        body: '只需把旧安装目录中的 backend/data/ 文件夹与 backend/.env 复制到新目录相同位置，所有项目、密钥、素材与成片都会完整迁移。',
      },
      {
        heading: '网页版地址是什么？',
        body: '软件启动后也可直接用浏览器访问 http://127.0.0.1:8000；普通浏览器访问时会自动隐藏无边框桌面窗口专属的三键。',
      },
    ],
    action: { label: '检查软件更新与备份', onRun: (p) => p.onOpenUpdate() },
  },
]

export const GuideView: React.FC<Props> = (props) => {
  const [query, setQuery] = useState('')
  const [activeId, setActiveId] = useState<string>('quickstart')

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase()
    if (!q) return SECTIONS
    return SECTIONS.filter((s) => {
      const hay = [
        s.title,
        s.shortTitle,
        s.summary,
        ...s.blocks.flatMap((b) => [b.heading, b.body, ...(b.tips || [])]),
      ]
        .join(' ')
        .toLowerCase()
      return hay.includes(q)
    })
  }, [query])

  const scrollToSection = (id: string) => {
    setActiveId(id)
    document.getElementById(`guide-sec-${id}`)?.scrollIntoView({ behavior: 'smooth', block: 'start' })
  }

  return (
    <div className="flex h-full overflow-hidden">
      {/* 左侧目录与搜索栏 */}
      <aside
        className="hidden w-[252px] shrink-0 flex-col border-r border-line p-4 md:flex"
        style={{ background: 'var(--xm-topbar)' }}
      >
        <div className="flex items-center gap-2 px-1 pb-3">
          <div className="flex h-8 w-8 items-center justify-center rounded-xl border border-line bg-white/[0.04] text-sky-400">
            <BookOpen className="h-4 w-4" />
          </div>
          <div>
            <div className="text-sm font-semibold text-white">使用说明书</div>
            <div className="text-[11px] text-gray-400">离线内置 · v3.2.0</div>
          </div>
        </div>

        <div className="relative mb-3">
          <Search className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-gray-500" />
          <input
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="搜索功能、配音、画布..."
            className="w-full rounded-xl border border-line bg-[#0b0e16] py-1.5 pl-8 pr-3 text-xs text-white outline-none focus:border-lineLight"
          />
        </div>

        <nav className="flex-1 space-y-1 overflow-y-auto pr-0.5 text-xs">
          {filtered.map((sec) => {
            const Icon = sec.icon
            const active = activeId === sec.id
            return (
              <button
                key={sec.id}
                onClick={() => scrollToSection(sec.id)}
                className={`flex w-full items-center justify-between gap-2 rounded-xl px-2.5 py-2 text-left transition ${
                  active ? 'theme-pill-active' : 'theme-pill-idle hover:bg-white/[0.05]'
                }`}
              >
                <span className="flex min-w-0 items-center gap-2">
                  <Icon className="h-3.5 w-3.5 shrink-0" />
                  <span className="truncate">{sec.shortTitle}</span>
                </span>
                <span className="shrink-0 text-[10px] opacity-70">{sec.badge}</span>
              </button>
            )
          })}
          {filtered.length === 0 && <div className="py-8 text-center text-gray-500">未找到匹配章节</div>}
        </nav>

        <button
          onClick={() => window.print()}
          className="mt-3 inline-flex w-full items-center justify-center gap-1.5 rounded-xl border border-line bg-white/[0.04] py-2 text-xs text-gray-200 transition hover:border-lineLight hover:text-white"
        >
          <Printer className="h-3.5 w-3.5" /> 打印 / 存为 PDF
        </button>
      </aside>

      {/* 右侧正文内容区 */}
      <main className="flex-1 overflow-y-auto px-6 py-7 md:px-10">
        <div className="mx-auto max-w-4xl space-y-6 pb-12">
          {/* 顶部总览横幅 */}
          <div className="glass-card rounded-2xl p-6">
            <div className="flex flex-wrap items-start justify-between gap-4">
              <div>
                <h1 className="text-2xl font-semibold tracking-tight text-white">星幕工坊 · 使用说明书</h1>
                <p className="mt-2 max-w-2xl text-xs leading-relaxed text-gray-400">
                  零门槛覆盖从下载安装、模型配置、剧本一键拆解资产库、双模自由画布、爆款复刻与提示词反推，到配音导出成片的全部步骤。
                  安装包根目录同步附带离线文档 <span className="font-mono text-gray-300">使用说明书.md</span>。
                </p>
              </div>
              <div className="inline-flex items-center gap-1.5 rounded-full border border-emerald-400/30 bg-emerald-500/10 px-3 py-1 text-xs font-medium text-emerald-300">
                <ShieldCheck className="h-3.5 w-3.5" /> 本地优先 · 数据永不丢失
              </div>
            </div>

            {/* 移动端快速搜索 */}
            <div className="relative mt-4 md:hidden">
              <Search className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-gray-500" />
              <input
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder="搜索章节或问题..."
                className="w-full rounded-xl border border-line bg-[#0b0e16] py-2 pl-8 pr-3 text-xs text-white outline-none"
              />
            </div>
          </div>

          {/* 各章节图文卡片 */}
          {filtered.map((sec) => {
            const Icon = sec.icon
            return (
              <section key={sec.id} id={`guide-sec-${sec.id}`} className="glass-card rounded-2xl p-6 space-y-4">
                <div className="flex flex-wrap items-start justify-between gap-3 border-b border-line pb-3.5">
                  <div className="flex items-center gap-3">
                    <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border border-line bg-white/[0.04] text-sky-400">
                      <Icon className="h-4 w-4" />
                    </div>
                    <div>
                      <h2 className="text-base font-semibold text-white">{sec.title}</h2>
                      <p className="mt-0.5 text-xs text-gray-400">{sec.summary}</p>
                    </div>
                  </div>
                  <span className="rounded-full border border-line bg-white/[0.04] px-2.5 py-0.5 text-[11px] text-gray-300">
                    {sec.badge}
                  </span>
                </div>

                <div className="space-y-4">
                  {sec.blocks.map((blk) => (
                    <div key={blk.heading} className="space-y-1.5 text-xs">
                      <h3 className="font-semibold text-white">{blk.heading}</h3>
                      <p className="leading-relaxed text-gray-300">{blk.body}</p>
                      {blk.tips && blk.tips.length > 0 && (
                        <ul className="mt-2 space-y-1.5 rounded-xl border border-line bg-white/[0.025] p-3.5 text-gray-300">
                          {blk.tips.map((tip) => (
                            <li key={tip} className="leading-relaxed">
                              • {tip}
                            </li>
                          ))}
                        </ul>
                      )}
                    </div>
                  ))}
                </div>

                {sec.action && (
                  <div className="pt-1">
                    <button
                      onClick={() => sec.action!.onRun(props)}
                      className="btn-aurora inline-flex items-center gap-1.5 rounded-full px-4 py-1.5 text-xs font-semibold"
                    >
                      {sec.action.label}
                      <ArrowRight className="h-3.5 w-3.5" />
                    </button>
                  </div>
                )}
              </section>
            )
          })}

          {filtered.length === 0 && (
            <div className="glass-card rounded-2xl p-10 text-center text-xs text-gray-400">
              没有找到与 “{query}” 匹配的说明内容，请换个关键词试试。
            </div>
          )}
        </div>
      </main>
    </div>
  )
}
