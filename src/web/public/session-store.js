function parse(value, fallback) {
  try { return value ? JSON.parse(value) : fallback } catch { return fallback }
}

function isThread(thread) {
  return typeof thread?.id === 'string' && typeof thread.title === 'string'
    && Array.isArray(thread.messages)
}

export function openSessionStore(id, shared, tab) {
  const legacyKey = `zhima-web-v1:${id}`
  const threadPrefix = `zhima-web-v2:${id}:thread:`
  const tabKey = `zhima-web-v2:${id}:tab`

  function loadTab() {
    try {
      const saved = parse(tab.getItem(tabKey), {})
      const legacy = parse(shared.getItem(legacyKey), {})
      return {
        activeId: saved?.activeId ?? legacy?.activeId ?? '',
        drafts: saved?.drafts && typeof saved.drafts === 'object' ? saved.drafts : {},
      }
    } catch {
      return { activeId: '', drafts: {} }
    }
  }

  function updateTab(update) {
    try {
      const state = loadTab()
      update(state)
      tab.setItem(tabKey, JSON.stringify(state))
    } catch {
      // Storage may be disabled; the current page can keep using its in-memory state.
    }
  }

  return {
    loadThreads() {
      const byId = new Map()
      try {
        const legacy = parse(shared.getItem(legacyKey), {})
        if (Array.isArray(legacy?.threads)) {
          for (const thread of legacy.threads.filter(isThread)) byId.set(thread.id, thread)
        }
        for (let i = 0; i < shared.length; i++) {
          const key = shared.key(i)
          if (!key?.startsWith(threadPrefix)) continue
          const thread = parse(shared.getItem(key), null)
          if (isThread(thread)) byId.set(thread.id, thread)
        }
      } catch {
        // Return any history already collected.
      }
      return [...byId.values()].sort((a, b) => (b.createdAt ?? 0) - (a.createdAt ?? 0))
    },
    isThreadKey(key) {
      return typeof key === 'string' && key.startsWith(threadPrefix)
    },
    saveThread(thread) {
      try { shared.setItem(threadPrefix + thread.id, JSON.stringify(thread)) } catch {}
    },
    loadTab,
    setActive(threadId) {
      updateTab(state => { state.activeId = threadId })
    },
    saveDraft(threadId, draft) {
      updateTab(state => {
        if (draft.text || draft.attempt) state.drafts[threadId] = draft
        else delete state.drafts[threadId]
      })
    },
  }
}
