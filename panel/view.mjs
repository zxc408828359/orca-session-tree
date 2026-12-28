import {preferences, makeTree, viewOf, inside, archivedBy} from './tree.mjs'

const $=id=>document.getElementById(id)
const floating=document.body.dataset.surface==='float'
const icons={
  bolt:'M13 2 4 14h7l-1 8 9-12h-7l1-8Z',
  bell:'M18 8a6 6 0 1 0-12 0c0 7-3 9-3 9h18s-3-2-3-9M13.7 21a2 2 0 0 1-3.4 0',
  bellOff:'M13.7 21a2 2 0 0 1-3.4 0M18.6 13A17.9 17.9 0 0 1 18 8 6 6 0 0 0 9.3 2.6M6.3 6.3A6 6 0 0 0 6 8c0 7-3 9-3 9h14M2 2l20 20',
  sun:'M12 4v2m0 12v2M4 12H2m20 0h-2m-2.3-5.7 1.4-1.4M4.9 19.1l1.4-1.4m0-11.4L4.9 4.9m14.2 14.2-1.4-1.4M16 12a4 4 0 1 1-8 0 4 4 0 0 1 8 0Z',
  moon:'M20.5 14.5A8.5 8.5 0 1 1 9.5 3.5a6.8 6.8 0 0 0 11 11Z',
  follow:'M12 2v4m0 12v4M2 12h4m12 0h4M20 12a8 8 0 1 1-16 0 8 8 0 1 1 16 0M14 12a2 2 0 1 1-4 0 2 2 0 1 1 4 0',
  pause:'M8 5v14m8-14v14',
  float:'M9 19H4a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2v4M10 12h12v9H10zM5 7h6',
  need:'M12 3 2 20h20L12 3zm0 6v5m0 2.5v.5',
  working:'M21 12a9 9 0 1 1-9-9m4 1 1 1m3 3 .5 1',
  failed:'M21 12a9 9 0 1 1-18 0 9 9 0 0 1 18 0m-12-3 6 6m0-6-6 6',
  unread:'M21 12a9 9 0 1 1-18 0 9 9 0 0 1 18 0ZM8.5 12.2l2.3 2.3 4.8-5',
  progress:'M3 17l5-5 4 3 8-9m-5 0h5v5',
  waiting:'M21 12a9 9 0 1 1-18 0 9 9 0 0 1 18 0M12 6v6l4 2',
  side:'M4 3h16a1 1 0 0 1 1 1v16a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1V4a1 1 0 0 1 1-1ZM10 3v18m-4-12h1m-1 3h1m-1 3h1',
  mark:'M5 9v8a2 2 0 0 0 2 2h8M5 12h10M2 3h6v6H2zM15 9h7v6h-7zM15 17h7v5h-7z',
  arrow:'m9 6 6 6-6 6', down:'m6 9 6 6 6-6', back:'m14 6-6 6 6 6',
  refresh:'M20 10a8 8 0 0 0-14-4L3 9m0-6v6h6M4 14a8 8 0 0 0 14 4l3-3m0 6v-6h-6',
  settings:'M3 6h7m4 0h7M3 18h12m4 0h2M3 12h1m4 0h13M10 4h4v4h-4zM4 10h4v4H4zm11 6h4v4h-4z',
  search:'M18 10.5a7.5 7.5 0 1 1-15 0 7.5 7.5 0 0 1 15 0zM16 16l5 5',
  close:'m6 6 12 12M6 18 18 6',
  more:'M5 12a.9.9 0 1 0 0 .1M12 12a.9.9 0 1 0 0 .1M19 12a.9.9 0 1 0 0 .1',
  focus:'M3 9V5a2 2 0 0 1 2-2h4m6 0h4a2 2 0 0 1 2 2v4m0 6v4a2 2 0 0 1-2 2h-4m-6 0H5a2 2 0 0 1-2-2v-4M16 12a4 4 0 1 1-8 0 4 4 0 1 1 8 0',
  star:'m12 2 3 6.5 7 1-5 5 1.2 7L12 18l-6.2 3.5L7 14.5l-5-5 7-1Z',
  chat:'M5 4h14a2 2 0 0 1 2 2v10a2 2 0 0 1-2 2h-9l-6 3v-3a2 2 0 0 1-1-2V6a2 2 0 0 1 2-2Z',
  root:'M3 7V5a1 1 0 0 1 1-1h6l3 3h7a1 1 0 0 1 1 1v11a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1ZM3 10h18',
  pin:'m15 3 6 6-3 1-5 6 .5 4.5-10-10L8 11l6-5zM9 15l-6 6',
  archive:'M3 4h18v5H3zM5 9v11h14V9M10 13h4',
  edit:'m4 15 12-12 5 5L9 20l-6 1zM13 6l5 5',
  split:'M4 5v14m0-7h5q2 0 2-2V7q0-2 2-2h6m-4-3 4 3-4 4M4 19h15m-4-4 4 4-4 3',
  move:'M3 7V4h7l3 3h8v6M3 7v12h8m2-3h8l-4-4m4 4-4 4',
  undo:'M3 5v6h6M3 11a9 9 0 1 1 1.5 6',
  home:'m2 11 10-8 10 8M5 9v12h5v-7h4v7h5V9',
  check:'m4 12 5 5 11-11',
  jump:'M6 18 18 6M7 6h11v11'
}
function el(tag,cls='',txt) {
  const e=document.createElement(tag)
  if(cls) e.className=cls
  if(txt!==undefined) e.textContent=txt
  return e
}
function svg(key) {
  const ns='http://www.w3.org/2000/svg', s=document.createElementNS(ns,'svg'), p=document.createElementNS(ns,'path')
  s.setAttribute('viewBox','0 0 24 24');s.setAttribute('aria-hidden','true')
  p.setAttribute('d',icons[key]);p.setAttribute('fill','none');p.setAttribute('stroke','currentColor')
  p.setAttribute('stroke-linecap','round');p.setAttribute('stroke-linejoin','round')
  s.append(p);return s
}
function glyph(key) {const e=el('span','glyph '+key);e.append(svg(key));return e}
function button(cls,label,icon,fn,txt) {
  const b=el('button',cls)
  b.type='button';b.title=label;b.setAttribute('aria-label',label)
  if(icon)b.append(svg(icon))
  if(txt)b.append(el('span','clip',txt))
  b.onclick=e=>{e.stopPropagation(); fn(e)}
  return b
}
function when(ms) {
  if (!ms) return ''
  const d=new Date(ms),now=new Date()
  if (d.toDateString()===now.toDateString()) return [d.getHours(),d.getMinutes()].map(x=>String(x).padStart(2,'0')).join(':')
  return (d.getMonth()+1)+'/'+d.getDate()
}
for (const [id,key] of Object.entries({tab:'side','help-close':'close',mark:'mark',down:'down',glass:'search',clear:'close',options:'settings',refresh:'refresh'})) $(id).append(svg(key))

