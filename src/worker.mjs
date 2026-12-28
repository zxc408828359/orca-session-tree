// This module is the sole host bridge. No write access to Orca's stores.
// Only use local bots returned by this installation. No shell, generic SQL, agent launch or send RPC.
import {localOwner,signalChange} from './active.mjs'
import {readAppearance,setAppearanceOverride} from './appearance.mjs'
import {readBotsMeta,shortLabel,sortBotsByMeta,toneFor} from './botsMeta.mjs'
import {NotifyTracker,readNotifySettings,writeNotifySettings} from './notify.mjs'
import {agentMetaIndex,chatStatus,itemIndex,liveIndex} from './status.mjs'
import {createUnreadStore} from './unread.mjs'
import {groupStore} from './shared.mjs'
import {showFloat} from './float.mjs'
import { launchInBot } from './launcher.mjs'
import { join } from 'node:path'
import { orcaDataDir, querySqliteReadOnly, runOrcaCli } from './platform.mjs'
import { displayQuestion, clean, titleFor } from './labels.mjs'

const database = join(orcaDataDir(), 'agent-session-domain.db')
const isId = v => typeof v === 'string' && /^[a-z0-9][a-z0-9_:.-]{0,159}$/i.test(v)
const zeroStats = () => ({ need:0, working:0, failed:0, unread:0, waiting:0, progress:0 })
const stateKeys = ['need','working','failed','unread','waiting','progress']
export function withUnread(st, isUnread) {
  if (!isUnread) return st
  const states = Array.isArray(st?.states) ? st.states : []
  if (states.includes('working') || states.includes('need') || states.includes('failed') || states.includes('unread')) return st
  const next = ['unread', ...states]
  return { state: next[0], states: next, unread: true }
}

async function orca(...args) {
  const stdout = await runOrcaCli([...args, '--environment', 'local', '--json'])
  const result = stdout.trim() ? JSON.parse(stdout) : {}
  if (!result.ok) throw Error('Host unavailable')
  return result.result
}

// Only validated IDs are interpolated. The query returns parent links, not whole records.
// Use the child's fork boundary, not the inherited first turn, for its short label.
async function query(ids, withLabels) {
  if (!ids.length) return []
  if (!ids.every(isId)) throw Error('Bad ID')
  const values = ids.map(id => "'" + id + "'").join(',')
  const fields = "r.session_id AS sid, json_extract(r.record_json,'$.forkedFrom.sessionId') AS parent"
  const sql = withLabels ? `
  WITH links AS (
    SELECT ${fields}, j.epoch AS ep, json_extract(r.record_json,'$.forkedFrom.childBoundary.itemId') AS mark
    FROM agent_session_records r LEFT JOIN journal_chat_state j USING(session_id)
    WHERE r.session_id IN (${values})
  ), bounds AS (
    SELECT links.*, (SELECT ordinal FROM journal_items
      WHERE session_id=sid AND epoch=ep AND item_id=mark) AS lo FROM links
  )
  SELECT sid,parent, CASE WHEN lo IS NOT NULL AND parent IS NOT NULL THEN
    (SELECT (SELECT substr(json_extract(b.value,'$.text'),1,360)
      FROM json_each(i.payload_json,'$.body.blocks') b
      WHERE json_extract(b.value,'$.type')='text' AND length(trim(json_extract(b.value,'$.text')))>0
      LIMIT 1)
    FROM journal_items i WHERE i.session_id=sid AND i.epoch=ep AND i.hidden=0
      AND i.kind='message' AND i.message_role='user' AND i.ordinal>lo
      AND json_extract(i.payload_json,'$.body.from') IS NULL
    ORDER BY i.ordinal LIMIT 1)
  END AS question FROM bounds;
  ` : `SELECT ${fields} FROM agent_session_records r WHERE r.session_id IN (${values});`
  return querySqliteReadOnly(database, sql)
}

async function readLinks(chats) {
  const byId = new Map()
  let labels = true
  for (let i = 0; i < chats.length; i += 160) {
    const ids = chats.slice(i, i + 160).map(c => c.id)
    let rows
    try { rows = await query(ids, labels) }
    catch { labels = false; rows = await query(ids, false) }
    for (const row of rows) byId.set(row.sid,row)
  }
  return { byId, labels }
}

