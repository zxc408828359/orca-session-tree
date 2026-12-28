import test from 'node:test'
import assert from 'node:assert/strict'
import {mkdtemp,rm,stat} from 'node:fs/promises'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {localOwner,watchChanges,signalChange} from '../src/active.mjs'
import {followState} from '../panel/follow.mjs'
const bots=[{id:'a',name:'总管-泡泡'},{id:'b',name:'海外内容负责人'}]
const active={hostId:'local',worktreeId:'folder:P',bot:bots[1].name,isActive:true}
const pick=(...worktrees)=>localOwner({worktrees,installationId:'here'},bots)
test('active bot by exact owner, child or linked parent, never display name',()=>{
  assert.equal(pick(active),'b')
  assert.equal(pick({...active,bot:undefined,botOwner:{botId:'a',installationId:'here'}}),'a')
  assert.equal(pick({worktreeId:'child',parentWorktreeId:'folder:P',isActive:true},{...active,isActive:false}),'b')
  assert.equal(pick({...active,bot:null,displayName:bots[0].name}),null)
  assert.equal(pick({...active,bot:null,parentWorktreeId:active.worktreeId}),null)
})
test('missing, ambiguous, remote and inconsistent owners never switch',()=>{
  assert.equal(pick(),null);assert.equal(pick(active,active),null)
  assert.equal(pick({...active,hostId:'ssh:remote'}),null)
  assert.equal(pick({...active,botOwner:{botId:'a'}}),null)
  assert.equal(pick({...active,botOwner:{botId:'b',installationId:'other'}}),null)
  assert.equal(localOwner({worktrees:[active],truncated:true},bots),null)
  assert.equal(localOwner({worktrees:[active]},[...bots,bots[1]]),null)
})
test('follow defaults on; manual pause and later workspaces invalidate pending selections',()=>{
  const f=followState()
  assert.equal(f.enabled,true)
  const a=f.start(),b=f.start()
  assert.ok(!f.current(a)&&f.current(b))
  f.set(false);assert.ok(!f.current(b)&&f.locked)
  f.set(true);assert.ok(!f.current(b)&&f.current(f.start())&&!f.locked)
})
test('smart follow: peeking resumes on opening chat or returning to host bot, manual lock stays locked',()=>{
  const f=followState()
  f.noteHostBot('a')
  // Peeking another bot enters peek mode (paused, not locked).
  assert.equal(f.onManualBot('b'),false)
  assert.equal(f.enabled,false)
  assert.equal(f.peeking,true)
  assert.equal(f.locked,false)
  // Clicking back to Orca's active bot resumes auto-follow automatically.
  assert.equal(f.onManualBot('a'),true)
  assert.equal(f.enabled,true)
  assert.equal(f.peeking,false)
  // Peeking again and opening a chat in the peeked bot resumes auto-follow.
  f.onManualBot('b')
  f.noteHostBot('b')
  assert.equal(f.resumeFromPeek(),true)
  assert.equal(f.enabled,true)
  // Explicit manual lock via follow button is NOT overridden by clicking bots or opening chats.
  f.set(false)
  assert.equal(f.locked,true)
  assert.equal(f.onManualBot('b'),false)
  assert.equal(f.resumeFromPeek(),false)
  assert.equal(f.enabled,false)
  assert.equal(f.locked,true)
})
test('switching away and back keeps scroll/search/selection per bot without sharing',()=>{
  const f=followState()
  f.remember('a',{top:124,query:'退款',selected:'first',archive:true,filter:'need'})
  f.remember('b',{top:40,query:'',selected:'second'})
  const view=f.restore('a')
  assert.equal(view.top,124); assert.equal(view.query,'退款')
  view.top=50;assert.equal(f.restore('a').top,124)
  assert.equal(f.restore('b').selected,'second')
  assert.deepEqual(f.restore('other'),{})
})
test('workspace signal reaches detached companion without copying workspace content',{timeout:4000},async t=>{
  const d=await mkdtemp(join(tmpdir(),'follow-'))
  const path=join(d,'workspace.pulse')
  let notify
  const event=new Promise(resolve=>notify=resolve)
  const w=await watchChanges(notify,path)
  t.after(async()=>{w.close();await rm(d,{recursive:true,force:true})})
  await signalChange(path)
  await event
  assert.equal((await stat(path)).size,0)
})