let scheduledBot=null
let filter='',bot='',selected='',data=null,prefs=preferences(),model=makeTree([],prefs)
let summary=null,overview=false,summaryRefreshing=false
let notifyState={settings:{enabled:true,sound:true,completed:true,need:true,failed:true},history:[],unread:0}
let archive=false,refreshing=false,queued=false,dirty=false,lastRefresh=0
let pendingWrites=Promise.resolve(),clearMessage,prevFocus
const prefKey=id=>'tree-v1-'+id
// The panel frame also exposes a document proxy, but no document will ever be delivered.
const editor=document.body.dataset.surface==='editor' ? window.orca?.document : null
const follow=followState()
let deferredFollow=false

const stateOrder=['need','failed','working','unread','waiting','progress']
const urgentStates=['need','failed','working','unread']
function primaryState(stats){
  if(!stats)return null
  for(const k of stateOrder) if(stats[k]>0) return {key:k,count:stats[k]}
  return null
}
function statusTooltip(b){
  const parts=stateOrder.filter(k=>b.stats?.[k]>0).map(k=>statusNames[k]+' '+b.stats[k])
  if(parts.length)return b.name+' · '+parts.join(' · ')
  return b.name+(b.count!=null?' · 空闲 · '+b.count+' 会话':'')
}
function avatarFace(cls,b){
  const face=el('span',cls+(b.avatar?'':' tone-'+(b.tone??0)))
  if(b.avatar){
    const img=document.createElement('img')
    img.src=b.avatar;img.alt=''
    face.append(img)
  }else{
    face.textContent=b.short||b.name.slice(0,2)
  }
  return face
}
function railBadge(stats,totalOverride=null){
  const top=primaryState(stats)
  if(!top)return null
  const isUrgent=urgentStates.includes(top.key)
  const count=totalOverride!=null?totalOverride:top.count
  const b=el('span','rail-badge '+top.key+(isUrgent?'':' dot'))
  if(isUrgent)b.textContent=count>9?'9+':String(count)
  return b
}
function renderRail(){
  const botsList=summary?.bots||data?.bots||[]
  const globalBtn=$('all-active')
  const totals=summary?.totals||{need:0,working:0,failed:0,unread:0,waiting:0,progress:0}
  const urgentTotal=(totals.need||0)+(totals.failed||0)+(totals.working||0)+(totals.unread||0)
  const allTotal=urgentTotal+(totals.waiting||0)+(totals.progress||0)
  globalBtn.classList.toggle('active',overview)
  globalBtn.classList.toggle('has-active',allTotal>0)
  globalBtn.setAttribute('aria-pressed',String(overview))
  const gParts=stateOrder.filter(k=>totals[k]>0).map(k=>statusNames[k]+' '+totals[k])
  globalBtn.title=gParts.length?'全局活跃 · '+gParts.join(' · '):'全局活跃 · 当前所有 Bot 均为空闲'
  globalBtn.replaceChildren(svg('bolt'))
  const gBadge=railBadge(totals,urgentTotal||allTotal)
  if(gBadge)globalBtn.append(gBadge)

  const box=$('rail-bots')
  box.replaceChildren(...botsList.map(b=>{
    const active=!overview && b.id===bot
    const btn=el('button','rail-item rail-bot'+(active?' active':''))
    btn.type='button'
    btn.setAttribute('role','listitem')
    btn.setAttribute('aria-pressed',String(active))
    btn.setAttribute('aria-label',b.name)
    btn.title=statusTooltip(b)
    btn.append(avatarFace('rail-face',b))
    const badge=railBadge(b.stats)
    if(badge)btn.append(badge)
    btn.onclick=()=>{
      if(overview || b.id!==bot)manualBot(b.id,b.name)
    }
    return btn
  }))
}
function paintHeaderTitle(){
  if(overview){
    $('bot-title').textContent='全局活跃'
    $('mark').replaceChildren(svg('bolt'))
  }else{
    const cur=(summary?.bots||data?.bots||[]).find(x=>x.id===bot)
    $('bot-title').textContent=cur?.name||'需求会话树'
    $('mark').replaceChildren(svg('mark'))
  }
}

