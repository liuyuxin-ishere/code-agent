'use strict'

const vscode = require('vscode')
const path = require('path')
const os = require('os')
const fs = require('fs')
const fsp = require('fs/promises')
const {
  listAllSessions,
  deleteSession,
  deleteProjectSessions,
  getClaudeConfigHome,
} = require('./sessionScanner.js')
const {
  getAgentCwd,
  getDefaultAgentCwd,
  getSelectedAgentFolder,
  setSelectedAgentFolder,
  initRunnableDiscovery,
  isRunnableRoot,
  setStoredRunnableRoot,
  getWellKnownRunnablePaths,
  getRunnableRoot,
  getRunnableRootHint,
  hasRunnableDependencies,
  getCliSettingsPath,
  buildDevCommand,
  shellQuote,
  shellCdAndRun,
  shellInstallHint,
  shortenPath,
  formatRelativeTime,
  toAgentFileRefs,
  toTerminalRefs,
} = require('./workspaceUtils.js')
const {
  getPlatformLabel,
  detectIntegratedShellKind,
} = require('./platformShell.js')
const {
  applyPlcnextTheme,
  maybeApplyPlcnextThemeOnSidebar,
  restorePreviousTheme,
} = require('./plcnextTheme.js')

const AGENT_CWD_STORAGE_KEY = 'zhima.agentCwd'
const RUNNABLE_PATH_KEY = 'zhima.runnablePath'
const LAYOUT_WORKSPACE_KEY = 'zhima.workbenchLayoutApplied'
const ZHIMA_MODEL_DISPLAY = 'DeepSeek V4'

/** @type {{ currentAgent?: CurrentAgentProvider, allProjects?: AllProjectsProvider }} */
let agentProvidersRef = {}

function isPanelOnRightEnabled() {
  return vscode.workspace.getConfiguration('zhima').get('workbenchLayout.panelOnRight', true)
}

function isAutoApplyLayoutEnabled() {
  return vscode.workspace.getConfiguration('zhima').get('workbenchLayout.autoApply', true)
}

function isCursorLikeModeEnabled() {
  return vscode.workspace.getConfiguration('zhima').get('cursorLikeMode', true)
}

/** @param {vscode.Tab} tab */
function isWelcomeTab(tab) {
  if (!tab?.input) return false
  if (tab.input instanceof vscode.TabInputText) {
    const uri = tab.input.uri?.toString() || ''
    return /gettingStarted|walkthrough|welcome/i.test(uri)
  }
  if (tab.input instanceof vscode.TabInputWebview) {
    return /welcome|gettingStarted|walkthrough/i.test(tab.input.viewType || '')
  }
  if (tab.input instanceof vscode.TabInputCustom) {
    return /welcome|gettingStarted/i.test(tab.input.viewType || '')
  }
  return false
}

async function dismissWelcomeEditors() {
  if (!isCursorLikeModeEnabled()) return
  try {
    for (const group of vscode.window.tabGroups.all) {
      for (const tab of group.tabs) {
        if (isWelcomeTab(tab)) {
          await vscode.window.tabGroups.close(tab)
        }
      }
    }
  } catch {
    /* 部分版本 Tab API 行为不同 */
  }
}

async function applyCursorLikeWorkspaceSettings() {
  if (!isCursorLikeModeEnabled()) return

  const workbench = vscode.workspace.getConfiguration('workbench')
  const explorer = vscode.workspace.getConfiguration('explorer')
  const terminal = vscode.workspace.getConfiguration('terminal.integrated')

  const pairs = [
    [workbench, 'startupEditor', 'none'],
    [workbench, 'panel.defaultLocation', 'right'],
    [workbench, 'sideBar.location', 'left'],
    [workbench, 'editor.enablePreview', false],
    [explorer, 'autoReveal', false],
    [terminal, 'defaultLocation', 'view'],
  ]

  for (const [config, key, value] of pairs) {
    await config.update(key, value, vscode.ConfigurationTarget.Workspace)
  }
}

/**
 * 左：智码侧栏（Agent 置顶）| 中：编辑器 | 右：终端面板
 * @param {{ focusTerminal?: boolean, focusEditor?: boolean, focusSidebar?: boolean, quiet?: boolean }} [options]
 */
async function applyWorkbenchLayout(options = {}) {
  const {
    focusTerminal = false,
    focusEditor = false,
    focusSidebar = false,
    quiet = false,
  } = options
  if (!isPanelOnRightEnabled()) return

  try {
    if (isCursorLikeModeEnabled()) {
      await applyCursorLikeWorkspaceSettings()
      await dismissWelcomeEditors()
    } else {
      const workbench = vscode.workspace.getConfiguration('workbench')
      await workbench.update(
        'panel.defaultLocation',
        'right',
        vscode.ConfigurationTarget.Workspace,
      )
      await workbench.update(
        'sideBar.location',
        'left',
        vscode.ConfigurationTarget.Workspace,
      )
    }

    const layoutCommands = [
      'workbench.action.positionPanelRight',
      'workbench.view.extension.zhima-sidebar',
      'zhima.currentAgent.focus',
    ]
    for (const cmd of layoutCommands) {
      try {
        await vscode.commands.executeCommand(cmd)
      } catch {
        /* 旧版 VS Code 可能无 extension 视图命令 */
      }
    }

    if (focusTerminal) {
      const term = getOrCreateZhimaTerminal()
      if (term) {
        term.show(true)
      }
      await vscode.commands.executeCommand('workbench.action.terminal.focus')
    } else if (focusSidebar) {
      await vscode.commands.executeCommand('workbench.view.extension.zhima-sidebar')
      await vscode.commands.executeCommand('zhima.currentAgent.focus')
    } else if (focusEditor) {
      await vscode.commands.executeCommand('workbench.action.focusActiveEditorGroup')
    }
  } catch (err) {
    if (!quiet) {
      vscode.window.showWarningMessage(
        `应用布局时出现问题: ${err instanceof Error ? err.message : String(err)}`,
      )
    }
  }
}

/**
 * @param {vscode.ExtensionContext} context
 */
async function applyLayoutOncePerWorkspace(context) {
  if (!isAutoApplyLayoutEnabled() || !isPanelOnRightEnabled()) return
  if (context.workspaceState.get(LAYOUT_WORKSPACE_KEY)) return
  await applyWorkbenchLayout({ focusEditor: true, quiet: true })
  await context.workspaceState.update(LAYOUT_WORKSPACE_KEY, true)
  setTimeout(() => void dismissWelcomeEditors(), 800)
}

const SKIP_DIRS = new Set([
  'node_modules',
  '.git',
  'dist',
  'build',
  '.turbo',
  '.cache',
  'coverage',
])

const ZHIMA_TERMINAL_NAME = '智码助手'

/** @type {vscode.Terminal | undefined} */
let zhimaTerminal
/** @type {string | undefined} */
let zhimaTerminalCwd

function getOrCreateZhimaTerminal() {
  const workspace = getAgentCwd()
  const runnable = getRunnableRoot()
  if (!workspace || !runnable) return undefined
  if (
    zhimaTerminal &&
    zhimaTerminalCwd &&
    path.resolve(zhimaTerminalCwd) === path.resolve(workspace)
  ) {
    return zhimaTerminal
  }
  if (zhimaTerminal) {
    zhimaTerminal.dispose()
    zhimaTerminal = undefined
  }
  zhimaTerminalCwd = workspace
  zhimaTerminal = vscode.window.createTerminal({
    name: ZHIMA_TERMINAL_NAME,
    cwd: workspace,
  })
  return zhimaTerminal
}

