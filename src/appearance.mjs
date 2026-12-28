// Read-only resolver for Orca Settings -> Appearance (light / dark / system)
// and active app theme tokens, plus a local user override (auto / light / dark).
// Never writes to Orca's databases or plugin files.
import { randomUUID } from 'node:crypto'
import { watch } from 'node:fs'
import { mkdir, readFile, realpath, rename, writeFile } from 'node:fs/promises'
import { basename, dirname, join, resolve, sep } from 'node:path'
import { bundledPluginsDir, orcaDataDir, pluginDataDir, querySqliteReadOnly } from './platform.mjs'

const orcaHome = orcaDataDir()
const defaultDb = join(orcaHome, 'profiles', 'local-default', 'profile-state.db')
const defaultPluginsDir = join(orcaHome, 'plugins')
const defaultBundledDir = bundledPluginsDir()
const defaultOverrideFile = join(pluginDataDir(), 'appearance.json')

const safeId = v => typeof v === 'string' && /^[a-z0-9][a-z0-9._-]{0,120}$/i.test(v) && !v.includes('..')
const safeHash = v => typeof v === 'string' && /^[a-f0-9]{16,128}$/i.test(v)
const safeColor = v => typeof v === 'string' && /^(#[0-9a-f]{3,8}|rgba?\([^;{}<>]{1,64}\)|hsla?\([^;{}<>]{1,64}\)|oklch\([^;{}<>]{1,64}\)|transparent)$/i.test(v.trim())
const safeFont = v => typeof v === 'string' && /^[a-z0-9 _.,'"-]{1,80}$/i.test(v.trim()) ? v.trim() : ''

export const DEFAULT_PALETTES = Object.freeze({
  light: Object.freeze({
    background: '#ffffff',
    sidebar: '#f7f7f8',
    card: '#ffffff',
    popover: '#ffffff',
    popoverForeground: '#18181b',
    foreground: '#18181b',
    muted: '#f4f4f5',
    mutedForeground: '#686870',
    accent: '#f0f0f2',
    border: '#e4e4e7',
    input: '#d4d4d8',
    primary: '#2563eb',
    primaryForeground: '#ffffff',
    ring: '#2563eb',
    destructive: '#c2303c',
    warning: '#b45309',
    success: '#15803d',
    info: '#2563eb',
    purple: '#6d4fc2'
  }),
  dark: Object.freeze({
    background: '#18181b',
    sidebar: '#141417',
    card: '#202024',
    popover: '#242429',
    popoverForeground: '#f4f4f5',
    foreground: '#ececef',
    muted: '#27272a',
    mutedForeground: '#a1a1aa',
    accent: '#2c2c31',
    border: '#2e2e34',
    input: '#3f3f46',
    primary: '#60a5fa',
    primaryForeground: '#111318',
    ring: '#60a5fa',
    destructive: '#f87171',
    warning: '#fbbf24',
    success: '#4ade80',
    info: '#7cb3f5',
    purple: '#b8a0ff'
  })
})

const TOKEN_SOURCES = {
  background: ['--background', '--editor-surface'],
  sidebar: ['--sidebar', '--worktree-sidebar', '--card', '--background'],
  card: ['--card', '--background'],
  popover: ['--popover', '--card', '--background'],
  popoverForeground: ['--popover-foreground', '--foreground'],
  foreground: ['--foreground'],
  muted: ['--muted', '--secondary'],
  mutedForeground: ['--muted-foreground', '--tab-inactive-foreground'],
  accent: ['--accent', '--sidebar-accent', '--muted'],
  border: ['--border', '--sidebar-border'],
  input: ['--input', '--border'],
  primary: ['--primary', '--sidebar-primary', '--ring'],
  primaryForeground: ['--primary-foreground', '--sidebar-primary-foreground'],
  ring: ['--ring', '--primary'],
  destructive: ['--destructive', '--diff-removed', '--git-decoration-deleted'],
  warning: ['--git-decoration-modified', '--chart-3'],
  success: ['--diff-added', '--chart-2'],
  info: ['--text-link', '--chart-4'],
  purple: ['--chart-5']
}

export function normalizeMode(value) {
  return value === 'light' || value === 'dark' || value === 'system' ? value : 'system'
}

export function normalizeOverride(value) {
  return value === 'light' || value === 'dark' || value === 'auto' ? value : 'auto'
}

export function parseThemeRef(ref) {
  if (typeof ref !== 'string') return null
  const m = /^plugin:([^/]+)\/([^/]+)$/.exec(ref.trim())
  if (!m || !safeId(m[1]) || !safeId(m[2])) return null
  return { pluginKey: m[1], themeId: m[2] }
}

export function extractPalette(tokens, base = 'light') {
  const fallback = base === 'dark' ? DEFAULT_PALETTES.dark : DEFAULT_PALETTES.light
  const out = { ...fallback }
  if (!tokens || typeof tokens !== 'object') return out
  for (const [key, candidates] of Object.entries(TOKEN_SOURCES)) {
    for (const cssVar of candidates) {
      const val = tokens[cssVar]
      if (safeColor(val)) {
        out[key] = val.trim()
        break
      }
    }
  }
  return out
}

async function resolvePluginRoot(pluginKey, pluginsDir, bundledDir) {
  const userBase = join(pluginsDir, pluginKey)
  try {
    const current = (await readFile(join(userBase, 'current'), 'utf8')).trim()
    if (safeHash(current)) {
      const dir = join(userBase, current)
      await readFile(join(dir, 'orca-plugin.json'), 'utf8')
      return dir
    }
  } catch { /* try lock file */ }
  try {
    const lock = JSON.parse(await readFile(join(pluginsDir, 'plugins.lock.json'), 'utf8'))
    const hash = lock?.plugins?.[pluginKey]?.contentHash
    if (safeHash(hash)) {
      const dir = join(userBase, hash)
      await readFile(join(dir, 'orca-plugin.json'), 'utf8')
      return dir
    }
  } catch { /* try bundled */ }
  try {
    const dir = join(bundledDir, pluginKey)
    await readFile(join(dir, 'orca-plugin.json'), 'utf8')
    return dir
  } catch {
    return null
  }
}

export async function loadPluginTheme(ref, { pluginsDir = defaultPluginsDir, bundledDir = defaultBundledDir } = {}) {
  const parsed = parseThemeRef(ref)
  if (!parsed) return null
  const root = await resolvePluginRoot(parsed.pluginKey, pluginsDir, bundledDir)
  if (!root) return null
  try {
    const manifest = JSON.parse(await readFile(join(root, 'orca-plugin.json'), 'utf8'))
    const themes = manifest?.contributes?.themes
    if (!Array.isArray(themes)) return null
    const entry = themes.find(t => t && t.id === parsed.themeId && typeof t.path === 'string')
    if (!entry) return null
    const rootReal = await realpath(root)
    const fileReal = await realpath(resolve(rootReal, entry.path))
    if (fileReal !== rootReal && !fileReal.startsWith(rootReal + sep)) return null
    const theme = JSON.parse(await readFile(fileReal, 'utf8'))
    const base = theme?.base === 'dark' ? 'dark' : theme?.base === 'light' ? 'light' : null
    if (!theme?.tokens || typeof theme.tokens !== 'object') return null
    return { base, tokens: theme.tokens }
  } catch {
    return null
  }
}

export async function readAppearanceOverride(file = defaultOverrideFile) {
  try {
    const raw = JSON.parse(await readFile(file, 'utf8'))
    return normalizeOverride(raw?.override)
  } catch {
    return 'auto'
  }
}

export async function writeAppearanceOverride(override, file = defaultOverrideFile) {
  const value = normalizeOverride(override)
  const dir = dirname(file)
  await mkdir(dir, { mode: 0o700, recursive: true })
  const temp = file + '.' + randomUUID()
  await writeFile(temp, JSON.stringify({ override: value }), { mode: 0o600, flag: 'wx' })
  await rename(temp, file)
  return value
}

async function readSettingsJson(dbPath) {
  const rows = await querySqliteReadOnly(
    dbPath,
    "SELECT payload FROM profile_state_documents WHERE domain='settings' LIMIT 1;"
  )
  return rows[0]?.payload ? JSON.parse(rows[0].payload) : null
}

export async function resolveAppearanceFromSettings(settings, options = {}) {
  const orcaMode = normalizeMode(settings?.theme)
  const override = options.override !== undefined
    ? normalizeOverride(options.override)
    : await readAppearanceOverride(options.overrideFile)
  const mode = override === 'auto' ? orcaMode : override
  const font = safeFont(settings?.appFontFamily)
  const legacyRef = typeof settings?.pluginAppTheme === 'string' ? settings.pluginAppTheme : null
  const lightRef = typeof settings?.pluginAppThemeLight === 'string' ? settings.pluginAppThemeLight : null
  const darkRef = typeof settings?.pluginAppThemeDark === 'string' ? settings.pluginAppThemeDark : null

  const [lightTheme, darkTheme, legacyTheme] = await Promise.all([
    lightRef ? loadPluginTheme(lightRef, options) : null,
    darkRef ? loadPluginTheme(darkRef, options) : null,
    legacyRef ? loadPluginTheme(legacyRef, options) : null
  ])

  const effectiveLight = lightTheme || (legacyTheme && legacyTheme.base !== 'dark' ? legacyTheme : null)
  const effectiveDark = darkTheme || (legacyTheme && legacyTheme.base !== 'light' ? legacyTheme : null)

  return {
    mode,
    orcaMode,
    override,
    font,
    light: extractPalette(effectiveLight?.tokens, 'light'),
    dark: extractPalette(effectiveDark?.tokens, 'dark')
  }
}

let lastKnownGood = null

// Strict read: returns null on transient SQLite lock/IO errors so callers
// keep the last valid appearance instead of flickering to system mode.
export async function readAppearanceStrict(options = {}) {
  const dbPath = options.dbPath || defaultDb
  try {
    const settings = await readSettingsJson(dbPath)
    if (!settings) return null
    const resolved = await resolveAppearanceFromSettings(settings, options)
    if (!options.dbPath) lastKnownGood = resolved
    return resolved
  } catch {
    return null
  }
}

export async function readAppearance(options = {}) {
  const strict = await readAppearanceStrict(options)
  if (strict) return strict
  const override = options.override !== undefined
    ? normalizeOverride(options.override)
    : await readAppearanceOverride(options.overrideFile)
  if (!options.dbPath && lastKnownGood) {
    const mode = override === 'auto' ? lastKnownGood.orcaMode : override
    return { ...lastKnownGood, override, mode }
  }
  const orcaMode = 'system'
  return {
    mode: override === 'auto' ? orcaMode : override,
    orcaMode,
    override,
    font: '',
    light: { ...DEFAULT_PALETTES.light },
    dark: { ...DEFAULT_PALETTES.dark }
  }
}

export async function setAppearanceOverride(override, options = {}) {
  const saved = await writeAppearanceOverride(override, options.overrideFile)
  return readAppearance({ ...options, override: saved })
}

export function watchAppearance(onChange, options = {}) {
  const dbPath = options.dbPath || defaultDb
  const dir = dirname(dbPath)
  const file = basename(dbPath)
  let timer, last = '', closed = false

  async function check(emitInitial = false) {
    if (closed) return
    const current = emitInitial ? await readAppearance(options) : await readAppearanceStrict(options)
    if (!current) return // Keep last known good appearance on transient read error; never flicker.
    const serialized = JSON.stringify(current)
    if (!last) {
      last = serialized
      if (emitInitial) onChange(current)
      return
    }
    if (serialized !== last) {
      last = serialized
      onChange(current)
    }
  }

  void check(true)
  let watcher
  try {
    watcher = watch(dir, { persistent: false }, (_event, name) => {
      if (closed) return
      if (name && !String(name).startsWith(file)) return
      clearTimeout(timer)
      timer = setTimeout(() => { void check(false) }, 180)
    })
    watcher.on('error', () => watcher?.close())
  } catch { /* fallback to sync on resume */ }

  return {
    async refresh() { await check(false) },
    close() {
      closed = true
      clearTimeout(timer)
      watcher?.close()
    }
  }
}
