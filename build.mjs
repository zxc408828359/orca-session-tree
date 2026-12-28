// Assemble the sandboxed HTML frame with no dependencies or external assets.
import {readFileSync,writeFileSync} from 'node:fs'
const read = file => readFileSync(new URL('./panel/'+file, import.meta.url),'utf8')
const script = read('tree.mjs').replace(/^export /gm,'')+'\n'+read('surfaces.mjs').replace(/^import .*$/m,'').replace(/^export /gm,'')+'\n'+read('follow.mjs').replace(/^export /gm,'')+'\n'+read('view.mjs').replace(/^import .*$/m,'')+'\n'+read('actions.txt')
if (/<\/script/i.test(script)) throw Error('inline script closing tag')
const page=read('shell.html').replace('/*CSS*/',()=>read('style.css')).replace('/*SCRIPT*/',()=>script)
writeFileSync(new URL('./panel/index.html',import.meta.url),page)
writeFileSync(new URL('./panel/editor.html',import.meta.url),
  page.replace('<body>','<body data-surface="editor">'))
