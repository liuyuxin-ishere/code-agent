'use strict'

const fs = require('fs')
const path = require('path')
const os = require('os')
const vscode = require('vscode')
const {
  detectIntegratedShellKind,
  getDefaultWellKnownRunnablePaths,
  shellQuote,
  shellCdAndRun,
  shellInstallHint,
} = require('./platformShell.js')

const SKIP_SEARCH_DIRS = new Set([
  'node_modules',
  '.git',
  'dist',
  'build',
  '.turbo',
  '.cache',
  'coverage',
])

/** 扩展旁的 CLI 根（仅 F5 开发或扩展与仓库同目录时有效） */
let extensionRunnableRoot = null

/** 全局记住的 CLI 根（VSIX 安装后必选或自动探测） */
let storedRunnableRoot = null

/** 用户为对话显式选择的工作目录（优先于 VS Code 工作区） */
let selectedAgentFolder = null

/**
 * @param {string} extensionPath vscode-extension 目录
 */
/**
 * @param {string} extensionPath vscode-extension 目录
 * @param {string} [persistedRunnablePath] 来自 globalState 的路径
 */
function initRunnableDiscovery(extensionPath, persistedRunnablePath) {
  if (persistedRunnablePath && isRunnableRoot(persistedRunnablePath)) {
    storedRunnableRoot = path.resolve(persistedRunnablePath)
  }
  if (!extensionPath) return
  const parent = path.resolve(extensionPath, '..')
  if (isRunnableRoot(parent)) {
    extensionRunnableRoot = parent
  }
}

function setStoredRunnableRoot(dir) {
  storedRunnableRoot =
    dir && isRunnableRoot(dir) ? path.resolve(dir) : null
}

function getStoredRunnableRoot() {
  return storedRunnableRoot
}

/** 本机常见克隆位置（按 Windows / macOS / Linux 自动选择） */
function getWellKnownRunnablePaths() {
  return getDefaultWellKnownRunnablePaths(os.homedir()).filter(
    (p, i, arr) => arr.indexOf(p) === i,
  )
}

function setSelectedAgentFolder(folderPath) {
  selectedAgentFolder = folderPath ? path.resolve(folderPath) : null
}

function getSelectedAgentFolder() {
  return selectedAgentFolder
}

function getDefaultAgentCwd() {
  const editorUri = vscode.window.activeTextEditor?.document?.uri
  if (editorUri?.scheme === 'file') {
    const folder = vscode.workspace.getWorkspaceFolder(editorUri)
    if (folder) return folder.uri.fsPath
  }
  return vscode.workspace.workspaceFolders?.[0]?.uri.fsPath
}

/**
 * 用户实际编码的工作目录：已选文件夹 > VS Code 工作区根
 */
function getAgentCwd() {
  if (selectedAgentFolder) return selectedAgentFolder
  return getDefaultAgentCwd()
}

function isRunnableRoot(dir) {
  return (
    !!dir && fs.existsSync(path.join(dir, 'src', 'dev-entry.ts'))
  )
}

function findRunnableInDir(root) {
  if (!root) return undefined
  const resolved = path.resolve(root)
  if (isRunnableRoot(resolved)) return resolved

  const nestedCandidates = [
    'zhima-assistant',
    '智码助手',
    path.join(
      'civil-engineering-cloud-claude-code-source-v2.1.88',
      '03-claude-code-runnable',
    ),
  ]
  for (const rel of nestedCandidates) {
    const nested = path.join(resolved, rel)
    if (isRunnableRoot(nested)) return nested
  }
  return undefined
}

/**
 * @param {string} root
 * @param {number} maxDepth
 * @param {number} [depth]
 */
function findRunnableShallow(root, maxDepth, depth = 0) {
  if (!root || depth > maxDepth) return undefined
  const direct = findRunnableInDir(root)
  if (direct && isRunnableRoot(direct)) return direct

  let entries
  try {
    entries = fs.readdirSync(root, { withFileTypes: true })
  } catch {
    return undefined
  }

  for (const e of entries) {
    if (!e.isDirectory() || e.name.startsWith('.') || SKIP_SEARCH_DIRS.has(e.name)) {
      continue
    }
    const sub = path.join(root, e.name)
    const inSub = findRunnableInDir(sub)
    if (inSub) return inSub
    const deeper = findRunnableShallow(sub, maxDepth, depth + 1)
    if (deeper) return deeper
  }
  return undefined
}

