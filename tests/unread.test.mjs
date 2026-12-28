import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { createUnreadStore } from '../src/unread.mjs'
import { NotifyTracker } from '../src/notify.mjs'
import { withUnread } from '../src/worker.mjs'
import { makeTree, preferences, viewOf } from '../panel/tree.mjs'

test('UnreadStore persists across instances, syncs transitions and rejects bad IDs', async t => {
  const dir = await mkdtemp(join(tmpdir(), 'st-unread-'))
  t.after(() => rm(dir, { recursive: true, force: true }))
  const file = join(dir, 'unread.json')
  const storeA = createUnreadStore(file)
  const storeB = createUnreadStore(file)
  const now = Date.now()

  assert.equal(await storeA.markUnread('../bad', 'c1', now), false)
  assert.equal(await storeA.markUnread('bot1', 'c1', now), true)
  assert.equal(await storeA.markUnread('bot2', 'c2', now + 1), true)

  // Separate store instance reads persisted unread immediately.
  assert.deepEqual([...(await storeB.listForBot('bot1'))], ['c1'])
  assert.deepEqual([...(await storeB.listForBot('bot2'))], ['c2'])

  // syncTransitions marks new completions and clears chats that restarted working.
  await storeB.syncTransitions({
    completed: [{ botId: 'bot1', chatId: 'c3', at: now + 2 }],
    clear: [{ botId: 'bot1', chatId: 'c1' }]
  })
  assert.deepEqual([...(await storeA.listForBot('bot1'))], ['c3'])

  // markAllRead for one bot leaves other bots untouched.
  assert.equal(await storeA.markAllRead('bot1'), true)
  assert.deepEqual([...(await storeB.listForBot('bot1'))], [])
  assert.deepEqual([...(await storeB.listForBot('bot2'))], ['c2'])

  // Global markAllRead clears everything.
  assert.equal(await storeA.markAllRead(), true)
  assert.deepEqual(await storeB.snapshot(), {})
})

test('withUnread adds unread only when not working, need or failed', () => {
  assert.deepEqual(withUnread({ state: 'idle', states: [] }, true), { state: 'unread', states: ['unread'], unread: true })
  assert.deepEqual(withUnread({ state: 'progress', states: ['progress'] }, true), { state: 'unread', states: ['unread', 'progress'], unread: true })
  assert.deepEqual(withUnread({ state: 'working', states: ['working'] }, true), { state: 'working', states: ['working'] })
  assert.deepEqual(withUnread({ state: 'need', states: ['need'] }, true), { state: 'need', states: ['need'] })
  assert.deepEqual(withUnread({ state: 'failed', states: ['failed'] }, true), { state: 'failed', states: ['failed'] })
  assert.deepEqual(withUnread({ state: 'idle', states: [] }, false), { state: 'idle', states: [] })
})

test('NotifyTracker tracks completed chats even when banners are muted and clears by chatId', () => {
  const tracker = new NotifyTracker(1000)
  const muted = { enabled: false, sound: false, completed: false, need: true, failed: true }
  tracker.ingest([
    { botId: 'b1', chatId: 'c1', states: ['working'], lastTurnState: 'open', lastTurnAt: 1000 }
  ], muted, 1100)
  assert.equal(tracker.lastCompleted.length, 0)

  const events = tracker.ingest([
    { botId: 'b1', chatId: 'c1', states: [], lastTurnState: 'settled', lastTurnOutcome: 'success', lastTurnAt: 2000 }
  ], muted, 2100)
  assert.equal(events.length, 0)
  assert.equal(tracker.lastCompleted.length, 1)
  assert.equal(tracker.lastCompleted[0].chatId, 'c1')

  // Repeated poll does not re-emit completion.
  tracker.ingest([
    { botId: 'b1', chatId: 'c1', states: [], lastTurnState: 'settled', lastTurnOutcome: 'success', lastTurnAt: 2000 }
  ], muted, 2500)
  assert.equal(tracker.lastCompleted.length, 0)

  // markRead by botId + chatId marks matching notification history items read.
  tracker.record({ id: 'n1', kind: 'completed', botId: 'b1', chatId: 'c1', read: false })
  tracker.record({ id: 'n2', kind: 'completed', botId: 'b1', chatId: 'c2', read: false })
  const snap = tracker.markRead({ botId: 'b1', chatId: 'c1' })
  assert.equal(snap.unread, 1)
  assert.equal(snap.history.find(x => x.id === 'n1').read, true)
  assert.equal(snap.history.find(x => x.id === 'n2').read, false)
})

test('viewOf aggregates unread counts on collapsed groups and filters by unread', () => {
  const p = preferences()
  const entries = [
    { id: 'root', parent: '', title: '主需求', activity: 10, closed: false, state: 'idle', states: [] },
    { id: 'kid1', parent: 'root', title: '子分支完成', activity: 20, closed: false, state: 'unread', states: ['unread'] },
    { id: 'other', parent: '', title: '空闲会话', activity: 5, closed: false, state: 'idle', states: [] }
  ]
  const tree = makeTree(entries, p)
  const all = viewOf(tree, p)
  assert.equal(all.totals.unread, 1)
  assert.equal(all.roots[0].stats.unread, 1)
  const onlyUnread = viewOf(tree, p, false, '', 'unread')
  assert.equal(onlyUnread.roots.length, 1)
  assert.equal(onlyUnread.roots[0].id, 'root')
  assert.equal(onlyUnread.roots[0].kids.length, 1)
  assert.equal(onlyUnread.roots[0].kids[0].id, 'kid1')
})
