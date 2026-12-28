import {join} from 'node:path'
import {constants,watch} from 'node:fs'
import {mkdir,open,utimes} from 'node:fs/promises'
import {pluginDataDir} from './platform.mjs'

// Never infer ownership from a workspace title, repo, last activity or chat text.
export function localOwner(snapshot, bots) {
  const rows=snapshot?.worktrees
  if(!Array.isArray(rows)||snapshot.truncated===true)return null
  const active=rows.filter(row=>row.isActive===true)
  if(active.length!==1)return null
  let row=active[0]
  const seen=new Set()
  while(row && !seen.has(row.worktreeId)){
    seen.add(row.worktreeId)
    if(row.hostId && row.hostId!=='local'||row.environment?.id&&row.environment.id!=='local')return null
    const owner=row.botOwner
    if(owner?.installationId && snapshot.installationId && owner.installationId!==snapshot.installationId)return null
    if(owner?.botId){
      const bot=bots.find(b=>b.id===owner.botId)
      return bot && (!row.bot || bot.name===row.bot) ? bot.id : null
    }
    if(row.bot){
      const matches=bots.filter(b=>b.name===row.bot)
      return matches.length===1 ? matches[0].id : null
    }
    if(!row.parentWorktreeId)return null
    row=rows.find(x=>x.worktreeId===row.parentWorktreeId)
  }
  return null
}

// Relay only a change of timestamp. No paths from host events, chat content,
// bot ids or commands ever travel in this signal. The companion resolves the
// actual active bot itself; missed events are covered by the normal refresh.
const pulse=join(pluginDataDir(),'workspace.pulse')
const openFlags=(constants.O_RDONLY||0)|(constants.O_NOFOLLOW||0)|(constants.O_NONBLOCK||0)
const createFlags=(constants.O_CREAT||0)|openFlags
export async function signalChange(path=pulse) {
  if(process.platform==='win32'){
    try{const now=new Date();await utimes(path,now,now)}catch{/* companion not started */}
    return
  }
  let handle
  try {
    handle=await open(path,openFlags)
    if((await handle.stat()).isFile()){const now=new Date();await handle.utimes(now,now)}
  } catch { /* companion not installed, not started or no shared file */ }
  finally{await handle?.close().catch(()=>{})}
}
export async function watchChanges(fn,path=pulse){
  await mkdir(join(path,'..'),{mode:0o700,recursive:true})
  const handle=await open(path,createFlags,0o600)
  try{
    if(!(await handle.stat()).isFile())return
    const watcher=watch(path,{persistent:false},fn)
    watcher.on('error',()=>watcher.close())
    return watcher
  }finally{await handle.close()}
}
