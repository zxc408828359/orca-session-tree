// Read-only bot metadata (Orca sidebar order, smart short monograms, and
// cached 64px thumbnails for user-uploaded avatars). Never modifies Orca data.
import { execFile } from 'node:child_process'
import { createHash } from 'node:crypto'
import { mkdir, readFile, realpath, stat } from 'node:fs/promises'
import { homedir } from 'node:os'
import { join, sep } from 'node:path'
import { promisify } from 'node:util'
import { orcaDataDir, pluginDataDir, querySqliteReadOnly } from './platform.mjs'

const run = promisify(execFile)
const defaultDb = join(orcaDataDir(), 'profiles', 'local-default', 'profile-state.db')
const defaultBotsRoot = join(homedir(), '.orca', 'bots')
const defaultCacheDir = join(pluginDataDir(), 'avatar-cache')

const safeFolder = v => typeof v === 'string' && /^[a-z0-9][a-z0-9._-]{0,80}$/i.test(v) && !v.includes('..')

export function shortLabel(name = '') {
  const s = String(name).trim()
  if (!s) return 'B'
  if (/tiktok/i.test(s)) return 'TK'
  const core = s
    .replace(/^(总管[-·\s]+|bot[-·\s]+)/i, '')
    .replace(/(负责人|助手|专员|管家)$/u, '')
    .trim() || s
  if (core.startsWith('海外') && core.length >= 3) return '海' + core[2]
  const chars = [...core]
  if (chars.length <= 2) return core
  if (/^[a-z0-9]+$/i.test(core)) return core.slice(0, 2).toUpperCase()
  return chars.slice(0, 2).join('')
}

export function toneFor(id = '') {
  let h = 0
  for (const ch of String(id)) h = (h * 31 + ch.charCodeAt(0)) >>> 0
  return h % 8
}

const memoryThumbCache = new Map()

async function thumbnailFor(folder, avatar, { botsRoot = defaultBotsRoot, cacheDir = defaultCacheDir } = {}) {
  if (typeof avatar !== 'string' || !avatar.startsWith('upload:') || !safeFolder(folder)) return ''
  try {
    const rootReal = await realpath(botsRoot)
    const srcReal = await realpath(join(rootReal, folder, 'avatar.png'))
    if (!srcReal.startsWith(rootReal + sep)) return ''
    const info = await stat(srcReal)
    if (!info.isFile() || info.size > 15 * 1024 * 1024) return ''
    const key = createHash('sha256').update(`${folder}:${info.mtimeMs}:${info.size}`).digest('hex').slice(0, 20)
    if (memoryThumbCache.has(key)) return memoryThumbCache.get(key)
    let buf
    if (process.platform === 'darwin') {
      await mkdir(cacheDir, { mode: 0o700, recursive: true })
      const out = join(cacheDir, `${key}.png`)
      try {
        buf = await readFile(out)
      } catch {
        await run('/usr/bin/sips', ['-Z', '64', '-s', 'format', 'png', srcReal, '--out', out], { timeout: 4000 })
        buf = await readFile(out)
      }
      if (buf.length > 64 * 1024) return ''
    } else {
      // On Windows/Linux, inline small avatars directly without requiring sips.
      if (info.size > 256 * 1024) return ''
      buf = await readFile(srcReal)
    }
    const dataUrl = 'data:image/png;base64,' + buf.toString('base64')
    memoryThumbCache.set(key, dataUrl)
    return dataUrl
  } catch {
    return ''
  }
}

export async function readBotsMeta(options = {}) {
  const dbPath = options.dbPath || defaultDb
  const map = new Map()
  try {
    const rows = await querySqliteReadOnly(
      dbPath,
      "SELECT payload FROM profile_state_documents WHERE domain='bots' LIMIT 1;"
    )
    const list = rows[0]?.payload ? JSON.parse(rows[0].payload) : []
    if (!Array.isArray(list)) return map
    await Promise.all(list.map(async b => {
      if (!b?.id || b.hostId !== 'local') return
      const order = Number.isFinite(b.sidebarOrder) ? b.sidebarOrder : 999
      const thumb = await thumbnailFor(b.folder, b.avatar, options)
      map.set(b.id, { order, thumb })
    }))
  } catch { /* graceful fallback without avatars/order */ }
  return map
}

export function sortBotsByMeta(bots, metaMap) {
  return [...bots].sort((a, b) => {
    const oa = metaMap.get(a.id)?.order ?? 999
    const ob = metaMap.get(b.id)?.order ?? 999
    if (oa !== ob) return oa - ob
    return a.name.localeCompare(b.name, 'zh-CN')
  })
}
