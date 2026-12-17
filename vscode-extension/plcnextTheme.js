'use strict'

const vscode = require('vscode')

const THEME_ID = 'zhima-plcnext-engineer-light'
const PREV_THEME_KEY = 'zhima.previousColorTheme'
const APPLIED_KEY = 'zhima.plcnextThemeApplied'

function isCursorHost() {
  const name = String(vscode.env.appName || '').toLowerCase()
  return name.includes('cursor')
}

function isPlcnextThemeEnabled() {
  return vscode.workspace.getConfiguration('zhima').get('plcnextTheme.enabled', true)
}

function getCurrentTheme() {
  return vscode.workspace.getConfiguration('workbench').get('colorTheme')
}

/**
 * @param {vscode.ExtensionContext} context
 * @param {{ force?: boolean, quiet?: boolean }} [options]
 */
async function applyPlcnextTheme(context, options = {}) {
  const { force = false, quiet = false } = options

  if (isCursorHost()) {
    if (!quiet) {
      void vscode.window.showInformationMessage('当前为 Cursor，已跳过 PLCnext 配色（仅 VS Code 生效）。')
    }
    return false
  }

  if (!force && !isPlcnextThemeEnabled()) return false

  const workbench = vscode.workspace.getConfiguration('workbench')
  const current = getCurrentTheme()

  if (current === THEME_ID) {
    await context.globalState.update(APPLIED_KEY, true)
    return true
  }

  // 只在首次切走前记住原主题，避免覆盖
  if (!context.globalState.get(PREV_THEME_KEY)) {
    await context.globalState.update(PREV_THEME_KEY, current)
  }

  await workbench.update('colorTheme', THEME_ID, vscode.ConfigurationTarget.Global)
  await context.globalState.update(APPLIED_KEY, true)

  if (!quiet) {
    void vscode.window.showInformationMessage('已应用 PLCnext Engineer 配色。可用「智码助手: 恢复原配色」还原。')
  }
  return true
}

/**
 * 侧栏可见时自动应用（仅一次，直到手动恢复）
 * @param {vscode.ExtensionContext} context
 */
async function maybeApplyPlcnextThemeOnSidebar(context) {
  if (isCursorHost()) return
  if (!isPlcnextThemeEnabled()) return
  if (context.globalState.get(APPLIED_KEY) === true) return
  await applyPlcnextTheme(context, { quiet: true })
}

/**
 * @param {vscode.ExtensionContext} context
 */
async function restorePreviousTheme(context) {
  if (isCursorHost()) {
    void vscode.window.showInformationMessage('当前为 Cursor，无 VS Code 配色可恢复。')
    return false
  }

  const prev = context.globalState.get(PREV_THEME_KEY)
  const workbench = vscode.workspace.getConfiguration('workbench')

  if (!prev) {
    void vscode.window.showWarningMessage('没有已保存的原配色记录。')
    await context.globalState.update(APPLIED_KEY, false)
    return false
  }

  await workbench.update('colorTheme', prev, vscode.ConfigurationTarget.Global)
  await context.globalState.update(APPLIED_KEY, false)
  await context.globalState.update(PREV_THEME_KEY, undefined)
  void vscode.window.showInformationMessage(`已恢复配色：${prev}`)
  return true
}

module.exports = {
  THEME_ID,
  isCursorHost,
  applyPlcnextTheme,
  maybeApplyPlcnextThemeOnSidebar,
  restorePreviousTheme,
}
