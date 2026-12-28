// Pure display model. Edges are keyed by chat ID, never by title or branch text.
export function preferences(raw={}) {
  const obj = raw && typeof raw==='object' ? raw : {}
  const result = { focus:typeof obj.focus==='string'?obj.focus:'', closed:obj.closed===true }
  for (const k of ['alias','move','archive','fold','pin','main']) {
    result[k]=Object.assign(Object.create(null),obj[k] && typeof obj[k]==='object' ? obj[k] : {})
  }
  return result
}

export function makeTree(entries,prefs) {
  const map=new Map()
  for (const e of entries) {
    const label=prefs.alias[e.id] || e.title
    map.set(e.id,{...e, label, kids:[], up:null, latest:e.activity || 0,
      pinned:!!prefs.pin[e.id], manual:Object.hasOwn(prefs.move,e.id)})
  }
  const roots=[]
  for (const n of map.values()) {
    const parent=map.get(n.manual ? prefs.move[n.id] : n.parent)
    let cyclic=false
    for (let k=parent; k; k=k.up) if (k===n) { cyclic=true; break }
    if (!parent || cyclic) { roots.push(n); continue }
    n.up=parent
    parent.kids.push(n)
  }
  function walk(n,root,depth) {
    n.depth=depth; n.root=root
    for (const child of n.kids) {
      walk(child,root,depth+1)
      n.latest=Math.max(n.latest,child.latest)
    }
    n.kids.sort(order)
  }
  for (const root of roots) {
    walk(root,root,0)
    const main=map.get(prefs.main[root.id])
    root.main=main?.root===root ? main : root
  }
  return { map,roots:roots.sort(order) }
}
function order(a,b) {
  return Number(b.pinned)-Number(a.pinned) || b.latest-a.latest || a.id.localeCompare(b.id)
}
export function inside(n,ancestor) {
  for (let k=n;k;k=k.up) if(k===ancestor) return true
  return false
}
export function archivedBy(n,prefs) {
  for(let k=n;k;k=k.up) if(prefs.archive[k.id]) return k
  return null
}

export const statusNames={need:'需要你',working:'运行中',failed:'失败',unread:'未读',waiting:'等待中',progress:'进行中'}
export function viewOf(tree,prefs,archive=false,query='',filter='') {
  const words=query.trim().toLocaleLowerCase().split(/\s+/).filter(Boolean)
  const archived=tree.map.size ? [...tree.map.values()].filter(n=>prefs.archive[n.id] && !archivedBy(n.up,prefs)) : []
  const focus=tree.map.get(prefs.focus)
  const focused=archive || !focus || archivedBy(focus,prefs) ? null : focus.root
  const all=archive ? archived : focused ? [focused] : tree.roots
  const statsOf=()=>({need:0,working:0,failed:0,unread:0,waiting:0,progress:0})
  function visit(n,matchAbove) {
    if (!archive && prefs.archive[n.id]) return null
    const matches=matchAbove || words.every(word=>[n.label,n.title,n.original,n.id].some(s=>s?.toLocaleLowerCase().includes(word)))
    const kids=n.kids.map(c=>visit(c,matches)).filter(Boolean)
    const flags=n.closed?[]:n.states||[n.state]
    const visible=(archive || prefs.closed || !n.closed) && (!filter||flags.includes(filter))
    if (!kids.length && (!matches || !visible)) return null
    const stats=statsOf()
    let count=visible?1:0,latest=visible?n.activity:0
    if(visible)for(const key of flags)if(Object.hasOwn(stats,key))stats[key]++
    for (const k of kids) {
      count+=k.count
      latest=Math.max(latest,k.latest)
      for (const key in stats) stats[key]+=k.stats[key]
    }
    return {...n, kids:kids.sort(order),stats,count,latest,bridge:!visible,match:matches}
  }
  const roots=all.map(n=>visit(n,false)).filter(Boolean).sort(order)
  const totals=statsOf()
  for(const r of roots)for(const k in totals)totals[k]+=r.stats[k]
  return {totals,roots,focused,archivedCount:archived.length, count:roots.reduce((n,r)=>n+r.count,0)}
}
