import { test } from 'node:test'
import assert from 'node:assert/strict'
import {readFile, mkdtemp, realpath, rm, symlink, writeFile} from 'node:fs/promises'
import {join,dirname} from 'node:path'
import {tmpdir} from 'node:os'
import {Script} from 'node:vm'
import {preferences} from '../panel/tree.mjs'
import {editorState,rememberEditor,mergePreferences} from '../panel/surfaces.mjs'
import {ensureLauncher,launcherName,launcherText} from '../src/launcher.mjs'

test('manifest uses one shared, valid frame for both views',async()=>{
  const m=JSON.parse(await readFile(new URL('../orca-plugin.json',import.meta.url),'utf8'))
  const {panels,customEditors,newFiles}=m.contributes
  assert.notEqual(panels[0].entry,customEditors[0].entry)
  assert.deepEqual(customEditors[0].extensions,[newFiles[0].extension])
  assert.equal(customEditors[0].priority,'default')
  const html=await readFile(new URL('../'+panels[0].entry,import.meta.url),'utf8')
  const editor=await readFile(new URL('../'+customEditors[0].entry,import.meta.url),'utf8')
  assert.equal(editor.replace('<body data-surface="editor">','<body>'),html)
  assert.match(html,/<body>/);assert.match(editor,/<body data-surface="editor">/)
  new Script(html.split('<script type="module">')[1].split('</script>')[0])
  assert.doesNotMatch(html,/applyEdit\(|document\.change\(/)
})
test('editor asks for document first, restores its own non-content view, panel needs no file',async()=>{
  let ready=false,view=null
  const doc={get:async()=>{ready=true;return {text:'irrelevant'}},getViewState:()=>{assert.ok(ready);return view},setViewState:v=>{view=v}}
  assert.deepEqual(await editorState(undefined),{})
  assert.deepEqual(await editorState(doc),{})
  rememberEditor(doc,'bot','selected',false,124,true)
  assert.deepEqual(await editorState(doc),{bot:'bot',selected:'selected',archive:false,top:124,dismissed:true})
  assert.equal(JSON.stringify(view).includes('irrelevant'),false)
})
test('preference changes from another surface survive an unrelated local edit',()=>{
  const base=preferences({alias:{x:'旧'},move:{a:'z'}})
  const stored=preferences({alias:{x:'旧',y:'新'},archive:{z:true},move:{a:'z'}})
  const next=preferences({alias:{x:'当前'},fold:{x:true}})
  const merged=mergePreferences(stored,base,next)
  assert.equal(merged.alias.y,'新');assert.equal(merged.alias.x,'当前')
  assert.equal(merged.archive.z,true);assert.equal(merged.fold.x,true)
  assert.equal(merged.move.a,undefined)
  assert.equal(stored.move.a,'z')
})
test('launcher reuses only a plain navigation note and never replaces unrelated data',async t=>{
  const dir=await realpath(await mkdtemp(join(tmpdir(),'tree-note-')))
  t.after(()=>rm(dir,{recursive:true,force:true}))
  const fake={id:'folder:abc',repoId:'folder-workspace:xyz',path:dir,hostId:'local',displayName:'Test'}
  const bot={name:'Test'}
  const use=()=>ensureLauncher(fake,bot,dirname(dir))
  const target=await use()
  assert.equal(target,join(dir,launcherName));assert.equal(await readFile(target,'utf8'),launcherText)
  assert.equal(await use(),target)
  await writeFile(target,'unrelated')
  await assert.rejects(use)
  assert.equal(await readFile(target,'utf8'),'unrelated')
  await rm(target)
  await symlink('other',target)
  await assert.rejects(use)
  for(const change of [{hostId:'remote'},{id:'git:abc'},{displayName:'Else'},{isArchived:true},{path:dirname(dir)}])
    await assert.rejects(()=>ensureLauncher({...fake,...change},bot,dirname(dir)),/not a local bot folder/)
})