function nextThemeOverride(st){
  const ov=st?.override||'auto'
  if(ov==='auto')return st?.dark?'light':'dark'
  const orcaDark=st?.orcaMode==='dark'
  if(ov==='dark')return orcaDark?'auto':'light'
  return orcaDark?'dark':'auto'
}
function paintThemeButton(){
  const st=window.__orcaAppearanceState||{override:'auto',dark:document.documentElement.classList.contains('dark'),orcaMode:'system'}
  const pinned=st.override==='light'||st.override==='dark'
  const iconKey=st.dark?'moon':'sun'
  const modeLabel=st.override==='light'?'已固定浅色':st.override==='dark'?'已固定深色':'跟随 Orca（'+(st.dark?'深色':'浅色')+'）'
  const tip='外观：'+modeLabel+' · 点击切换'
  for(const id of ['theme-btn','theme-mini']){
    const btn=$(id)
    if(!btn)continue
    btn.hidden=!floating
    btn.classList.toggle('pinned',pinned)
    btn.title=tip;btn.setAttribute('aria-label',tip)
    btn.replaceChildren(svg(iconKey))
  }
}
async function applyThemeOverride(override){
  try{
    const res=await orca.plugin.request('tree.theme',{override})
    if(!res?.ok)throw Error()
    window.__applyOrcaAppearance?.(res)
    paintThemeButton()
    const msg=override==='light'?'外观已固定为浅色':override==='dark'?'外观已固定为深色':'外观已恢复跟随 Orca'
    notice(msg)
  }catch{hint('未能保存外观设置，请稍后重试。')}
}
for(const id of ['theme-btn','theme-mini']){
  $(id).onclick=()=>void applyThemeOverride(nextThemeOverride(window.__orcaAppearanceState))
}
window.addEventListener('session-tree-appearance',paintThemeButton)

function paintNotifyButton(){
  const enabled=notifyState?.settings?.enabled!==false
  const unread=notifyState?.unread||0
  const tip=!enabled?'跨会话通知已暂停 · 点击管理':unread?'跨会话通知 · '+unread+' 条未读':'跨会话通知（已开启）· 点击管理或测试'
  for(const id of ['notify-btn','notify-mini']){
    const btn=$(id)
    if(!btn)continue
    btn.classList.toggle('muted-bell',!enabled)
    btn.title=tip;btn.setAttribute('aria-label',tip)
    btn.replaceChildren(svg(enabled?'bell':'bellOff'))
    if(unread>0){
      const b=el('span','rail-badge need',unread>9?'9+':String(unread))
      btn.append(b)
    }
  }
}
async function syncNotifyState(){
  try{
    const res=await orca.plugin.request('tree.notify.state',{})
    if(res?.ok){
      notifyState={settings:res.settings,history:res.history||[],unread:res.unread||0}
      paintNotifyButton()
    }
  }catch{}
}
async function updateNotifyConfig(patch){
  try{
    const res=await orca.plugin.request('tree.notify.config',patch)
    if(res?.ok){
      notifyState={settings:res.settings,history:res.history||[],unread:res.unread||0}
      paintNotifyButton()
      if(!$('shade').hidden && $('sheet')?.dataset.view==='notify')showNotifications()
    }
  }catch{hint('未能保存通知设置，请稍后重试。')}
}
window.addEventListener('session-tree-notify',e=>{
  const ev=e?.detail
  if(ev && ev.id){
    notifyState.history=[ev,...(notifyState.history||[]).filter(x=>x.id!==ev.id)].slice(0,30)
    notifyState.unread=(notifyState.history||[]).reduce((n,x)=>n+(x.read?0:1),0)
    paintNotifyButton()
    if(!$('shade').hidden && $('sheet')?.dataset.view==='notify')showNotifications()
  }
  void refreshSummary(true)
  if(!overview && ev?.kind==='completed')refreshAfterEvent()
})
window.addEventListener('session-tree-notify-opened',e=>{
  const info=e?.detail
  if(info?.botId && info?.chatId)applyLocalUnread(info.botId,info.chatId,false)
  if(floating && info?.botId){
    follow.noteHostBot(info.botId)
    if(follow.resumeFromPeek()){
      paintFollow()
      void syncActive({reload:true})
    }
  }
  void syncNotifyState()
  void refreshSummary(true)
})
for(const id of ['notify-btn','notify-mini']){
  $(id).onclick=()=>showNotifications()
}
$('all-active').onclick=()=>{
  overview=!overview
  filter=''
  $('search').value=''
  $('list').scrollTop=0
  render()
  if(overview)void refreshSummary(true)
}

