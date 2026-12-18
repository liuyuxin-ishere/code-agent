# 智码助手

**智码助手**包含本地 Web 工作台、中文 AI 编程 CLI 和 VS Code / Cursor 侧栏扩展，默认模型配置模板为 Kimi Code 2.7。

---

## 目前已实现功能

### 1. 对原有 CLI 的修改与中文本地化

| 类别 | 已实现内容 |
|------|------------|
| **模型与配置** | 默认模板为 **Kimi Code 2.7**（`kimi-for-coding`）；亦支持 **BeeHears** 中转（如 `claude-sonnet-5`），见 `.claude/settings.local.json.beehears.example` |
| **品牌与文案** | 产品名「智码助手」、助手称呼「助手」、终端吉祥物「豆宝」（水豚）；Logo / 欢迎页 / 页脚等 UI 文案去 Anthropic 品牌展示 |
| **界面中文化** | `CLAUDE_CODE_LOCALE=zh-CN`；`src/i18n/` 短语与正则替换；`src/ink/components/Text.tsx` 统一拦截输出；加载提示、示例命令、审批与通知等文案汉化 |
| **交互文案** | 等待动画动词中文化；模型名显示为「Kimi Code 2.7」；相关提示与错误信息汉化 |
| **运行方式** | `bun run dev` 启动 Ink TUI；会话与上游一致写入 `~/.claude/projects/`，支持 `--resume` 恢复 |
| **Superpowers 插件** | 默认集成 [Superpowers](https://github.com/obra/superpowers)（TDD、系统化调试、头脑风暴、计划执行等技能）；`bun install` 后自动拉取到 `vendor/superpowers`，启动时通过 `--plugin-dir` 加载 |

更细的部署与 Key 配置见 [智码助手部署与模型配置指南](./智码助手部署与模型配置指南.md)。

### 2. VS Code / Cursor 侧栏扩展（`vscode-extension/`）

交互风格对齐 **Cursor Agent 侧栏**，主界面仍在集成终端中的智码助手 TUI。

| 类别 | 已实现内容 |
|------|------------|
| **工作目录** | 新建对话前**选择工作文件夹**；目录持久化；状态栏显示当前目录并可复制；支持「更改工作目录」 |
| **文件视图** | 以所选目录为根展示文件树（过滤 `node_modules`、`.git` 等）；相对路径显示 |
| **附加到终端** | 双击文件/文件夹、右键「附加到对话」：文件为 `@相对路径`，文件夹为引号路径；支持从资源管理器拖入侧栏或拖到「智码助手」终端 |
| **对话视图** | 列出当前项目历史会话（相对时间）；**新建对话**自动 `cd` 并 `bun run dev`；点击历史项恢复会话（切换目录 + `dev --resume`）；**删除**历史会话（`.jsonl` 及子目录） |
| **CLI 定位** | 工作区 / 常见路径 / `zhima.runnablePath` / 命令「设置 CLI 路径」（VSIX 安装后常用） |
| **Cursor 式体验（v0.3）** | 侧栏 **Agent** 置顶；隐藏欢迎页；禁用预览标签；编辑区切换文件时文件树联动高亮；状态栏显示 **Kimi Code 2.7**；快捷键见下 |
| **三栏布局** | 左：Agent + 文件侧栏；中：编辑器；右：智码终端面板（首次激活可自动应用，命令「应用 Cursor 式布局」） |

详细操作见 [编辑器侧栏扩展安装与使用指南](./编辑器侧栏扩展安装与使用指南.md)。

### 3. Web 工作台

安装 Bun 1.3.5 或更高版本后，从项目根目录启动：

```sh
bun install
bun run web
```

打开 <http://127.0.0.1:4173/>。服务只监听本机，工作区根目录为启动时的当前目录。默认端口被占用时，可在启动前设置 `ZHIMA_WEB_PORT`（PowerShell 示例：`$env:ZHIMA_WEB_PORT = '4180'`）。

- 左侧上方是 Agent 会话，下方是文件树；中间是对话，右侧是只读代码预览。窄屏可用顶部按钮切换。预览显示路径和行号，支持不超过 256 KB 的 UTF-8 文件，无需模型凭据。
- 要使用对话，请按[模型配置指南](./智码助手部署与模型配置指南.md)设置本地模型。Web 使用 Agent SDK 随附的 CLI 运行时支持多轮对话，Agent 仅能使用只读文件工具。
- Web 会话按工作区保存在当前浏览器，不导入终端历史。刷新会保留当前标签页草稿；未确认的发送不会自动重试。更换端口会改变浏览器的存储来源，原会话需回到原地址查看。

开发验证：`bun --no-env-file test src/web`。测试通过本地模拟模型端点验证首轮和续聊，不需要线上凭据。

---

## VS Code / Cursor 扩展：打包安装 vs 开发调试

扩展源码在 `vscode-extension/`。**扩展不包含 CLI**，安装后仍需本机存在智码助手仓库（含 `src/dev-entry.ts`）且已 `bun install`。

### 方式 A：打包成 VSIX 后安装（日常推荐）

在**本仓库根目录**执行：

```bash
chmod +x scripts/*.sh
./scripts/install-vscode-extension.sh
```

脚本会生成 `dist/zhima-assistant-*.vsix` 并安装到 Cursor（或 VS Code）。**Cmd+Q 完全退出**编辑器后重新打开。

仅打包、不自动安装：

```bash
./scripts/package-vscode-extension.sh
```

**macOS 图形安装**：Cursor → **扩展** → **⋯** → **Install from VSIX…** → 选择 `dist/zhima-assistant-*.vsix`。

**macOS 命令行安装**（若未配置 PATH）：

```bash
/Applications/Cursor.app/Contents/Resources/app/bin/cursor \
  --install-extension dist/zhima-assistant-*.vsix --force
```

安装后若打开的是其它项目（如 `测试`），需指定 CLI 路径一次：

- **Cmd+Shift+P** → **智码助手: 设置 CLI 路径** → 选择本仓库根目录（例如 `/Users/你/Documents/CustomCC/智码助手`）
- 或在设置中填写 `zhima.runnablePath` 为上述路径

更新扩展：改完 `vscode-extension/` 后重新执行 `./scripts/install-vscode-extension.sh`。

### 方式 B：不打包，用「运行和调试」开发（F5）

VS Code / Cursor **不会**在菜单里写「F5 运行智码助手」；按 **F5** 或点绿色三角时，实际启动的是侧栏 **「运行和调试」**（Run and Debug）里**当前选中的那一项配置**。

适合改扩展代码、不想反复装 VSIX：

1. **文件 → 打开文件夹**，选中 **`智码助手` 仓库根目录**（须能看到根目录下的 `vscode-extension` 文件夹；不要只打开上层 `CustomCC` 除非用下面第 2 条里的第二条配置）
2. 左侧点 **「运行和调试」** 图标（或 **Cmd+Shift+D**）
3. 顶部下拉框选 **`▶ 智码助手扩展（开发调试）`**（不是「Node」等其它项）
4. 点绿色 **▶ 开始调试**，或直接按 **F5**
5. 会弹出**第二个窗口**（标题含「扩展开发宿主」）；在**新窗口**里用左侧 **智码助手** 侧栏

若工作区打开的是 **`CustomCC` 上层目录**，下拉选 **`▶ 智码助手扩展（工作区在上层 CustomCC 时）`**。

开发模式下 CLI 自动从 `vscode-extension` 的上一级（仓库根）定位，一般**无需**设置 `zhima.runnablePath`。

修改 `extension.js` 后：在扩展开发宿主窗口 **Cmd+Shift+P** → **Developer: Reload Window** 重载，不必重装 VSIX。

### Cursor 式快捷键（macOS）

| 快捷键 | 作用 |
|--------|------|
| **Cmd+Shift+N** | 新建对话 |
| **Cmd+Shift+L** | 聚焦右侧智码助手终端 |
| **Cmd+Shift+1** | 聚焦 Agent 侧栏 |
| **Cmd+Shift+0** | 重新应用 Cursor 式布局 |

可在设置中关闭 `zhima.cursorLikeMode` 恢复传统 VS Code 行为。

---

## 快速开始

```bash
cd 智码助手          # 进入本仓库根目录
bun install          # 首次必做：安装依赖并拉取 Superpowers 插件
cp .claude/settings.local.json.example .claude/settings.local.json
# 编辑 .claude/settings.local.json 填入 Kimi API Key
bun run dev          # 自动加载 Superpowers 技能（brainstorming、TDD 等）
```

详细步骤见 [智码助手部署与模型配置指南](./智码助手部署与模型配置指南.md)。  
侧栏扩展详见上文 **「打包安装 vs 开发调试」** 与 [编辑器侧栏扩展安装与使用指南](./编辑器侧栏扩展安装与使用指南.md)。

---

## 仓库结构

| 路径 | 说明 |
|------|------|
| `src/` | CLI 主程序 |
| `src/web/` | 本地 Web 工作台、Agent 接入和回归测试 |
| `vscode-extension/` | 智码助手 VS Code 扩展 |
| `.claude/` | API 配置模板和说明；实际使用的 `settings.local.json` 含密钥，勿提交 |
| `vendor/superpowers/` | Superpowers 插件（`bun install` 自动拉取，已 gitignore） |

---

## 声明

仅供学习与内部协作；请遵守所用模型与依赖的许可协议。`.claude` 为运行时配置目录名（与上游工具链兼容），不代表对外品牌。
