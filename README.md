# 星幕工坊（XingMu Studio）v3.4.3

**本地优先 · 开源免费的 AI 短剧创作与双模节点画布工作台**

[![Latest Release](https://img.shields.io/github/v/release/Healer-18/ai-story-canvas)](https://github.com/Healer-18/ai-story-canvas/releases/latest)
[![License: MIT](https://img.shields.io/badge/License-MIT-yellow.svg)](./LICENSE)
[![GitHub stars](https://img.shields.io/github/stars/Healer-18/ai-story-canvas?style=social)](https://github.com/Healer-18/ai-story-canvas/stargazers)

> **XingMu Studio** is a local-first, open-source AI short-drama studio: script breakdown → asset library → node canvas → storyboard → voiceover → one-click MP4 export, on Windows & macOS.

![星幕工坊 · 电影分镜台](docs/screenshots/03-storyboard.png)

*电影分镜台：左首帧、中动态视频、右台词与导演提示词，每镜可独立换模型制作。*

## 界面展示

| 剧组资产库 | 无限节点画布 |
| :---: | :---: |
| ![剧组资产库](docs/screenshots/01-assets.png) | ![无限节点画布](docs/screenshots/02-canvas.png) |
| 剧本自动拆解角色 / 场景 / 道具，统一锁定画风 | 剧本流水线与自由节点双模，拉线连跑一键成片 |

| 五合一自由生成台 | 专业非编剪辑台 |
| :---: | :---: |
| ![五合一自由生成台](docs/screenshots/05-studio.png) | ![专业非编剪辑台](docs/screenshots/04-editor.png) |
| 文生图 / 图生图 / 文生视频 / 图生视频 / 本地对口型 | 多轨时间轴，自动烧录字幕与 BGM，一键导出 MP4 |

## 一条剧本，怎么变成一集短剧

1. **拆剧本**：粘贴或上传剧本，自动拆出角色、场景、道具资产库与分镜。
2. **锁资产**：定妆、定场景、锁画风，后续每镜都按同一套风格出图，人物不乱变脸。
3. **排分镜**：分镜台逐镜生成首帧、尾帧与动态视频，六维运镜控制推拉横移。
4. **配声音**：8 种内置中文音色智能匹配角色，也可上传真人配音。
5. **出成片**：非编剪辑台多轨拼接、烧录字幕、混 BGM，一键导出 MP4。

下载解压即可直接打开原生无边框桌面客户端或网页端使用，**无需安装 Node.js、启动全程不弹黑框终端窗口**，支持 **Windows 与 macOS 双平台** 以及 **纯覆盖零数据丢失自动更新**。

📖 新手入门请直接查看完整中文 **[使用说明书.md](./使用说明书.md)**（软件左下角也已内置可搜索、可跳转的交互式说明书）。

---

## 核心亮点

- **5 组高定极简配色（右上角一键实时切换）**
  - **曜石银灰**（默认深色）：纯中性碳黑配冷银白主按钮，极细冰蓝点缀。
  - **黑金片场**（深色）：玄黑基底配拉丝香槟金，电影后期调色质感。
  - **深海青玉**（深色）：松烟青墨配温润天青玉，清冽柔和。
  - **宣纸素白**（浅色）：宣纸暖白配炭墨黑与陶棕，白天长时阅读舒适。
  - **冰川雾灰**（浅色）：微蓝雾灰配克莱因深蓝，理性利落、对比清晰。
- **创作首页 · 剧本一键拆解资产库**
  - 居中万能灵感台支持「剧本拆短剧 / 画面创作 / 首尾帧视频」，粘贴或上传剧本文档即可自动拆解出角色、场景、道具资产库与分镜。
- **双模创作画布（剧本流水线 ⇄ 自由节点）**
  - **剧本流水线**：全局自动同步剧本、画风、资产、分镜首帧、视频与一键成片。
  - **自由节点**：独立多画板工作区（支持新建纯净空白画板、从资产库/公共素材库引入元素），产出成果可一键回写到指定分镜的首帧、尾帧或视频。
  - 支持双击新建节点、拖入本地文件、四/九宫格低成本选镜裁切（0 额外算力）、离线 3D 导演取景器、框选打组存模板与下游一键连跑。
- **爆款复刻与提示词生成器（v3.1.0 新增）**
  - **爆款复刻**：上传或从素材库选取参考视频，自动用 FFmpeg 抽取关键帧并拆解镜头结构与钩子节奏，支持「结构复刻 / 替换元素 / 高级替换」三种模式，填写商品与卖点后逐镜微调，一键导入当前项目或新建项目分镜台。
  - **提示词生成器**：支持「图片 / 视频反推」（支持 `Ctrl+V` 直接粘贴截图，中文 / English / 双语与 5 维拆解）、「爆款拆解」（提取黄金 3 秒钩子、结构公式与情绪曲线）、「商品生成脚本」（一键生成完整脚本并拆解生成资产库）。
- **内置开源预置素材与工作流模板**
  - 预置 **14 项** 离线电影概念素材（5 位角色 + 5 个核心场景 + 4 个高频道具，均带精细提示词与推荐配音）及 **8 套** 开箱即用工作流模板。
  - 素材库顶部点击 **「补充开源预置素材」** 可随时幂等补齐，绝不覆盖用户自建内容。
- **角色声音工坊与分镜首尾帧运镜**
  - 角色支持「内置 8 种中文音色 + AI 智能匹配 / 上传干声样本 / 自定义音色 ID」、`0.7x~1.4x` 语速调节与实时合成试听。
  - 分镜支持尾帧参考图槽、六维运镜控制条（推近 / 拉远 / 横移 / 升降 / 环绕 / 固定）、运动强度滑块（1~10）、可折叠反向提示词与双轨配音（角色 AI 配音 / 上传本地真人配音）。
- **原生 MCP 协议与 `xingmu` CLI**
  - 内置标准 MCP 服务（9 项工具）与命令行入口 `xingmu.cmd`（Windows）/ `xingmu`（macOS），侧栏 **「扩展」** 页面一键复制 `mcp_config.json`。
- **零数据丢失自动更新**
  - 点击左下角唯一「更新」入口（或在扩展与更新中心开启「启动时自动拉取并静默覆盖更新」），自动备份数据库并严格保留：
    - `backend/data/studio.db`（全部项目、分镜、模型配置与素材库）
    - `backend/data/storage/`（全部图片、视频、配音与成片）
    - `backend/.env`（个人环境配置）

---

## 快速开始（双平台开箱即用 · 无黑框终端）

### Windows

1. 前往 [Releases 发行版页面](https://github.com/Healer-18/ai-story-canvas/releases/latest) 下载 `xingmu-studio-v3.4.3-win-mac-ready.zip` 并**全部解压缩**。
2. 双击 **`启动星幕工坊.vbs`**（或 **`双击启动.bat`**）即可静默启动后台并弹出独立客户端窗口，全程无黑框终端。
3. （可选）双击 **`创建桌面快捷方式.bat`** 在桌面生成带专属图标的无黑框启动图标；需要退出后台时双击 **`停止星幕工坊.vbs`**。

> 首次启动仅需系统装有 Python 3.10+（勾选 Add Python to PATH），会自动创建隔离虚拟环境并安装依赖，之后每次双击秒开。

### macOS

1. 下载并解压同一个发行包。
2. 右键打开 **`macOS双击启动.command`**（首次若提示权限，可执行 `chmod +x macOS双击启动.command 生成macOS应用.command xingmu`）。
3. （可选）运行 **`生成macOS应用.command`**，将在当前目录生成原生无终端弹窗的 **`星幕工坊.app`**。

---

## 命令行与 MCP 示例

```bash
# Windows 使用 xingmu.cmd；macOS 使用 ./xingmu
xingmu health
xingmu parse ./剧本.txt
xingmu grid 4
xingmu export 1
xingmu update --apply
xingmu mcp
```

---

## 许可证

MIT License
