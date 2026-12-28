import {spawn} from 'node:child_process'
import {homedir} from 'node:os'
import {companionExePath} from './platform.mjs'

export async function showFloat(id){
  if((process.platform!=='darwin' && process.platform!=='win32')||typeof id!=='string'||!/^[a-z0-9][a-z0-9_.:-]{0,159}$/i.test(id))return false
  const app=companionExePath()
  if(!app)return false
  // Detached from the idle lifetime of the plugin worker. The companion takes
  // a per-user lock and routes subsequent launches to the same floating window.
  return new Promise(resolve=>{
    const env=process.platform==='darwin'
      ? {HOME:homedir(),PATH:'/usr/bin:/bin:/usr/sbin:/sbin',LANG:'en_US.UTF-8'}
      : {...process.env}
    const child=spawn(app,['--bot',id],{cwd:homedir(),detached:true,windowsHide:true,stdio:['ignore','pipe','ignore'],env})
    let settled=false
    const done=ok=>{if(settled)return;settled=true;clearTimeout(timer);child.stdout?.destroy();child.unref();resolve(ok)}
    const timer=setTimeout(()=>done(false),7000)
    child.once('error',()=>done(false))
    child.stdout.once('data',line=>done(line.toString().trim()==='ready'))
    child.stdout.once('end',()=>done(false))
  })
}