export async function localBots() {
  const [{ bots }, meta] = await Promise.all([orca('bot','list'), readBotsMeta().catch(()=>new Map())])
  const list = bots.filter(b => !b.server && !b.client && isId(b.id) && b.name && !b.name.startsWith('-'))
    .map(b => ({
      id: b.id,
      name: b.name,
      short: shortLabel(b.name),
      tone: toneFor(b.id),
      avatar: meta.get(b.id)?.thumb || '',
      count: b.chats?.count ?? null
    }))
  return sortBotsByMeta(list, meta)
}

async function openItemsRaw(bot){
  const items=[]
  let cursor
  for(let i=0;i<10;i++){
    const page=await orca('bot','item','list','--bot',bot.name,'--limit','100',...(cursor?['--cursor',cursor]:[]))
    if(page.botId!==bot.id)throw Error('Wrong owner')
    items.push(...page.items);cursor=page.nextCursor
    if(!cursor)return items
  }
  throw Error('Partial listing')
}
async function openItems(bot){
  return itemIndex(await openItemsRaw(bot))
}
let liveRequest,liveUntil=0
// Keep compact liveness, agent meta, and ownership fields in memory.
function liveSnapshot(fresh=false){
  if(fresh||!liveRequest||Date.now()>liveUntil){
    liveUntil=Date.now()+2800
    liveRequest=orca('worktree','ps').then(d=>({
      agents:liveIndex(d.worktrees),
      agentMeta:agentMetaIndex(d.worktrees),
      truncated:d.truncated, installationId:d.installationId,
      worktrees:d.worktrees.map(({worktreeId,displayName,isActive,hostId,environment,bot,botOwner,parentWorktreeId,agents})=>({
        worktreeId,displayName,isActive,hostId,environment,bot,botOwner,parentWorktreeId,
        agents:(agents||[]).map(a=>({
          orcaSessionId:a.orcaSessionId,
          state:a.state,
          mainAgent:a.mainAgent,
          activity:a.activity,
          updatedAt:a.updatedAt,
          conversationName:a.conversationName,
          displayName:a.displayName,
          lastAssistantMessage:a.lastAssistantMessage,
          interrupted:!!a.interrupted
        }))
      }))
    })).catch(()=>({agents:new Map(),agentMeta:new Map(),worktrees:[],unavailable:true}))
  }
  return liveRequest
}
export async function loadChats(bot, unreadStore = null) {
  const [response,items,live,unreadSet]=await Promise.all([orca('bot','chats','--all','--bot',bot.name),
    openItems(bot).catch(()=>null),liveSnapshot().then(s=>s.agents),
    unreadStore ? unreadStore.listForBot(bot.id).catch(()=>new Set()) : Promise.resolve(new Set())])
  const chats = response.chats.filter(c => isId(c.id))
  let hint = '', links = new Map()
  try {
    const result = await readLinks(chats)
    links = result.byId
    if (!result.labels) hint = '暂时无法提取首问，已使用会话标题。'
    if (links.size < chats.length) hint = '部分会话缺少本机分叉信息，已独立列出。'
  } catch {
    hint = '未能读取本机分叉关系，暂按独立会话显示。'
  }
  const names = new Map(chats.map(c => [c.id, c.home ? '主聊天' : clean(c.title)]))
  const entries = chats.map(c => {
    const meta = links.get(c.id)
    const parent = names.has(meta?.parent) && meta.parent !== c.id ? meta.parent : ''
    const original = names.get(c.id)
    const question = parent ? displayQuestion(meta?.question) || displayQuestion(c.lastAsked) : ''
    const title = titleFor(c, original, names.get(parent), question)
    const status = c.closed ? chatStatus(c, items||new Map(), live) : withUnread(chatStatus(c, items||new Map(), live), unreadSet.has(c.id))
    return { id:c.id, parent, title, original: original !== title ? original : '',
      activity:Number(c.lastActivityAt) || 0, closed:!!c.closed, home:!!c.home, ...status }
  })
  if(!items)hint+=' 事项状态暂不可用。'
  return { entries, hint }
}

function ownerBotForWorktree(ws, worktrees, botById, botByName, installationId) {
  if (ws.hostId && ws.hostId !== 'local' || ws.environment?.id && ws.environment.id !== 'local') return null
  let cur = ws
  const seen = new Set()
  while (cur && !seen.has(cur.worktreeId)) {
    seen.add(cur.worktreeId)
    const owner = cur.botOwner
    if (owner?.botId && (!owner.installationId || !installationId || owner.installationId === installationId)) {
      if (botById.has(owner.botId)) return botById.get(owner.botId)
    }
    if (cur.bot && botByName.has(cur.bot)) return botByName.get(cur.bot)
    if (!cur.parentWorktreeId) return null
    cur = worktrees.find(x => x.worktreeId === cur.parentWorktreeId)
  }
  return null
}

