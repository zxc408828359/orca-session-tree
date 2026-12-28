// One independent view per bot, for this window only. Search text and selection
// stay in memory. Long-lived fold/focus state is owned by the usual group store.
export function followState(){
  const views=new Map()
  let epoch=0, mode='follow', hostBot=''
  return {
    get enabled(){return mode==='follow'},
    get locked(){return mode==='locked'},
    get peeking(){return mode==='peek'},
    get hostBot(){return hostBot},
    set(next){mode=next?'follow':'locked';epoch++},
    noteHostBot(id){if(id)hostBot=id},
    onManualBot(id){
      if(mode==='locked')return false
      if(id && id===hostBot){mode='follow';epoch++;return true}
      mode='peek';epoch++;return false
    },
    resumeFromPeek(){
      if(mode!=='peek')return false
      mode='follow';epoch++;return true
    },
    start(){return ++epoch},
    current(token){return mode==='follow' && token===epoch},
    remember(id,view){if(id)views.set(id,{...view})},
    restore(id){return {...views.get(id)}}
  }
}