/** 先 cd 到工作区，再执行命令（保证 CLI 的 originalCwd = 工作区） */
function runZhimaCommand(shellCommand) {
  const workspace = getAgentCwd()
  const term = getOrCreateZhimaTerminal()
  if (!term || !shellCommand) return false
  term.show(true)
  void applyWorkbenchLayout({ focusTerminal: true, quiet: true })
  const line = shellCdAndRun(workspace, shellCommand, vscode.env.shell)
  term.sendText(line, true)
  return true
}

function scheduleHistoryRefresh(sessionStore) {
  for (const delay of [1500, 4000, 8000, 15000]) {
    setTimeout(() => void sessionStore.refresh(), delay)
  }
}

/** 写入 Agent 终端输入（Cursor：拖入/附加即进输入框） */
async function attachToAgentInput(paths, options = {}) {
  const cwd = getAgentCwd()
  if (!cwd) {
    vscode.window.showWarningMessage(
      '请先新建对话并选择工作文件夹，或使用「更改工作目录」',
    )
    return false
  }
  if (!paths.length) return false

  const refs = toTerminalRefs(paths, cwd)
  if (!getRunnableRoot()) {
    vscode.window.showWarningMessage(
      `未配置智码助手 CLI 路径。${getRunnableRootHint()}`,
    )
    return false
  }
  const term = getOrCreateZhimaTerminal()
  if (!term) {
    vscode.window.showErrorMessage('无法创建智码助手终端')
    return false
  }
  term.show()
  const prefix = options.newLine ? '\n' : ''
  await term.sendText(`${prefix}${refs} `, false)
  if (!options.quiet) {
    vscode.window.setStatusBarMessage(`已附加到对话: ${refs}`, 3000)
  }
  return true
}

/**
 * @param {vscode.DataTransfer} dataTransfer
 * @returns {Promise<string[]>}
 */
