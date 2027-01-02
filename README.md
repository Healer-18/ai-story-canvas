<div align="center">

<img src="./frontend/public/favicon.svg" alt="星幕工坊 Logo" width="76" height="76" />

# 星幕工坊（XingMu Studio）

**一句创意 → 全自动建流 → 生成 → 抽帧质检 → 导出 MP4 —— 本地优先 · 开源免费的 AI 短剧创作与双模节点画布工作台**

[![Release](https://img.shields.io/badge/版本-v3.6.0-2563eb?style=flat-square)](https://github.com/Healer-18/ai-story-canvas/releases/latest)
[![CI](https://github.com/Healer-18/ai-story-canvas/actions/workflows/ci.yml/badge.svg)](https://github.com/Healer-18/ai-story-canvas/actions/workflows/ci.yml)
[![Platform](https://img.shields.io/badge/平台-Windows%20%7C%20macOS-0f172a?style=flat-square)](#快速开始30-秒上手)
[![License](https://img.shields.io/badge/协议-MIT-10b981?style=flat-square)](./LICENSE)
[![Stack](https://img.shields.io/badge/技术栈-FastAPI%20%2B%20React%20%2B%20FFmpeg-6366f1?style=flat-square)](#为什么选择星幕工坊)
[![MCP & CLI](https://img.shields.io/badge/扩展-MCP%20%2B%20CLI-0ea5e9?style=flat-square)](#命令行与-mcp-扩展)

**[⬇️ 下载最新免配置包（v3.6.0）](https://github.com/Healer-18/ai-story-canvas/releases/latest)** · **[📖 中文使用说明书](./使用说明书.md)** · **[✨ 核心界面实拍](#界面实拍预览)** · **[🚀 快速开始](#快速开始30-秒上手)**

</div>

---

<p align="center">
  <img src="./docs/screenshots/01-home-obsidian.png" alt="星幕工坊创作首页 · 曜石银灰" width="100%" />
  <br />
  <sub>创作首页 · 万能灵感台（曜石银灰主题）—— 一句话或一份剧本，一键拆解角色、场景、道具与分镜</sub>
</p>

<p align="center">
  <img src="./docs/screenshots/02-canvas-glacier.png" alt="双模创作画布 · 冰川雾灰" width="100%" />
  <br />
  <sub>双模创作画布（冰川雾灰主题）—— 「剧本流水线 ⇄ 自由节点」随时切换，支持「+ 写剧情」一句话加分镜、拖入文档、选段合成与一键撤回</sub>
</p>

---

## 界面实拍预览

内置 **5 套高定极简配色**（右上角一键实时切换，深浅全界面同步），以下均为 **`v3.5.0`** 实机界面截图（新版本将持续同步更新）：

<table>
  <tr>
    <td width="50%" align="center">
      <img src="./docs/screenshots/03-assets-noir-gold.png" alt="剧组资产库 · 黑金片场" width="100%" />
      <br />
      <b>剧组资产库与声音工坊 · 黑金片场</b>
      <br />
      <sub>角色三视角锁脸定妆、干声上传与语速试听、跨项目公共素材库</sub>
    </td>
    <td width="50%" align="center">
      <img src="./docs/screenshots/04-storyboard-jade.png" alt="电影分镜台 · 深海青玉" width="100%" />
      <br />
      <b>电影分镜台与六维运镜 · 深海青玉</b>
      <br />
      <sub>首尾帧双槽衔接、推拉横移升降环绕、强度滑块与 AI/真人双轨配音</sub>
    </td>
  </tr>
  <tr>
    <td width="50%" align="center">
      <img src="./docs/screenshots/06-remake-paper.png" alt="爆款复刻 · 宣纸素白" width="100%" />
      <br />
      <b>爆款复刻工作台 · 宣纸素白</b>
      <br />
      <sub>上传参考视频自动抽帧拆解结构，填入卖点一键改写为你的新分镜</sub>
    </td>
    <td width="50%" align="center">
      <img src="./docs/screenshots/05-editor-obsidian.png" alt="专业非编剪辑台 · 曜石银灰" width="100%" />
      <br />
      <b>专业非编剪辑台 · 曜石银灰</b>
      <br />
      <sub>暗房监视器 + 多轨时间轴，支持选段勾选导出、换配音保留原环境音</sub>
    </td>
  </tr>
  <tr>
    <td colspan="2" align="center">
      <img src="./docs/screenshots/07-prompt-lab.png" alt="提示词生成器" width="88%" />
      <br />
      <b>提示词生成器（图片/视频反推 · 爆款拆解 · 商品生成脚本）</b>
      <br />
      <sub>支持 <code>Ctrl+V</code> 直接粘贴截图反推提示词，一键带入画布或生成台继续创作</sub>
    </td>
  </tr>
</table>

---

## 为什么选择星幕工坊

| 能力模块 | 真正解决什么问题 |
| --- | --- |
| **3D 导演台（摆机位替代复杂提示词）** | 新增完整 3D 导演台：人物/道具/布景拖放定位与角色资产绑定、4 套开箱场景模板（室内/街道/舞台/产品台）、5 档景别一键自动对焦、横竖屏安全框与起落幅 6 种运镜轨迹；一键导出构图参考图与结构化提示词直通分镜首帧与视频生成，快照落库并支持跨镜只换机位不换站位复用，同步支持 MCP 与一句话调构图。 |
| **智能体操控台 + 一句话全自动** | 右侧新增「智能体操控台」：一句话自动完成 **建流 → 生成 → 导出 → 逐镜抽帧验收**，26 项 MCP 工具 + 全量 CLI 命令同步就绪，支持单节点增删改连线、3D 机位调控与单镜重跑。 |
| **统一任务系统 + 费用护栏** | 任务进度落盘重启不丢，支持暂停/取消/断点续跑（跳过已完成项不重复扣费），批量生成前预估调用与费用，超限自动拦截等待确认；失败自动指数退避重试。 |
| **逐镜抽帧验收 + 竖屏字幕修正** | 自动检查文件缺失、黑帧、画面静止、时长偏差、画幅、音轨、音量、字幕对齐与角标水印，输出抽帧接触表 PNG 并一键重跑不合格镜头；竖屏字幕默认安全边距与自适应字号。 |
| **安全升级 + 版本化迁移 + CI** | 数据库密钥本机认证加密（`enc:v1:`）、局域网访问显式开关与令牌校验、更新包 SHA-256 校验与配置备份、版本化无损迁移、11 项 `pytest` 自动化测试与 GitHub Actions CI。 |
| **简单上手的双模画布** | 「剧本流水线 ⇄ 自由节点」双模随时切换。不想学复杂连线？点底部 **「+ 写剧情」** 打一句话直接加分镜；把本地 **TXT / MD / DOCX / PDF** 剧本直接拖进画布自动变剧情节点。 |
| **节点永久删除 + 自动留底撤回** | 选中节点按 `Delete` 或点右侧 **「删除此节点」** 同步从数据库移除；每次删节点、展开模板或整理布局前自动留底快照（最多 10 份），误删点底部 **「撤回」** 一键找回。 |
| **四/九宫格选镜 + 尾帧连拍** | 点「四宫格」先写剧情与参考图再出图，点击任意一格免费无损切图（0 额外算力）；重绘原地更新不叠卡；支持 **「尾帧接着往下拍 1～3 段」** 与剧情前后 3 秒/反打推演。 |
| **模板库防重叠 + 一键新增** | 展开工作流模板自动落到现有画布最下方空白区并平滑聚焦，绝不覆盖原有节点；模板库右上角 **「+ 新增」** 支持快速创建步骤流或直接把当前画布保存为个人模板。 |
| **选段合成成片 + 保留环境音** | 画布按住 `Shift` 选中几段分镜，底部直接浮出 **「合成选中 X 段」**；剪辑台时间轴也可自由勾选单镜只导满意片段，换配音时可勾选 **「保留原视频环境音」** 并调音量。 |
| **全自动模型接入与大白话报错** | 填好接口地址与密钥后 **自动拉取可用模型列表**，点击即自动填名与分类；启动自动探测本机代理端口（`7890` / `7897` / `10808` 等）；报错直接写中文原因与下一步怎么办，右上角支持一键复制脱敏诊断信息。 |
| **爆款复刻 + 提示词生成器** | 参考视频自动抽关键帧拆解节奏，支持结构复刻与元素替换；`Ctrl+V` 贴图反推中英提示词、拆解黄金 3 秒钩子、商品卖点一键出脚本。 |
| **原生无边框桌面客户端** | Windows / macOS 双平台开箱即用，启动全程**无黑框终端窗口**，无需手动装 Node.js，内置 14 项预置概念素材与 8 套开箱模板，数据全部落在自己电脑上。 |
| **零数据丢失纯覆盖升级** | 点击左下角「更新」即可无损拉取最新版，自动备份数据库并严格保留 `backend/data/studio.db`、`backend/data/storage/` 与 `backend/.env`。 |

---

## 快速开始（30 秒上手）

> 首次启动仅需电脑装有 **Python 3.10+**（Windows 安装时勾选 `Add Python to PATH`），启动器会自动建立隔离虚拟环境并装好依赖，之后每次双击秒开。

### Windows

1. 前往 **[Releases 发行版页面](https://github.com/Healer-18/ai-story-canvas/releases/latest)** 下载最新 **`xingmu-studio-v3.6.0-win-mac-ready.zip`** 并**完整解压缩**。
2. 双击 **`启动星幕工坊.vbs`**（或 **`双击启动.bat`**）静默启动并打开原生无边框桌面窗口，全程不弹黑框。
3. （可选）双击 **`创建桌面快捷方式.bat`** 在桌面生成专属图标；退出后台可双击 **`停止星幕工坊.vbs`**。

### macOS

1. 下载并解压同一个压缩包。
2. 右键打开 **`macOS双击启动.command`**（若首次提示无执行权限，可运行 `chmod +x macOS双击启动.command 生成macOS应用.command xingmu`）。
3. （可选）双击 **`生成macOS应用.command`**，将在当前目录生成原生 **`星幕工坊.app`**。

### 完整图文教程

- 打开软件后点击左下角 **书本图标**（或按 `Ctrl+K` 搜「说明书」），即可浏览内置可搜索、可一键跳转功能的交互式说明书。
- 也可以直接阅读仓库根目录的 **[使用说明书.md](./使用说明书.md)**。

---

## 命令行与 MCP 扩展

内置标准 MCP 服务（26 项工具，版本单一来源读取 `VERSION`）与命令行工具（本地请求自动绕过系统代理环境变量）：

```bash
# Windows 使用 xingmu.cmd；macOS 使用 ./xingmu
xingmu health                         # 检查服务状态与版本
xingmu parse ./剧本.txt --new 我的短剧  # 必须显式指定 --project 或 --new
xingmu build "雨夜悬疑反转"            # 一句话建流并防重叠排版
xingmu autopilot "职场逆袭短剧" --yes   # 一句话全自动建流→生成→导出→验收
xingmu verify 1                       # 逐镜抽帧验收并生成接触表
xingmu status 1                       # 查看进度、验收与费用汇总
xingmu jobs --project 1               # 查看统一任务列表
xingmu job-resume job-xxx             # 断点续跑未完成项
xingmu mcp                            # 启动标准 MCP 服务
```

> **安全提醒**：默认仅监听并允许本机回环地址（`127.0.0.1`）访问。如需 Docker / 局域网部署，请务必显式设置 `XINGMU_ALLOW_LAN=1`、`XINGMU_API_TOKEN=你的强令牌`，并将 `CORS_ORIGINS` 收紧为你的实际域名，切勿在公网保持全开放 `*`。

---

## 目录结构与数据安全

```text
├── backend/                  # FastAPI 后端、FFmpeg 合成、自动代理与 MCP 服务
│   └── data/                 # 本地数据库与生成素材（更新时 100% 完整保留）
├── frontend/                 # React + TypeScript + Tailwind + React Flow 前端
├── docs/screenshots/         # 实机高清界面截图
├── scripts/                  # Windows / macOS 静默启动与打包脚本
├── 启动星幕工坊.vbs           # Windows 无黑框一键启动器
├── macOS双击启动.command      # macOS 一键启动器
└── 使用说明书.md              # 完整离线中文教程
```

---

## 开源许可

本项目基于 [MIT License](./LICENSE) 开源，欢迎 Star、提 Issue 或参与改进！