export default function activate(api, hooks = {}) {
  if(api.events?.on){
    let lastId
    api.events.on('workspace.changed',({context}={})=>{
      const id=context?.workspaceId
      if(id && id===lastId)return
      lastId=id
      return signalChange()
    })
  }
  const store=groupStore()
  const unreadStore=createUnreadStore()
  const tracker=new NotifyTracker()
  let notifySettings=null
  async function getNotifySettings(){
    if(!notifySettings)notifySettings=await readNotifySettings()
    return notifySettings
  }
  async function migrate(id,seed){
    const current=await store.read(id)
    if(current)return current
    const legacy=seed||await api.storage?.get?.('tree-v1-'+id)
    return legacy?store.update(id,null,legacy):null
  }
  let registry = new Map(), refreshed = 0, listing
  let summaryCache = null, summaryUntil = 0, summaryInflight = null
  const latest = new Map(), inflight = new Map()
  async function bots(force) {
    if (listing) return listing
    if (!force && registry.size && Date.now()-refreshed<60000) return [...registry.values()]
    listing = localBots().then(list => {
      refreshed = Date.now()
      registry = new Map(list.map(x => [x.id,x]))
      return list
    }).finally(() => { listing = undefined })
    return listing
  }
  async function fetchBot(bot) {
    if (inflight.has(bot.id)) return inflight.get(bot.id)
    const pending = loadChats(bot, unreadStore).then(data => {
      latest.set(bot.id, new Set(data.entries.map(c => c.id)))
      return data
    }).finally(() => inflight.delete(bot.id))
    inflight.set(bot.id, pending)
    return pending
  }
  async function buildSummary(force=false) {
    if (!force && summaryCache && Date.now() < summaryUntil) return summaryCache
    if (summaryInflight) return summaryInflight
    summaryInflight = (async () => {
      const [list, snap, cfg] = await Promise.all([bots(force), liveSnapshot(force), getNotifySettings()])
      const live = snap.agents || new Map()
      const agentMeta = snap.agentMeta || new Map()
      const totals = zeroStats()
      const active = []
      const notifyRows = []
      const workingClear = []
      const pendingOpenChats = []
      const seenChatIds = new Set()
      const botById = new Map(list.map(b => [b.id, b]))
      const botByName = new Map(list.map(b => [b.name, b]))
      const now = Date.now()

      const enriched = await Promise.all(list.map(async b => {
        const stats = zeroStats()
        try {
          const [chatRes, rawItems, savedPrefs] = await Promise.all([
            orca('bot','chats','--bot',b.name),
            openItemsRaw(b).catch(()=>[]),
            store.read(b.id).catch(()=>null)
          ])
          const items = itemIndex(rawItems, now)
          const aliases = savedPrefs?.alias || {}
          const openChats = (chatRes.chats || []).filter(c => isId(c.id))
          const openChatIdSet = new Set(openChats.map(c => c.id))
          const knownIds = latest.get(b.id) || new Set()
          for (const c of openChats) {
            knownIds.add(c.id)
            seenChatIds.add(c.id.toLowerCase())
          }
          latest.set(b.id, knownIds)

          for (const c of openChats) {
            const st = chatStatus(c, items, live)
            const meta = agentMeta.get(c.id.toLowerCase())
            const rawTitle = c.home ? '主聊天' : clean(c.title)
            const title = aliases[c.id] || rawTitle
            const lastTurnAt = Math.max(Number(c.lastTurn?.at) || 0, meta?.updatedAt || 0)
            const activity = Math.max(Number(c.lastActivityAt) || 0, lastTurnAt)
            if (st.states.includes('working')) workingClear.push({ botId: b.id, chatId: c.id })
            notifyRows.push({
              botId: b.id,
              botName: b.name,
              botShort: b.short,
              botTone: b.tone,
              botAvatar: b.avatar,
              chatId: c.id,
              title,
              preview: c.lastSaid || meta?.preview || c.lastAsked || '',
              states: st.states,
              lastTurnState: c.lastTurn?.state || meta?.rawState || '',
              lastTurnOutcome: c.lastTurn?.outcome || meta?.outcome || '',
              lastTurnAt,
              activity
            })
            pendingOpenChats.push({ bot: b, stats, chat: c, title, activity, st })
          }

          const homeChatId = openChats.find(c => c.home)?.id || openChats[0]?.id || ''
          // Standalone open needs_you items (including deleted/gone chats or re-asked questions).
          for (const item of rawItems) {
            if (item.closedAt || Number(item.snoozedUntil) > now) continue
            const normStatus = String(item.status || '').replaceAll('-', '_')
            if (normStatus !== 'needs_you') continue
            const askedChatId = item.question?.asked?.actor?.chatId || item.question?.asked?.chatId || ''
            const linkedChatId = (askedChatId && openChatIdSet.has(askedChatId))
              ? askedChatId
              : (item.chat?.id && !item.chat?.gone && openChatIdSet.has(item.chat.id) ? item.chat.id : '')
            const targetChatId = linkedChatId || homeChatId
            const coveredByChat = !!linkedChatId && !!items.get(linkedChatId)?.has('need')
            const stamp = String(item.question?.eventId || item.question?.asked?.at || item.updatedAt || item.version || '')
            notifyRows.push({
              notifyKey: 'item:' + (item.uid || item.number),
              botId: b.id,
              botName: b.name,
              botShort: b.short,
              botTone: b.tone,
              botAvatar: b.avatar,
              chatId: targetChatId,
              title: item.title || '待确认事项',
              preview: item.question?.text || item.doneMeans || '',
              states: ['need'],
              needStamp: stamp,
              lastTurnState: 'waiting',
              lastTurnOutcome: '',
              lastTurnAt: Number(item.question?.asked?.at || item.updatedAt) || 0,
              activity: Number(item.updatedAt) || 0
            })
            if (!coveredByChat) {
              stats.need++; totals.need++
              active.push({
                botId: b.id,
                botName: b.name,
                botShort: b.short,
                botTone: b.tone,
                botAvatar: b.avatar,
                id: targetChatId || ('item-' + item.number),
                title: item.title || '待确认事项',
                activity: Number(item.updatedAt) || 0,
                home: false,
                closed: false,
                state: 'need',
                states: ['need']
              })
            }
          }
          return { ...b, count: openChats.length, stats }
        } catch {
          return { ...b, stats }
        }
      }))

      // Include Bot-owned worktree agents (e.g. child worktrees like release-9558-*) not in bot chats.
      const enrichedById = new Map(enriched.map(b => [b.id, b]))
      for (const ws of snap.worktrees || []) {
        const owner = ownerBotForWorktree(ws, snap.worktrees, botById, botByName, snap.installationId)
        if (!owner) continue
        const botRow = enrichedById.get(owner.id)
        for (const ag of ws.agents || []) {
          if (!ag.orcaSessionId || ag.interrupted) continue
          const low = String(ag.orcaSessionId).toLowerCase()
          if (seenChatIds.has(low)) continue
          seenChatIds.add(low)
          const meta = agentMeta.get(low)
          const states = meta?.state && meta.state !== 'idle' ? [meta.state] : []
          const title = clean(ag.conversationName || ag.activity?.title || ag.displayName || ws.displayName || '工作区会话')
          const originChatId = ws.botOwner?.originChatSessionId || ''
          notifyRows.push({
            notifyKey: 'wt:' + owner.id + ':' + ag.orcaSessionId,
            botId: owner.id,
            botName: owner.name,
            botShort: owner.short,
            botTone: owner.tone,
            botAvatar: owner.avatar,
            chatId: originChatId,
            worktreeId: ws.worktreeId || '',
            title: (ws.displayName && !title.includes(ws.displayName) ? ws.displayName + ' · ' : '') + title,
            preview: ag.lastAssistantMessage || '',
            states,
            lastTurnState: meta?.rawState || String(ag.state || ''),
            lastTurnOutcome: meta?.outcome || '',
            lastTurnAt: meta?.updatedAt || 0,
            activity: meta?.updatedAt || 0
          })
          if (states.length && botRow) {
            for (const k of states) if (k in botRow.stats) { botRow.stats[k]++; totals[k]++ }
            active.push({
              botId: owner.id,
              botName: owner.name,
              botShort: owner.short,
              botTone: owner.tone,
              botAvatar: owner.avatar,
              id: originChatId || ag.orcaSessionId,
              title: (ws.displayName ? ws.displayName + ' · ' : '') + title,
              activity: meta?.updatedAt || 0,
              home: false,
              closed: false,
              state: states[0],
              states
            })
          }
        }
      }

      const emitted = tracker.ingest(notifyRows, cfg, now)
      await unreadStore.syncTransitions({ completed: tracker.lastCompleted, clear: workingClear }).catch(() => {})
      const unreadMap = await unreadStore.snapshot().catch(() => ({}))
      for (const rec of pendingOpenChats) {
        const st = withUnread(rec.st, !!unreadMap[rec.bot.id]?.[rec.chat.id])
        if (!st.states.length) continue
        for (const k of st.states) {
          if (k in rec.stats) { rec.stats[k]++; totals[k]++ }
        }
        active.push({
          botId: rec.bot.id,
          botName: rec.bot.name,
          botShort: rec.bot.short,
          botTone: rec.bot.tone,
          botAvatar: rec.bot.avatar,
          id: rec.chat.id,
          title: rec.title,
          activity: rec.activity,
          home: !!rec.chat.home,
          closed: false,
          ...st
        })
      }
      if (emitted.length && typeof hooks.onNotify === 'function') {
        for (const ev of emitted) hooks.onNotify(ev)
      }
      const rank = item => {
        for (let i = 0; i < stateKeys.length; i++) if (item.states.includes(stateKeys[i])) return i
        return stateKeys.length
      }
      active.sort((a, b) => rank(a) - rank(b) || b.activity - a.activity)
      const result = { ok: true, bots: enriched, active, totals, unread: tracker.snapshot().unread }
      summaryCache = result
      summaryUntil = Date.now() + 2500
      return result
    })().finally(() => { summaryInflight = null })
    return summaryInflight
  }

  api.panels.handle('tree.appearance',async ()=>{
    try{
      return {ok:true,...await readAppearance()}
    }catch{return {ok:false}}
  })
  api.panels.handle('tree.theme',async input=>{
    if(!input || !['auto','light','dark'].includes(input.override))return {ok:false}
    try{
      return {ok:true,...await setAppearanceOverride(input.override)}
    }catch{return {ok:false}}
  })
  api.panels.handle('tree.summary',async input=>{
    try{
      return await buildSummary(input?.force === true)
    }catch{return {ok:false}}
  })
  api.panels.handle('tree.notify.state',async ()=>{
    try{
      const settings = await getNotifySettings()
      return { ok: true, settings, ...tracker.snapshot() }
    }catch{return {ok:false}}
  })
  api.panels.handle('tree.notify.config',async input=>{
    if(!input || typeof input !== 'object')return {ok:false}
    try{
      notifySettings = await writeNotifySettings(input)
      return { ok: true, settings: notifySettings, ...tracker.snapshot() }
    }catch{return {ok:false}}
  })
  api.panels.handle('tree.notify.read',async input=>{
    try{
      const snap = tracker.markRead({
        id: typeof input?.id === 'string' ? input.id : '',
        all: input?.all === true,
        clear: input?.clear === true
      })
      return { ok: true, settings: await getNotifySettings(), ...snap }
    }catch{return {ok:false}}
  })
  api.panels.handle('tree.notify.test',async input=>{
    try{
      const [list, cfg] = await Promise.all([bots(false), getNotifySettings()])
      const chosen = list.find(b => b.id === input?.bot) || list[0]
      const known = chosen ? [...(latest.get(chosen.id) || [])][0] || '' : ''
      const ev = tracker.record({
        id: 'test-' + Date.now().toString(36),
        kind: input?.kind === 'need' || input?.kind === 'failed' ? input.kind : 'completed',
        botId: chosen?.id || '',
        botName: chosen?.name || '需求会话树',
        botShort: chosen?.short || '通知',
        botTone: chosen?.tone ?? 0,
        botAvatar: chosen?.avatar || '',
        chatId: known,
        worktreeId: '',
        title: '支付风险用户标记与黑名单购买限制技术方案及客户端接口文档',
        preview: '可以实现，整体改造难度不大。\n• 建议直接复用现有账号封禁响应协议，HTTP 401 返回统一错误码 CONSUMER_ACCOUNT_BANNED，data 置空。\n• 已核对测试环境后端与 iOS 客户端处理逻辑，无需额外改版即可生效。',
        sound: cfg.sound,
        durationSec: cfg.durationSec,
        at: Date.now(),
        read: false
      })
      if (typeof hooks.onNotify === 'function') hooks.onNotify(ev)
      return { ok: true, event: ev, settings: cfg, ...tracker.snapshot() }
    }catch{return {ok:false}}
  })
  api.panels.handle('tree.active',async ()=>{
    try{
      const [snapshot,known]=await Promise.all([liveSnapshot(true),bots(false)])
      if(snapshot.unavailable)return {ok:false}
      let bot=localOwner(snapshot,known)
      if(!bot && snapshot.worktrees.some(r=>r.isActive && (r.bot || r.botOwner?.botId)))bot=localOwner(snapshot,await bots(true))
      return {ok:true,bot}
    }catch{return {ok:false}}
  })
  api.panels.handle('tree.list', async input => {
    try {
      const list = await bots(input?.force === true)
      if(input?.strict && !registry.has(input.bot))return {error:'原 Bot 已不可用。'}
      const bot = registry.get(input?.bot) || list.find(x=>x.name===input?.homeName) || list.find(x=>x.name==='海外内容负责人') || list[0]
      if (!bot) return { error:'未找到本机 Bot。' }
      try {
        const data = await fetchBot(bot)
        return { bots:list, bot:bot.id, ...data }
      } catch { return { bots:list, bot:bot.id, error:'读取会话失败，请刷新或更换 Bot。' } }
    } catch { return { error:'未能连接本机 Orca，请稍后刷新。' } }
  })
  api.panels.handle('tree.prefs',async input=>{
    if(!isId(input?.bot))return {ok:false}
    try{
      if(!registry.has(input.bot))await bots(true)
      if(!registry.has(input.bot))return {ok:false}
      const value=input.action==='save'&&input.value&&input.base?
        await store.update(input.bot,input.base,input.value):await migrate(input.bot,input.seed)
      return {ok:true,value}
    }catch{return {ok:false}}
  })
  api.panels.handle('tree.float',async input=>{
    if(!isId(input?.bot)||input.action!=='show')return {ok:false}
    try{
      await bots(false)
      if(!registry.has(input.bot))return {ok:false}
      await Promise.all([...registry.keys()].map(id=>migrate(id)))
      return {ok:await showFloat(input.bot)}
    }catch{return {ok:false}}
  })
  api.panels.handle('tree.tab', async input => {
    if (!isId(input?.bot) || input?.action!=='open-in-bot') return {ok:false}
    try {
      await bots(true)
      const owner=registry.get(input.bot)
      if (!owner) return {ok:false}
      await launchInBot(owner,orca)
      return {ok:true}
    } catch { return {ok:false} }
  })
  api.panels.handle('tree.unread',async input=>{
    const action = input?.action
    if(!['read','unread','read-all'].includes(action))return {ok:false}
    try{
      if(action==='read-all'){
        const botId = typeof input?.bot==='string' && input.bot ? input.bot : ''
        if(botId && !isId(botId))return {ok:false}
        await unreadStore.markAllRead(botId)
        tracker.markRead(botId ? { botId } : { all: true })
        summaryUntil = 0
        return { ok: true, ...tracker.snapshot() }
      }
      if(!isId(input?.bot) || !isId(input?.id))return {ok:false}
      if(action==='read'){
        await unreadStore.markRead(input.bot, input.id)
        tracker.markRead({ botId: input.bot, chatId: input.id })
      } else {
        await unreadStore.markUnread(input.bot, input.id, Date.now())
      }
      summaryUntil = 0
      return { ok: true, ...tracker.snapshot() }
    }catch{return {ok:false}}
  })
  api.panels.handle('tree.open', async input => {
    try {
      const id = input?.id
      const bot = registry.get(input?.bot)
      if (!isId(id) || !bot || !latest.get(bot.id)?.has(id)) {
        // An idle worker may have been reaped since this tab was rendered.
        if (!isId(id) || !isId(input?.bot)) return {ok:false}
        await bots(true)
        const owner = registry.get(input.bot)
        if (!owner) return {ok:false}
        await fetchBot(owner)
        if (!latest.get(owner.id)?.has(id)) return {ok:false}
      }
      const owner = registry.get(input.bot)
      if (!owner) return {ok:false}
      await orca('bot','chats','open',id,'--bot',owner.name,'--focus')
      await unreadStore.markRead(owner.id, id).catch(()=>{})
      tracker.markRead({ botId: owner.id, chatId: id })
      summaryUntil = 0
      return {ok:true}
    } catch { return {ok:false} }
  })
}
