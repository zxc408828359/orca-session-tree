import {preferences} from './tree.mjs'
// The .sessiontree file is a launcher only. Never parse it, execute it or write to it.
// A tab keeps only view state in Orca; aliases and hierarchy live in the same bot keys as v1.
export async function editorState(doc) {
  if(!doc) return {}
  await doc.get()
  const v=doc.getViewState?.()
  if (!v || typeof v!=='object' || typeof v.bot!=='string')return {}
  return {bot:v.bot,selected:typeof v.selected==='string'?v.selected:'',
    archive:v.archive===true,top:Number.isFinite(v.top)?Math.max(0,v.top):0,
    dismissed:v.dismissed===true}
}
export function rememberEditor(doc,bot,selected,archive,top,dismissed) {
  if(!bot || !doc?.setViewState)return
  try {doc.setViewState({bot,selected,archive,top,dismissed})} catch { /* tab is closing */ }
}

// Merge the updated fields only. Edits to another node from a second open view
// must not be lost when a user saves an alias or toggles a folded branch.
export function mergePreferences(stored,base,next) {
  const out=preferences(stored)
  for (const key of Object.keys(next)) {
    const current=next[key],prev=base[key]
    if(!current || typeof current!=='object'){
      if(prev!==current)out[key]=current
      continue
    }
    for(const id of Object.keys(prev))if(!Object.hasOwn(current,id))delete out[key][id]
    for(const [id,value] of Object.entries(current))if(prev[id]!==value) out[key][id]=value
  }
  return out
}
