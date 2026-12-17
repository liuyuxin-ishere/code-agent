'use strict'

const fs = require('fs')
const fsp = require('fs/promises')
const path = require('path')
const os = require('os')

const MAX_SANITIZED_LENGTH = 200

function getClaudeConfigHome() {
  return (process.env.CLAUDE_CONFIG_DIR || path.join(os.homedir(), '.claude')).normalize('NFC')
}

function simpleHash(str) {
  let h = 0
  for (let i = 0; i < str.length; i++) {
    h = (Math.imul(31, h) + str.charCodeAt(i)) | 0
  }
  return Math.abs(h).toString(36)
}

function sanitizePath(name) {
  const sanitized = name.replace(/[^a-zA-Z0-9]/g, '-')
  if (sanitized.length <= MAX_SANITIZED_LENGTH) return sanitized
  const hash = simpleHash(name)
  return `${sanitized.slice(0, MAX_SANITIZED_LENGTH)}-${hash}`
}

function getProjectsDir() {
  return path.join(getClaudeConfigHome(), 'projects')
}

function getProjectDir(projectPath) {
  return path.join(getProjectsDir(), sanitizePath(projectPath))
}

async function findProjectDir(projectPath) {
  const exact = getProjectDir(projectPath)
  try {
    await fsp.readdir(exact)
    return exact
  } catch {
    const sanitized = sanitizePath(projectPath)
    if (sanitized.length <= MAX_SANITIZED_LENGTH) return undefined
    const prefix = sanitized.slice(0, MAX_SANITIZED_LENGTH)
    const projectsDir = getProjectsDir()
    try {
      const dirents = await fsp.readdir(projectsDir, { withFileTypes: true })
      const match = dirents.find(d => d.isDirectory() && d.name.startsWith(`${prefix}-`))
      return match ? path.join(projectsDir, match.name) : undefined
    } catch {
      return undefined
    }
  }
}

