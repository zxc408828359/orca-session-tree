import {createInterface} from 'node:readline'
import activate from './src/worker.mjs'
import {watchChanges} from './src/active.mjs'
import {watchAppearance} from './src/appearance.mjs'
let timer
watchChanges(()=>{
  clearTimeout(timer)
  timer=setTimeout(()=>process.stdout.write('{"event":"workspace.changed"}\n'),120)
}).catch(()=>{}) // foreground refresh and periodic sync still work
const appearanceWatcher=watchAppearance(value=>{
  process.stdout.write(JSON.stringify({event:'appearance.changed',value})+'\n')
})
const methods=new Map()
activate({panels:{handle:(name,fn)=>methods.set(name,fn)}},{
  onNotify:value=>process.stdout.write(JSON.stringify({event:'notify.push',value})+'\n')
})
const allowed=new Set([
  'tree.appearance','tree.theme','tree.summary','tree.active','tree.list','tree.open','tree.prefs','tree.unread',
  'tree.notify.state','tree.notify.config','tree.notify.read','tree.notify.test'
])

// Background watcher across all local bots' open sessions so other chats
// still notify even when Orca is in background or focused on another chat.
let polling=false
async function pollNotifications(){
  if(polling)return
  polling=true
  try{await methods.get('tree.summary')({force:true})}
  catch{ /* transient host hiccup */ }
  finally{polling=false}
}
void pollNotifications()
const pollInterval=setInterval(()=>void pollNotifications(),3500)

async function handle(line){
  let id
  try{
    const req=JSON.parse(line)
    id=req.id
    if(!Number.isSafeInteger(id) || !allowed.has(req.name))throw Error()
    const value=await methods.get(req.name)(req.input)
    if(req.name==='tree.theme')void appearanceWatcher.refresh()
    process.stdout.write(JSON.stringify({id,value})+'\n')
  }catch{process.stdout.write(JSON.stringify({id,failed:true})+'\n')}
}
const input=createInterface({input:process.stdin,crlfDelay:Infinity})
input.on('line',s=>void handle(s))
input.on('close',()=>{clearInterval(pollInterval);appearanceWatcher.close();process.exit(0)})
