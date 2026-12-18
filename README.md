# 智码助手（Zhima Assistant）

## 1. 项目简介

智码助手是一个面向代码理解与 PLC 编程辅助的本地编程 Agent。项目以 **Web 工作台** 为推荐入口，同时提供 **终端 CLI 源码** 与 **Cursor / VS Code 侧栏扩展** 两种形态，方便在本地项目中浏览目录结构、阅读代码、开展多轮对话与辅助开发。

---

## 2. 核心功能与能力边界

### 2.1 项目目录树与代码详情预览

Web 工作台采用三栏布局（窄屏支持视图切换）：

- **左栏**：上方为 Agent 会话列表，下方为当前工作区的真实文件目录树，支持逐层展开与定位。
- **中栏**：Agent 对话主区域，支持流式查看回复与连续追问。
- **右栏**：代码详情页，展示当前选中文件的相对路径、行号与源码内容。

文件预览支持最大 **256 KB** 的 UTF-8 文本文件，**无需配置模型密钥**即可直接浏览目录树与阅读代码。

### 2.2 LLM 连接、配置与多轮会话

- **多网关模板**：仓库内置 Kimi Code（`.claude/settings.local.json.example`）和 Anthropic 兼容网关（`.claude/settings.local.json.beehears.example`）两套配置模板。
- **多轮会话管理**：Web 工作台支持多轮续聊、按工作区持久化会话历史、草稿自动保留以及同源跨标签页同步会话列表。
- **请求保护**：在等待回复期间刷新页面会保留未确认状态，不会自动重发同一请求，避免重复扣费。

### 2.3 工具调用

Web Agent 在对话过程中可调用以下只读工具分析本地项目：

- `Read`：按路径读取文件内容。
- `Glob`：按通配符模式查找项目文件。
- `Grep`：按关键词或正则检索代码内容。

借助上述工具，Web Agent 可用于解释代码逻辑、梳理模块依赖、定位问题、给出代码审查建议以及起草测试用例。为保证本地安全，Web 侧**只输出文字与代码草稿**，不执行文件写入或 Shell 命令。

### 2.4 Superpowers 工作流内置

仓库内置了 Superpowers 插件的安装脚本与终端加载逻辑，覆盖头脑风暴、设计编写、实现计划、测试驱动开发（TDD）、系统化调试与完成前验收等工程流程。执行 `bun install` 时会尝试将插件拉取至 `vendor/superpowers/`；在插件清单就绪的情况下，源码 CLI 启动器（`src/dev-entry.ts`）会自动通过 `--plugin-dir` 加载该插件。Web 工作台使用独立的 Agent SDK 运行时，不加载该插件。

### 2.5 计划模式与任务管理

恢复版 CLI 源码内置计划模式（Plan Mode）与结构化任务跟踪能力，可在修改代码前先拆解步骤、形成执行方案并维护任务进度。该能力属于终端 CLI 源码侧功能，受当前 CLI 恢复状态与本地权限配置影响，不在 Web 工作台中提供。

### 2.6 子 Agent 调度与协作

恢复版 CLI 源码支持按需派生子 Agent，用于并行开展代码库检索、局部调研或多步骤子任务处理，并在完成后将结果汇总回主会话。该能力属于终端 CLI 源码侧功能，需在终端环境中结合具体入口状态使用。

### 2.7 权限控制与 MCP 集成

恢复版 CLI 源码包含工具权限审批机制（控制文件编辑、Shell 命令执行与网页检索等高权限操作）以及 MCP（Model Context Protocol）服务与插件管理能力，便于按需接入外部工具与数据源。需注意，当前源码 CLI 的部分非交互入口仍存在缺失导出问题，终端及扩展链路需单独验证；Web 工作台走 Agent SDK 随附的 CLI，不依赖该入口。

### 2.8 Cursor / VS Code 侧栏扩展

仓库在 `vscode-extension/` 下提供编辑器侧栏扩展，支持选择工作目录、展开项目文件树、在编辑器中打开文件、将 `@相对路径` 注入集成终端，以及按项目查看、恢复或删除历史对话。扩展本身不打包 CLI，运行时依赖本机仓库中的源码 CLI，且与 Web 工作台不共用会话列表。