/**
 * @param {string | undefined} startDir
 * @param {number} [maxSteps]
 */
function findRunnableWalkingUp(startDir, maxSteps = 10) {
  if (!startDir) return undefined
  let dir = path.resolve(startDir)
  for (let i = 0; i < maxSteps; i++) {
    const found = findRunnableInDir(dir)
    if (found) return found
    const parent = path.dirname(dir)
    if (parent === dir) break
    dir = parent
  }
  return undefined
}

function getConfiguredRunnableRoot() {
  const raw = vscode.workspace.getConfiguration('zhima').get('runnablePath')
  if (typeof raw !== 'string' || !raw.trim()) return undefined
  const resolved = path.resolve(raw.trim())
  return isRunnableRoot(resolved) ? resolved : undefined
}

/**
 * 智码助手 CLI 源码根目录（含 package.json / dev-entry）
 * 对话目录可与 runnable 所在目录不同
 */
function getRunnableRoot() {
  const configured = getConfiguredRunnableRoot()
  if (configured) return configured

  if (storedRunnableRoot) return storedRunnableRoot

  if (extensionRunnableRoot) return extensionRunnableRoot

  for (const folder of vscode.workspace.workspaceFolders || []) {
    const root = folder.uri.fsPath
    const found =
      findRunnableInDir(root) ||
      findRunnableShallow(root, 5) ||
      findRunnableWalkingUp(root)
    if (found) return found
  }

  for (const start of [getAgentCwd(), getDefaultAgentCwd()]) {
    const found =
      findRunnableInDir(start) ||
      findRunnableShallow(start, 4) ||
      findRunnableWalkingUp(start)
    if (found) return found
  }

  for (const candidate of getWellKnownRunnablePaths()) {
    if (isRunnableRoot(candidate)) return candidate
  }

  return undefined
}

function getRunnableRootHint() {
  if (storedRunnableRoot) {
    return `已配置 CLI 路径：${storedRunnableRoot}`
  }
  if (extensionRunnableRoot) {
    return `已探测到扩展旁 CLI：${extensionRunnableRoot}`
  }
  return (
    '请任选其一：\n' +
    '1. 命令面板 →「智码助手: 设置 CLI 路径」→ 选含 src/dev-entry.ts 的目录（如 …/智码助手）\n' +
    '2. 设置 zhima.runnablePath 为上述目录\n' +
    '3. 用 VS Code 打开智码助手仓库根目录，并确保已 bun install'
  )
}

function hasRunnableDependencies(runnableRoot) {
  return (
    !!runnableRoot &&
    fs.existsSync(path.join(runnableRoot, 'node_modules', 'commander', 'package.json'))
  )
}

/** CLI 会话可能落在这些路径的 ~/.claude/projects/<hash> 下 */
function getSessionLookupPaths() {
  const agent = getAgentCwd()
  const runnable = getRunnableRoot()
  const paths = []
  if (agent) paths.push(agent)
  if (runnable && agent && path.resolve(runnable) !== path.resolve(agent)) {
    paths.push(runnable)
  }
  return [...new Set(paths.map(p => path.resolve(p)))]
}

/** 智码助手仓库内的 Kimi API 配置（业务目录如 测试 下通常没有 .claude） */
function getCliSettingsPath() {
  const runnable = getRunnableRoot()
  if (!runnable) return undefined
  const settingsPath = path.join(runnable, '.claude', 'settings.local.json')
  return fs.existsSync(settingsPath) ? settingsPath : undefined
}

/** 团队共享配置（插件、市场等，不含密钥） */
function getProjectSettingsPath() {
  const runnable = getRunnableRoot()
  if (!runnable) return undefined
  const settingsPath = path.join(runnable, '.claude', 'settings.json')
  return fs.existsSync(settingsPath) ? settingsPath : undefined
}

/** 内置 Superpowers 插件目录（vendor/superpowers，由 postinstall 拉取） */
function getBundledSuperpowersDir() {
  const runnable = getRunnableRoot()
  if (!runnable) return undefined
  const dir = path.join(runnable, 'vendor', 'superpowers')
  const manifest = path.join(dir, '.claude-plugin', 'plugin.json')
  return fs.existsSync(manifest) ? dir : undefined
}

