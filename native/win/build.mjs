// Build the Windows native WebView2 companion (SessionTree.exe) locally.
// Requires .NET 8 SDK (`dotnet`) and Node.js on Windows. Nothing modifies Orca.
import { execFileSync } from 'node:child_process'
import { cpSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { pluginDataDir } from '../../src/platform.mjs'

export function buildWindowsCompanion(targetArg) {
  const rootDir = fileURLToPath(new URL('../../', import.meta.url))
  process.chdir(rootDir)
  if (process.platform !== 'win32') {
    throw Error('buildWindowsCompanion must run on Windows (win32)')
  }

  const outDir = resolve(targetArg || join(pluginDataDir('win32'), 'companion'))
  const resDir = join(outDir, 'resources')
  mkdirSync(join(resDir, 'src'), { recursive: true })
  mkdirSync(join(resDir, 'panel'), { recursive: true })

  // Build fresh panel HTML first
  execFileSync(process.execPath, ['build.mjs'], { stdio: 'inherit' })

  const page = readFileSync('panel/index.html', 'utf8')
    .replace('<head>', `<head><meta http-equiv="Content-Security-Policy" content="default-src 'none'; img-src data:; style-src 'unsafe-inline'; script-src 'unsafe-inline'; base-uri 'none'; form-action 'none'">`)
    .replace('<body>', '<body data-surface="float">')
    .replace('<script type="module">', () => '<script>window.sessionTreeBot="__INITIAL_BOT__";' + readFileSync('native/bootstrap.js', 'utf8') + '</script><script type="module">')

  writeFileSync(join(resDir, 'tree.html'), page)
  cpSync('native/banner.html', join(resDir, 'banner.html'))
  cpSync('native/bridge.mjs', join(resDir, 'bridge.mjs'))
  for (const p of ['src', 'panel/tree.mjs', 'panel/surfaces.mjs']) {
    cpSync(p, join(resDir, p), { recursive: true })
  }
  writeFileSync(join(resDir, 'companion.json'), JSON.stringify({ node: process.execPath }, null, 2))

  execFileSync('dotnet', [
    'publish',
    'native/win/SessionTree.csproj',
    '-c', 'Release',
    '-o', outDir
  ], { stdio: 'inherit' })

  const exe = join(outDir, 'SessionTree.exe')
  console.log(exe)
  return exe
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  buildWindowsCompanion(process.argv[2])
}