async function pathsFromDataTransfer(dataTransfer) {
  const paths = []
  const seen = new Set()

  const add = raw => {
    if (!raw) return
    const p = path.resolve(raw)
    if (!seen.has(p)) {
      seen.add(p)
      paths.push(p)
    }
  }

  const uriItem = dataTransfer.get('text/uri-list')
  if (uriItem?.value) {
    const text =
      typeof uriItem.value === 'string' ? uriItem.value : await uriItem.value
    for (const line of String(text).split(/\r?\n/)) {
      const t = line.trim()
      if (!t) continue
      try {
        add(vscode.Uri.parse(t).fsPath)
      } catch {
        add(t)
      }
    }
  }

  const plainItem = dataTransfer.get('text/plain')
  if (plainItem?.value) {
    const text =
      typeof plainItem.value === 'string' ? plainItem.value : await plainItem.value
    for (const line of String(text).split(/\r?\n/)) {
      const t = line.trim().replace(/^['"]|['"]$/g, '')
      if (t.startsWith('/') || /^[A-Za-z]:[\\/]/.test(t)) add(t)
    }
  }

  const filesItem = dataTransfer.get('files')
  if (filesItem?.value) {
    const files = Array.isArray(filesItem.value)
      ? filesItem.value
      : [filesItem.value]
    for (const f of files) {
      if (f instanceof vscode.Uri) add(f.fsPath)
      else if (typeof f === 'string') add(f)
    }
  }

  return paths
}

/**
 * @param {vscode.ExtensionContext} context
 * @param {{ prompt?: boolean }} [options]
 */
async function pickAgentWorkFolder(context, options = {}) {
  const { prompt = true } = options
  const current = getAgentCwd()
  const defaultUri = current
    ? vscode.Uri.file(current)
    : vscode.workspace.workspaceFolders?.[0]?.uri

  if (!prompt && current) return current

  const picks = await vscode.window.showOpenDialog({
    canSelectFiles: false,
    canSelectFolders: true,
    canSelectMany: false,
    openLabel: '选择工作文件夹',
    title: '智码助手：选择对话工作目录',
    defaultUri,
  })
  if (!picks?.length) return undefined

  const folder = picks[0].fsPath
  setSelectedAgentFolder(folder)
  await context.globalState.update(AGENT_CWD_STORAGE_KEY, folder)
  return folder
}

function loadStoredAgentCwd(context) {
  const stored = context.globalState.get(AGENT_CWD_STORAGE_KEY)
  if (typeof stored === 'string' && fs.existsSync(stored)) {
    setSelectedAgentFolder(stored)
  }
}

/**
 * @param {vscode.ExtensionContext} context
 * @param {WorkspaceFileProvider} filesProvider
 * @param {SessionStore} sessionStore
 * @param {() => void} [refreshWorkspaceWatcher]
 */
/**
 * @param {vscode.ExtensionContext} context
 * @param {WorkspaceFileProvider} filesProvider
 * @param {SessionStore} sessionStore
 * @param {() => void} [refreshWorkspaceWatcher]
 * @param {{ cwdOnly?: boolean }} [options]
 */
function notifyAgentCwdChanged(
  context,
  filesProvider,
  sessionStore,
  refreshWorkspaceWatcher,
  options = {},
) {
  zhimaTerminal = undefined
  zhimaTerminalCwd = undefined
  filesProvider.refresh()
  if (options.cwdOnly) {
    // 仅切换工作目录：不重扫会话、不替换树节点，避免展开后点击其它项目时缩进错乱
    agentProvidersRef.currentAgent?.refreshPresentation()
    agentProvidersRef.allProjects?.refreshPresentation()
  } else {
    void sessionStore.refresh()
  }
  if (refreshWorkspaceWatcher) refreshWorkspaceWatcher()
  void vscode.commands.executeCommand('zhima.refreshCwdStatus')
}

/**
 * @param {vscode.ExtensionContext} context
 * @param {SessionStore} sessionStore
 * @param {WorkspaceFileProvider} filesProvider
 * @param {() => void} refreshWorkspaceWatcher
 */
async function switchToProject(
  context,
  projectPath,
  sessionStore,
  filesProvider,
  refreshWorkspaceWatcher,
) {
  if (!projectPath || projectPath === '(未知项目)') {
    vscode.window.showWarningMessage('无法切换到该项目：目录未知')
    return
  }
  if (!fs.existsSync(projectPath)) {
    vscode.window.showWarningMessage(`项目目录不存在: ${shortenPath(projectPath, 64)}`)
    return
  }
  setSelectedAgentFolder(projectPath)
  await context.globalState.update(AGENT_CWD_STORAGE_KEY, projectPath)
  agentProvidersRef.allProjects?.ensureExpanded(projectPath)
  notifyAgentCwdChanged(
    context,
    filesProvider,
    sessionStore,
    refreshWorkspaceWatcher,
    { cwdOnly: true },
  )
  vscode.window.setStatusBarMessage(
    `已切换到项目: ${shortenPath(projectPath, 56)}`,
    3000,
  )
}

async function startNewChat(
  context,
  sessionStore,
  filesProvider,
  refreshWorkspaceWatcher,
) {
  const folder = await pickAgentWorkFolder(context, { prompt: true })
  if (!folder) return

  notifyAgentCwdChanged(
    context,
    filesProvider,
    sessionStore,
    refreshWorkspaceWatcher,
    { cwdOnly: true },
  )

  if (!(await launchZhimaDev(context))) return
  vscode.window.setStatusBarMessage(
    `智码助手工作目录: ${shortenPath(folder, 72)}`,
    4000,
  )
  if (sessionStore) scheduleHistoryRefresh(sessionStore)
}

/**
 * @param {unknown} sessionOrId SessionMeta | HistorySessionNode | TreeItem | sessionId
 * @param {SessionStore} sessionStore
 * @param {vscode.TreeView | vscode.TreeView[] | undefined} [treeViews]
 */
function resolveSessionMeta(sessionOrId, sessionStore, treeViews) {
  const fromArg = parseSessionArg(sessionOrId, sessionStore)
  if (fromArg) return fromArg

  const views = Array.isArray(treeViews)
    ? treeViews
    : treeViews
      ? [treeViews]
      : []
  for (const tv of views) {
    const sel = tv?.selection?.[0]
    if (sel) {
      const parsed = parseSessionArg(sel, sessionStore)
      if (parsed) return parsed
    }
  }

  return undefined
}

/**
 * @param {unknown} raw
 * @param {SessionStore} sessionStore
 */
function parseSessionArg(raw, sessionStore) {
  if (!raw) return undefined

  if (typeof raw === 'string') {
    const id = raw.replace(/^zhima-session:/, '')
    return id ? sessionStore.getSessionById(id) : undefined
  }

  if (typeof raw !== 'object') return undefined

  // HistorySessionNode（侧栏右键/垃圾桶传入）
  if ('session' in raw && raw.session?.sessionId) {
    return raw.session
  }

  // SessionMeta（单击继续对话传入）
  if ('sessionId' in raw && typeof raw.sessionId === 'string') {
    return (
      sessionStore.getSessionById(raw.sessionId) ||
      /** @type {import('./sessionScanner.js').SessionMeta} */ (raw)
    )
  }

  // TreeItem（部分 VS Code 版本传入）
  if ('id' in raw && raw.id) {
    const id = String(raw.id).replace(/^zhima-session:/, '')
    return sessionStore.getSessionById(id)
  }

  return undefined
}

/**
 * @param {vscode.ExtensionContext} context
 */
async function pickRunnablePath(context) {
  const defaultUri = getRunnableRoot()
    ? vscode.Uri.file(getRunnableRoot())
    : vscode.Uri.file(getWellKnownRunnablePaths()[0] || os.homedir())

  const picks = await vscode.window.showOpenDialog({
    canSelectFiles: false,
    canSelectFolders: true,
    canSelectMany: false,
    openLabel: '选择 CLI 根目录',
    title: '智码助手 CLI 路径（须含 src/dev-entry.ts）',
    defaultUri,
  })
  if (!picks?.length) return undefined

  const root = picks[0].fsPath
  if (!isRunnableRoot(root)) {
    vscode.window.showErrorMessage(
      '无效目录：未找到 src/dev-entry.ts，请选择「智码助手」仓库根目录',
    )
    return undefined
  }

  setStoredRunnableRoot(root)
  await context.globalState.update(RUNNABLE_PATH_KEY, root)
  await vscode.workspace
    .getConfiguration('zhima')
    .update('runnablePath', root, vscode.ConfigurationTarget.Global)

  if (!hasRunnableDependencies(root)) {
    vscode.window.showWarningMessage(
      `已设置 CLI 路径，但该目录尚未执行 bun install。请在终端运行：${shellInstallHint(root, vscode.env.shell)}`,
    )
  } else {
    vscode.window.showInformationMessage(
      `已设置智码助手 CLI：${shortenPath(root, 64)}`,
    )
  }
  return root
}

/**
 * @param {vscode.ExtensionContext} context
 */
async function ensureRunnableReady(context) {
  let root = getRunnableRoot()
  if (!root) {
    const choice = await vscode.window.showErrorMessage(
      '未找到智码助手 CLI（VSIX 安装后需指定含 src/dev-entry.ts 的目录）',
      '选择 CLI 路径',
    )
    if (choice === '选择 CLI 路径') {
      root = await pickRunnablePath(context)
    }
    if (!root) return false
  }

  if (!hasRunnableDependencies(root)) {
    const choice = await vscode.window.showWarningMessage(
      'CLI 目录缺少依赖，请先在智码助手仓库执行 bun install',
      '打开设置路径',
      '仍要启动',
    )
    if (choice === '打开设置路径') {
      await pickRunnablePath(context)
      return false
    }
    if (choice !== '仍要启动') return false
  }

  return true
}

/**
 * @param {vscode.ExtensionContext} context
 * @param {string} [extraCliArgs]
 */
async function launchZhimaDev(context, extraCliArgs = '') {
  if (!(await ensureRunnableReady(context))) return false
  if (!getCliSettingsPath()) {
    const runnable = getRunnableRoot()
    const example = runnable
      ? path.join(runnable, '.claude', 'settings.local.json.example')
      : ''
    const choice = await vscode.window.showWarningMessage(
      '未找到 Kimi API 配置（智码助手仓库 .claude/settings.local.json）。在业务目录（如 测试）中运行必须配置此项。',
      '打开配置说明',
    )
    if (choice === '打开配置说明' && example && fs.existsSync(example)) {
      const doc = await vscode.workspace.openTextDocument(example)
      await vscode.window.showTextDocument(doc)
    }
    return false
  }
  const cmd = buildDevCommand(extraCliArgs)
  if (!cmd) {
    vscode.window.showErrorMessage(
      `未找到智码助手 CLI。${getRunnableRootHint()}`,
    )
    return false
  }
  return runZhimaCommand(cmd)
}

/**
 * @param {vscode.ExtensionContext} context
 */
function bootstrapRunnableDiscovery(context) {
  const stored = context.globalState.get(RUNNABLE_PATH_KEY)
  initRunnableDiscovery(context.extensionPath, stored)

  if (!getRunnableRoot()) {
    for (const candidate of getWellKnownRunnablePaths()) {
      if (isRunnableRoot(candidate)) {
        setStoredRunnableRoot(candidate)
        void context.globalState.update(RUNNABLE_PATH_KEY, candidate)
        break
      }
    }
  }
}

/**
 * @param {vscode.ExtensionContext} context
 * @param {import('./sessionScanner.js').SessionMeta | string} sessionOrId
 * @param {SessionStore} sessionStore
 * @param {WorkspaceFileProvider} filesProvider
 * @param {() => void} refreshWorkspaceWatcher
 */
async function resumeChat(
  context,
  sessionOrId,
  sessionStore,
  filesProvider,
  refreshWorkspaceWatcher,
  agentTreeViews,
) {
  const meta = resolveSessionMeta(
    sessionOrId,
    sessionStore,
    agentTreeViews,
  )
  const sessionId =
    meta?.sessionId ||
    (typeof sessionOrId === 'string' ? sessionOrId : undefined)
  if (!sessionId) return

  if (meta?.projectPath && fs.existsSync(meta.projectPath)) {
    setSelectedAgentFolder(meta.projectPath)
    await context.globalState.update(AGENT_CWD_STORAGE_KEY, meta.projectPath)
    notifyAgentCwdChanged(
      context,
      filesProvider,
      sessionStore,
      refreshWorkspaceWatcher,
      { cwdOnly: true },
    )
  }

  if (!(await launchZhimaDev(context, `--resume ${sessionId}`))) return

  const cwd = getAgentCwd()
  if (cwd) {
    vscode.window.setStatusBarMessage(
      `已恢复对话 · 工作目录: ${shortenPath(cwd, 56)}`,
      4000,
    )
  }
  scheduleHistoryRefresh(sessionStore)
}

/**
 * @param {import('./sessionScanner.js').SessionMeta | string | vscode.TreeItem} sessionOrId
 * @param {SessionStore} sessionStore
 */
async function deleteHistorySession(
  sessionOrId,
  sessionStore,
  agentTreeViews,
) {
  const meta = resolveSessionMeta(
    sessionOrId,
    sessionStore,
    agentTreeViews,
  )
  if (!meta) {
    vscode.window.showWarningMessage('未找到要删除的会话')
    return
  }

  const choice = await vscode.window.showWarningMessage(
    `删除对话「${meta.title}」？此操作不可恢复。`,
    { modal: true },
    '删除',
  )
  if (choice !== '删除') return

  try {
    await deleteSession(meta)
    await sessionStore.refresh()
    vscode.window.showInformationMessage(`已删除对话: ${meta.title}`)
  } catch (err) {
    vscode.window.showErrorMessage(
      `删除失败: ${err instanceof Error ? err.message : String(err)}`,
    )
  }
}

/**
 * @param {unknown} projectOrNode
 * @param {SessionStore} sessionStore
 * @param {vscode.TreeView | undefined} [allProjectsTreeView]
 */
function resolveProjectGroup(projectOrNode, sessionStore, allProjectsTreeView) {
  let raw = projectOrNode
  if (!raw) {
    raw = allProjectsTreeView?.selection?.[0]
  }
  if (!raw) return undefined

  if (
    typeof raw === 'object' &&
    raw !== null &&
    'projectPath' in raw &&
    'sessions' in raw &&
    Array.isArray(raw.sessions)
  ) {
    return raw
  }

  if (typeof raw === 'string') {
    const key =
      raw === '(未知项目)' ? raw : path.resolve(raw)
    const group = sessionStore.allProjectGroups().find(g => {
      const k =
        g.projectPath === '(未知项目)' ? g.projectPath : path.resolve(g.projectPath)
      return k === key
    })
    if (group) {
      return { projectPath: group.projectPath, sessions: group.sessions }
    }
  }

  return undefined
}

/**
 * @param {unknown} projectOrNode
 * @param {SessionStore} sessionStore
 * @param {vscode.TreeView | undefined} [allProjectsTreeView]
 */
async function deleteHistoryProject(
  projectOrNode,
  sessionStore,
  allProjectsTreeView,
) {
  const group = resolveProjectGroup(
    projectOrNode,
    sessionStore,
    allProjectsTreeView,
  )
  if (!group?.sessions?.length) {
    vscode.window.showWarningMessage('未找到要删除的项目')
    return
  }

  const label =
    group.projectPath === '(未知项目)'
      ? '未知项目'
      : path.basename(group.projectPath) || group.projectPath

  const choice = await vscode.window.showWarningMessage(
    `删除项目「${label}」下的全部 ${group.sessions.length} 个对话？此操作不可恢复。`,
    { modal: true },
    '删除',
  )
  if (choice !== '删除') return

  try {
    await deleteProjectSessions(group.sessions)
    await sessionStore.refresh()
    vscode.window.showInformationMessage(`已删除项目: ${label}`)
  } catch (err) {
    vscode.window.showErrorMessage(
      `删除失败: ${err instanceof Error ? err.message : String(err)}`,
    )
  }
}

/** 当前工作目录（树顶，仅展示路径） */
class CwdHeaderNode {
  /** @param {string} cwd */
  constructor(cwd) {
    this.cwd = cwd
    this.id = 'cwd-header'
  }
}

class DirNode {
  /** @param {string} name @param {vscode.Uri} uri */
  constructor(name, uri) {
    this.name = name
    this.uri = uri
    this.isDirectory = true
  }
}

class FileNode {
  /** @param {string} name @param {vscode.Uri} uri */
  constructor(name, uri) {
    this.name = name
    this.uri = uri
    this.isDirectory = false
  }
}

class WorkspaceFileProvider {
  constructor() {
    this._onDidChange = new vscode.EventEmitter()
    this.onDidChangeTreeData = this._onDidChange.event
  }

  refresh() {
    this._onDidChange.fire()
  }

  /** @param {CwdHeaderNode | DirNode | FileNode | undefined} element */
  getTreeItem(element) {
    const cwd = getAgentCwd()
    if (!element) {
      const item = new vscode.TreeItem(
        '未打开文件夹',
        vscode.TreeItemCollapsibleState.None,
      )
      return item
    }

    if (element instanceof CwdHeaderNode) {
      const base = path.basename(element.cwd) || element.cwd
      const item = new vscode.TreeItem(
        base,
        vscode.TreeItemCollapsibleState.Expanded,
      )
      item.description = shortenPath(element.cwd, 56)
      item.tooltip = `当前工作目录\n${element.cwd}\n\n与 Cursor Agent 相同：下列文件均相对此目录\n右键可更改工作目录`
      item.iconPath = new vscode.ThemeIcon('root-folder-opened')
      item.contextValue = 'zhimaCwdHeader'
      item.command = {
        command: 'zhima.pickWorkFolder',
        title: '更改工作目录',
      }
      return item
    }

    const rel =
      cwd && element.uri
        ? path.relative(cwd, element.uri.fsPath).replace(/\\/g, '/') || '.'
        : element.name

    const item = new vscode.TreeItem(
      element.name,
      element.isDirectory
        ? vscode.TreeItemCollapsibleState.Collapsed
        : vscode.TreeItemCollapsibleState.None,
    )
    item.resourceUri = element.uri
    item.description = element.isDirectory ? rel : rel
    item.tooltip = element.uri.fsPath
    item.iconPath = element.isDirectory
      ? new vscode.ThemeIcon('folder')
      : new vscode.ThemeIcon('file')
    item.contextValue = element.isDirectory ? 'zhimaDir' : 'zhimaFile'

    if (!element.isDirectory) {
      item.command = {
        command: 'zhima.openFile',
        title: '打开',
        arguments: [element.uri],
      }
    }
    // 文件夹：单击仅展开/折叠；拖入右侧终端才写入路径（见 dragAndDropController）
    return item
  }

  /** @param {CwdHeaderNode | DirNode | FileNode | undefined} element */
  async getChildren(element) {
    const cwd = getAgentCwd()
    if (!cwd) {
      return []
    }

    if (!element) {
      return [new CwdHeaderNode(cwd)]
    }

    if (element instanceof CwdHeaderNode) {
      return this.readDirectory(cwd)
    }

    if (element instanceof DirNode) {
      return this.readDirectory(element.uri.fsPath)
    }

    return []
  }

  /** @param {string} dirPath */
  async readDirectory(dirPath) {
    try {
      const entries = await fsp.readdir(dirPath, { withFileTypes: true })
      const sorted = entries
        .filter(e => !e.name.startsWith('.') || e.name === '.claude')
        .filter(e => !SKIP_DIRS.has(e.name))
        .sort((a, b) => {
          if (a.isDirectory() !== b.isDirectory()) return a.isDirectory() ? -1 : 1
          return a.name.localeCompare(b.name)
        })

      return sorted.map(e => {
        const uri = vscode.Uri.file(path.join(dirPath, e.name))
        return e.isDirectory()
          ? new DirNode(e.name, uri)
          : new FileNode(e.name, uri)
      })
    } catch (err) {
      return []
    }
  }

  /** @param {string} filePath */
  async resolveNodeForFile(filePath) {
    const cwd = getAgentCwd()
    if (!cwd) return null

    const abs = path.resolve(filePath)
    const base = path.resolve(cwd)
    if (abs !== base && !abs.startsWith(base + path.sep)) return null

    const rel = path.relative(base, abs).replace(/\\/g, '/')
    if (!rel || rel === '.') return null

    const parts = rel.split('/').filter(Boolean)
    /** @type {CwdHeaderNode | DirNode} */
    let parent = new CwdHeaderNode(cwd)

    for (let i = 0; i < parts.length - 1; i++) {
      const children = await this.getChildren(parent)
      const next = children.find(c => c.name === parts[i] && c instanceof DirNode)
      if (!next) return null
      parent = next
    }

    const children = await this.getChildren(parent)
    const leaf = parts[parts.length - 1]
    return children.find(c => c.name === leaf) || null
  }
}

class NewChatNode {
  constructor() {
    this.id = 'new-chat'
  }
}

class EmptyHistoryNode {
  /** @param {string} [message] */
  constructor(message) {
    this.message = message || '暂无历史（先新建对话）'
    this.id = 'empty-history'
  }
}

/** 当前工作目录（仅「当前 Agent」视图） */
class CurrentCwdNode {
  /** @param {string} cwd */
  constructor(cwd) {
    this.cwd = cwd
    this.id = 'current-cwd'
  }
}

/** 全部项目视图：可展开的项目分组 */
class ProjectGroupNode {
  /**
   * @param {string} projectPath
   * @param {import('./sessionScanner.js').SessionMeta[]} sessions
   */
  constructor(projectPath, sessions) {
    this.projectPath = projectPath
    this.sessions = sessions
    this.id = `project-group:${projectGroupKey(projectPath)}`
    /** @type {HistorySessionNode[]} */
    this.childNodes = sessions.map(s => new HistorySessionNode(s, this))
  }
}

class HistorySessionNode {
  /**
   * @param {import('./sessionScanner.js').SessionMeta} session
   * @param {ProjectGroupNode} [parentGroup]
   */
  constructor(session, parentGroup) {
    this.session = session
    this.parentGroup = parentGroup
    const parentKey = parentGroup
      ? projectGroupKey(parentGroup.projectPath)
      : 'root'
    this.id = `history-session:${parentKey}:${session.sessionId}`
  }
}

/** @param {string} projectPath */
function projectGroupKey(projectPath) {
  return projectPath === '(未知项目)' ? projectPath : path.resolve(projectPath)
}

/** @param {import('./sessionScanner.js').SessionMeta[]} sessions */
function sessionsFingerprint(sessions) {
  return sessions.map(s => `${s.sessionId}:${s.lastModified}`).join('|')
}

class SessionStore {
  constructor() {
    this._onDidChange = new vscode.EventEmitter()
    this.onDidChange = this._onDidChange.event
    /** @type {import('./sessionScanner.js').SessionMeta[]} */
    this.allSessions = []
  }

  async refresh() {
    this.allSessions = await listAllSessions(150)
    this._onDidChange.fire()
  }

  /** @param {string} [cwd] */
  sessionsForProject(cwd) {
    if (!cwd) return []
    const key = path.resolve(cwd)
    return this.allSessions
      .filter(s => s.projectPath && path.resolve(s.projectPath) === key)
      .sort((a, b) => b.lastModified - a.lastModified)
  }

  buildProjectGroups(excludeCwd) {
    const currentKey = excludeCwd ? path.resolve(excludeCwd) : ''
    const groups = new Map()
    for (const s of this.allSessions) {
      const pp = s.projectPath || '(未知项目)'
      const key = pp === '(未知项目)' ? pp : path.resolve(pp)
      if (currentKey && key === currentKey) continue
      if (!groups.has(key)) {
        groups.set(key, { projectPath: pp, sessions: [] })
      }
      groups.get(key).sessions.push(s)
    }
    return [...groups.values()]
      .map(g => ({
        projectPath: g.projectPath,
        sessions: g.sessions.sort((a, b) => b.lastModified - a.lastModified),
        lastModified: Math.max(...g.sessions.map(s => s.lastModified)),
      }))
      .sort((a, b) => {
        const byTime = b.lastModified - a.lastModified
        if (byTime !== 0) return byTime
        return String(a.projectPath).localeCompare(String(b.projectPath))
      })
  }

  /** 全部项目分组 */
  allProjectGroups() {
    return this.buildProjectGroups()
  }

  isCurrentProject(projectPath, cwd) {
    if (!cwd || !projectPath || projectPath === '(未知项目)') return false
    try {
      return path.resolve(projectPath) === path.resolve(cwd)
    } catch {
      return false
    }
  }

  /** @param {string} sessionId */
  getSessionById(sessionId) {
    const id = sessionId.replace(/^zhima-session:/, '')
    return this.allSessions.find(s => s.sessionId === id)
  }
}

/** @param {SessionStore} store */
function treeItemForNewChat() {
  const item = new vscode.TreeItem(
    '新建对话',
    vscode.TreeItemCollapsibleState.None,
  )
  item.iconPath = new vscode.ThemeIcon('add')
  item.description = '先选工作文件夹'
  item.tooltip = '选择工作目录并启动智码助手（新会话）'
  item.command = {
    command: 'zhima.newChat',
    title: '新建对话',
  }
  return item
}

/** @param {import('./sessionScanner.js').SessionMeta} s @param {{ showProject?: boolean, parentProjectPath?: string, indented?: boolean }} [opts] */
function treeItemForSession(s, opts = {}) {
  const title = opts.indented ? `  ${s.title}` : s.title
  const item = new vscode.TreeItem(
    title,
    vscode.TreeItemCollapsibleState.None,
  )
  const folderHint = s.projectPath
    ? path.basename(s.projectPath) || shortenPath(s.projectPath, 24)
    : ''
  item.description = opts.showProject && folderHint
    ? `${folderHint} · ${formatRelativeTime(s.lastModified)}`
    : formatRelativeTime(s.lastModified)
  item.tooltip = [
    s.title,
    s.projectPath ? `工作目录: ${s.projectPath}` : '',
    formatRelativeTime(s.lastModified),
    s.sessionId,
  ]
    .filter(Boolean)
    .join('\n')
  item.iconPath = new vscode.ThemeIcon('comment')
  item.contextValue = 'zhimaSession'
  item.id = opts.parentProjectPath
    ? `zhima-session:${projectGroupKey(opts.parentProjectPath)}:${s.sessionId}`
    : `zhima-session:${s.sessionId}`
  item.command = {
    command: 'zhima.resumeSession',
    title: '继续此对话',
    arguments: [s],
  }
  return item
}

/** @param {EmptyHistoryNode} node */
function treeItemForEmpty(node) {
  const item = new vscode.TreeItem(
    node.message,
    vscode.TreeItemCollapsibleState.None,
  )
  item.iconPath = new vscode.ThemeIcon('info')
  return item
}

class CurrentAgentProvider {
  /** @param {SessionStore} store */
  constructor(store) {
    this.store = store
    this._onDidChange = new vscode.EventEmitter()
    this.onDidChangeTreeData = this._onDidChange.event
    store.onDidChange(() => this._onDidChange.fire(undefined))
  }

  refreshPresentation() {
    this._onDidChange.fire(undefined)
  }

  /** @param {unknown} element */
  getTreeItem(element) {
    if (!element) return new vscode.TreeItem('')

    if (element instanceof NewChatNode) {
      return treeItemForNewChat()
    }

    if (element instanceof CurrentCwdNode) {
      const base = path.basename(element.cwd) || element.cwd
      const item = new vscode.TreeItem(
        `当前：${base}`,
        vscode.TreeItemCollapsibleState.None,
      )
      item.description = shortenPath(element.cwd, 48)
      item.tooltip = `当前工作目录\n${element.cwd}`
      item.iconPath = new vscode.ThemeIcon('root-folder-opened')
      item.contextValue = 'zhimaCurrentCwd'
      item.command = {
        command: 'zhima.pickWorkFolder',
        title: '更改工作目录',
      }
      return item
    }

    if (element instanceof HistorySessionNode) {
      return treeItemForSession(element.session)
    }

    if (element instanceof EmptyHistoryNode) {
      return treeItemForEmpty(element)
    }

    return new vscode.TreeItem('')
  }

  /** @param {unknown} element */
  getChildren(element) {
    const cwd = getAgentCwd()

    if (!element) {
      const nodes = [new NewChatNode()]
      if (cwd) {
        nodes.push(new CurrentCwdNode(cwd))
        const sessions = this.store.sessionsForProject(cwd)
        if (sessions.length) {
          nodes.push(...sessions.map(s => new HistorySessionNode(s)))
        } else {
          nodes.push(new EmptyHistoryNode('当前项目暂无对话'))
        }
      } else {
        nodes.push(new EmptyHistoryNode('请先新建对话或选择工作目录'))
      }
      return nodes
    }

    return []
  }
}

class AllProjectsProvider {
  /** @param {SessionStore} store */
  constructor(store) {
    this.store = store
    this._onDidChange = new vscode.EventEmitter()
    this.onDidChangeTreeData = this._onDidChange.event
    /** @type {ProjectGroupNode[]} */
    this.projectNodes = []
    /** @type {Set<string>} */
    this.expandedKeys = new Set()
    /** @type {ReturnType<typeof setTimeout> | undefined} */
    this._refreshTimer = undefined
    store.onDidChange(() => {
      this.rebuildNodeCache()
      clearTimeout(this._refreshTimer)
      this._refreshTimer = setTimeout(() => {
        this._onDidChange.fire(undefined)
      }, 120)
    })
    this.rebuildNodeCache()
    const cwd = getAgentCwd()
    if (cwd) {
      this.expandedKeys.add(projectGroupKey(cwd))
    }
  }

  /** @param {string} projectPath @param {boolean} expanded */
  setExpanded(projectPath, expanded) {
    const key = projectGroupKey(projectPath)
    if (expanded) this.expandedKeys.add(key)
    else this.expandedKeys.delete(key)
  }

  /** @param {string} projectPath */
  ensureExpanded(projectPath) {
    this.expandedKeys.add(projectGroupKey(projectPath))
  }

  collapseAllGroups() {
    this.expandedKeys.clear()
    this._onDidChange.fire(undefined)
  }

  /** @param {ProjectGroupNode} group */
  collapsibleStateFor(group) {
    if (!group.sessions.length) return vscode.TreeItemCollapsibleState.None
    const key = projectGroupKey(group.projectPath)
    return this.expandedKeys.has(key)
      ? vscode.TreeItemCollapsibleState.Expanded
      : vscode.TreeItemCollapsibleState.Collapsed
  }

  rebuildNodeCache() {
    const prevByKey = new Map(
      this.projectNodes.map(n => [projectGroupKey(n.projectPath), n]),
    )
    this.projectNodes = this.store.allProjectGroups().map(g => {
      const key = projectGroupKey(g.projectPath)
      const existing = prevByKey.get(key)
      if (existing) {
        existing.sessions = g.sessions
        existing.childNodes = g.sessions.map(
          s => new HistorySessionNode(s, existing),
        )
        return existing
      }
      return new ProjectGroupNode(g.projectPath, g.sessions)
    })
  }

  refreshPresentation() {
    for (const node of this.projectNodes) {
      this._onDidChange.fire(node)
    }
  }

  /** @param {unknown} element */
  getParent(element) {
    if (element instanceof HistorySessionNode && element.parentGroup) {
      return element.parentGroup
    }
    return undefined
  }

  /** @param {unknown} element */
  getTreeItem(element) {
    const cwd = getAgentCwd()

    if (!element) return new vscode.TreeItem('')

    if (element instanceof ProjectGroupNode) {
      const isCurrent = this.store.isCurrentProject(element.projectPath, cwd)
      const base =
        element.projectPath === '(未知项目)'
          ? '未知项目'
          : path.basename(element.projectPath) || element.projectPath
      const exists =
        element.projectPath !== '(未知项目)' && fs.existsSync(element.projectPath)
      const countLabel = `${element.sessions.length} 个对话`
      const item = new vscode.TreeItem(
        base,
        this.collapsibleStateFor(element),
      )
      item.description = isCurrent ? `当前 · ${countLabel}` : countLabel
      item.tooltip = [
        element.projectPath !== '(未知项目)' ? element.projectPath : '无法解析工作目录',
        isCurrent
          ? '当前工作目录'
          : exists
            ? '点击箭头展开 · 使用右侧文件夹按钮切换'
            : '目录已不存在，仍可尝试恢复对话',
        `最近活动: ${formatRelativeTime(element.sessions[0]?.lastModified || 0)}`,
      ].join('\n')
      item.iconPath = new vscode.ThemeIcon(
        isCurrent ? 'root-folder-opened' : exists ? 'folder' : 'folder-disabled',
      )
      item.contextValue = isCurrent ? 'zhimaProjectGroupCurrent' : 'zhimaProjectGroup'
      item.id = `zhima-project:${projectGroupKey(element.projectPath)}`
      return item
    }

    if (element instanceof HistorySessionNode) {
      return treeItemForSession(element.session, {
        showProject: false,
        parentProjectPath: element.parentGroup?.projectPath,
      })
    }

    if (element instanceof EmptyHistoryNode) {
      return treeItemForEmpty(element)
    }

    return new vscode.TreeItem('')
  }

  /** @param {unknown} element */
  getChildren(element) {
    if (element instanceof ProjectGroupNode) {
      return element.childNodes
    }
    if (element) return []
    if (!this.projectNodes.length) {
      return [new EmptyHistoryNode('暂无项目记录')]
    }
    return this.projectNodes
  }
}

function setupWorkspaceFileWatcher(filesProvider, context) {
  let debounceTimer
  /** @type {vscode.Disposable | undefined} */
  let cwdWatcher

  const scheduleRefresh = () => {
    clearTimeout(debounceTimer)
    debounceTimer = setTimeout(() => filesProvider.refresh(), 400)
  }

  const attach = cwd => {
    cwdWatcher?.dispose()
    cwdWatcher = undefined
    if (!cwd) return
    const pattern = new vscode.RelativePattern(vscode.Uri.file(cwd), '**/*')
    const watcher = vscode.workspace.createFileSystemWatcher(pattern)
    watcher.onDidCreate(scheduleRefresh)
    watcher.onDidDelete(scheduleRefresh)
    watcher.onDidChange(scheduleRefresh)
    cwdWatcher = watcher
  }

  attach(getAgentCwd())
  context.subscriptions.push(
    vscode.workspace.onDidChangeWorkspaceFolders(() => {
      attach(getAgentCwd())
      scheduleRefresh()
    }),
    vscode.window.onDidChangeActiveTextEditor(() => {
      if (getSelectedAgentFolder()) return
      scheduleRefresh()
    }),
  )
  context.subscriptions.push({
    dispose: () => cwdWatcher?.dispose(),
  })

  return () => attach(getAgentCwd())
}

function setupSessionWatcher(sessionStore, context) {
  let debounceTimer
  const scheduleRefresh = () => {
    clearTimeout(debounceTimer)
    debounceTimer = setTimeout(() => void sessionStore.refresh(), 600)
  }

  const projectsDir = path.join(getClaudeConfigHome(), 'projects')
  try {
    if (fs.existsSync(projectsDir)) {
      const watcher = fs.watch(projectsDir, { recursive: true }, (_evt, name) => {
        if (name && String(name).endsWith('.jsonl')) scheduleRefresh()
      })
      context.subscriptions.push({ dispose: () => watcher.close() })
    }
  } catch {
    const interval = setInterval(() => void sessionStore.refresh(), 10000)
    context.subscriptions.push({ dispose: () => clearInterval(interval) })
  }
}

function updateCwdStatusBar(context) {
  const bar = vscode.window.createStatusBarItem(
    vscode.StatusBarAlignment.Left,
    50,
  )
  const update = () => {
    const cwd = getAgentCwd()
    if (cwd) {
      bar.text = `$(folder) ${shortenPath(cwd, 60)}`
      bar.tooltip = `智码助手工作目录\n${cwd}\n点击复制路径；命令「更改工作目录」可重新选择`
      bar.command = 'zhima.copyCwd'
      bar.show()
    } else {
      bar.hide()
    }
  }
  update()
  context.subscriptions.push(
    bar,
    vscode.commands.registerCommand('zhima.refreshCwdStatus', update),
    vscode.window.onDidChangeActiveTextEditor(update),
    vscode.workspace.onDidChangeWorkspaceFolders(update),
  )
}

function updateModelStatusBar(context) {
  const bar = vscode.window.createStatusBarItem(
    vscode.StatusBarAlignment.Right,
    90,
  )
  const refresh = () => {
    if (isCursorLikeModeEnabled()) {
      bar.text = `$(hubot) ${ZHIMA_MODEL_DISPLAY}`
      bar.tooltip = '智码助手当前模型（终端 TUI 内可切换）'
      bar.show()
    } else {
      bar.hide()
    }
  }
  refresh()
  context.subscriptions.push(
    bar,
    vscode.workspace.onDidChangeConfiguration(e => {
      if (e.affectsConfiguration('zhima.cursorLikeMode')) refresh()
    }),
  )
}

/**
 * Cursor 式：编辑区切换文件时，在智码文件树中高亮对应节点（不抢焦点）
 * @param {vscode.TreeView} fileTreeView
 * @param {WorkspaceFileProvider} filesProvider
 * @param {vscode.ExtensionContext} context
 */
function setupEditorReveal(fileTreeView, filesProvider, context) {
  let timer
  let lastRevealed = ''

  const schedule = () => {
    if (!isCursorLikeModeEnabled()) return
    clearTimeout(timer)
    timer = setTimeout(async () => {
      const editor = vscode.window.activeTextEditor
      const fp = editor?.document?.uri?.fsPath
      if (!fp || fp === lastRevealed) return

      const cwd = getAgentCwd()
      if (!cwd) return
      const base = path.resolve(cwd)
      const abs = path.resolve(fp)
      if (abs !== base && !abs.startsWith(base + path.sep)) return

      const node = await filesProvider.resolveNodeForFile(fp)
      if (!node) return

      lastRevealed = fp
      try {
        await fileTreeView.reveal(node, {
          select: true,
          focus: false,
          expand: true,
        })
      } catch {
        lastRevealed = ''
      }
    }, 220)
  }

  context.subscriptions.push(
    vscode.window.onDidChangeActiveTextEditor(schedule),
    { dispose: () => clearTimeout(timer) },
  )
  schedule()
}

/**
 * @param {vscode.ExtensionContext} context
 */
async function activate(context) {
  bootstrapRunnableDiscovery(context)
  loadStoredAgentCwd(context)

  const shellKind = detectIntegratedShellKind(vscode.env.shell)
  console.log(
    `[智码助手] 已识别 ${getPlatformLabel()} · 终端 ${shellKind} · shell=${vscode.env.shell || '(default)'}`,
  )

  const filesProvider = new WorkspaceFileProvider()
  const sessionStore = new SessionStore()
  const currentAgentProvider = new CurrentAgentProvider(sessionStore)
  const allProjectsProvider = new AllProjectsProvider(sessionStore)
  agentProvidersRef = {
    currentAgent: currentAgentProvider,
    allProjects: allProjectsProvider,
  }
  const refreshWorkspaceWatcher = setupWorkspaceFileWatcher(filesProvider, context)

  context.subscriptions.push(
    vscode.window.registerTreeDataProvider('zhima.workspaceFiles', filesProvider),

    vscode.commands.registerCommand('zhima.refreshFiles', () => filesProvider.refresh()),
    vscode.commands.registerCommand('zhima.refreshHistory', () => sessionStore.refresh()),
    vscode.commands.registerCommand('zhima.newChat', () =>
      startNewChat(context, sessionStore, filesProvider, refreshWorkspaceWatcher),
    ),
    vscode.commands.registerCommand('zhima.pickWorkFolder', async () => {
      const folder = await pickAgentWorkFolder(context, { prompt: true })
      if (!folder) return
      notifyAgentCwdChanged(
        context,
        filesProvider,
        sessionStore,
        refreshWorkspaceWatcher,
        { cwdOnly: true },
      )
      vscode.window.showInformationMessage(
        `已设置工作目录: ${shortenPath(folder, 64)}`,
      )
    }),

    vscode.commands.registerCommand('zhima.switchToProject', async projectPath => {
      const p =
        typeof projectPath === 'string'
          ? projectPath
          : projectPath?.projectPath || projectPath?.arguments?.[0]
      await switchToProject(
        context,
        p,
        sessionStore,
        filesProvider,
        refreshWorkspaceWatcher,
      )
    }),
    vscode.commands.registerCommand('zhima.startAssistant', async () => {
      const cwd = getAgentCwd()
      if (!cwd) {
        await startNewChat(
          context,
          sessionStore,
          filesProvider,
          refreshWorkspaceWatcher,
        )
        return
      }
      if (!(await launchZhimaDev(context))) return
      scheduleHistoryRefresh(sessionStore)
    }),

    vscode.commands.registerCommand('zhima.copyCwd', async () => {
      const cwd = getAgentCwd()
      if (cwd) {
        await vscode.env.clipboard.writeText(cwd)
        vscode.window.setStatusBarMessage('已复制工作目录路径', 2000)
      }
    }),

    vscode.commands.registerCommand('zhima.applyPlcnextTheme', () =>
      applyPlcnextTheme(context, { force: true }),
    ),
    vscode.commands.registerCommand('zhima.restoreColorTheme', () =>
      restorePreviousTheme(context),
    ),

    vscode.commands.registerCommand('zhima.openFile', async uri => {
      if (!uri) return
      const doc = await vscode.workspace.openTextDocument(uri)
      await vscode.window.showTextDocument(doc, {
        preview: false,
        viewColumn: vscode.ViewColumn.Active,
      })
      await vscode.commands.executeCommand('workbench.action.focusActiveEditorGroup')
    }),

    vscode.commands.registerCommand('zhima.applyWorkbenchLayout', async () => {
      await applyWorkbenchLayout({ focusEditor: true })
      vscode.window.setStatusBarMessage(
        '已应用 Cursor 式布局：Agent 侧栏 · 中间编辑区 · 右侧终端',
        3000,
      )
    }),

    vscode.commands.registerCommand('zhima.focusAgentTerminal', async () => {
      const term = getOrCreateZhimaTerminal()
      if (term) {
        term.show(true)
      }
      await applyWorkbenchLayout({ quiet: true })
      await vscode.commands.executeCommand('workbench.action.terminal.focus')
    }),

    vscode.commands.registerCommand('zhima.focusAgentSidebar', async () => {
      await applyWorkbenchLayout({ focusSidebar: true })
    }),

    vscode.commands.registerCommand('zhima.setRunnablePath', async () => {
      await pickRunnablePath(context)
    }),

    vscode.commands.registerCommand('zhima.attachToChat', async item => {
      const uri = item?.resourceUri
      if (uri?.fsPath) await attachToAgentInput([uri.fsPath])
    }),

    vscode.commands.registerCommand('zhima.insertPathToTerminal', async item => {
      await vscode.commands.executeCommand('zhima.attachToChat', item)
    }),

    vscode.commands.registerCommand('zhima.attachPathsToTerminal', async paths => {
      const list = Array.isArray(paths) ? paths : paths ? [paths] : []
      const normalized = list
        .map(p => (typeof p === 'string' ? p : p?.fsPath))
        .filter(Boolean)
      if (normalized.length) await attachToAgentInput(normalized)
    }),

    vscode.workspace.onDidChangeWorkspaceFolders(() => {
      filesProvider.refresh()
      void sessionStore.refresh()
    }),
  )

  await sessionStore.refresh()
  updateCwdStatusBar(context)
  updateModelStatusBar(context)
  setupSessionWatcher(sessionStore, context)

  const currentAgentTreeView = vscode.window.createTreeView('zhima.currentAgent', {
    treeDataProvider: currentAgentProvider,
  })
  const allProjectsTreeView = vscode.window.createTreeView('zhima.allProjects', {
    treeDataProvider: allProjectsProvider,
    showCollapseAll: false,
  })
  allProjectsTreeView.onDidExpandElement(e => {
    if (e.element instanceof ProjectGroupNode) {
      allProjectsProvider.setExpanded(e.element.projectPath, true)
    }
  })
  allProjectsTreeView.onDidCollapseElement(e => {
    if (e.element instanceof ProjectGroupNode) {
      allProjectsProvider.setExpanded(e.element.projectPath, false)
    }
  })
  const agentTreeViews = [currentAgentTreeView, allProjectsTreeView]

  const refreshOnVisible = tv => {
    tv.onDidChangeVisibility(e => {
      if (e.visible) {
        void sessionStore.refresh()
        void maybeApplyPlcnextThemeOnSidebar(context)
      }
    })
  }
  refreshOnVisible(currentAgentTreeView)
  refreshOnVisible(allProjectsTreeView)

  context.subscriptions.push(
    currentAgentTreeView,
    allProjectsTreeView,
    vscode.commands.registerCommand('zhima.collapseAllProjects', () => {
      allProjectsProvider.collapseAllGroups()
    }),
    vscode.commands.registerCommand('zhima.resumeSession', async sessionOrId => {
      await resumeChat(
        context,
        sessionOrId,
        sessionStore,
        filesProvider,
        refreshWorkspaceWatcher,
        agentTreeViews,
      )
    }),
    vscode.commands.registerCommand('zhima.deleteSession', async sessionOrId => {
      await deleteHistorySession(
        sessionOrId,
        sessionStore,
        agentTreeViews,
      )
    }),
    vscode.commands.registerCommand('zhima.deleteProject', async projectOrNode => {
      await deleteHistoryProject(
        projectOrNode,
        sessionStore,
        allProjectsTreeView,
      )
    }),
  )

  const fileTreeView = vscode.window.createTreeView('zhima.workspaceFiles', {
    treeDataProvider: filesProvider,
    showCollapseAll: false,
    dragAndDropController: {
      dragMimeTypes: ['text/uri-list', 'text/plain'],
      dropMimeTypes: ['text/uri-list', 'text/plain', 'files'],
      handleDrag(source) {
        const transfer = new vscode.DataTransfer()
        const cwd = getAgentCwd()
        const uris = source
          .filter(
            s =>
              s.resourceUri &&
              (s.contextValue === 'zhimaFile' || s.contextValue === 'zhimaDir'),
          )
          .map(s => s.resourceUri.fsPath)
        if (uris.length && cwd) {
          const refs = toTerminalRefs(uris, cwd)
          transfer.set('text/plain', new vscode.DataTransferItem(refs))
          transfer.set(
            'text/uri-list',
            new vscode.DataTransferItem(uris.join('\r\n')),
          )
        }
        return transfer
      },
      async handleDrop(_target, dataTransfer) {
        const paths = await pathsFromDataTransfer(dataTransfer)
        if (paths.length) await attachToAgentInput(paths)
      },
    },
  })

  context.subscriptions.push(
    fileTreeView,
    vscode.commands.registerCommand('zhima.collapseAllFiles', async () => {
      try {
        await vscode.commands.executeCommand(
          'zhima.workspaceFiles.focus',
        )
      } catch {
        /* ignore */
      }
      await vscode.commands.executeCommand('list.collapseAll')
    }),
  )

  fileTreeView.onDidChangeVisibility(e => {
    if (e.visible) void maybeApplyPlcnextThemeOnSidebar(context)
  })
  // 激活时若侧栏已可见，补一次自动应用
  if (
    currentAgentTreeView.visible ||
    allProjectsTreeView.visible ||
    fileTreeView.visible
  ) {
    void maybeApplyPlcnextThemeOnSidebar(context)
  }

  void applyLayoutOncePerWorkspace(context)
  setupEditorReveal(fileTreeView, filesProvider, context)

  let lastTreeClick = { at: 0, fsPath: '' }
  fileTreeView.onDidChangeSelection(async e => {
    const item = e.selection[0]
    if (!item?.resourceUri) return
    // 仅文件支持双击 @ 附加；文件夹请拖到终端
    if (item.contextValue !== 'zhimaFile') return
    const fsPath = item.resourceUri.fsPath
    const now = Date.now()
    if (lastTreeClick.fsPath === fsPath && now - lastTreeClick.at < 450) {
      await attachToAgentInput([fsPath])
      lastTreeClick = { at: 0, fsPath: '' }
    } else {
      lastTreeClick = { at: now, fsPath }
    }
  })

}

function deactivate() {}

module.exports = { activate, deactivate }
