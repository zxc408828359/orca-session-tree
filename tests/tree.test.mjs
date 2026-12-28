import assert from 'node:assert/strict'
import {test} from 'node:test'
import {preferences,makeTree,inside,archivedBy,viewOf} from '../panel/tree.mjs'
import {displayQuestion,turnState,titleFor,clean} from '../src/labels.mjs'
import activate from '../src/worker.mjs'

const row=(id,parent='',title='同名',activity=1,closed=false)=>({id,parent,title,activity,closed,state:'idle'})
const list=[row('top'),row('A','top','首问'),row('B','A','退款补偿',7),row('C','','其他',5)]
test('identical titles without an edge remain separate; stable ordering follows subtree activity',()=>{
  const p=preferences(),t=makeTree([...list,row('other')],p)
  assert.deepEqual(t.roots.map(n=>n.id),['top','C','other'])
  assert.equal(t.map.get('B').root.id,'top')
  assert.equal(t.map.get('B').depth,2)
  assert.ok(inside(t.map.get('B'),t.map.get('A')))
  assert.equal(viewOf(t,p).roots[0].count,3)
})
test('multi-level search retains ancestors and hides unrelated branches',()=>{
  const p=preferences(),t=makeTree([...list,row('S','top')],p)
  const v=viewOf(t,p,false,'退款')
  assert.equal(v.roots[0].kids[0].id,'A')
  assert.equal(v.roots[0].kids[0].kids[0].id,'B')
  assert.equal(v.count,3)
})
test('new forks inherit manual moves without retitling or changing the original data',()=>{
  const p=preferences({move:{A:'C'},main:{C:'B'},alias:{A:'我的讨论'},focus:'C'})
  const t=makeTree([...list,row('D','B')],p)
  assert.equal(t.map.get('D').root.id,'C')
  assert.equal(t.map.get('A').label,'我的讨论')
  assert.equal(t.map.get('C').main.id,'B')
  assert.equal(viewOf(t,p).count,4)
  assert.equal(list[1].parent,'top')
  assert.equal(list[1].title,'首问')
  p.move.A=''
  assert.equal(makeTree(list,p).map.get('B').root.id,'A')
  delete p.move.A
  assert.equal(makeTree(list,p).map.get('B').root.id,'top')
})
test('archive and restore are local and do not close a chat',()=>{
  const p=preferences({archive:{A:true}}),t=makeTree(list,p)
  assert.equal(archivedBy(t.map.get('B'),p).id,'A')
  assert.equal(viewOf(t,p).count,2)
  assert.equal(viewOf(t,p,true).roots[0].count,2)
  delete p.archive.A
  assert.equal(viewOf(t,p).count,4)
  assert.equal(viewOf(t,p,true).count,0)
  assert.equal(list[1].closed,false)
})
test('orphan links, missing chats, stale focus and cyclic preferences fail safely',()=>{
  const p=preferences({focus:'absent',move:{top:'B'}})
  const v=viewOf(makeTree([...list,row('D','absent')],p),p)
  assert.equal(v.focused,null); assert.equal(v.count,5)
  assert.ok(v.roots.find(x=>x.id==='D'))
})
test('closed ancestors are bridges, not counted as live chats',()=>{
  const p=preferences(),t=makeTree([row('R','',undefined,1,true),row('A','R'),row('C','','old',1,true)],p)
  assert.equal(viewOf(t,p).count,1)
  assert.equal(viewOf(t,p).roots[0].bridge,true)
  p.closed=true
  assert.equal(viewOf(t,p).count,3)
})
test('status aggregation, pinning and filtering',()=>{
  const p=preferences({pin:{C:true}}), t=makeTree(list.map(x=>x.id==='B'?{...x,state:'working'}:x),p)
  const v=viewOf(t,p)
  assert.equal(v.roots[0].id,'C');assert.equal(v.roots[1].stats.working,1)
  assert.equal(turnState({state:'settled',outcome:'failure'}),'failed')
  assert.equal(turnState({state:'running'}),'working')
})
test('short labels prefer fork prompts and respect distinct titles',()=>{
  assert.equal(displayQuestion('帮我看下 退款时加行锁会影响现有流程吗？'),'退款时加行锁会影响现有流程吗')
  assert.equal(displayQuestion('──── From: ORCA_SESSION_ID:xxx'),'')
  assert.equal(displayQuestion('[Orca sent this automation run.]'),'')
  assert.equal(titleFor({id:'X'},'原始','原始','验收问题'),'验收问题')
  assert.equal(titleFor({id:'X'},'另起标题','原始','验收问题'),'另起标题')
  assert.ok(!clean('Bearer '+'X'.repeat(36)).includes('XXXX'))
  assert.ok(!clean('https://host/a?q=123').includes('host'))
})
test('unknown input cannot invoke arbitrary commands',async()=>{
  const handlers=new Map()
  activate({panels:{handle:(k,f)=>handlers.set(k,f)}})
  assert.deepEqual([...handlers.keys()],[
    'tree.appearance','tree.theme','tree.summary',
    'tree.notify.state','tree.notify.config','tree.notify.read','tree.notify.test',
    'tree.active','tree.list','tree.prefs','tree.float','tree.tab','tree.unread','tree.open'
  ])
  assert.deepEqual(await handlers.get('tree.theme')({override:'evil'}),{ok:false})
  assert.deepEqual(await handlers.get('tree.float')({bot:'../oops',action:'show'}),{ok:false})
  assert.deepEqual(await handlers.get('tree.prefs')({bot:'../../oops'}),{ok:false})
  assert.deepEqual(await handlers.get('tree.tab')({bot:'x',path:'/tmp/invalid'}),{ok:false})
  assert.deepEqual(await handlers.get('tree.unread')({action:'drop',bot:'b1',id:'c1'}),{ok:false})
  assert.deepEqual(await handlers.get('tree.unread')({action:'read',bot:'../bad',id:'c1'}),{ok:false})
  assert.deepEqual(await handlers.get('tree.open')({bot:'bad',id:'; rm'}),{ok:false})
})
