import { expect, test } from 'bun:test'
import { randomUUID } from 'node:crypto'
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { setTimeout as delay } from 'node:timers/promises'
import { AgentError, isSessionId, runAgentTurn } from './agent'
import { createWorkbench } from './http'
import { openWorkspace } from './workspace'

type ApiMessage = {
  role: 'user' | 'assistant'
  content: string | { type: string; text?: string }[]
}

async function removeFixture(path: string) {
  // Windows can briefly retain handles after the SDK subprocess ends.
  for (let attempt = 0; ; attempt++) {
    try {
      await rm(path, { recursive: true, force: true })
      return
    } catch (error) {
      const code = (error as NodeJS.ErrnoException).code
      if (attempt === 5 || (code !== 'EBUSY' && code !== 'EPERM')) throw error
      await delay(200)
    }
  }
}

async function localAnthropic(status = 200) {
  const configDir = await mkdtemp(join(tmpdir(), 'zhima-agent-test-'))
  const requests: {
    messages: ApiMessage[]
    apiKey: string | null
    model: string
    tools: { name: string }[]
  }[] = []
  const upstream = Bun.serve({
    hostname: '127.0.0.1',
    port: 0,
    async fetch(request) {
      const { pathname } = new URL(request.url)
      if (pathname === '/v1/messages/count_tokens') {
        return Response.json({ input_tokens: 40 })
      }
      if (request.method !== 'POST' || pathname !== '/v1/messages') {
        return new Response('Not found', { status: 404 })
      }
      const body = await request.json() as {
        messages: ApiMessage[]; model: string; stream?: boolean; tools?: { name: string }[]
      }
      requests.push({
        messages: body.messages, apiKey: request.headers.get('x-api-key'),
        model: body.model, tools: body.tools ?? [],
      })
      if (status === 401) {
        return Response.json({
          type: 'error',
          error: { type: 'authentication_error', message: 'invalid x-api-key' },
        }, { status })
      }

      const isFollowup = JSON.stringify(body.messages).includes('second-web-message')
      const text = isFollowup ? '第二轮回复' : '第一轮回复'
      const message = {
        id: `msg_${randomUUID()}`,
        type: 'message',
        role: 'assistant',
        model: body.model,
        content: [],
        stop_reason: null,
        stop_sequence: null,
        usage: { input_tokens: 40, output_tokens: 1 },
      }
      if (!body.stream) {
        return Response.json({ ...message, content: [{ type: 'text', text }], stop_reason: 'end_turn' })
      }
      const events = [
        { type: 'message_start', message },
        { type: 'content_block_start', index: 0, content_block: { type: 'text', text: '' } },
        { type: 'content_block_delta', index: 0, delta: { type: 'text_delta', text } },
        { type: 'content_block_stop', index: 0 },
        { type: 'message_delta', delta: { stop_reason: 'end_turn', stop_sequence: null }, usage: { output_tokens: 5 } },
        { type: 'message_stop' },
      ]
      return new Response(events.map(event =>
        `event: ${event.type}\ndata: ${JSON.stringify(event)}\n\n`,
      ).join(''), { headers: { 'content-type': 'text/event-stream' } })
    },
  })

  const env = {
    // Keep platform/runtime discovery without inheriting keys, provider overrides or proxies.
    ...Object.fromEntries(Object.entries(process.env).filter(([key, value]) => value !== undefined
      && /^(path|systemroot|windir|comspec|pathext|temp|tmp|localappdata|appdata)$/i.test(key))),
    HOME: configDir,
    USERPROFILE: configDir,
    CLAUDE_CONFIG_DIR: configDir,
    ANTHROPIC_BASE_URL: upstream.url.origin,
    ANTHROPIC_API_KEY: 'test-key-not-a-credential',
    ANTHROPIC_MODEL: 'claude-sonnet-4-6',
    CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC: '1',
    CLAUDE_CODE_MAX_RETRIES: '0',
    DISABLE_AUTOUPDATER: '1',
    HTTP_PROXY: upstream.url.origin,
    HTTPS_PROXY: upstream.url.origin,
    NO_PROXY: '127.0.0.1',
  }
  return {
    requests,
    options: { cwd: process.cwd(), env, settingSources: [] },
    async close() {
      upstream.stop(true)
      await removeFixture(configDir)
    },
  }
}

