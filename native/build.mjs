// Cross-platform companion build dispatcher. Nothing modifies Orca.app / Orca.exe.
import {execFileSync} from 'node:child_process'
import {mkdirSync,cpSync,readFileSync,writeFileSync} from 'node:fs'
import {resolve} from 'node:path'
import {fileURLToPath} from 'node:url'

const rootDir=fileURLToPath(new URL('../',import.meta.url))
process.chdir(rootDir)

if(process.platform==='win32'){
  const {buildWindowsCompanion}=await import('./win/build.mjs')
  buildWindowsCompanion(process.argv[2])
  process.exit(0)
}
if(process.platform!=='darwin'){
  throw Error('Companion build supports macOS (darwin) and Windows (win32)')
}

const app=resolve(process.argv[2]||'.orca/build','需求会话树.app')
const root=app+'/Contents',mac=root+'/MacOS',res=root+'/Resources'
for(const d of [mac,res+'/src',res+'/panel'])mkdirSync(d,{recursive:true})
const version=JSON.parse(readFileSync('orca-plugin.json','utf8')).version
const node=process.execPath
if(/[<>&]/.test(node))throw Error('Invalid local Node executable path')
writeFileSync(root+'/Info.plist','<?xml version="1.0" encoding="UTF-8"?>\n<plist version="1.0"><dict>'+
  Object.entries({CFBundleIdentifier:"local.session-tree.companion",CFBundleName:"需求会话树",CFBundleDisplayName:"需求会话树",
    CFBundleVersion:version,CFBundleShortVersionString:version,CFBundleExecutable:'SessionTree',CFBundlePackageType:'APPL',
    LSMinimumSystemVersion:'13.0',TreeNode:node}).map(([k,v])=>'<key>'+k+'</key><string>'+v+'</string>').join('')+
  '<key>NSHighResolutionCapable</key><true/><key>LSUIElement</key><true/></dict></plist>')
const page=readFileSync('panel/index.html','utf8')
  .replace('<head>',`<head><meta http-equiv="Content-Security-Policy" content="default-src 'none'; img-src data:; style-src 'unsafe-inline'; script-src 'unsafe-inline'; base-uri 'none'; form-action 'none'">`)
  .replace('<body>','<body data-surface="float">')
  .replace('<script type="module">',()=>'<script>window.sessionTreeBot="__INITIAL_BOT__";'+readFileSync('native/bootstrap.js','utf8')+'</script><script type="module">')
writeFileSync(res+'/tree.html',page)
cpSync('native/banner.html',res+'/banner.html')
cpSync('native/bridge.mjs',res+'/bridge.mjs')
for(const p of ['src','panel/tree.mjs','panel/surfaces.mjs'])cpSync(p,res+'/'+p,{recursive:true})
execFileSync('/usr/bin/swiftc',['-O','native/SessionTree.swift','-o',mac+'/SessionTree'],{stdio:'inherit'})
execFileSync('/usr/bin/codesign',['--force','--sign','-','--identifier','local.session-tree.companion',app],{stdio:'inherit'})
execFileSync('/usr/bin/codesign',['--verify','--strict',app],{stdio:'inherit'})
console.log(app)