function paintFollow(reason=''){
  const button=$('follow')
  const on=follow.enabled
  button.hidden=!floating||overview
  button.setAttribute('aria-pressed',String(on))
  button.title=!on
    ?(follow.locked?'已手动暂停跟随 · 点击恢复自动跟随':'正在查看其他 Bot · 点开会话、切回当前 Bot 或点此恢复跟随')
    :(reason||'跟随当前 Bot · 点击暂停锁定')
  button.classList.toggle('pending',on&&!!reason)
  button.replaceChildren(svg(on?'follow':'pause'),document.createTextNode(on?(reason?'待同步':'跟随'):'已暂停'))
}
function maySwitch(token){
  if(token==null)return true
  if(!follow.current(token)||window.treePaused)return false
  if(!$('shade').hidden){deferredFollow=true;return false}
  return true
}
async function syncActive({reload=false,force=false,fallback=''}={}){
  if(!floating||!follow.enabled||window.treePaused)return
  if(overview){void refreshSummary(force);return}
  const token=follow.start()
  if(!maySwitch(token))return
  const result=await orca.plugin.request('tree.active',{}).catch(()=>null)
  if(!maySwitch(token))return
  deferredFollow=false
  if(result?.ok && result.bot)follow.noteHostBot(result.bot)
  paintFollow(!result?.ok?'暂时无法读取当前工作区，保留现有会话树':!result.bot?'当前没有明确的本机 Bot，保留现有会话树':'')
  const id=result?.bot||bot||fallback
  if(reload || force || !data || id!==bot)await refresh(force,id,token)
}
function manualBot(id){
  overview=false
  filter=''
  if(floating){
    follow.onManualBot(id);deferredFollow=false;paintFollow()
  }
  void refresh(true,id)
}
$('follow').onclick=()=>{
  follow.set(!follow.enabled);deferredFollow=false;paintFollow()
  if(follow.enabled)void syncActive({reload:true})
}
$('float').prepend(svg('float'))
$('float').hidden=floating
$('float').onclick=async()=>{
  if(!bot || $('float').disabled)return
  $('float').disabled=true
  try{
    await pendingWrites
    const res=await orca.plugin.request('tree.float',{bot,action:'show'},{timeoutMs:15000})
    if(!res?.ok)throw Error()
    notice('已唤起左侧会话树')
  }catch{hint('未能打开窄窗，请确认「需求会话树」已安装在本机的应用程序目录。')}
  finally{$('float').disabled=false}
}
async function readPrefs(id,legacy=false){
  const seed=(legacy&&!floating)?await orca.storage.get(prefKey(id)):null
  const result=await orca.plugin.request('tree.prefs',{action:'read',bot:id,seed})
  if(!result?.ok)throw Error('prefs')
  return preferences(result.value)
}
let homeName='',initial={},helpDismissed=false,storedPrefs=preferences(),syncRevision=0
function remember() { rememberEditor(editor,bot,selected,archive,$('list').scrollTop,helpDismissed) }
async function syncPrefs(key) {
  if(!bot||key!==prefKey(bot))return
  const revision=++syncRevision
  try {
    await pendingWrites
    const value=await readPrefs(bot)
    if(key!==prefKey(bot)||revision!==syncRevision||!data)return
    if(JSON.stringify(storedPrefs)===JSON.stringify(value))return
    storedPrefs=preferences(value);prefs=value
    model=makeTree(data.entries,prefs)
    if($('shade').hidden)render()
  }catch{hint('分组同步暂不可用，请刷新重试。')}
}
async function launchTab() {
  if(!bot || refreshing || $('tab').disabled)return
  $('tab').disabled=true
  try {
    const res=await orca.plugin.request('tree.tab',{bot,action:'open-in-bot'})
    if(!res?.ok)throw Error('tab')
    notice('在上方标签右键，选「将标签页移至拆分 → 左」')
  }catch{
    hint('未能打开导航便签，可在对应 Bot 里用「＋ → 需求会话树」新建标签。')
  }finally{$('tab').disabled=false}
}
function hint(message) {
  $('hint').hidden=!message
  $('hint').textContent=message
}
function notice(message,undo) {
  clearTimeout(clearMessage)
  const box=$('notice');box.hidden=false
  box.replaceChildren(el('span','clip',message))
  if(undo)box.append(button('','撤销',null,()=>{box.hidden=true;undo()},'撤销'))
  clearMessage=setTimeout(()=>{box.hidden=true},undo?6500:3200)
}
function save(key,value) {
  const saved=JSON.parse(JSON.stringify(value))
  const before=storedPrefs, isPrefs=key===prefKey(bot)
  if(isPrefs) {
    storedPrefs=preferences(saved)
    ++syncRevision
  }
  pendingWrites=pendingWrites.then(async()=>{
    if(!isPrefs)return orca.storage.set(key,saved)
    const result=await orca.plugin.request('tree.prefs',{action:'save',bot:key.slice(8),base:before,value:saved})
    if(!result?.ok)throw Error('prefs')
    if(!floating)await orca.storage.set(key,result.value)
  })
    .catch(()=>hint('偏好未保存，当前视图仍可使用。'))
}
function refreshAfterEvent() {
  dirty=true
  if(document.hidden || !$('shade').hidden || refreshing || queued) return
  queued=true
  setTimeout(()=>{
    queued=false
    if(dirty&&!document.hidden&&$('shade').hidden&&!refreshing){
      if(overview)void refreshSummary(false)
      else void refresh()
    }
  },Math.max(550,Date.now()<lastRefresh+3500 ? lastRefresh+3500-Date.now() : 0))
}
async function refreshSummary(force=false){
  if(summaryRefreshing)return
  summaryRefreshing=true
  try{
    if(overview)lastRefresh=Date.now()
    const next=await orca.plugin.request('tree.summary',{force},{timeoutMs:24000})
    if(next?.ok){
      const changed=JSON.stringify(summary)!==JSON.stringify(next)
      summary=next
      if(changed){
        renderRail()
        if(overview && $('shade').hidden)render()
      }
    }
  }catch{ /* keep last summary */ }
  finally{summaryRefreshing=false}
}
async function refresh(force=false,requested=bot,token=null) {
  if(!maySwitch(token))return
  if(refreshing){
    dirty=true
    if(requested!==bot||force||token!=null)scheduledBot={requested,token,force}
    return
  }
  dirty=false;refreshing=true;lastRefresh=Date.now()
  const visibleRefresh=force||requested!==bot||!data
  if(visibleRefresh){$('refresh').disabled=true;$('bot').disabled=true}
  void refreshSummary(force)
  try {
    const next=await orca.plugin.request('tree.list',{bot:requested,force,homeName,strict:floating&&!!requested&&!!data},{timeoutMs:24000})
    if(!maySwitch(token))return
    if(next.error)throw Error('list')
    const changed=next.bot!==bot
    if(changed) {
      await pendingWrites
      const stored=await readPrefs(next.bot,true)
      if(!maySwitch(token))return
      if(floating){
        follow.remember(bot,{selected,archive,filter,top:$('list').scrollTop,query:$('search').value})
        initial={...follow.restore(next.bot),bot:next.bot}
      }
      filter=initial.filter||''
      bot=next.bot; prefs=preferences(stored); storedPrefs=preferences(stored)
      ++syncRevision
      selected=initial.bot===bot?initial.selected||'':'';archive=initial.bot===bot && !!initial.archive
      $('search').value=initial.query||'';$('list').scrollTop=0
      if(!editor && !floating)save('bot-v1',bot)
    }
    const botsChanged=JSON.stringify(data?.bots)!==JSON.stringify(next.bots)
    if(next.bots && (changed||force||botsChanged)){
      $('bot').replaceChildren(...next.bots.map(b=>new Option(b.name,b.id)))
      $('bot').value=bot
    }
    if(force || changed || botsChanged || JSON.stringify(next.entries)!==JSON.stringify(data?.entries)) {
      data=next;model=makeTree(data.entries,prefs)
      if(changed && !Object.keys(prefs.fold).length) {
        const recent=viewOf(model,prefs).roots.find(n=>n.kids.length)
        if(recent)prefs.fold[recent.id]=false
      }
      if(!$('shade').hidden) dirty=true
      else render()
    }
    if(changed){
      if(initial.bot===bot)$('list').scrollTop=initial.top||0
      initial={}
      remember()
    } else void syncPrefs(prefKey(bot))
    hint(next.hint)
  } catch {
    if(!maySwitch(token))return
    if(data) $('bot').value=bot
    if(token!=null)paintFollow('同步失败，暂时保留当前会话树')
    hint(data?'未能刷新，暂时显示上次结果。':'读取本机会话失败，请检查 Orca 连接并刷新。')
    if(!data)empty('没有可用的会话列表。','重试',()=>refresh(true))
  } finally {
    refreshing=false;$('refresh').disabled=false;$('bot').disabled=false
    if(scheduledBot){
      const job=scheduledBot;scheduledBot=null
      void refresh(job.force,job.requested,job.token)
    }
    else if(dirty)refreshAfterEvent()
  }
}

