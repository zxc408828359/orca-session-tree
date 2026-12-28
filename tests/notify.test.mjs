import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import {
  DEFAULT_NOTIFY_SETTINGS,
  NotifyTracker,
  cleanPreview,
  readNotifySettings,
  writeNotifySettings
} from '../src/notify.mjs'
import { itemIndex } from '../src/status.mjs'
import { turnState } from '../src/labels.mjs'

const row = (botId, chatId, extra = {}) => ({
  botId,
  botName: botId === 'b1' ? '总管-泡泡' : '海外内容负责人',
  botShort: botId === 'b1' ? '泡泡' : '海内',
  botTone: 0,
  chatId,
  title: '需求 ' + chatId,
  preview: '**完成** `测试` https://example.com/a?token=1',
  states: [],
  lastTurnState: 'settled',
  lastTurnOutcome: 'success',
  lastTurnAt: 1000,
  activity: 1000,
  ...extra
})

test('cleanPreview strips markdown, keeps rich multi-line preview, and redacts URLs cleanly', () => {
  const long = '### 核查结果汇总\n**已修复** `api.ts` 见 [文档](https://internal.example.com/a) 和 https://secret.example.com/x\n- 第一项：已核对测试环境后端与客户端接口字段完全一致，均返回统一封禁错误码且响应体结构兼容旧版本\n- 第二项：已补齐跨站同步单测并验证全部通过，可直接进入联调阶段并同步安排灰度发布检查\n- 第三项：上线后观察核心支付转化指标、网关错误率与告警面板五分钟确认无异常'
  const text = cleanPreview(long)
  assert.ok(text.includes('已修复'))
  assert.ok(text.includes('文档'))
  assert.ok(text.includes('• 第一项'))
  assert.ok(text.length > 140)
  assert.ok(!text.includes('secret.example.com'))
  assert.ok(!text.includes('**'))
})

test('NotifyTracker never fires on baseline seed, detects completed/need/failed across bots and deduplicates', () => {
  const tracker = new NotifyTracker(1000)

  // Baseline seed must emit nothing even if chats are already working/need/failed
  const seeded = tracker.ingest([
    row('b1', 'c1', { states: ['working'], lastTurnState: 'open', lastTurnAt: 900 }),
    row('b1', 'c2', { states: ['need'], lastTurnState: 'open', lastTurnAt: 950 }),
    row('b2', 'c3', { states: [], lastTurnState: 'settled', lastTurnAt: 900 })
  ], DEFAULT_NOTIFY_SETTINGS, 1100)
  assert.equal(seeded.length, 0)

  // c1 completes, c2 stays need (no duplicate), c3 finishes a fast turn, b2/c4 newly fails
  const second = tracker.ingest([
    row('b1', 'c1', { states: [], lastTurnState: 'settled', lastTurnOutcome: 'success', lastTurnAt: 2000 }),
    row('b1', 'c2', { states: ['need'], lastTurnState: 'open', lastTurnAt: 950 }),
    row('b2', 'c3', { states: [], lastTurnState: 'settled', lastTurnOutcome: 'success', lastTurnAt: 2100 }),
    row('b2', 'c4', { states: ['failed'], lastTurnState: 'settled', lastTurnOutcome: 'failure', lastTurnAt: 2200 })
  ], DEFAULT_NOTIFY_SETTINGS, 2300)

  assert.deepEqual(second.map(e => `${e.botId}:${e.chatId}:${e.kind}`).sort(), [
    'b1:c1:completed',
    'b2:c3:completed',
    'b2:c4:failed'
  ])
  assert.equal(tracker.snapshot().unread, 3)

  // Repeating same snapshot produces zero duplicate notifications
  const third = tracker.ingest([
    row('b1', 'c1', { states: [], lastTurnState: 'settled', lastTurnOutcome: 'success', lastTurnAt: 2000 }),
    row('b1', 'c2', { states: ['need'], lastTurnState: 'open', lastTurnAt: 950 }),
    row('b2', 'c3', { states: [], lastTurnState: 'settled', lastTurnOutcome: 'success', lastTurnAt: 2100 }),
    row('b2', 'c4', { states: ['failed'], lastTurnState: 'settled', lastTurnOutcome: 'failure', lastTurnAt: 2200 })
  ], DEFAULT_NOTIFY_SETTINGS, 3000)
  assert.equal(third.length, 0)

  // Marking read and clearing work cleanly
  const oneId = second[0].id
  assert.equal(tracker.markRead({ id: oneId }).unread, 2)
  assert.equal(tracker.markRead({ all: true }).unread, 0)
  assert.equal(tracker.markRead({ clear: true }).history.length, 0)
})