/**
 * 在用户选定的工作目录下启动 CLI（会话写入 ~/.claude/projects 依赖 process.cwd）。
 * 业务目录无 .claude 时通过 --settings 加载智码助手仓库中的 API Key。
 * @param {string} [extraCliArgs] 例如 '--resume uuid'
 */
function buildDevCommand(extraCliArgs = '') {
  const runnable = getRunnableRoot()
  if (!runnable) return null
  const entry = path.join(runnable, 'src', 'dev-entry.ts')
  const family = detectIntegratedShellKind()
  const parts = [`bun ${shellQuote(entry, family)}`]
  const projectSettingsPath = getProjectSettingsPath()
  if (projectSettingsPath) {
    parts.push(`--settings ${shellQuote(projectSettingsPath, family)}`)
  }
  const settingsPath = getCliSettingsPath()
  if (settingsPath) {
    parts.push(`--settings ${shellQuote(settingsPath, family)}`)
  }
  const pluginDir = getBundledSuperpowersDir()
  if (pluginDir) {
    parts.push(`--plugin-dir ${shellQuote(pluginDir, family)}`)
  }
  if (extraCliArgs) {
    parts.push(extraCliArgs)
  }
  return parts.join(' ')
}

function shortenPath(fullPath, maxLen = 48) {
  if (!fullPath || fullPath.length <= maxLen) return fullPath || ''
  const home = process.env.HOME || process.env.USERPROFILE || ''
  if (home && fullPath.startsWith(home)) {
    const shortened = '~' + fullPath.slice(home.length)
    if (shortened.length <= maxLen) return shortened
  }
  return '…' + fullPath.slice(-(maxLen - 1))
}

function formatRelativeTime(ms) {
  const diff = Date.now() - ms
  const min = 60 * 1000
  const hour = 60 * min
  const day = 24 * hour
  if (diff < min) return '刚刚'
  if (diff < hour) return `${Math.floor(diff / min)} 分钟前`
  if (diff < day) return `${Math.floor(diff / hour)} 小时前`
  if (diff < 7 * day) return `${Math.floor(diff / day)} 天前`
  return new Date(ms).toLocaleString('zh-CN', {
    month: 'short',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  })
}

function toAgentFileRefs(paths, cwd) {
  return paths
    .map(p => {
      const rel = path.relative(cwd, p).replace(/\\/g, '/')
      const ref = !rel.startsWith('..') && rel.length > 0 ? rel : p
      return `@${ref}`
    })
    .join(' ')
}

/**
 * 写入终端：文件用 @相对路径，文件夹用引号包裹的路径（便于 cd / 引用目录）
 * @param {string[]} paths
 * @param {string} cwd
 */
function toTerminalRefs(paths, cwd) {
  return paths
    .map(p => {
      const abs = path.resolve(p)
      const rel = path.relative(cwd, abs).replace(/\\/g, '/')
      const display = !rel.startsWith('..') && rel.length > 0 ? rel : abs
      let isDir = false
      try {
        isDir = fs.statSync(abs).isDirectory()
      } catch {
        isDir = false
      }
      if (isDir) {
        const withSlash = display.endsWith('/') ? display : `${display}/`
        return shellQuote(withSlash, detectIntegratedShellKind())
      }
      const ref = display
      return `@${ref}`
    })
    .join(' ')
}

module.exports = {
  initRunnableDiscovery,
  isRunnableRoot,
  setStoredRunnableRoot,
  getStoredRunnableRoot,
  getWellKnownRunnablePaths,
  getAgentCwd,
  getDefaultAgentCwd,
  getSelectedAgentFolder,
  setSelectedAgentFolder,
  getRunnableRoot,
  getRunnableRootHint,
  hasRunnableDependencies,
  getSessionLookupPaths,
  getCliSettingsPath,
  getProjectSettingsPath,
  getBundledSuperpowersDir,
  buildDevCommand,
  shellQuote,
  shellCdAndRun,
  shellInstallHint,
  shortenPath,
  formatRelativeTime,
  toAgentFileRefs,
  toTerminalRefs,
}
