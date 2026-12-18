import { createHash } from 'node:crypto'
import { constants, type BigIntStats } from 'node:fs'
import { lstat, open, readdir, readlink, realpath, type FileHandle } from 'node:fs/promises'
import { basename, isAbsolute, join, relative, sep } from 'node:path'

const previewLimit = 256 * 1024
const excluded = new Set(['node_modules', 'dist', 'build', 'coverage'])

export class WorkspaceError extends Error {
  constructor(readonly status: number, message: string) {
    super(message)
  }
}

function visible(part: string) {
  return part.length > 0 && !part.startsWith('.') && !/[\\:\u0000]/.test(part)
    && !/[. ]$/.test(part) && !excluded.has(part.toLowerCase())
}

function sameObject(a: BigIntStats, b: BigIntStats) {
  return a.dev === b.dev && a.ino === b.ino
}

function isWithin(root: string, target: string) {
  const rel = relative(root, target)
  return rel !== '..' && !rel.startsWith(`..${sep}`) && !isAbsolute(rel)
}

const changed = () => new WorkspaceError(409, '文件或目录在读取期间已变化，请重试。')

export async function openWorkspace(rootPath: string) {
  const root = await realpath(rootPath)
  const rootStat = await lstat(root, { bigint: true })
  if (!rootStat.isDirectory()) throw new WorkspaceError(400, '工作区必须是目录。')
  const name = basename(root) || root
  const id = createHash('sha256').update(root).digest('hex').slice(0, 20)

  async function resolveEntry(path: string) {
    const parts = path ? path.split('/') : []
    if (!parts.every(visible)) throw new WorkspaceError(400, '无效或不可预览的路径。')
    let target = root
    try {
      const currentRoot = await lstat(root, { bigint: true })
      if (!currentRoot.isDirectory() || !sameObject(rootStat, currentRoot)) throw changed()
      const chain = [currentRoot]
      for (const part of parts) {
        target = join(target, part)
        const stat = await lstat(target, { bigint: true })
        if (stat.isSymbolicLink()) throw new Error('symbolic link')
        chain.push(stat)
      }
      target = await realpath(target)
      if (!isWithin(root, target)) throw new Error('outside workspace')
      return { target, chain, stat: chain.at(-1)! }
    } catch (error) {
      if (error instanceof WorkspaceError) throw error
      throw new WorkspaceError(404, '工作区中找不到此路径。')
    }
  }

  async function checkUnchanged(path: string, entry: Awaited<ReturnType<typeof resolveEntry>>, handle?: FileHandle) {
    try {
      if (handle && !sameObject(entry.stat, await handle.stat({ bigint: true }))) throw changed()
      if (handle && process.platform === 'linux') {
        const openedPath = await readlink(`/proc/self/fd/${handle.fd}`)
        if (!isWithin(root, openedPath) || relative(entry.target, openedPath) !== '') throw changed()
      }
      const current = await resolveEntry(path)
      if (current.chain.some((stat, index) => !sameObject(stat, entry.chain[index]))) throw changed()
    } catch {
      throw changed()
    }
  }

  return {
    id,
    async list(path: string) {
      const entry = await resolveEntry(path)
      let items
      try {
        items = await readdir(entry.target, { withFileTypes: true })
      } catch {
        throw new WorkspaceError(404, '无法读取此目录。')
      }
      await checkUnchanged(path, entry)
      const entries = items
        .filter(item => visible(item.name) && (item.isDirectory() || item.isFile()))
        .map(item => ({
          name: item.name,
          path: path ? `${path}/${item.name}` : item.name,
          kind: item.isDirectory() ? 'directory' as const : 'file' as const,
        }))
        .sort((a, b) => a.kind.localeCompare(b.kind) || a.name.localeCompare(b.name, 'zh-CN'))
      return { id, name, entries }
    },
    async read(path: string) {
      const entry = await resolveEntry(path)
      if (!entry.stat.isFile()) throw new WorkspaceError(404, '找不到可预览的文件。')
      const flags = constants.O_RDONLY | (constants.O_NOFOLLOW ?? 0) | (constants.O_NONBLOCK ?? 0)
      const file = await open(entry.target, flags).catch(() => { throw changed() })
      try {
        await checkUnchanged(path, entry, file)
        if ((await file.stat()).size > previewLimit) {
          throw new WorkspaceError(413, '文件超过 256 KB，无法预览。')
        }
        const buffer = Buffer.alloc(previewLimit + 1)
        let length = 0
        while (length < buffer.length) {
          const { bytesRead } = await file.read(buffer, length, buffer.length - length, length)
          if (!bytesRead) break
          length += bytesRead
        }
        if (length > previewLimit) throw new WorkspaceError(413, '文件超过 256 KB，无法预览。')
        await checkUnchanged(path, entry, file)
        try {
          const bytes = buffer.subarray(0, length)
          if (bytes.includes(0)) throw new Error('binary')
          return { path, content: new TextDecoder('utf-8', { fatal: true }).decode(bytes) }
        } catch {
          throw new WorkspaceError(415, '仅支持 UTF-8 文本文件预览。')
        }
      } finally {
        await file.close()
      }
    },
  }
}

export type Workspace = Awaited<ReturnType<typeof openWorkspace>>