function messageText(messages: ApiMessage[]) {
  return messages.flatMap(({ role, content }) => (
    typeof content === 'string' ? [content] : content.flatMap(block => block.text ?? [])
  ).map(text => ({ role, text })))
}

test('the real CLI sends the prompt and restores both prior messages through a local endpoint', async () => {
  const { requests, options, close } = await localAnthropic()
  try {
    const first = await runAgentTurn({ prompt: '- first-web-message' }, options)
    expect(first.text).toBe('第一轮回复')
    expect(isSessionId(first.sessionId)).toBe(true)

    const firstRequest = requests.find(({ messages }) => JSON.stringify(messages).includes('first-web-message'))
    expect(firstRequest?.apiKey).toBe('test-key-not-a-credential')
    expect(messageText(firstRequest?.messages ?? [])).toContainEqual({ role: 'user', text: '- first-web-message' })

    const second = await runAgentTurn({ sessionId: first.sessionId, prompt: 'second-web-message' }, options)
    expect(second).toEqual({ sessionId: first.sessionId, text: '第二轮回复' })

    const followup = requests.find(({ messages }) => JSON.stringify(messages).includes('second-web-message'))
    expect(messageText(followup?.messages ?? []).slice(-3)).toEqual([
      { role: 'user', text: '- first-web-message' },
      { role: 'assistant', text: '第一轮回复' },
      { role: 'user', text: 'second-web-message' },
    ])
  } finally {
    await close()
  }
}, 25_000)

test('the adapter reports an authentication error from the local endpoint', async () => {
  const { requests, options, close } = await localAnthropic(401)
  try {
    await expect(runAgentTurn({ prompt: 'authentication-error' }, options))
      .rejects.toEqual(new AgentError('模型认证未通过，请检查智码助手的模型配置。'))
    expect(requests.some(({ apiKey }) => apiKey === 'test-key-not-a-credential')).toBe(true)
  } finally {
    await close()
  }
}, 25_000)

test('the adapter reports a missing transcript without calling the endpoint', async () => {
  const { requests, options, close } = await localAnthropic()
  try {
    await expect(runAgentTurn({ sessionId: randomUUID(), prompt: 'missing-session' }, options))
      .rejects.toEqual(new AgentError('此 Agent 会话无法恢复，请新建对话。'))
    expect(requests).toHaveLength(0)
  } finally {
    await close()
  }
}, 25_000)

test('the chat route uses local model settings and exposes only read tools', async () => {
  const { requests, options, close } = await localAnthropic()
  const cwd = await mkdtemp(join(tmpdir(), 'zhima-project-test-'))
  try {
    await mkdir(join(cwd, '.claude'))
    const env: Record<string, string | undefined> = { ...options.env }
    const model = env.ANTHROPIC_MODEL
    delete env.ANTHROPIC_API_KEY
    delete env.ANTHROPIC_MODEL
    await writeFile(join(cwd, '.claude', 'settings.local.json'), JSON.stringify({
      env: { ANTHROPIC_API_KEY: 'workspace-config-test-key', ANTHROPIC_MODEL: model },
    }))
    // Keep the fake endpoint in the environment so this test never reaches a remote provider.
    const workspace = await openWorkspace(cwd)
    const handle = createWorkbench(workspace, turn => runAgentTurn(turn, { cwd, env }))
    const response = await handle(new Request('http://127.0.0.1:4173/api/chat', {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'x-zhima-workspace': workspace.id },
      body: JSON.stringify({ threadId: randomUUID(), prompt: 'first-web-message' }),
    }))
    expect(await response.json()).toMatchObject({ text: '第一轮回复' })
    expect(response.status).toBe(200)
    const matching = requests.find(({ messages }) => JSON.stringify(messages).includes('first-web-message'))
    expect(matching?.apiKey).toBe('workspace-config-test-key')
    expect(matching?.model).toBe(model)
    expect(matching?.tools.map(tool => tool.name).sort()).toEqual(['Glob', 'Grep', 'Read'])
  } finally {
    try {
      await close()
    } finally {
      await removeFixture(cwd)
    }
  }
}, 25_000)
