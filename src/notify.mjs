// Cross-bot, cross-session notification transition engine & settings store.
// Detects completion, needs-you (chats + standalone items + child worktrees),
// and failures across all local bots without startup noise or duplicate alerts.
import { randomUUID } from 'node:crypto'
import { mkdir, readFile, rename, writeFile } from 'node:fs/promises'
import { dirname, join } from 'node:path'
import { pluginDataDir } from './platform.mjs'

const defaultSettingsFile = join(pluginDataDir(), 'notify.json')

export const VALID_NOTIFY_DURATIONS = Object.freeze([0, 15, 30, 60])

export const DEFAULT_NOTIFY_SETTINGS = Object.freeze({
  enabled: true,
  sound: true,
  completed: true,
  need: true,
  failed: true,
  durationSec: 15
})

export function sanitizeNotifySettings(raw, base = DEFAULT_NOTIFY_SETTINGS) {
  const src = raw && typeof raw === 'object' ? raw : {}
  const out = { ...base }
  for (const key of ['enabled', 'sound', 'completed', 'need', 'failed']) {
    if (typeof src[key] === 'boolean') out[key] = src[key]
  }
  if (typeof src.durationSec === 'number' && VALID_NOTIFY_DURATIONS.includes(src.durationSec)) {
    out.durationSec = src.durationSec
  }
  return out
}

export async function readNotifySettings(file = defaultSettingsFile) {
  try {
    return sanitizeNotifySettings(JSON.parse(await readFile(file, 'utf8')))
  } catch {
    return { ...DEFAULT_NOTIFY_SETTINGS }
  }
}

export async function writeNotifySettings(patch, file = defaultSettingsFile) {
  const current = await readNotifySettings(file)
  const next = sanitizeNotifySettings(patch, current)
  await mkdir(dirname(file), { mode: 0o700, recursive: true })
  const temp = file + '.' + randomUUID()
  await writeFile(temp, JSON.stringify(next), { mode: 0o600, flag: 'wx' })
  await rename(temp, file)
  return next
}

