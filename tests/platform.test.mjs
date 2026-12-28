import test from 'node:test'
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import {
  bundledPluginsDir,
  companionExePath,
  orcaCliPath,
  orcaDataDir,
  pluginDataDir,
  querySqliteReadOnly
} from '../src/platform.mjs'

test('platform path resolvers return clean macOS, Windows and Linux locations', () => {
  const macHome = '/Users/alice'
  assert.equal(orcaDataDir('darwin', {}, macHome), '/Users/alice/Library/Application Support/orca')
  assert.equal(pluginDataDir('darwin', {}, macHome), '/Users/alice/Library/Application Support/local.session-tree')
  assert.equal(companionExePath('darwin', {}, macHome), '/Users/alice/Applications/需求会话树.app/Contents/MacOS/SessionTree')

  const winEnv = { APPDATA: 'C:\\Users\\alice\\AppData\\Roaming', LOCALAPPDATA: 'C:\\Users\\alice\\AppData\\Local' }
  assert.match(orcaDataDir('win32', winEnv, 'C:\\Users\\alice'), /AppData.*Roaming.*orca$/)
  assert.match(pluginDataDir('win32', winEnv, 'C:\\Users\\alice'), /AppData.*Local.*local\.session-tree$/)
  assert.match(companionExePath('win32', winEnv, 'C:\\Users\\alice'), /local\.session-tree.*companion.*SessionTree\.exe$/)

  const hit = join(winEnv.LOCALAPPDATA, 'Programs', 'Orca', 'resources', 'bin', 'orca.cmd')
  assert.equal(orcaCliPath('win32', winEnv, 'C:\\Users\\alice', p => p === hit), hit)
  assert.equal(orcaCliPath('win32', { ...winEnv, ORCA_CLI_COMMAND: 'D:\\Orca\\orca.exe' }, 'C:\\Users\\alice', p => p === 'D:\\Orca\\orca.exe'), 'D:\\Orca\\orca.exe')
  assert.equal(orcaCliPath('win32', winEnv, 'C:\\Users\\alice', () => false), 'orca')
  assert.match(bundledPluginsDir('win32', winEnv, 'C:\\Users\\alice', () => false), /plugins.*launch$/)
})

test('querySqliteReadOnly reads sqlite databases cleanly via built-in node:sqlite', async t => {
  const dir = await mkdtemp(join(tmpdir(), 'plat-db-'))
  t.after(() => rm(dir, { recursive: true, force: true }))
  const dbPath = join(dir, 'sample.db')
  execFileSync('/usr/bin/sqlite3', [dbPath, "CREATE TABLE kv (k TEXT PRIMARY KEY, v TEXT); INSERT INTO kv VALUES ('theme','light');"])
  const rows = await querySqliteReadOnly(dbPath, "SELECT k, v FROM kv WHERE k='theme';")
  assert.deepEqual(rows, [{ k: 'theme', v: 'light' }])
})
