# Cloudsidian

<p align="center"><img src="build/icon.png" width="120" alt="Cloudsidian 图标" /></p>

一个仿 Obsidian 风格的本地 Markdown 笔记桌面应用，基于 **Electron + Vue 3 + TypeScript** 构建。

> 应用显示名与产品名均为 **Cloudsidian**（`package.json` 的 `productName`），GitHub 仓库同名。

## 功能特性

- **本地笔记库**：选择一个本地文件夹作为笔记库，递归扫描其中的 `.md` 文件并以树形目录展示（文件夹可折叠，支持在子文件夹内新建笔记）。
- **Markdown 编辑**：点击笔记即可编辑，支持 `Ctrl/Cmd + S` 保存，状态栏实时显示字符数与保存状态。
- **多标签页**：在左侧文件树按住 `Ctrl`（或 `Cmd`）点击笔记可在新标签页打开；支持标签切换、关闭确认，以及按标签独立的自动保存。
- **状态栏路径**：底部状态栏显示当前笔记的绝对路径（过长自动省略，悬停可看完整路径），可在设置中关闭。
- **实时预览**：右侧实时渲染 Markdown（`markdown-it` + `highlight.js`），支持标题、列表、表格、引用、代码块高亮等。
- **自动保存**：可在设置中开启（默认关闭），停止输入约 1 秒后自动写回磁盘。
- **笔记管理**：新建 / 重命名 / 删除笔记与文件夹（删除移入系统回收站），支持手动刷新文件树。
- **未保存保护**：关闭窗口时若有未保存修改，弹出「保存并退出 / 直接退出 / 取消」确认框。
- **状态恢复**：记住上次打开的文件夹，以及窗口大小 / 位置 / 最大化状态。
- **深色界面**：Obsidian 风格深色主题，自绘 SVG 图标与统一深色滚动条。
- **应用菜单栏**：文件 / 编辑 / 视图 / 帮助菜单，支持打开文件夹、新建笔记 / 文件夹、保存、设置、刷新文件树、编辑、缩放、全屏、关于等，并根据是否打开文件夹 / 笔记自动启用或禁用对应菜单项。

## 技术栈

| 分层     | 技术                                        |
| -------- | ------------------------------------------- |
| 桌面容器 | Electron 44、electron-vite 6                |
| 界面     | Vue 3、TypeScript、Vite 8                   |
| Markdown | markdown-it 15、highlight.js 11             |
| 工程化   | ESLint、Prettier、vue-tsc、electron-builder |

## 下载安装（Windows）

前往 [Releases](https://github.com/Clouds-Na/Cloudsidian/releases) 下载最新安装包（当前公开版本为 `cloudsidian-1.0.0-setup.exe`），双击运行**引导式安装程序**：

- 可选择安装范围（仅当前用户 / 所有用户）与安装位置；
- 可勾选是否创建桌面快捷方式、开始菜单快捷方式、开机自动启动；
- 安装包暂未做代码签名，若出现 SmartScreen「未知发布者」提示，请选择「更多信息 → 仍要运行」。

笔记数据全部保存在你自行选择的本地文件夹中，卸载应用不会删除笔记文件。

## 快速开始

环境要求：Node.js 22+（开发时使用 Node 24）、npm。

```bash
# 安装依赖
npm install

# 开发模式（Vite 热更新 + Electron 窗口）
npm run dev

# 类型检查 / ESLint / 生产构建
npm run typecheck
npm run lint
npm run build

# 打包 Windows 安装包
npm run build:win
```

国内网络环境下，项目 `.npmrc` 已配置 Electron 国内镜像。

## 目录结构

```text
src/
├─ main/          主进程：窗口创建、IPC 注册、笔记读写、设置持久化
│  ├─ index.ts
│  ├─ notes.ts
│  └─ settings.ts
├─ preload/       预加载脚本：通过 contextBridge 暴露 window.api
│  ├─ index.ts
│  └─ index.d.ts
├─ renderer/      渲染进程：Vue 3 界面
│  ├─ index.html
│  └─ src/
│     ├─ main.ts
│     ├─ App.vue
│     ├─ components/   FileTreeNode.vue、MarkdownPreview.vue
│     ├─ utils/        markdown.ts
│     └─ assets/       main.css
└─ shared/        三端共享类型
   └─ types.ts
```

## 需求文档

完整的功能清单、待办需求池、已知问题与 IPC 接口速查见项目根目录的 [`开发需求文档.html`](./开发需求文档.html)（用浏览器打开即可查看）。

## 版本

当前版本：**v1.1.0**（最新公开安装包为 v1.0.0）

## 开发过程

本项目借助 AI 编程助手 CodeBuddy 以结对方式逐步完成，每一步都经过类型检查、ESLint 与生产构建验证。
