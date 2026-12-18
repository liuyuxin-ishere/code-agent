import { fileURLToPath } from 'node:url'
import { AgentError, isSessionId, type AgentResult, type AgentTurn } from './agent'
import { WorkspaceError, type Workspace } from './workspace'

const assets = new Map<string, readonly [string, string]>([
  ['/', ['index.html', 'text/html; charset=utf-8']],
  ['/workbench.css', ['workbench.css', 'text/css; charset=utf-8']],
  ['/workbench.js', ['workbench.js', 'text/javascript; charset=utf-8']],
  ['/session-store.js', ['session-store.js', 'text/javascript; charset=utf-8']],
])

const headers = {
  'Cache-Control': 'no-store',
  'X-Content-Type-Options': 'nosniff',
  'Content-Security-Policy': "default-src 'self'; style-src 'self' 'unsafe-inline'; frame-ancestors 'none'; base-uri 'none'",
}
const json = (body: object, status = 200) => Response.json(body, { status, headers })
const error = (message: string, status: number) => json({ error: message }, status)

export function createWorkbench(workspace: Workspace, runAgent: (turn: AgentTurn) => Promise<AgentResult>) {
  const active = new Set<string>()
  return async (request: Request): Promise<Response> => {
    const url = new URL(request.url)
    if (request.headers.has('origin') && request.headers.get('origin') !== url.origin) {
      return error('不允许从其他站点访问此工作区。', 403)
    }

    try {
      const path = url.searchParams.get('path') ?? ''
      const expected = request.headers.get('x-zhima-workspace')
      const discovery = request.method === 'GET' && url.pathname === '/api/tree' && !path && expected === null
      if (url.pathname.startsWith('/api/') && !discovery && expected !== workspace.id) {
        return error('此页面的工作区已变化，请刷新页面。', 409)
      }
      if (request.method === 'GET') {
        if (url.pathname === '/api/tree') return json(await workspace.list(path))
        if (url.pathname === '/api/file') return json(await workspace.read(path))
        const asset = assets.get(url.pathname)
        if (asset) {
          const [name, contentType] = asset
          const file = Bun.file(fileURLToPath(new URL(`public/${name}`, import.meta.url)))
          if (await file.exists()) return new Response(file, { headers: { ...headers, 'Content-Type': contentType } })
        }
      }

      if (request.method === 'POST' && url.pathname === '/api/chat') {
        if (request.headers.get('content-type')?.split(';')[0]?.trim() !== 'application/json') {
          return error('请求必须使用 JSON。', 415)
        }
        const payload = await request.json().catch(() => null)
        const { threadId, sessionId, prompt } = payload ?? {}
        if (!isSessionId(threadId) || (sessionId !== undefined && !isSessionId(sessionId))
            || typeof prompt !== 'string' || !prompt.trim() || prompt.length > 16_000) {
          return error('请输入 1 至 16000 个字符，或新建一个有效会话。', 400)
        }
        const key = sessionId ?? threadId
        if (active.has(key)) return error('此会话正在等待回复。', 409)
        active.add(key)
        try {
          return json(await runAgent({ prompt: prompt.trim(), sessionId }))
        } catch (cause) {
          return error(cause instanceof AgentError ? cause.message : 'Agent 暂不可用，请重试。', 502)
        } finally {
          active.delete(key)
        }
      }
      return error('找不到请求的页面。', 404)
    } catch (cause) {
      if (cause instanceof WorkspaceError) return error(cause.message, cause.status)
      return error('无法完成工作区请求，请重试。', 500)
    }
  }
}
