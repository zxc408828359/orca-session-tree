// Persistent local unread store for completed chats across all bots.
// Shared safely between the Orca plugin worker and the standalone companion app.
import { randomUUID } from 'node:crypto'
import { mkdir, readFile, rename, stat, writeFile } from 'node:fs/promises'
import { dirname, join } from 'node:path'
import { pluginDataDir } from './platform.mjs'

const defaultUnreadFile = join(pluginDataDir(), 'unread.json')
const isId = v => typeof v === 'string' && /^[a-z0-9][a-z0-9_:.-]{0,159}$/i.test(v)
const MAX_AGE_MS = 7 * 24 * 3600 * 1000
const MAX_ENTRIES = 200

function sanitize(raw, now = Date.now()) {
  const out = Object.create(null)
  if (!raw || typeof raw !== 'object') return out
  const rows = []
  for (const [botId, chats] of Object.entries(raw)) {
    if (!isId(botId) || !chats || typeof chats !== 'object') continue
    for (const [chatId, ts] of Object.entries(chats)) {
      const at = Number(ts)
      if (!isId(chatId) || !Number.isFinite(at) || at <= 0) continue
      if (now - at > MAX_AGE_MS) continue
      rows.push([botId, chatId, at])
    }
  }
  rows.sort((a, b) => b[2] - a[2])
  for (const [botId, chatId, at] of rows.slice(0, MAX_ENTRIES)) {
    if (!out[botId]) out[botId] = Object.create(null)
    out[botId][chatId] = at
  }
  return out
}

export function createUnreadStore(file = defaultUnreadFile) {
  let cache = Object.create(null)
  let loadedMtime = -1
  let queue = Promise.resolve()

  async function load(now = Date.now()) {
    try {
      const info = await stat(file)
      if (info.mtimeMs === loadedMtime) return cache
      const parsed = JSON.parse(await readFile(file, 'utf8'))
      cache = sanitize(parsed, now)
      loadedMtime = info.mtimeMs
      return cache
    } catch {
      cache = Object.create(null)
      loadedMtime = 0
      return cache
    }
  }

  async function save(data) {
    await mkdir(dirname(file), { mode: 0o700, recursive: true })
    const temp = file + '.' + randomUUID()
    const plain = {}
    for (const [botId, chats] of Object.entries(data)) {
      const entries = Object.entries(chats)
      if (entries.length) plain[botId] = Object.fromEntries(entries)
    }
    await writeFile(temp, JSON.stringify(plain), { mode: 0o600, flag: 'wx' })
    await rename(temp, file)
    try {
      loadedMtime = (await stat(file)).mtimeMs
    } catch {
      loadedMtime = Date.now()
    }
    cache = data
  }

  function mutate(fn) {
    const task = queue.then(async () => {
      const now = Date.now()
      const data = await load(now)
      const changed = fn(data, now)
      if (changed) await save(sanitize(data, now))
      return changed
    })
    queue = task.catch(() => {})
    return task
  }

  return {
    async snapshot() {
      await queue.catch(() => {})
      const data = await load()
      const copy = {}
      for (const [botId, chats] of Object.entries(data)) copy[botId] = { ...chats }
      return copy
    },
    async listForBot(botId) {
      if (!isId(botId)) return new Set()
      await queue.catch(() => {})
      const data = await load()
      return new Set(Object.keys(data[botId] || {}))
    },
    async markUnread(botId, chatId, at = Date.now()) {
      if (!isId(botId) || !isId(chatId)) return false
      return mutate((data, now) => {
        if (!data[botId]) data[botId] = Object.create(null)
        const stamp = Number(at) || now
        if (data[botId][chatId] === stamp) return false
        data[botId][chatId] = stamp
        return true
      })
    },
    async markRead(botId, chatId) {
      if (!isId(botId) || !isId(chatId)) return false
      return mutate(data => {
        if (!data[botId] || !Object.hasOwn(data[botId], chatId)) return false
        delete data[botId][chatId]
        if (!Object.keys(data[botId]).length) delete data[botId]
        return true
      })
    },
    async markAllRead(botId = '') {
      if (botId && !isId(botId)) return false
      return mutate(data => {
        if (botId) {
          if (!data[botId] || !Object.keys(data[botId]).length) return false
          delete data[botId]
          return true
        }
        const keys = Object.keys(data)
        if (!keys.length) return false
        for (const k of keys) delete data[k]
        return true
      })
    },
    async syncTransitions({ completed = [], clear = [] } = {}) {
      if (!completed.length && !clear.length) return false
      return mutate((data, now) => {
        let changed = false
        for (const item of clear) {
          if (!item || !isId(item.botId) || !isId(item.chatId)) continue
          if (data[item.botId] && Object.hasOwn(data[item.botId], item.chatId)) {
            delete data[item.botId][item.chatId]
            if (!Object.keys(data[item.botId]).length) delete data[item.botId]
            changed = true
          }
        }
        for (const item of completed) {
          if (!item || !isId(item.botId) || !isId(item.chatId)) continue
          if (!data[item.botId]) data[item.botId] = Object.create(null)
          const stamp = Number(item.at) || now
          if (data[item.botId][item.chatId] !== stamp) {
            data[item.botId][item.chatId] = stamp
            changed = true
          }
        }
        return changed
      })
    }
  }
}
