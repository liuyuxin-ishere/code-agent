import { openSessionStore } from './session-store.js'

const $ = selector => document.querySelector(selector)
const workbench = $('.workbench')
const prompt = $('#prompt')
const sessions = $('#sessions')
const messages = $('#messages')
const code = $('#code-lines')
const codeNote = $('#code-note')
const unconfirmed = '上次发送的结果未确认。请先核对消息，再决定是否重试。'
const drafts = new Map()
const pending = new Map()
const errors = new Map()
const fileButtons = new Map()
let threads = []
let activeId = ''
let workspaceId = ''
let sessionStore
let selectedPath = ''
let previewRequest = 0

function element(tag, className, text) {
  const node = document.createElement(tag)
  if (className) node.className = className
  if (text !== undefined) node.textContent = text
  return node
}

function icon(name, className = '') {
  const ns = 'http://www.w3.org/2000/svg'
  const svg = document.createElementNS(ns, 'svg')
  svg.setAttribute('class', `icon ${className}`)
  svg.setAttribute('aria-hidden', 'true')
  const use = document.createElementNS(ns, 'use')
  use.setAttribute('href', `#i-${name}`)
  svg.append(use)
  return svg
}

class ResponseError extends Error {}

async function api(url, data) {
  const headers = workspaceId ? { 'x-zhima-workspace': workspaceId } : {}
  const response = await fetch(url, data === undefined ? { headers } : {
    method: 'POST', headers: { ...headers, 'Content-Type': 'application/json' }, body: JSON.stringify(data),
  })
  const body = await response.json()
  if (!response.ok) throw new ResponseError(body.error || '请求未完成，请重试。')
  return body
}

function setPanel(panel) {
  workbench.dataset.panel = panel
  for (const button of document.querySelectorAll('.mobile-tabs button')) {
    button.setAttribute('aria-pressed', String(button.dataset.panel === panel))
  }
}

function browserStorage(name) {
  try { return window[name] } catch { return null }
}

function syncThreads() {
  const merged = new Map(threads.map(thread => [thread.id, thread]))
  for (const saved of sessionStore.loadThreads()) {
    const local = merged.get(saved.id)
    if (!local || saved.messages.length >= local.messages.length) merged.set(saved.id, saved)
  }
  threads = [...merged.values()].sort((a, b) => (b.createdAt ?? 0) - (a.createdAt ?? 0))
}

function createThread() {
  const thread = { id: crypto.randomUUID(), title: '新对话', messages: [], createdAt: Date.now() }
  threads.unshift(thread)
  sessionStore.saveThread(thread)
  return thread.id
}

function saveDraft(id, text, attempt = false) {
  if (text) drafts.set(id, text)
  else drafts.delete(id)
  sessionStore.saveDraft(id, { text, attempt })
}

function activeThread() {
  return threads.find(thread => thread.id === activeId)
}

function newThread() {
  selectThread(createThread())
}

function selectThread(id) {
  activeId = id
  setPanel('chat')
  sessionStore.setActive(id)
  renderChat()
  prompt.focus()
}

function renderSessions() {
  sessions.replaceChildren()
  for (const thread of threads) {
    const item = element('li')
    const button = element('button', 'row-button')
    button.type = 'button'
    button.title = thread.title
    if (thread.id === activeId) button.setAttribute('aria-current', 'true')
    button.append(icon('bubble'), element('span', '', thread.title))
    button.addEventListener('click', () => selectThread(thread.id))
    item.append(button)
    sessions.append(item)
  }
}

function addMessage(role, text) {
  const item = element('li', 'message')
  item.dataset.role = role
  item.append(element('strong', '', role === 'user' ? '你' : 'Agent'), element('p', '', text))
  messages.append(item)
}

