import test from 'node:test'
import assert from 'node:assert/strict'
import {itemIndex,chatStatus,liveIndex} from '../src/status.mjs'
import {makeTree,preferences,viewOf} from '../panel/tree.mjs'
import {groupStore} from '../src/shared.mjs'
import {mkdtemp,rm} from 'node:fs/promises'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
const item=(id,status)=>({chat:{id},status})
const a={id:'a',title:'A',lastTurn:{state:'open'}}
const b={id:'b',parent:'a',title:'B',lastTurn:{state:'settled',outcome:'success'}}
const c={id:'c',parent:'b',title:'C'}
const states=(row,items=[],live=[])=>chatStatus(row,itemIndex(items),liveIndex([{agents:live}])).states
test('native open turn, active item and external wait are distinct',()=>{
  assert.deepEqual(states(a),['working'])
  assert.deepEqual(states(b,[item('b','in_progress')]),['progress'])
  assert.deepEqual(states(b,[item('b','waiting')]),['waiting'])
  assert.deepEqual(states(b,[],[{orcaSessionId:'B',state:'working'}]),['working'])
  assert.deepEqual(states(a,[],[{orcaSessionId:'A',state:'waiting'}]),['need'])
  assert.deepEqual(states(b,[item('a','needs_you')]),[])
})
test('an open decision is not dropped during a new turn; skip snoozed and closed entries',()=>{
  assert.deepEqual(states(a,[item('a','needs_you'),item('a','needs-you')]),['need','working'])
  assert.deepEqual(states(b,[{...item('b','needs_you'),snoozedUntil:Date.now()+4000}]),[])
  assert.deepEqual(states({...a,closed:true},[item('a','needs_you')]),[])
})
test('aggregates preserve ancestors and counts while filtering nested forks',()=>{
  const p=preferences({fold:{a:true}})
  const model=makeTree([{...a,states:['working']},b,{...c,states:['need']}],p)
  const all=viewOf(model,p)
  assert.equal(all.totals.need,1); assert.equal(all.roots[0].stats.working,1)
  const v=viewOf(model,p,false,'','need')
  assert.equal(v.roots[0].kids[0].kids[0].id,'c')
  assert.equal(v.count,1);assert.equal(v.totals.working,0)
  p.archive.b=true
  assert.equal(viewOf(model,p).totals.need,0)
  assert.equal(viewOf(model,p,true).totals.need,1)
})
test('independent panel and companion merge unrelated edits and retain old aliases',async t=>{
  const dir=await mkdtemp(join(tmpdir(),'tree-')); t.after(()=>rm(dir,{recursive:true,force:true}))
  const store=groupStore(dir)
  const base=await store.update('alpha',null,{alias:{a:'主线'}})
  await Promise.all([store.update('alpha',base,{...base,fold:{x:true}}),
    store.update('alpha',base,{...base,pin:{y:true}})])
  const data=await store.update('alpha',null,{})
  assert.equal(data.alias.a,'主线');assert.equal(data.pin.y,true);assert.equal(data.fold.x,true)
  assert.equal(await store.read('beta'),null)
  await assert.rejects(store.read('../beta'))
})