function update(rebuild=true) {
  save(prefKey(bot),prefs)
  if(rebuild)model=makeTree(data.entries,prefs)
  render()
}
function edit(label,fn) {
  const before=JSON.stringify(prefs),id=bot,oldArchive=archive
  fn()
  const after=JSON.stringify(prefs)
  hide();update()
  notice(label,()=>{
    if(bot!==id || after!==JSON.stringify(prefs))return notice('视图已更改，可通过菜单手动调整')
    prefs=preferences(JSON.parse(before));archive=oldArchive;update()
  })
}
function toggle(key,id) {
  if(prefs[key][id])delete prefs[key][id]
  else prefs[key][id]=true
}
function applyLocalUnread(targetBot,chatId,wantUnread){
  let changed=false
  if(data && targetBot===bot && Array.isArray(data.entries)){
    for(const e of data.entries){
      if(e.id!==chatId)continue
      const cur=Array.isArray(e.states)?e.states:(e.state&&e.state!=='idle'?[e.state]:[])
      if(wantUnread){
        if(!e.closed && !cur.includes('working') && !cur.includes('need') && !cur.includes('failed') && !cur.includes('unread')){
          e.states=['unread',...cur];e.state=e.states[0];e.unread=true;changed=true
        }
      }else if(cur.includes('unread')){
        e.states=cur.filter(s=>s!=='unread');e.state=e.states[0]||'idle';e.unread=false;changed=true
      }
    }
    if(changed)model=makeTree(data.entries,prefs)
  }
  if(summary && !wantUnread){
    const botRow=(summary.bots||[]).find(b=>b.id===targetBot)
    const idx=(summary.active||[]).findIndex(a=>a.botId===targetBot && a.id===chatId && (a.states||[]).includes('unread'))
    if(idx>=0){
      const item=summary.active[idx]
      item.states=(item.states||[]).filter(s=>s!=='unread')
      item.state=item.states[0]||'idle'
      if(!item.states.length)summary.active.splice(idx,1)
      if(botRow?.stats?.unread>0)botRow.stats.unread--
      if(summary.totals?.unread>0)summary.totals.unread--
      changed=true
    }
  }
  if(changed && $('shade').hidden)render()
}
async function setChatUnread(targetBot,chatId,wantUnread){
  try{
    const res=await orca.plugin.request('tree.unread',{action:wantUnread?'unread':'read',bot:targetBot,id:chatId})
    if(!res?.ok)throw Error()
    applyLocalUnread(targetBot,chatId,wantUnread)
    void syncNotifyState()
    void refreshSummary(true)
    notice(wantUnread?'已标记为未读':'已标为已读')
  }catch{notice('未能更新未读状态，请稍后重试')}
}
async function markAllUnreadRead(scopeBot=''){
  try{
    const res=await orca.plugin.request('tree.unread',{action:'read-all',bot:scopeBot})
    if(!res?.ok)throw Error()
    if(data && (!scopeBot || scopeBot===bot)){
      for(const e of data.entries||[]){
        if(Array.isArray(e.states) && e.states.includes('unread')){
          e.states=e.states.filter(s=>s!=='unread');e.state=e.states[0]||'idle';e.unread=false
        }
      }
      model=makeTree(data.entries,prefs)
    }
    if(summary){
      for(const b of summary.bots||[]){
        if(!scopeBot || b.id===scopeBot){if(b.stats)b.stats.unread=0}
      }
      summary.active=(summary.active||[]).filter(a=>{
        if(scopeBot && a.botId!==scopeBot)return true
        a.states=(a.states||[]).filter(s=>s!=='unread')
        a.state=a.states[0]||'idle'
        return a.states.length>0
      })
      if(summary.totals){
        summary.totals.unread=(summary.bots||[]).reduce((s,b)=>s+(b.stats?.unread||0),0)
      }
    }
    if(filter==='unread')filter=''
    render()
    void syncNotifyState()
    void refreshSummary(true)
    notice(scopeBot?'当前 Bot 已全部标为已读':'全部 Bot 已标为已读')
  }catch{notice('未能清除未读，请稍后重试')}
}
async function openChat(n,targetBot=bot) {
  hide()
  try {
    // Existing chats should be focused in their native group, not duplicated.
    const previous=selected
    if(targetBot===bot){selected=n.id; remember()}
    const response=await orca.plugin.request('tree.open',{bot:targetBot,id:n.id}).catch(()=>null)
    if(!response?.ok){if(targetBot===bot){selected=previous;remember()}throw Error('open')}
    applyLocalUnread(targetBot,n.id,false)
    if(floating && targetBot){
      follow.noteHostBot(targetBot)
      if(follow.resumeFromPeek())paintFollow()
    }
    void syncNotifyState()
    void refreshSummary(true)
    if(targetBot===bot){selected=n.id;render();if(n.closed)refreshAfterEvent()}
    else notice('已跳转至「'+(n.botName||'目标 Bot')+'」')
  } catch {notice('未能定位原会话，请刷新后重试')}
}
function focus(n) {
  hide()
  prefs.focus=n?n.root.id:''
  if(n) prefs.fold[n.root.id]=false
  $('search').value='';$('list').scrollTop=0
  archive=false;filter='';update(false)
}
function setArchive(on) {
  archive=on;filter='';$('search').value='';$('list').scrollTop=0;render();remember()
}
function empty(message,label,fn) {
  const box=el('div','empty')
  box.append(svg(overview?'bolt':'mark'),el('div','',message))
  if(label)box.append(button('',label,null,fn,label))
  $('list').replaceChildren(box)
}
function statusChip(k,n=1){
  const label=statusNames[k]+(n>1?' '+n:'')
  const badge=el('span','badge '+k)
  badge.title=label;badge.setAttribute('aria-label',label)
  badge.append(svg(k),document.createTextNode(label))
  return badge
}
function addStatus(row,n,aggregate){
  const keys=Object.keys(statusNames).filter(k=>aggregate?n.stats[k]:!n.closed&&(n.states||[n.state]).includes(k))
  if(!keys.length)return
  row.classList.add('has-state')
  const stack=el('span','badges')
  for(const k of keys.slice(0,2))stack.append(statusChip(k,aggregate?n.stats[k]:1))
  stack.title=keys.map(k=>statusNames[k]+(aggregate?' '+n.stats[k]:'')).join(' · ')
  row.append(stack)
}
function statusBar(totals){
  const box=$('signals')
  const keys=['need','working','unread','failed','waiting','progress'].filter(k=>totals[k]||filter===k||k==='need'||k==='working')
  const nodes=keys.map(k=>{
    const name=statusNames[k], count=totals[k]
    const b=button('signal '+k,'筛选'+name+' · '+count,k,()=>{
      filter=filter===k?'':k
      $('list').scrollTop=0
      render()
    })
    b.append(el('span','signal-title',name),el('strong','',String(count)))
    b.setAttribute('aria-pressed',String(filter===k))
    b.disabled=!count&&filter!==k
    return b
  })
  if(totals.unread>0){
    nodes.push(button('signal-clear',overview?'清除全部 Bot 未读标记':'清除当前 Bot 未读标记','check',()=>void markAllUnreadRead(overview?'':bot),'已读'))
  }
  box.replaceChildren(...nodes)
}
function setFold(n,old) {prefs.fold[n.id]=!old;update(false)}
function heading(label,count,rows) {
  const h=el('div','heading')
  h.append(document.createTextNode(label),el('span','n',String(count)))
  if(rows?.length && !$('search').value && !filter) {
    const close=rows.some(n=>prefs.fold[n.id]===false)
    const name=close?'全部折叠':'全部展开'
    h.append(button('all',name,null,()=>{
      for(const n of rows)prefs.fold[n.id]=close
      update(false)
    },name))
  }
  return h
}
function rowMenu(row,n) {
  row.oncontextmenu=e=>{e.preventDefault();showMenu(model.map.get(n.id))}
  row.append(button('tool more',n.label+' · 更多操作','more',()=>showMenu(model.map.get(n.id))))
}
function labelWithMatch(title,words) {
  const label=el('span','clip')
  const match=words.trim().split(/\s+/).find(word=>word && title.toLowerCase().includes(word.toLowerCase()))
  if(!match){label.textContent=title;return label}
  const i=title.toLowerCase().indexOf(match.toLowerCase())
  label.append(document.createTextNode(title.slice(0,i)),el('span','highlight',title.slice(i,i+match.length)),document.createTextNode(title.slice(i+match.length)))
  return label
}
function group(n,query,focused) {
  const section=el('section','tree')
  const folded= !query && !focused && !filter && prefs.fold[n.id]!==false
  if(!folded)section.classList.add('opened')
  const row=el('div','row group'+(folded?'':' expanded')+(folded&&n.stats.unread>0?' unread':''))
  const action=()=>{if(query||focused||filter)openChat(n);else setFold(n,folded)}
  const label=folded?'展开':'折叠'
  if(!query&&!focused&&!filter) {
    const toggleBtn=button('tool toggle',label+' '+n.label,folded?'arrow':'down',action)
    toggleBtn.setAttribute('aria-expanded',String(!folded));row.append(toggleBtn)
  }
  const jump=button('jump',n.label,n.pinned?'pin':'root',action)
  jump.append(labelWithMatch(n.label,query))
  row.append(jump)
  if(folded)addStatus(row,n,true)
  const count=el('span','count',String(n.count))
  count.title=n.count+' 个会话';row.append(count)
  if(!archive&&!focused)row.append(button('tool','专注此需求','focus',()=>focus(n)))
  rowMenu(row,n);section.append(row)
  if(!folded){
    if(!n.bridge || !filter)section.append(chatRow(n,query,1,true))
    for(const c of n.kids)section.append(chatRow(c,query,1))
  }
  return section
}
function chatRow(n,query,depth=0,isHead=false) {
  const main=n.root.main.id===n.id, nested=n.kids.length>0&&!isHead
  const wrap=el('div',depth>0?'sub'+(depth>5?' compact':''):'')
  const folded=nested && !query && !filter && prefs.fold[n.id]===true
  const isUnread=!n.closed && ((n.states||[n.state]).includes('unread') || (folded && n.stats.unread>0))
  const row=el('div','row'+(n.id===selected?' selected':'')+(n.closed?' bridge':'')+(isUnread?' unread':''))
  if(nested) {
    const toggleBtn=button('tool toggle',(folded?'展开':'折叠')+'子分支',folded?'arrow':'down',()=>setFold(n,folded))
    toggleBtn.disabled=!!query||!!filter;toggleBtn.setAttribute('aria-expanded',String(!folded));row.append(toggleBtn)
  }
  const title=isHead && !query ? (main?'打开主会话':'原始会话') : n.label
  const jump=button('jump',(n.closed?'重新打开：':'打开：')+n.label+' · '+n.id.slice(0,6),null,()=>openChat(n))
  if(!nested || main)jump.append(glyph(n.home?'home':n.pinned?'pin':main&&depth?'star':'chat'))
  jump.append(labelWithMatch(title,query))
  if(!isHead&&main&&depth)jump.append(el('span','tag','主'))
  row.append(jump);addStatus(row,n,folded)
  if(n.closed)row.append(el('span','count','已关闭'))
  else if(folded)row.append(el('span','count','+'+(n.count-1)))
  else row.append(el('span','when',when(n.activity)))
  rowMenu(row,n);wrap.append(row)
  if(!folded&&!isHead)for(const c of n.kids)wrap.append(chatRow(c,query,depth+1))
  return wrap
}