function extractJsonStringField(text, key) {
  const patterns = [`"${key}":"`, `"${key}": "`]
  for (const pattern of patterns) {
    const idx = text.indexOf(pattern)
    if (idx < 0) continue
    const valueStart = idx + pattern.length
    let i = valueStart
    while (i < text.length) {
      if (text[i] === '\\') {
        i += 2
        continue
      }
      if (text[i] === '"') {
        return text
          .slice(valueStart, i)
          .replace(/\\n/g, '\n')
          .replace(/\\"/g, '"')
          .replace(/\\\\/g, '\\')
      }
      i++
    }
  }
  return undefined
}

function extractLastJsonStringField(text, key) {
  const patterns = [`"${key}":"`, `"${key}": "`]
  let lastValue
  for (const pattern of patterns) {
    let searchFrom = 0
    while (true) {
      const idx = text.indexOf(pattern, searchFrom)
      if (idx < 0) break
      const valueStart = idx + pattern.length
      let i = valueStart
      while (i < text.length) {
        if (text[i] === '\\') {
          i += 2
          continue
        }
        if (text[i] === '"') {
          lastValue = text
            .slice(valueStart, i)
            .replace(/\\n/g, '\n')
            .replace(/\\"/g, '"')
            .replace(/\\\\/g, '\\')
          break
        }
        i++
      }
      searchFrom = i + 1
    }
  }
  return lastValue
}

function extractFirstPromptFromHead(head) {
  let start = 0
  while (start < head.length) {
    const newlineIdx = head.indexOf('\n', start)
    const line = newlineIdx >= 0 ? head.slice(start, newlineIdx) : head.slice(start)
    start = newlineIdx >= 0 ? newlineIdx + 1 : head.length
    if (!line.includes('"type":"user"') && !line.includes('"type": "user"')) continue
    if (line.includes('"tool_result"')) continue
    try {
      const entry = JSON.parse(line)
      const content = entry?.message?.content
      if (typeof content === 'string' && content.trim()) {
        const t = content.replace(/\s+/g, ' ').trim()
        return t.length > 80 ? `${t.slice(0, 80)}…` : t
      }
    } catch {
      /* skip */
    }
  }
  return ''
}

async function readSessionMeta(filePath, sessionId, projectPath) {
  const st = await fsp.stat(filePath)
  const fd = await fsp.open(filePath, 'r')
  try {
    const headBuf = Buffer.alloc(Math.min(8192, st.size))
    await fd.read(headBuf, 0, headBuf.length, 0)
    const head = headBuf.toString('utf8')
    const tailSize = Math.min(16384, st.size)
    const tailBuf = Buffer.alloc(tailSize)
    await fd.read(tailBuf, 0, tailSize, Math.max(0, st.size - tailSize))
    const tail = tailBuf.toString('utf8')
    const customTitle = extractLastJsonStringField(tail, 'customTitle')
    const firstPrompt = extractFirstPromptFromHead(head)
    const title = customTitle || firstPrompt || sessionId.slice(0, 8)
    const sessionCwd = extractJsonStringField(head, 'cwd')
    const effectiveProjectPath =
      sessionCwd && fs.existsSync(sessionCwd) ? sessionCwd : projectPath
    return {
      sessionId,
      title,
      lastModified: st.mtimeMs,
      filePath,
      projectPath: effectiveProjectPath,
    }
  } finally {
    await fd.close()
  }
}

/**
 * @param {string} workspaceRoot
 * @param {number} [limit]
 */
async function listSessionsForWorkspace(workspaceRoot, limit = 50) {
  const projectDir = await findProjectDir(workspaceRoot)
  if (!projectDir) return []

  let files
  try {
    files = await fsp.readdir(projectDir)
  } catch {
    return []
  }

  const jsonlFiles = files.filter(f => f.endsWith('.jsonl') && f.length > 37)
  const sessions = []
  for (const file of jsonlFiles) {
    const sessionId = file.replace(/\.jsonl$/, '')
    if (!/^[0-9a-f-]{36}$/i.test(sessionId)) continue
    try {
      sessions.push(
        await readSessionMeta(path.join(projectDir, file), sessionId, workspaceRoot),
      )
    } catch {
      /* skip corrupt */
    }
  }

  sessions.sort((a, b) => b.lastModified - a.lastModified)
  return sessions.slice(0, limit)
}

/**
 * 合并工作区 + runnable 两处会话目录（解决 dev 在子目录启动时历史读不到）
 * @param {string[]} lookupPaths
 * @param {number} [limit]
 */
async function listSessionsForLookupPaths(lookupPaths, limit = 100) {
  const byId = new Map()
  for (const root of lookupPaths) {
    const list = await listSessionsForWorkspace(root, limit)
    for (const s of list) {
      const prev = byId.get(s.sessionId)
      if (!prev || s.lastModified > prev.lastModified) {
        byId.set(s.sessionId, s)
      }
    }
  }
  return [...byId.values()]
    .sort((a, b) => b.lastModified - a.lastModified)
    .slice(0, limit)
}

/**
 * 扫描 ~/.claude/projects 下全部会话（跨项目历史）
 * @param {number} [limit]
 */
async function listAllSessions(limit = 150) {
  const projectsDir = getProjectsDir()
  const byId = new Map()

  let dirents
  try {
    dirents = await fsp.readdir(projectsDir, { withFileTypes: true })
  } catch {
    return []
  }

  for (const d of dirents) {
    if (!d.isDirectory()) continue
    const projectDir = path.join(projectsDir, d.name)
    let files
    try {
      files = await fsp.readdir(projectDir)
    } catch {
      continue
    }

    for (const file of files) {
      if (!file.endsWith('.jsonl') || file.length <= 37) continue
      const sessionId = file.replace(/\.jsonl$/, '')
      if (!/^[0-9a-f-]{36}$/i.test(sessionId)) continue
      const filePath = path.join(projectDir, file)
      try {
        const meta = await readSessionMeta(filePath, sessionId, '')
        const prev = byId.get(sessionId)
        if (!prev || meta.lastModified > prev.lastModified) {
          byId.set(sessionId, meta)
        }
      } catch {
        /* skip corrupt */
      }
    }
  }

  return [...byId.values()]
    .sort((a, b) => b.lastModified - a.lastModified)
    .slice(0, limit)
}

/**
 * 删除会话 transcript（.jsonl）及同 ID 子目录（subagents 等）
 * @param {import('./sessionScanner.js').SessionMeta | { sessionId: string, filePath?: string, title?: string }} session
 */
async function deleteSession(session) {
  if (!session?.sessionId) {
    throw new Error('无效的会话')
  }

  const filePath =
    session.filePath ||
    (session.projectPath
      ? path.join(
          (await findProjectDir(session.projectPath)) || '',
          `${session.sessionId}.jsonl`,
        )
      : '')

  if (filePath) {
    try {
      await fsp.unlink(filePath)
    } catch (err) {
      if (err && typeof err === 'object' && 'code' in err && err.code !== 'ENOENT') {
        throw err
      }
    }
  }

  if (filePath) {
    const projectDir = path.dirname(filePath)
    const sessionDir = path.join(projectDir, session.sessionId)
    try {
      await fsp.rm(sessionDir, { recursive: true, force: true })
    } catch (err) {
      if (err && typeof err === 'object' && 'code' in err && err.code !== 'ENOENT') {
        throw err
      }
    }
  }
}

/**
 * 删除某历史项目下的全部对话
 * @param {import('./sessionScanner.js').SessionMeta[]} sessions
 */
async function deleteProjectSessions(sessions) {
  if (!sessions?.length) {
    throw new Error('没有可删除的对话')
  }
  for (const s of sessions) {
    await deleteSession(s)
  }
}

module.exports = {
  listSessionsForWorkspace,
  listSessionsForLookupPaths,
  listAllSessions,
  deleteSession,
  deleteProjectSessions,
  getClaudeConfigHome,
  getProjectsDir,
}
