// Only the plugin's own display preferences are shared with the companion.
// No database writes, sockets, generic file operations or chat contents.
import {mkdir,readFile,rename,writeFile,rmdir,stat} from 'node:fs/promises'
import {join} from 'node:path'
import {randomUUID} from 'node:crypto'
import {setTimeout as delay} from 'node:timers/promises'
import {preferences} from '../panel/tree.mjs'
import {mergePreferences} from '../panel/surfaces.mjs'
import {pluginDataDir} from './platform.mjs'
const dir=join(pluginDataDir(),'groups')
export function groupStore(folder=dir){
  function path(id){
    if(!/^[a-z0-9][a-z0-9_.:-]{0,159}$/i.test(id)||typeof id!=='string')throw Error('Invalid bot')
    return join(folder,'tree-v1-'+id+'.json')
  }
  async function read(id){
    try{return preferences(JSON.parse(await readFile(path(id),'utf8')))}
    catch(e){if(e.code!=='ENOENT')throw e;return null}
  }
  async function update(id,base,value){
    const file=path(id),lock=file+'.lock'
    await mkdir(folder,{mode:0o700,recursive:true})
    for(let i=0;;i++){
      try{await mkdir(lock,{mode:0o700});break}
      catch(e){
        if(e.code!=='EEXIST'||i>=80)throw e
        if(i===20 && (await stat(lock).catch(()=>null))?.mtimeMs<Date.now()-30000)await rmdir(lock).catch(()=>{})
        await delay(25)
      }
    }
    try{
      const old=await read(id)
      if(old&&base===null)return old
      const next=base===null?preferences(value):mergePreferences(old||base,preferences(base),preferences(value))
      const bytes=JSON.stringify(next)
      if(Buffer.byteLength(bytes)>1024*1024)throw Error('Too large')
      const temp=file+'.'+randomUUID()
      await writeFile(temp,bytes,{mode:0o600,flag:'wx'})
      await rename(temp,file)
      return next
    }finally{await rmdir(lock)}
  }
  return {read,update}
}