function renderOverview(){
  const search=$('search'),query=search.value.trim(),list=$('list')
  $('tabs').hidden=true
  $('scope').hidden=true
  $('clear').hidden=!search.value
  search.placeholder='搜索全部活跃 Bot 或会话'
  paintFollow()
  paintHeaderTitle()
  renderRail()
  if(!summary){
    statusBar({need:0,working:0,failed:0,unread:0,waiting:0,progress:0})
    empty('正在汇总所有 Bot 状态…')
    return
  }
  statusBar(summary.totals)
  const words=query?query.toLocaleLowerCase().split(/\s+/).filter(Boolean):[]
  const items=(summary.active||[]).filter(item=>{
    if(filter && !(item.states||[]).includes(filter))return false
    if(words.length){
      const hay=(item.botName+' '+item.title).toLocaleLowerCase()
      if(!words.every(w=>hay.includes(w)))return false
    }
    return true
  })
  const byBot=new Map()
  for(const item of items){
    if(!byBot.has(item.botId))byBot.set(item.botId,{
      id:item.botId,name:item.botName,short:item.botShort,tone:item.botTone,avatar:item.botAvatar,rows:[]
    })
    byBot.get(item.botId).rows.push(item)
  }
  const frag=document.createDocumentFragment()
  if(!byBot.size){
    if(filter)return empty('当前所有 Bot 均没有「'+statusNames[filter]+'」的会话','清除筛选',()=>{filter='';render()})
    if(query)return empty('没有匹配的活跃会话','清空搜索',()=>{$('search').value='';render()})
    return empty('所有 Bot 当前均为空闲状态','刷新状态',()=>refreshSummary(true))
  }
  frag.append(heading('跨 Bot 活跃会话 · '+byBot.size+' Bot',items.length))
  for(const grp of byBot.values()){
    const card=el('section','ov-group')
    const head=el('div','ov-head')
    head.append(
      avatarFace('ov-avatar',grp),
      el('span','ov-name clip',grp.name),
      el('span','count',String(grp.rows.length)),
      button('ov-enter','查看 '+grp.name+' 会话树',null,()=>manualBot(grp.id,grp.name),'会话树 →')
    )
    card.append(head)
    for(const item of grp.rows){
      const row=el('div','row'+((item.states||[]).includes('unread')?' unread':''))
      const jump=button('jump','打开 '+item.botName+'：'+item.title,null,()=>openChat(item,item.botId))
      jump.append(glyph(item.home?'home':'chat'),labelWithMatch(item.title,query))
      row.append(jump)
      addStatus(row,item,false)
      row.append(el('span','when',when(item.activity)))
      card.append(row)
    }
    frag.append(card)
  }
  const previous=list.scrollTop
  list.replaceChildren(frag)
  list.scrollTop=previous
}

