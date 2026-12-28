import {turnState} from './labels.mjs'

// Needs-you is a decision for this chat. Waiting on an external event and
// an item in progress are not evidence that a model is generating a reply.
export function itemIndex(items,now=Date.now()){
  const map=new Map()
  const add=(id,status)=>{
    if(!id)return
    if(!map.has(id))map.set(id,new Set())
    map.get(id).add(status)
  }
  for (const i of items) {
    if (i.closedAt || Number(i.snoozedUntil)>now)continue
    const status=({needs_you:'need',waiting:'waiting',in_progress:'progress'})[String(i.status).replaceAll('-','_')]
    if(!status)continue
    if(i.chat?.id && !i.chat?.gone)add(i.chat.id,status)
    const askedChat=i.question?.asked?.actor?.chatId||i.question?.asked?.chatId
    if(askedChat)add(askedChat,status)
  }
  return map
}
export function liveIndex(worktrees){
  const live=new Map()
  for(const ws of worktrees)for(const agent of ws.agents||[]){
    if(!agent.orcaSessionId||agent.interrupted)continue
    const key=String(agent.orcaSessionId).toLowerCase()
    const state=turnState(agent)
    if(state!=='idle' && live.get(key)!=='need')live.set(key,state)
  }
  return live
}
export function agentMetaIndex(worktrees){
  const map=new Map()
  for(const ws of worktrees)for(const agent of ws.agents||[]){
    if(!agent.orcaSessionId)continue
    const key=String(agent.orcaSessionId).toLowerCase()
    map.set(key,{
      state:turnState(agent),
      rawState:String(agent.mainAgent?.state||agent.state||''),
      outcome:String(agent.mainAgent?.outcome||''),
      updatedAt:Number(agent.updatedAt||agent.mainAgent?.stateStartedAt||0),
      preview:typeof agent.lastAssistantMessage==='string'?agent.lastAssistantMessage:'',
      title:agent.conversationName||agent.activity?.title||agent.displayName||'',
      interrupted:!!agent.interrupted,
      worktreeId:ws.worktreeId||''
    })
  }
  return map
}
export function chatStatus(c,items,live) {
  if(c.closed)return {state:'idle',states:[]}
  const flags=items.get(c.id)||new Set()
  const turn=turnState(c.lastTurn)
  const active=live.get(c.id.toLowerCase())
  const need=flags.has('need')||turn==='need'||active==='need'
  const working=active!=='need' && (active==='working'||turn==='working')
  const states=[]
  if(need)states.push('need')
  if(working)states.push('working')
  if(!working&&(turn==='failed'||active==='failed'))states.push('failed')
  if(flags.has('waiting'))states.push('waiting')
  if(!states.length && flags.has('progress'))states.push('progress')
  return {state:states[0]||'idle',states}
}
