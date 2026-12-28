import test from 'node:test'
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { mkdir, mkdtemp, rm, symlink, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import {
  DEFAULT_PALETTES,
  extractPalette,
  loadPluginTheme,
  normalizeMode,
  parseThemeRef,
  readAppearance,
  resolveAppearanceFromSettings,
  watchAppearance
} from '../src/appearance.mjs'

test('mode normalization and theme reference validation reject unsafe inputs', () => {
  assert.equal(normalizeMode('light'), 'light')
  assert.equal(normalizeMode('dark'), 'dark')
  assert.equal(normalizeMode('system'), 'system')
  assert.equal(normalizeMode('other'), 'system')
  assert.deepEqual(parseThemeRef('plugin:gongxliang.claude-paper/claude-paper-light'), {
    pluginKey: 'gongxliang.claude-paper',
    themeId: 'claude-paper-light'
  })
  assert.equal(parseThemeRef('plugin:../evil/theme'), null)
  assert.equal(parseThemeRef('plugin:a/b/c'), null)
  assert.equal(parseThemeRef('not-a-ref'), null)
})

test('extractPalette keeps safe CSS colors and rejects injections', () => {
  const palette = extractPalette({
    '--background': '#F8F7F4',
    '--primary': 'rgb(172, 75, 43)',
    '--foreground': 'red; background:url(javascript:alert(1))',
    '--border': 'expression(1)'
  }, 'light')
  assert.equal(palette.background, '#F8F7F4')
  assert.equal(palette.primary, 'rgb(172, 75, 43)')
  assert.equal(palette.foreground, DEFAULT_PALETTES.light.foreground)
  assert.equal(palette.border, DEFAULT_PALETTES.light.border)
})

test('resolveAppearanceFromSettings resolves installed plugin themes and blocks path traversal', async t => {
  const root = await mkdtemp(join(tmpdir(), 'appearance-'))
  t.after(() => rm(root, { recursive: true, force: true }))
  const pluginsDir = join(root, 'plugins')
  const hash = 'a'.repeat(64)
  const themeDir = join(pluginsDir, 'demo.paper', hash, 'themes')
  await mkdir(themeDir, { recursive: true })
  await writeFile(join(pluginsDir, 'demo.paper', 'current'), hash)
  await writeFile(join(root, 'secret.json'), JSON.stringify({ base: 'light', tokens: { '--background': '#000000' } }))
  await symlink(join(root, 'secret.json'), join(themeDir, 'escape.json'))
  await writeFile(join(pluginsDir, 'demo.paper', hash, 'orca-plugin.json'), JSON.stringify({
    contributes: {
      themes: [
        { id: 'paper-light', path: 'themes/light.json' },
        { id: 'paper-dark', path: 'themes/dark.json' },
        { id: 'evil-link', path: 'themes/escape.json' }
      ]
    }
  }))
  await writeFile(join(themeDir, 'light.json'), JSON.stringify({
    base: 'light',
    tokens: { '--background': '#F8F7F4', '--sidebar': '#F1F0EC', '--primary': '#AC4B2B', '--foreground': '#262522' }
  }))
  await writeFile(join(themeDir, 'dark.json'), JSON.stringify({
    base: 'dark',
    tokens: { '--background': '#201F1D', '--primary': '#D97757', '--foreground': '#E4E1D9' }
  }))

  const resolved = await resolveAppearanceFromSettings({
    theme: 'light',
    appFontFamily: 'Geist',
    pluginAppThemeLight: 'plugin:demo.paper/paper-light',
    pluginAppThemeDark: 'plugin:demo.paper/paper-dark'
  }, { pluginsDir, bundledDir: join(root, 'none') })

  assert.equal(resolved.mode, 'light')
  assert.equal(resolved.font, 'Geist')
  assert.equal(resolved.light.background, '#F8F7F4')
  assert.equal(resolved.light.sidebar, '#F1F0EC')
  assert.equal(resolved.light.primary, '#AC4B2B')
  assert.equal(resolved.dark.background, '#201F1D')
  assert.equal(resolved.dark.primary, '#D97757')

  // Symlink escaping plugin root must be rejected
  assert.equal(await loadPluginTheme('plugin:demo.paper/evil-link', { pluginsDir, bundledDir: join(root, 'none') }), null)
})

test('readAppearance and watchAppearance track profile-state.db mode changes', { timeout: 5000 }, async t => {
  const root = await mkdtemp(join(tmpdir(), 'appearance-db-'))
  t.after(() => rm(root, { recursive: true, force: true }))
  const dbPath = join(root, 'profile-state.db')
  const execSql = sql => execFileSync('/usr/bin/sqlite3', [dbPath, sql])
  execSql(`CREATE TABLE profile_state_documents (domain TEXT PRIMARY KEY, payload TEXT NOT NULL);
           INSERT INTO profile_state_documents(domain, payload) VALUES ('settings', '{"theme":"light"}');`)

  const initial = await readAppearance({ dbPath, pluginsDir: join(root, 'none'), bundledDir: join(root, 'none') })
  assert.equal(initial.mode, 'light')

  const seen = []
  let resolveLight, resolveDark
  const sawLight = new Promise(r => { resolveLight = r })
  const sawDark = new Promise(r => { resolveDark = r })
  const watcher = watchAppearance(state => {
    seen.push(state.mode)
    if (state.mode === 'light') resolveLight(state)
    if (state.mode === 'dark') resolveDark(state)
  }, { dbPath, overrideFile: join(root, 'appearance.json'), pluginsDir: join(root, 'none'), bundledDir: join(root, 'none') })
  t.after(() => watcher.close())

  await sawLight
  execSql(`UPDATE profile_state_documents SET payload='{"theme":"dark"}' WHERE domain='settings';`)
  const updated = await sawDark
  assert.equal(updated.mode, 'dark')
  assert.ok(seen.includes('light'))
  assert.ok(seen.includes('dark'))
})