function render() {
  paintThemeButton()
  if(overview)return renderOverview()
  $('tabs').hidden=false
  $('search').placeholder='搜索需求、分支、别名'
  paintFollow()
  paintHeaderTitle()
  renderRail()
  if(!data)return
  const search=$('search'),query=search.value.trim(),list=$('list')
  const all=viewOf(model,prefs,archive,query)
  statusBar(all.totals)
  const view=filter?viewOf(model,prefs,archive,query,filter):all
  const {roots,focused}=view
  $('clear').hidden=!search.value
  $('archived').textContent='已归档'+(view.archivedCount?' '+view.archivedCount:'')
  for (const [k,on] of [['current',!archive],['archived',archive]]) {
    $(k).classList.toggle('active',on);$(k).setAttribute('aria-pressed',String(on))
  }
  $('total').textContent=roots.length+' 组 · '+view.count+' 会话'
  const scope=$('scope')
  scope.hidden=!focused
  if(focused)scope.replaceChildren(button('','退出专注','back',()=>focus(null),'全部'),glyph('focus'),el('span','clip',focused.label))
  const groups=roots.filter(n=>n.kids.length || prefs.pin[n.id])
  const singles=roots.filter(n=>!n.kids.length&&!prefs.pin[n.id])
  const tree=document.createDocumentFragment()
  if(groups.length){
    if(!focused)tree.append(heading(archive?'已归档的需求':'需求与分支',groups.length,groups.filter(n=>n.kids.length)))
    for(const n of groups)tree.append(n.kids.length?group(n,query,focused):chatRow(n,query))
  }
  if(singles.length){
    if(!focused)tree.append(heading(archive?'已归档的会话':'独立会话',singles.length))
    for(const n of singles)tree.append(chatRow(n,query))
  }
  if(!roots.length) {
    if(filter)return empty('当前没有「'+statusNames[filter]+'」的会话','清除筛选',()=>{filter='';render()})
    if(query) return empty('没有匹配的会话','清空搜索',()=>{$('search').value='';render()})
    if(archive)return empty('还没有归档。归档只整理此视图。','返回会话树',()=>setArchive(false))
    if(focused)return empty('当前需求暂无可见会话。','退出专注',()=>focus(null))
    return empty('暂无可见会话。','显示选项',showSettings)
  }
  const previous=list.scrollTop
  list.replaceChildren(tree)
  list.scrollTop=previous
}