test('NotifyTracker respects disabled master/type settings and persists notify.json', async t => {
  const dir = await mkdtemp(join(tmpdir(), 'notify-cfg-'))
  t.after(() => rm(dir, { recursive: true, force: true }))
  const file = join(dir, 'notify.json')

  assert.deepEqual(await readNotifySettings(file), DEFAULT_NOTIFY_SETTINGS)
  const updated = await writeNotifySettings({ sound: false, completed: false, durationSec: 30 }, file)
  assert.equal(updated.sound, false)
  assert.equal(updated.completed, false)
  assert.equal(updated.need, true)
  assert.equal(updated.durationSec, 30)
  // Invalid duration values are ignored
  const badDur = await writeNotifySettings({ durationSec: 999 }, file)
  assert.equal(badDur.durationSec, 30)
  assert.deepEqual(await readNotifySettings(file), updated)

  const tracker = new NotifyTracker(1000)
  tracker.ingest([row('b1', 'c1', { states: ['working'], lastTurnState: 'open', lastTurnAt: 1000 })], updated, 1100)
  const emitted = tracker.ingest([
    row('b1', 'c1', { states: [], lastTurnState: 'settled', lastTurnOutcome: 'success', lastTurnAt: 2000 }),
    row('b2', 'c2', { states: ['need'], lastTurnState: 'open', lastTurnAt: 2100 })
  ], updated, 2200)
  // completed muted, need allowed, sound false
  assert.equal(emitted.length, 1)
  assert.equal(emitted[0].kind, 'need')
  assert.equal(emitted[0].sound, false)
})

test('standalone needs_you items, re-asked questions, and worktree agents notify without duplicates', () => {
  // itemIndex maps question.asked.actor.chatId even when original chat is gone
  const idx = itemIndex([{
    status: 'needs_you',
    chat: { id: 'gone-chat', gone: true },
    question: { asked: { actor: { chatId: 'live-chat' } } }
  }])
  assert.equal(idx.has('gone-chat'), false)
  assert.equal(idx.get('live-chat')?.has('need'), true)

  // turnState detects nested mainAgent and activity waiting/approval states
  assert.equal(turnState({ state: 'done', mainAgent: { state: 'waiting' } }), 'need')
  assert.equal(turnState({ state: 'done', activity: { status: 'awaiting_approval' } }), 'need')
  assert.equal(turnState({ state: 'done', mainAgent: { state: 'done', outcome: 'failure' } }), 'failed')

  const tracker = new NotifyTracker(1000)
  // Seed baseline with item #43 at event e1 and child worktree working
  tracker.ingest([
    row('b2', 'c1', { notifyKey: 'item:43', states: ['need'], needStamp: 'e1', lastTurnState: 'waiting' }),
    row('b2', 'origin1', { notifyKey: 'wt:b2:ag1', states: ['working'], lastTurnState: 'working', lastTurnAt: 1000 })
  ], DEFAULT_NOTIFY_SETTINGS, 1100)

  // Item #43 re-asked (e2) AND child worktree completes (done)
  const emitted = tracker.ingest([
    row('b2', 'c1', { notifyKey: 'item:43', states: ['need'], needStamp: 'e2', lastTurnState: 'waiting' }),
    row('b2', 'c1', { states: ['need'], lastTurnState: 'waiting' }), // same chat in same cycle must dedup
    row('b2', 'origin1', { notifyKey: 'wt:b2:ag1', states: [], lastTurnState: 'done', lastTurnOutcome: 'success', lastTurnAt: 2500 })
  ], DEFAULT_NOTIFY_SETTINGS, 2600)

  assert.deepEqual(emitted.map(e => `${e.botId}:${e.kind}`).sort(), ['b2:completed', 'b2:need'])
})

test('banner.html inline script parses cleanly with single webview listener', async () => {
  const { readFile } = await import('node:fs/promises')
  const { Script } = await import('node:vm')
  const html = await readFile(new URL('../native/banner.html', import.meta.url), 'utf8')
  const scripts = [...html.matchAll(/<script[^>]*>([\s\S]*?)<\/script>/g)]
  assert.equal(scripts.length, 1)
  const code = scripts[0][1]
  assert.doesNotThrow(() => new Script(code, { filename: 'native/banner.html' }))
  assert.ok(code.includes('function paintTheme()'))
  assert.ok(code.includes('window.__pushBanner ='))
  assert.ok(code.includes('window.__applyBannerTheme ='))
  assert.ok(code.includes('window.__dismissAllBanners ='))
  assert.equal((code.match(/window\.chrome\.webview\.addEventListener/g) || []).length, 1)
})
