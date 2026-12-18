import { expect, test } from 'bun:test'
import { openSessionStore } from './public/session-store.js'

function memoryStorage() {
  const data = new Map<string, string>()
  return {
    get length() { return data.size },
    getItem: (key: string) => data.get(key) ?? null,
    setItem: (key: string, value: string) => { data.set(key, value) },
    removeItem: (key: string) => { data.delete(key) },
    key: (i: number) => [...data.keys()][i] ?? null,
  }
}

test('independent tabs update only their own thread and retain legacy sessions', () => {
  const shared = memoryStorage()
  const legacy = { id: 'legacy', title: '旧对话', messages: [] }
  shared.setItem('zhima-web-v1:workspace', JSON.stringify({ threads: [legacy], activeId: legacy.id }))
  const left = openSessionStore('workspace', shared, memoryStorage())
  const right = openSessionStore('workspace', shared, memoryStorage())
  const a = { id: 'a', title: '左侧', messages: [{ role: 'agent', text: '左侧回复' }] }
  const b = { id: 'b', title: '右侧', messages: [] }
  left.saveThread(a)
  right.saveThread(b)
  expect(left.loadThreads()).toEqual(expect.arrayContaining([a, b, legacy]))
  expect(right.loadThreads()).toEqual(expect.arrayContaining([a, b, legacy]))
  expect(openSessionStore('other', shared, memoryStorage()).loadThreads()).toEqual([])
})

test('reload recovers a tab draft and an unconfirmed turn without affecting other tabs', () => {
  const shared = memoryStorage()
  const tab = memoryStorage()
  const first = openSessionStore('workspace', shared, tab)
  first.setActive('thread')
  first.saveDraft('thread', { text: '尚未确认', attempt: true })
  expect(openSessionStore('workspace', shared, tab).loadTab()).toEqual({
    activeId: 'thread', drafts: { thread: { text: '尚未确认', attempt: true } },
  })
  expect(openSessionStore('workspace', shared, memoryStorage()).loadTab().drafts).toEqual({})
  first.saveDraft('thread', { text: '', attempt: false })
  expect(first.loadTab().drafts).toEqual({})
})