export function cleanPreview(text = '') {
  if (!text || typeof text !== 'string') return ''
  const lines = text
    .slice(0, 1200)
    .replace(/```[\s\S]*?```/g, ' [代码片段] ')
    .replace(/`([^`]+)`/g, '$1')
    .replace(/\[([^\]]+)\]\([^)]+\)/g, '$1')
    .replace(/https?:\/\/\S+/gi, '[链接]')
    .replace(/(?:bearer\s+|(?:api[_-]?key|密码|密钥|token|secret|password|cookie|authorization)\s*[:=]\s*)\S+/ig, '[已隐藏]')
    .replace(/(?:[A-Za-z0-9_-]{30,}|\b\d{10,}\b|[\w.+-]+@[\w.-]+\.[a-z]{2,})/gi, '[已隐藏]')
    .replace(/\/Users\/[^/\s]+\/\S+/g, '[文件]')
    .replace(/[\u0000-\u0009\u000b-\u001f\u007f\u202a-\u202e\u2066-\u2069]/g, ' ')
    .replace(/[*_~]+/g, '')
    .split(/\r?\n/)
    .map(l => l.replace(/^\s*(?:#+|>|\|[-:\s|]+\|)\s*/g, '').replace(/^\s*[-*•]\s+/, '• ').replace(/\s+/g, ' ').trim())
    .filter(Boolean)
  const joined = lines.slice(0, 6).join('\n').trim()
  return joined.length > 260 ? joined.slice(0, 259) + '…' : joined
}

export class NotifyTracker {
  constructor(startedAt = Date.now()) {
    this.startedAt = startedAt
    this.seeded = false
    this.prev = new Map()
    this.emitted = new Map()
    this.completedSeen = new Map()
    this.lastCompleted = []
    this.history = []
  }

  snapshot() {
    const unread = this.history.reduce((n, x) => n + (x.read ? 0 : 1), 0)
    return { history: this.history.slice(0, 30), unread }
  }

  record(event) {
    this.history.unshift(event)
    if (this.history.length > 30) this.history.length = 30
    return event
  }

  markRead({ id = '', botId = '', chatId = '', all = false, clear = false } = {}) {
    if (clear) {
      this.history = []
    } else if (all) {
      for (const item of this.history) item.read = true
    } else if (id) {
      for (const item of this.history) if (item.id === id) item.read = true
    } else if (botId && chatId) {
      for (const item of this.history) {
        if (item.botId === botId && item.chatId === chatId) item.read = true
      }
    } else if (botId) {
      for (const item of this.history) {
        if (item.botId === botId) item.read = true
      }
    }
    return this.snapshot()
  }

  ingest(rows, settings = DEFAULT_NOTIFY_SETTINGS, now = Date.now()) {
    const cfg = sanitizeNotifySettings(settings)
    const nextPrev = new Map()
    const events = []
    this.lastCompleted = []

    const toState = row => {
      const states = Array.isArray(row.states) ? row.states : []
      return {
        working: states.includes('working'),
        need: states.includes('need'),
        failed: states.includes('failed'),
        needStamp: String(row.needStamp || ''),
        lastTurnAt: Number(row.lastTurnAt) || 0,
        lastTurnState: String(row.lastTurnState || ''),
        lastTurnOutcome: String(row.lastTurnOutcome || '')
      }
    }

    const rowKey = row => row.notifyKey || (row.botId + ':' + row.chatId)

    if (!this.seeded) {
      for (const row of rows) {
        if (!row?.botId || (!row?.chatId && !row?.notifyKey)) continue
        nextPrev.set(rowKey(row), toState(row))
      }
      this.prev = nextPrev
      this.seeded = true
      return events
    }

    for (const [k, ts] of this.emitted) {
      if (now - ts > 12 * 3600 * 1000) this.emitted.delete(k)
    }
    for (const [k, ts] of this.completedSeen) {
      if (now - ts > 12 * 3600 * 1000) this.completedSeen.delete(k)
    }

    const cycleNeedChats = new Set()

    for (const row of rows) {
      if (!row?.botId || (!row?.chatId && !row?.notifyKey)) continue
      const key = rowKey(row)
      const curr = toState(row)
      const old = this.prev.get(key)
      nextPrev.set(key, curr)

      if (!curr.need) this.emitted.delete(key + ':need:live')
      if (!curr.failed) this.emitted.delete(key + ':failed:live')

      const isDoneState = curr.lastTurnState === 'settled' || curr.lastTurnState === 'done'
      const finishedWorking = !!old?.working && !curr.working && curr.lastTurnOutcome !== 'failure'
      const fastSettled = !!old && curr.lastTurnAt > old.lastTurnAt && isDoneState && curr.lastTurnOutcome !== 'failure'
      const newSettled = !old && curr.lastTurnAt > this.startedAt && isDoneState && curr.lastTurnOutcome !== 'failure'
      const justCompleted = !curr.need && !curr.failed && (finishedWorking || fastSettled || newSettled)
      const completionStamp = String(curr.lastTurnAt || Math.floor(now / 15000))

      // Track completed chats for tree unread badges even when desktop banners are muted.
      if (justCompleted && row.chatId && !row.notifyKey) {
        const compKey = `${row.botId}:${row.chatId}:${completionStamp}`
        if (!this.completedSeen.has(compKey)) {
          this.completedSeen.set(compKey, now)
          this.lastCompleted.push({ botId: row.botId, chatId: row.chatId, at: curr.lastTurnAt || now })
        }
      }

      if (!cfg.enabled) continue

      const emit = (kind, stamp) => {
        const dedupKey = `${key}:${kind}:${stamp}`
        if (this.emitted.has(dedupKey)) return
        // Avoid notifying both a chat row and a standalone item row for the same chat in one poll cycle.
        if (kind === 'need' && row.chatId) {
          const chatNeedKey = `${row.botId}:${row.chatId}`
          if (cycleNeedChats.has(chatNeedKey)) return
          cycleNeedChats.add(chatNeedKey)
        }
        this.emitted.set(dedupKey, now)
        const ev = this.record({
          id: randomUUID().slice(0, 12),
          kind,
          botId: row.botId,
          botName: row.botName || '',
          botShort: row.botShort || '',
          botTone: row.botTone ?? 0,
          botAvatar: row.botAvatar || '',
          chatId: row.chatId || '',
          worktreeId: row.worktreeId || '',
          title: row.title || '会话',
          preview: cleanPreview(row.preview || ''),
          sound: cfg.sound,
          durationSec: cfg.durationSec,
          at: now,
          read: false
        })
        events.push(ev)
      }

      const newlyNeeded = curr.need && (!old?.need || (curr.needStamp && curr.needStamp !== old?.needStamp))
      if (cfg.need && newlyNeeded) {
        emit('need', curr.needStamp || (curr.lastTurnAt ? String(curr.lastTurnAt) : 'live'))
        continue
      }

      if (cfg.failed && !old?.failed && curr.failed) {
        emit('failed', curr.lastTurnAt ? String(curr.lastTurnAt) : 'live')
        continue
      }

      if (cfg.completed && justCompleted) {
        emit('completed', completionStamp)
      }
    }

    this.prev = nextPrev
    return events
  }
}
