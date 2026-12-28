import test from 'node:test'
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { readAppearance, readAppearanceStrict, setAppearanceOverride, watchAppearance } from '../src/appearance.mjs'
import { shortLabel, sortBotsByMeta, toneFor } from '../src/botsMeta.mjs'

test('shortLabel produces crisp 2-char abbreviations for all bot roles', () => {
  assert.equal(shortLabel('总管-泡泡'), '泡泡')
  assert.equal(shortLabel('海外内容负责人'), '海内')
  assert.equal(shortLabel('海外交易负责人'), '海交')
  assert.equal(shortLabel('海外TikTok负责人'), 'TK')
  assert.equal(shortLabel('版权商业化负责人'), '版权')
  assert.equal(shortLabel('服务器管理'), '服务')
  assert.equal(shortLabel('星漫负责人'), '星漫')
  assert.equal(shortLabel('幻境负责人'), '幻境')
})

test('sortBotsByMeta follows Orca sidebarOrder and toneFor is deterministic', () => {
  const bots = [
    { id: 'c', name: '幻境负责人' },
    { id: 'a', name: '总管-泡泡' },
    { id: 'b', name: '海外内容负责人' }
  ]
  const meta = new Map([['a', { order: 0 }], ['b', { order: 1 }], ['c', { order: 7 }]])
  assert.deepEqual(sortBotsByMeta(bots, meta).map(x => x.id), ['a', 'b', 'c'])
  assert.equal(toneFor('a'), toneFor('a'))
  assert.ok(toneFor('a') >= 0 && toneFor('a') < 8)
})

test('appearance override pins light/dark independently of Orca settings and persists', async t => {
  const root = await mkdtemp(join(tmpdir(), 'override-'))
  t.after(() => rm(root, { recursive: true, force: true }))
  const dbPath = join(root, 'profile-state.db')
  const overrideFile = join(root, 'appearance.json')
  execFileSync('/usr/bin/sqlite3', [dbPath,
    `CREATE TABLE profile_state_documents (domain TEXT PRIMARY KEY, payload TEXT NOT NULL);
     INSERT INTO profile_state_documents(domain, payload) VALUES ('settings', '{"theme":"light"}');`
  ])
  const opts = { dbPath, overrideFile, pluginsDir: join(root, 'none'), bundledDir: join(root, 'none') }

  assert.equal((await readAppearance(opts)).mode, 'light')
  const pinnedDark = await setAppearanceOverride('dark', opts)
  assert.equal(pinnedDark.override, 'dark')
  assert.equal(pinnedDark.mode, 'dark')
  assert.equal(pinnedDark.orcaMode, 'light')

  // Persisted across reads
  assert.equal((await readAppearance(opts)).mode, 'dark')

  const restored = await setAppearanceOverride('auto', opts)
  assert.equal(restored.override, 'auto')
  assert.equal(restored.mode, 'light')
})

test('transient DB read failure returns null and never flickers watcher to system mode', async t => {
  const root = await mkdtemp(join(tmpdir(), 'flicker-'))
  t.after(() => rm(root, { recursive: true, force: true }))
  const missingDb = join(root, 'missing.db')
  assert.equal(await readAppearanceStrict({ dbPath: missingDb }), null)

  const dbPath = join(root, 'profile-state.db')
  execFileSync('/usr/bin/sqlite3', [dbPath,
    `CREATE TABLE profile_state_documents (domain TEXT PRIMARY KEY, payload TEXT NOT NULL);
     INSERT INTO profile_state_documents(domain, payload) VALUES ('settings', '{"theme":"light"}');`
  ])
  const seen = []
  const w = watchAppearance(s => seen.push(s.mode), { dbPath, overrideFile: join(root, 'ov.json'), pluginsDir: join(root, 'none'), bundledDir: join(root, 'none') })
  t.after(() => w.close())
  await new Promise(r => setTimeout(r, 150))
  await rm(dbPath)
  await w.refresh()
  assert.deepEqual(seen, ['light'])
})