### 2.9 PLC 编程语言迁移

项目结合仓库内的 `CLAUDE.md` 迁移规则与模型理解能力，支持辅助将西门子（Siemens TIA Portal）相关 PLC 程序迁移为菲尼克斯（Phoenix Contact PLCnext Engineer）的 IEC 61131-3 ST 或原生梯形图（NOLD）草稿，并在 `src/plc/` 提供了传送带启停示例。该能力属于模型辅助迁移而非确定性编译器，不会自动编译、仿真或下装至 PLC，生成的草稿仍需在 PLCnext Engineer 中导入、编译并核对行为。

---

## 3. 本地安装、配置与部署全流程

### 3.1 环境检查与准备

安装并确认以下基础工具可用：

- **必选**：[Git](https://git-scm.com/downloads)、[Bun](https://bun.sh/) `>= 1.3.5`
- **可选**（仅在手动安装 Superpowers 或打包编辑器扩展时需要）：Bash（Windows 可使用 Git Bash）、[Node.js](https://nodejs.org/) `>= 24.0.0` 及 `npx`

在终端中检查环境版本：

```powershell
# Windows PowerShell / macOS / Linux 通用
git --version
bun --version

# 可选：若需打包 Cursor / VS Code 扩展或运行安装脚本
node -v
npx -v
bash --version
```

### 3.2 获取代码与安装依赖

克隆包含 Web 工作台的分支并安装依赖（若后续已合入默认分支，可省略 `--branch cursor/web-workbench`）：

```sh
git clone --branch cursor/web-workbench https://github.com/liuyuxin-ishere/code-agent.git
cd code-agent
bun install
```

> 说明：`bun install` 的 `postinstall` 钩子会自动尝试运行 `bash scripts/install-superpowers.sh` 拉取 Superpowers 插件；即使拉取失败也不会阻断依赖安装。

### 3.3 配置 LLM 模型接口

> 如果仅需浏览目录树和预览代码，可跳过本节直接启动 Web 工作台。

**方式 A：配置 Kimi Code（默认模板）**

首次配置时复制模板为 `.claude/settings.local.json`（如已存在该文件请直接编辑，避免覆盖已有密钥）：

```powershell
# Windows PowerShell
Copy-Item .claude/settings.local.json.example .claude/settings.local.json
```

```bash
# macOS / Linux / Git Bash
cp .claude/settings.local.json.example .claude/settings.local.json
```

打开 `.claude/settings.local.json`，将 `ANTHROPIC_API_KEY` 替换为你的真实密钥：

```json
{
  "env": {
    "ANTHROPIC_BASE_URL": "https://api.kimi.com/coding/",
    "ANTHROPIC_API_KEY": "替换为你的实际密钥",
    "ANTHROPIC_MODEL": "kimi-for-coding",
    "CLAUDE_CODE_LOCALE": "zh-CN",
    "ENABLE_TOOL_SEARCH": "false"
  }
}
```

**方式 B：配置其他 Anthropic 兼容网关**

```powershell
# Windows PowerShell
Copy-Item .claude/settings.local.json.beehears.example .claude/settings.local.json
```

```bash
# macOS / Linux / Git Bash
cp .claude/settings.local.json.beehears.example .claude/settings.local.json
```

按服务商提供的信息修改 `.claude/settings.local.json` 中的 `ANTHROPIC_BASE_URL`、`ANTHROPIC_API_KEY` 与 `ANTHROPIC_MODEL`。该文件已被 `.gitignore` 忽略，密钥仅保留在本机，请勿提交到仓库。更多细节可参考 [模型接口与本机密钥配置](./docs/模型接口与本机密钥配置.md)。

### 3.4 启动与使用 Web 工作台

在仓库根目录启动本地 Web 服务：

```sh
bun run web
```

服务启动后，在浏览器访问：

```text
http://127.0.0.1:4173/
```

服务默认仅监听本机回环地址 `127.0.0.1`，工作区根目录即为启动命令时所在的当前目录。

**自定义监听端口（端口冲突时）**

```powershell
# Windows PowerShell
$env:ZHIMA_WEB_PORT = "4180"
bun run web
```

```bash
# macOS / Linux / Git Bash
ZHIMA_WEB_PORT=4180 bun run web
```

随后访问 `http://127.0.0.1:4180/`（注意：浏览器会话按来源地址隔离，更换端口后不会自动显示旧端口的会话）。按 `Ctrl + C` 即可停止服务。

**常用操作示例**

- 点击左侧目录树中的任意文件，可在右栏查看带行号的源码。
- 新建对话后，可直接提问如「请梳理这个项目的目录结构」或「读取 `src/plc/conveyor_belt_lad.xml`，结合 `CLAUDE.md` 给出 PLCnext ST 草稿与待核对项」。

### 3.5 可选：安装 Superpowers 插件与启动终端模式

如果 `bun install` 阶段未能自动拉取 Superpowers 插件，可在 Git Bash 或 macOS / Linux 终端中手动执行：

```bash
bash scripts/install-superpowers.sh
```

验证插件目录是否存在并尝试启动源码 CLI：

```sh
# 查看版本
bun run version

# 启动交互式终端入口（插件清单存在时会自动注入 --plugin-dir）
bun run dev
```

> 说明：如源码 CLI 在当前环境下因恢复状态出现异常，可继续独立使用 `bun run web`。详见 [智码助手部署与模型配置指南](./docs/智码助手部署与模型配置指南.md)。

### 3.6 可选：打包并安装 Cursor / VS Code 侧栏扩展

在仓库根目录使用 Bash（Windows 请使用 Git Bash）执行打包脚本：

```bash
bash scripts/package-vscode-extension.sh
```

脚本会在 `dist/` 目录下生成 `zhima-assistant-*.vsix` 安装包，并在检测到 `code` 命令时尝试自动安装到 VS Code：

```bash
# 查看生成的 VSIX 文件
ls -la dist/
```

**Cursor 手动安装步骤**

1. 打开 Cursor，进入左侧 **扩展（Extensions）** 面板。
2. 点击面板右上角 `...` → 选择 **Install from VSIX...（从 VSIX 安装）**。
3. 选中仓库 `dist/` 目录下生成的 `zhima-assistant-*.vsix` 文件。
4. 完全退出并重新打开 Cursor。
5. 按 `Ctrl+Shift+P`（macOS 为 `Cmd+Shift+P`），执行 **「智码助手：设置 CLI 路径」**，选择包含 `src/dev-entry.ts` 的仓库根目录。

更多扩展操作详见 [编辑器侧栏扩展安装与使用指南](./docs/编辑器侧栏扩展安装与使用指南.md)。

---

## 4. 验证、测试与常见问题

### 4.1 功能自检与自动化测试

**手动自检清单**

1. 访问 `http://127.0.0.1:4173/`，确认左侧目录树可正常展开，点击文件后右栏能显示路径、行号与内容。
2. 在中栏发送首条消息并等待回复，随后继续追问，验证模型连接与多轮续聊正常。

**运行自动化测试**

```sh
bun --no-env-file test src/web
```

自动化测试使用本地模拟模型端点，**不消耗线上 API 配额**。

### 4.2 常见问题排查

- **端口 `4173` 被占用**：启动前通过 `ZHIMA_WEB_PORT` 指定其他端口（如 `4180`）后重新执行 `bun run web`。
- **页面能看代码，但对话报错**：优先检查 `.claude/settings.local.json` 中的 `ANTHROPIC_BASE_URL`、`ANTHROPIC_MODEL` 与 `ANTHROPIC_API_KEY` 是否填写正确且未包含多余空格。
- **Superpowers 未生效**：确认 `vendor/superpowers/` 目录存在插件清单；若缺失，在 Bash 中重新执行 `bash scripts/install-superpowers.sh`。该插件仅在源码 CLI 生效，Web 工作台不加载。
- **Cursor 未自动安装扩展**：打包脚本仅在检测到 `code` 时尝试自动安装到 VS Code；Cursor 请通过「从 VSIX 安装」手动选择 `dist/zhima-assistant-*.vsix`。
- **源码 CLI 启动失败**：Web 工作台使用独立的 Agent SDK 运行时，不依赖 `bun run dev`，可直接运行 `bun run web` 使用核心浏览与对话功能。