function renderChat() {
  renderSessions()
  const thread = activeThread()
  if (!thread) return
  const busy = pending.get(thread.id)
  const error = errors.get(thread.id)
  const showMessages = Boolean(thread.messages.length || busy)
  $('#chat-title').textContent = thread.title
  $('#welcome').hidden = showMessages
  messages.hidden = !showMessages
  messages.replaceChildren()
  for (const message of thread.messages) addMessage(message.role, message.text)
  if (busy) {
    addMessage('user', busy)
    addMessage('pending', '正在等待 Agent 回复…')
  }
  $('#chat-error').hidden = !error
  $('#chat-error').textContent = error ?? ''
  prompt.value = drafts.get(thread.id) ?? ''
  prompt.disabled = Boolean(busy)
  $('#send').disabled = Boolean(busy) || !prompt.value.trim()
  $('.conversation').scrollTop = $('.conversation').scrollHeight
}

async function send() {
  const id = activeId
  const text = prompt.value.trim()
  if (!activeThread() || !text || pending.has(id)) return
  pending.set(id, text)
  errors.delete(id)
  renderChat()
  let awaitingReply = false
  try {
    const turn = async () => {
      syncThreads()
      const thread = threads.find(item => item.id === id)
      saveDraft(id, text, true)
      awaitingReply = true
      const reply = await api('/api/chat', { threadId: id, prompt: text, sessionId: thread.sessionId })
      awaitingReply = false
      if (!thread.messages.length) {
        const title = Array.from(text.replace(/\s+/g, ' '))
        thread.title = title.slice(0, 30).join('') + (title.length > 30 ? '…' : '')
      }
      thread.sessionId = reply.sessionId
      thread.messages.push({ role: 'user', text }, { role: 'agent', text: reply.text })
      // Storage events for other threads could have refreshed the in-memory list.
      threads = threads.map(item => item.id === id ? thread : item)
      sessionStore.saveThread(thread)
      saveDraft(id, '')
    }
    if (navigator.locks) {
      await navigator.locks.request(`zhima:${workspaceId}:${id}`, { ifAvailable: true }, lock => {
        if (!lock) throw new Error('此会话正在另一个标签页等待回复。')
        return turn()
      })
    } else await turn()
  } catch (error) {
    const outcomeUnknown = awaitingReply && !(error instanceof ResponseError)
    saveDraft(id, text, outcomeUnknown)
    errors.set(id, outcomeUnknown ? unconfirmed : error.message)
  } finally {
    pending.delete(id)
    if (activeId === id) {
      renderChat()
      if (workbench.dataset.panel === 'chat') prompt.focus()
    } else {
      renderSessions()
    }
  }
}

function fillPrompt(text) {
  const thread = activeThread()
  if (!thread || pending.has(thread.id)) return
  saveDraft(thread.id, text)
  prompt.value = text
  $('#send').disabled = false
  prompt.focus()
}

function drawEntries(entries, depth = 0) {
  const list = element('ul', 'tree-list')
  if (!entries.length) {
    const note = element('li', 'side-note', '此目录没有可显示的文件。')
    note.style.paddingInlineStart = `${8 + depth * 13}px`
    list.append(note)
  }
  for (const entry of entries) {
    const item = element('li')
    const button = element('button', 'row-button')
    button.type = 'button'
    button.style.setProperty('--depth', String(depth))
    button.title = entry.path
    if (entry.kind === 'directory') {
      const group = element('div')
      group.hidden = true
      button.setAttribute('aria-expanded', 'false')
      button.append(icon('chevron', 'disclosure'), icon('folder'), element('span', '', entry.name))
      button.addEventListener('click', async () => {
        group.hidden = !group.hidden
        button.setAttribute('aria-expanded', String(!group.hidden))
        if (group.hidden || group.dataset.loaded || group.getAttribute('aria-busy') === 'true') return
        group.setAttribute('aria-busy', 'true')
        group.replaceChildren(element('p', 'side-note', '正在加载…'))
        try {
          const result = await api(`/api/tree?path=${encodeURIComponent(entry.path)}`)
          group.replaceChildren(drawEntries(result.entries, depth + 1))
          group.dataset.loaded = 'true'
        } catch (error) {
          group.replaceChildren(element('p', 'side-note', error.message))
        } finally {
          group.removeAttribute('aria-busy')
        }
      })
      item.append(button, group)
    } else {
      button.append(element('span', 'disclosure'), icon('file'), element('span', '', entry.name))
      button.addEventListener('click', () => void openFile(entry.path))
      fileButtons.set(entry.path, button)
      item.append(button)
    }
    list.append(item)
  }
  return list
}

