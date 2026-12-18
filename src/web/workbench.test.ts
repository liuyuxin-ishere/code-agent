import { afterEach, beforeEach, expect, spyOn, test } from 'bun:test'
import * as fs from 'node:fs/promises'
import { mkdtemp, mkdir, rm, symlink, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { createWorkbench } from './http'
import { openWorkspace } from './workspace'

let fixture: string
let root: string

beforeEach(async () => {
  fixture = await mkdtemp(join(tmpdir(), 'zhima-web-'))
  root = join(fixture, 'project')
  await Promise.all(['src', '.claude', 'node_modules'].map(dir =>
    mkdir(join(root, dir), { recursive: true }),
  ))
  await Promise.all([
    writeFile(join(root, 'README.md'), '# 智码\n'),
    writeFile(join(root, 'src', '工作台.ts'), 'export const name = "智码"\r\n'),
    writeFile(join(root, 'src', 'binary.bin'), Buffer.from([0, 1, 2])),
    writeFile(join(root, 'src', 'large.txt'), Buffer.alloc(300_000, 'x')),
    writeFile(join(root, '.claude', 'settings.local.json'), '{}'),
    writeFile(join(fixture, 'outside.txt'), 'outside'),
  ])
})

afterEach(async () => {
  await rm(fixture, { recursive: true, force: true })
})

const origin = 'http://127.0.0.1:4173'
const agentResult = { sessionId: '4c4a31aa-dfc5-47e0-91a6-251a38227625', text: '真实回复' }

test('rejects file and chat requests from a tab bound to a previous workspace', async () => {
  const projectA = await openWorkspace(root)
  let agentCalls = 0
  const projectB = createWorkbench(await openWorkspace(fixture), async () => {
    agentCalls++
    return agentResult
  })
  const headers = { 'x-zhima-workspace': projectA.id, 'content-type': 'application/json' }
  for (const route of ['/api/tree?path=project', '/api/file?path=outside.txt', '/api/chat']) {
    const request = new Request(`${origin}${route}`, route === '/api/chat'
      ? { method: 'POST', headers, body: JSON.stringify({ threadId: crypto.randomUUID(), prompt: 'A' }) }
      : { headers })
    const response = await projectB(request)
    expect(response.status).toBe(409)
    expect(await response.json()).toMatchObject({ error: expect.stringContaining('刷新') })
  }
  expect(agentCalls).toBe(0)
  expect((await projectB(new Request(`${origin}/api/file?path=outside.txt`))).status).toBe(409)
  expect((await projectB(new Request(`${origin}/api/tree`))).status).toBe(200)
})

test('lists real directories first and reads UTF-8 code through the HTTP API', async () => {
  const workspace = await openWorkspace(root)
  const handle = createWorkbench(workspace, async () => agentResult)
  const tree = await handle(new Request(`${origin}/api/tree`))
  expect(await tree.json()).toMatchObject({
    name: 'project',
    entries: [
      { name: 'src', path: 'src', kind: 'directory' },
      { name: 'README.md', path: 'README.md', kind: 'file' },
    ],
  })
  const code = await handle(new Request(`${origin}/api/file?path=src/${encodeURIComponent('工作台.ts')}`, {
    headers: { 'x-zhima-workspace': workspace.id },
  }))
  expect(await code.json()).toEqual({
    path: 'src/工作台.ts',
    content: 'export const name = "智码"\r\n',
  })
})

test('rejects disallowed paths and files the preview cannot display', async () => {
  await symlink(fixture, join(root, 'linked'), process.platform === 'win32' ? 'junction' : 'dir')
  const workspace = await openWorkspace(root)
  const handle = createWorkbench(workspace, async () => agentResult)
  for (const [path, status] of [
    ['../outside.txt', 400], ['src\\..\\README.md', 400], ['C:outside.txt', 400],
    ['.claude/settings.local.json', 400], ['linked/outside.txt', 404],
    ['missing.txt', 404], ['src/binary.bin', 415], ['src/large.txt', 413],
  ] as const) {
    const response = await handle(new Request(`${origin}/api/file?path=${encodeURIComponent(path)}`, {
      headers: { 'x-zhima-workspace': workspace.id },
    }))
    expect(response.status).toBe(status)
    expect(await response.json()).toHaveProperty('error')
  }
})

test('does not preview a different file substituted during a read', async () => {
  const workspace = await openWorkspace(root)
  const original = join(root, 'README.md')
  const replacement = join(root, 'replacement.md')
  await writeFile(replacement, '# 另一个文件')
  const open = fs.open
  const substitute = spyOn(fs, 'open').mockImplementation(async (...args) => {
    await fs.rename(original, join(root, 'old.md'))
    await fs.rename(replacement, original)
    return open(...args)
  })
  try {
    await expect(workspace.read('README.md')).rejects.toMatchObject({ status: 409 })
    expect(substitute).toHaveBeenCalledTimes(1)
  } finally {
    substitute.mockRestore()
  }
})

test('serves the workbench with correctly ordered landmarks and script and style assets', async () => {
  const handle = createWorkbench(await openWorkspace(root), async () => agentResult)
  const response = await handle(new Request(origin))
  const html = await response.text()
  expect(response.status).toBe(200)
  expect(response.headers.get('content-type')).toContain('text/html')
  const landmarkIds = ['id="workspace-pane"', 'id="sessions"', 'id="file-tree"', 'id="chat-pane"', 'id="code-pane"']
  let position = -1
  for (const id of landmarkIds) {
    expect(html.indexOf(id)).toBeGreaterThan(position)
    position = html.indexOf(id)
  }
  for (const [asset, type] of [['workbench.css', 'text/css'], ['workbench.js', 'javascript'], ['session-store.js', 'javascript']]) {
    const response = await handle(new Request(`${origin}/${asset}`))
    expect(response.status).toBe(200)
    expect(response.headers.get('content-type')).toContain(type)
  }
})

test('accepts same-origin JSON turns, rejects invalid turns and isolates duplicate in-flight work', async () => {
  const calls: unknown[] = []
  const gate = Promise.withResolvers<typeof agentResult>()
  const started = Promise.withResolvers<void>()
  const workspace = await openWorkspace(root)
  const handle = createWorkbench(workspace, async turn => {
    calls.push(turn)
    if (turn.prompt === 'first') {
      started.resolve()
      return gate.promise
    }
    return agentResult
  })
  const send = (payload: object, from = origin) => handle(new Request(`${origin}/api/chat`, {
    method: 'POST',
    headers: { origin: from, 'content-type': 'application/json', 'x-zhima-workspace': workspace.id },
    body: JSON.stringify(payload),
  }))
  const threadId = crypto.randomUUID()
  expect((await send({ threadId, prompt: ' ' })).status).toBe(400)
  expect((await send({ threadId, prompt: 'yes' }, 'https://other.invalid')).status).toBe(403)
  const first = send({ threadId, prompt: ' first ' })
  await started.promise
  expect((await send({ threadId, prompt: 'duplicate' })).status).toBe(409)
  expect((await send({ threadId: crypto.randomUUID(), prompt: 'other' })).status).toBe(200)
  gate.resolve(agentResult)
  expect(await (await first).json()).toEqual(agentResult)
  expect((await send({ threadId, prompt: 'continue', sessionId: agentResult.sessionId })).status).toBe(200)
  expect(calls.at(-1)).toEqual({ prompt: 'continue', sessionId: agentResult.sessionId })
})

test('returns a retryable error and unlocks the conversation after an Agent failure', async () => {
  let attempts = 0
  const workspace = await openWorkspace(root)
  const handle = createWorkbench(workspace, async () => {
    if (++attempts === 1) throw new Error('model access failed')
    return agentResult
  })
  const body = JSON.stringify({ threadId: crypto.randomUUID(), prompt: '你好' })
  const send = () => handle(new Request(`${origin}/api/chat`, {
    method: 'POST', headers: { 'content-type': 'application/json', 'x-zhima-workspace': workspace.id }, body,
  }))
  const error = await send()
  expect(error.status).toBe(502)
  expect(await error.json()).toHaveProperty('error')
  expect(await (await send()).json()).toEqual(agentResult)
})
