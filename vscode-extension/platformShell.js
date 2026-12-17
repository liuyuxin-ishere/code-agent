'use strict'

const path = require('path')
const vscode = require('vscode')

/** @typedef {'windows' | 'macos' | 'linux'} PlatformKind */
/** @typedef {'powershell' | 'cmd' | 'bash' | 'unix'} ShellFamily */

function getPlatformKind() {
  if (process.platform === 'win32') return 'windows'
  if (process.platform === 'darwin') return 'macos'
  return 'linux'
}

function getPlatformLabel() {
  switch (getPlatformKind()) {
    case 'windows':
      return 'Windows'
    case 'macos':
      return 'macOS'
    default:
      return 'Linux'
  }
}

function normalizeShellPath(shellPath) {
  return String(shellPath || '')
    .toLowerCase()
    .replace(/\\/g, '/')
}

/**
 * 识别 VS Code 集成终端实际使用的 shell 族，用于生成可执行的命令前缀。
 * Windows 默认 PowerShell（不用 ComSpec/cmd），避免在 PS 5 里生成 `&&`。
 * @param {string} [shellPath] 通常传 vscode.env.shell
 * @returns {ShellFamily}
 */
function detectIntegratedShellKind(shellPath) {
  const shell = normalizeShellPath(shellPath || vscode.env.shell || '')

  if (shell.includes('powershell') || shell.includes('pwsh')) {
    return 'powershell'
  }
  if (
    shell.includes('bash') ||
    shell.includes('git-bash') ||
    shell.includes('/usr/bin/bash')
  ) {
    return 'bash'
  }
  if (shell.includes('cmd.exe') || shell.endsWith('/cmd')) {
    return 'cmd'
  }

  const platform = getPlatformKind()
  if (platform === 'windows') {
    const profile = vscode.workspace
      .getConfiguration('terminal.integrated')
      .get('defaultProfile.windows')
    const profileName =
      typeof profile === 'string' ? profile.toLowerCase() : ''

    if (profileName.includes('powershell') || profileName === 'pwsh') {
      return 'powershell'
    }
    if (profileName.includes('bash') || profileName.includes('git')) {
      return 'bash'
    }
    if (profileName.includes('command prompt') || profileName === 'cmd') {
      return 'cmd'
    }
    if (process.env.MSYSTEM) return 'bash'
    return 'powershell'
  }

  if (platform === 'macos') return 'unix'
  return 'unix'
}

function shellQuote(p, family) {
  const kind = family || detectIntegratedShellKind()
  const text = String(p)

  if (kind === 'powershell') {
    return `'${text.replace(/'/g, "''")}'`
  }
  if (kind === 'cmd') {
    return winCmdQuote(text)
  }
  return `'${text.replace(/'/g, `'\\''`)}'`
}

function winCmdQuote(p) {
  return `"${String(p).replace(/"/g, '""')}"`
}

/** 先切到工作目录再执行命令 */
function shellCdAndRun(cwd, command, shellPath) {
  if (!cwd) return command
  const family = detectIntegratedShellKind(shellPath)

  switch (family) {
    case 'powershell':
      return `Set-Location ${shellQuote(cwd, 'powershell')}; ${command}`
    case 'cmd':
      return `cd /d ${winCmdQuote(cwd)} && ${command}`
    case 'bash':
    case 'unix':
    default:
      return `cd ${shellQuote(cwd, family)} && ${command}`
  }
}

function shellInstallHint(cwd, shellPath) {
  const installCmd = 'bun install'
  return shellCdAndRun(cwd, installCmd, shellPath)
}

/** 各平台常见智码助手 CLI 克隆路径 */
function getDefaultWellKnownRunnablePaths(homeDir) {
  const home = homeDir || require('os').homedir()
  const platform = getPlatformKind()

  if (platform === 'windows') {
    return [
      path.join(home, 'zhima-assistant'),
      path.join(home, 'zhima'),
      path.join(home, 'Documents', 'zhima-assistant'),
      path.join(home, 'Projects', 'zhima-assistant'),
      path.join(home, 'APP', 'zhima-assistant'),
      path.join(home, 'APP', 'zhima'),
      'F:\\APP\\zhima',
      'F:\\APP\\zhima-assistant',
      'f:\\APP\\zhima',
      'f:\\APP\\zhima-assistant',
    ]
  }

  if (platform === 'macos') {
    return [
      path.join(home, 'Documents', 'CustomCC', '智码助手'),
      path.join(home, 'Documents', '智码助手'),
      path.join(home, 'zhima-assistant'),
      path.join(home, 'Projects', '智码助手'),
      path.join(home, 'Projects', 'zhima-assistant'),
    ]
  }

  return [
    path.join(home, 'zhima-assistant'),
    path.join(home, 'Projects', 'zhima-assistant'),
    path.join(home, 'Documents', 'zhima-assistant'),
  ]
}

module.exports = {
  getPlatformKind,
  getPlatformLabel,
  detectIntegratedShellKind,
  shellQuote,
  winCmdQuote,
  shellCdAndRun,
  shellInstallHint,
  getDefaultWellKnownRunnablePaths,
}