async function openFile(path, showPanel = true) {
  const request = ++previewRequest
  fileButtons.get(selectedPath)?.removeAttribute('aria-current')
  selectedPath = path
  fileButtons.get(path)?.setAttribute('aria-current', 'true')
  if (showPanel) setPanel('code')
  $('#file-tab').hidden = false
  $('#file-name').textContent = path.split('/').at(-1)
  $('#file-path').hidden = false
  $('#file-path').textContent = path
  $('#file-path').title = path
  $('#file-meta').hidden = true
  code.hidden = true
  codeNote.hidden = false
  codeNote.textContent = '正在读取文件…'
  try {
    const { content } = await api(`/api/file?path=${encodeURIComponent(path)}`)
    if (request !== previewRequest) return
    const lines = content.split(/\r\n|\n|\r/)
    const fragment = document.createDocumentFragment()
    lines.forEach((text, index) => {
      const line = element('span', 'code-line')
      const number = element('span', 'line-number', String(index + 1))
      number.setAttribute('aria-hidden', 'true')
      line.append(number, element('code', '', text))
      fragment.append(line)
    })
    code.replaceChildren(fragment)
    code.hidden = false
    codeNote.hidden = true
    $('#file-meta').textContent = `UTF-8 · ${lines.length} 行`
    $('#file-meta').hidden = false
    code.parentElement.scrollTo(0, 0)
  } catch (error) {
    if (request === previewRequest) codeNote.textContent = error.message
  }
}

$('#new-session').disabled = true
$('#new-session').addEventListener('click', newThread)
for (const button of document.querySelectorAll('.mobile-tabs button')) {
  button.addEventListener('click', () => setPanel(button.dataset.panel))
}
$('.suggestions [data-prompt]').addEventListener('click', event => fillPrompt(event.currentTarget.dataset.prompt))
$('#suggest-file').addEventListener('click', () => {
  if (selectedPath) fillPrompt(`请解释工作区中的这份文件：${selectedPath}`)
  else setPanel('workspace')
})
prompt.addEventListener('input', () => {
  if (!activeThread()) return
  saveDraft(activeId, prompt.value)
  $('#send').disabled = !prompt.value.trim()
})
prompt.addEventListener('keydown', event => {
  if (event.key === 'Enter' && !event.shiftKey && !event.isComposing && event.keyCode !== 229) {
    event.preventDefault()
    void send()
  }
})
$('#composer').addEventListener('submit', event => {
  event.preventDefault()
  void send()
})

async function initialize() {
  const fileTree = $('#file-tree')
  try {
    const workspace = await api('/api/tree')
    $('#workspace-name').textContent = workspace.name
    workspaceId = workspace.id
    sessionStore = openSessionStore(workspaceId, browserStorage('localStorage'), browserStorage('sessionStorage'))
    syncThreads()
    const tab = sessionStore.loadTab()
    activeId = tab.activeId
    if (!activeThread()) activeId = threads[0]?.id ?? createThread()
    sessionStore.setActive(activeId)
    for (const [id, draft] of Object.entries(tab.drafts)) {
      if (typeof draft?.text === 'string') drafts.set(id, draft.text)
      if (draft?.attempt) errors.set(id, unconfirmed)
    }
    window.addEventListener('storage', event => {
      if (!sessionStore.isThreadKey(event.key)) return
      const count = activeThread()?.messages.length
      syncThreads()
      if (count !== activeThread()?.messages.length && !pending.has(activeId)) renderChat()
      else renderSessions()
    })
    renderChat()
    $('#new-session').disabled = false
    fileTree.replaceChildren(drawEntries(workspace.entries))
    if (fileButtons.has('package.json')) void openFile('package.json', false)
  } catch (error) {
    $('#workspace-name').textContent = '工作区不可用'
    fileTree.replaceChildren(element('p', 'side-note', error.message))
  } finally {
    fileTree.removeAttribute('aria-busy')
  }
}

void initialize()
