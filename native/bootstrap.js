const systemAppearance=window.matchMedia('(prefers-color-scheme: dark)')
const fallbackPalettes={
  light:{background:'#ffffff',sidebar:'#f7f7f8',card:'#ffffff',popover:'#ffffff',popoverForeground:'#18181b',foreground:'#18181b',muted:'#f4f4f5',mutedForeground:'#686870',accent:'#f0f0f2',border:'#e4e4e7',input:'#d4d4d8',primary:'#2563eb',primaryForeground:'#ffffff',ring:'#2563eb',destructive:'#c2303c',warning:'#b45309',success:'#15803d',info:'#2563eb',purple:'#6d4fc2'},
  dark:{background:'#18181b',sidebar:'#141417',card:'#202024',popover:'#242429',popoverForeground:'#f4f4f5',foreground:'#ececef',muted:'#27272a',mutedForeground:'#a1a1aa',accent:'#2c2c31',border:'#2e2e34',input:'#3f3f46',primary:'#60a5fa',primaryForeground:'#111318',ring:'#60a5fa',destructive:'#f87171',warning:'#fbbf24',success:'#4ade80',info:'#7cb3f5',purple:'#b8a0ff'}
}
const cssMap={
  background:'--orca-background',
  sidebar:'--orca-sidebar',
  card:'--orca-card',
  popover:'--orca-popover',
  popoverForeground:'--orca-popover-foreground',
  foreground:'--orca-foreground',
  muted:'--orca-muted',
  mutedForeground:'--orca-muted-foreground',
  accent:'--orca-accent',
  border:'--orca-border',
  input:'--orca-input',
  primary:'--orca-primary',
  primaryForeground:'--orca-primary-foreground',
  ring:'--orca-ring',
  destructive:'--orca-destructive',
  warning:'--orca-warning',
  success:'--orca-success',
  info:'--orca-info',
  purple:'--orca-purple'
}
let orcaAppearance={mode:'system',orcaMode:'system',override:'auto',font:'',light:fallbackPalettes.light,dark:fallbackPalettes.dark}
function resolvedDark(){
  const mode=orcaAppearance?.mode
  return mode==='dark' || (mode!=='light' && systemAppearance.matches)
}
function paintAppearance(){
  const root=document.documentElement
  const dark=resolvedDark()
  const palette=(dark?orcaAppearance?.dark:orcaAppearance?.light) || (dark?fallbackPalettes.dark:fallbackPalettes.light)
  root.classList.toggle('dark',dark)
  root.style.colorScheme=dark?'dark':'light'
  for(const [k,cssVar] of Object.entries(cssMap)){
    const v=palette?.[k]
    if(typeof v==='string' && v)root.style.setProperty(cssVar,v)
    else root.style.removeProperty(cssVar)
  }
  if(orcaAppearance?.font){
    root.style.setProperty('--orca-font-sans',`"${orcaAppearance.font}",-apple-system,BlinkMacSystemFont,"PingFang SC","Microsoft YaHei UI",sans-serif`)
  }else{
    root.style.removeProperty('--orca-font-sans')
  }
  window.__orcaAppearanceState={...orcaAppearance,dark}
  window.dispatchEvent(new CustomEvent('session-tree-appearance',{detail:window.__orcaAppearanceState}))
}
window.__applyOrcaAppearance=next=>{
  if(next && typeof next==='object'){
    orcaAppearance=next
    paintAppearance()
  }
}
systemAppearance.addEventListener('change',paintAppearance)
paintAppearance()

function createRequestTransport(){
  if(window.webkit?.messageHandlers?.tree){
    return (name,input)=>window.webkit.messageHandlers.tree.postMessage(JSON.parse(JSON.stringify({name,input})))
  }
  if(window.chrome?.webview){
    let seq=0
    const pending=new Map()
    window.chrome.webview.addEventListener('message',e=>{
      const msg=e?.data
      if(!msg||typeof msg!=='object')return
      if(msg.event==='workspace.changed'){window.dispatchEvent(new Event('session-tree-workspace'));return}
      if(msg.event==='appearance.changed'&&msg.value){window.__applyOrcaAppearance(msg.value);return}
      if(msg.event==='notify.push'&&msg.value){window.dispatchEvent(new CustomEvent('session-tree-notify',{detail:msg.value}));return}
      if(msg.event==='notify.opened'&&msg.value){window.dispatchEvent(new CustomEvent('session-tree-notify-opened',{detail:msg.value}));return}
      if(msg.event==='show'){window.treePaused=false;window.dispatchEvent(new CustomEvent('session-tree-show',{detail:msg.bot||''}));return}
      const entry=pending.get(msg.id)
      if(!entry)return
      pending.delete(msg.id)
      if(msg.error)entry.reject(new Error(String(msg.error)))
      else entry.resolve(msg.value)
    })
    return (name,input)=>new Promise((resolve,reject)=>{
      const id=++seq
      pending.set(id,{resolve,reject})
      window.chrome.webview.postMessage({id,name,input:JSON.parse(JSON.stringify(input||{}))})
      setTimeout(()=>{if(pending.delete(id))reject(new Error('timeout'))},25000)
    })
  }
  return ()=>Promise.reject(new Error('bridge unavailable'))
}

window.orca={
  plugin:{request:createRequestTransport()},
  storage:{},on(){}
}
function syncAppearance(){
  window.orca.plugin.request('tree.appearance',{}).then(res=>{
    if(res?.ok)window.__applyOrcaAppearance(res)
  }).catch(()=>{})
}
window.addEventListener('session-tree-show',syncAppearance)
syncAppearance()
