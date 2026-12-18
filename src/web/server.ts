import { runAgentTurn } from './agent'
import { createWorkbench } from './http'
import { openWorkspace } from './workspace'

const cwd = process.cwd()
const port = Number(process.env.ZHIMA_WEB_PORT ?? '4173')
if (!Number.isInteger(port) || port < 0 || port > 65_535) {
  throw new Error('ZHIMA_WEB_PORT 必须是 0 至 65535 的整数。')
}

const handle = createWorkbench(await openWorkspace(cwd), turn => runAgentTurn(turn, { cwd }))
const server = Bun.serve({
  hostname: '127.0.0.1',
  port,
  idleTimeout: 150,
  maxRequestBodySize: 128 * 1024,
  fetch(request, server) {
    if (request.headers.get('host') !== server.url.host) {
      return new Response('无效的工作台地址。', { status: 403 })
    }
    return handle(request)
  },
})

console.log(`智码助手 Web 工作台：${server.url}`)
