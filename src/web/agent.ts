import { query, type Query, type SDKResultMessage, type SettingSource } from '@anthropic-ai/claude-agent-sdk'
import { spawn } from 'node:child_process'
import { randomUUID } from 'node:crypto'

export type AgentTurn = { prompt: string; sessionId?: string }
export type AgentResult = { sessionId: string; text: string }

export const isSessionId = (value: unknown): value is string =>
  typeof value === 'string' && /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(value)

export class AgentError extends Error {}

export async function runAgentTurn(turn: AgentTurn, options: {
  cwd: string
  // An explicit environment replaces the inherited environment (including dotenv).
  env?: Record<string, string | undefined>
  settingSources?: SettingSource[]
}): Promise<AgentResult> {
  const abortController = new AbortController()
  const timeout = setTimeout(() => abortController.abort(), 120_000)
  let execution: Query | undefined
  let processClosed: Promise<void> | undefined
  let response: SDKResultMessage | undefined
  let stderr = ''
  let assistantError = ''
  let processError = ''
  try {
    // The restored CLI fails to load its print entrypoint. Use the working CLI bundled with the SDK.
    execution = query({
      prompt: turn.prompt,
      options: {
        cwd: options.cwd,
        env: { ...(options.env ?? process.env) },
        executable: 'bun',
        executableArgs: options.env ? ['--no-env-file'] : undefined,
        // Bun may have been started by absolute path and not be on PATH.
        spawnClaudeCodeProcess: ({ command, args, ...spawnOptions }) => {
          const child = spawn(command === 'bun' ? process.execPath : command, args, {
            ...spawnOptions, stdio: 'pipe', windowsHide: true,
          })
          processClosed = new Promise(resolve => child.once('close', () => resolve()))
          return child
        },
        tools: ['Read', 'Glob', 'Grep'],
        permissionMode: 'dontAsk',
        strictMcpConfig: true,
        settings: { disableAllHooks: true },
        settingSources: options.settingSources ?? ['user', 'project', 'local'],
        systemPrompt: { type: 'preset', preset: 'claude_code' },
        abortController,
        stderr: data => { stderr = (stderr + data).slice(-4096) },
        ...(turn.sessionId ? { resume: turn.sessionId } : { sessionId: randomUUID() }),
      },
    })
    for await (const message of execution) {
      if (message.type === 'assistant' && message.error) assistantError = message.error
      if (message.type === 'result') response = message
    }

    if (response?.subtype === 'success' && !response.is_error
        && isSessionId(response.session_id) && response.result.trim()) {
      return { sessionId: response.session_id, text: response.result }
    }
  } catch (error) {
    processError = error instanceof Error ? error.message : ''
  } finally {
    try {
      execution?.close()
      // On Windows a live child can still hold its workspace directory open.
      await processClosed
    } finally {
      clearTimeout(timeout)
    }
  }

  if (abortController.signal.aborted) throw new AgentError('Agent 响应超时，请重试。')
  const resultError = response && (response.subtype === 'success' ? response.result : response.errors.join('\n'))
  const diagnostic = [assistantError, processError, resultError, stderr].join('\n')
  if (/\b401\b|invalid.{0,10}(?:api.?key|token)|not logged in|authentication|no credentials/i.test(diagnostic)) {
    throw new AgentError('模型认证未通过，请检查智码助手的模型配置。')
  }
  if (/\b429\b|rate[ _]limit/i.test(diagnostic)) throw new AgentError('模型请求受限，请稍后重试。')
  if (/no conversation found|session not found/i.test(diagnostic)) {
    throw new AgentError('此 Agent 会话无法恢复，请新建对话。')
  }
  throw new AgentError('Agent 未能完成回复，请检查 CLI 和模型配置后重试。')
}
