// Cross-platform helpers for macOS, Windows, and Linux.
// All database reads are strictly read-only; no writes to Orca's stores.
import { execFile } from 'node:child_process'
import { existsSync } from 'node:fs'
import { homedir } from 'node:os'
import { dirname, join } from 'node:path'
import { setTimeout as delay } from 'node:timers/promises'
import { promisify } from 'node:util'

const run = promisify(execFile)

export function orcaDataDir(platform = process.platform, env = process.env, home = homedir()) {
  if (platform === 'darwin') return join(home, 'Library', 'Application Support', 'orca')
  if (platform === 'win32') return join(env.APPDATA || join(home, 'AppData', 'Roaming'), 'orca')
  return join(env.XDG_CONFIG_HOME || join(home, '.config'), 'orca')
}

export function pluginDataDir(platform = process.platform, env = process.env, home = homedir()) {
  if (platform === 'darwin') return join(home, 'Library', 'Application Support', 'local.session-tree')
  if (platform === 'win32') return join(env.LOCALAPPDATA || join(home, 'AppData', 'Local'), 'local.session-tree')
  return join(env.XDG_DATA_HOME || join(home, '.local', 'share'), 'local.session-tree')
}

export function orcaCliPath(platform = process.platform, env = process.env, home = homedir(), exists = existsSync) {
  const fromEnv = typeof env.ORCA_CLI_COMMAND === 'string' ? env.ORCA_CLI_COMMAND.trim() : ''
  if (fromEnv && exists(fromEnv)) return fromEnv
  if (platform === 'darwin') return '/Applications/Orca.app/Contents/Resources/bin/orca'
  if (platform === 'win32') {
    const localApp = env.LOCALAPPDATA || join(home, 'AppData', 'Local')
    const progFiles = env.ProgramFiles || 'C:\\Program Files'
    const candidates = [
      join(localApp, 'Programs', 'Orca', 'resources', 'bin', 'orca.cmd'),
      join(localApp, 'Programs', 'Orca', 'resources', 'bin', 'orca.exe'),
      join(localApp, 'Orca', 'resources', 'bin', 'orca.cmd'),
      join(localApp, 'Orca', 'resources', 'bin', 'orca.exe'),
      join(progFiles, 'Orca', 'resources', 'bin', 'orca.cmd'),
      join(progFiles, 'Orca', 'resources', 'bin', 'orca.exe')
    ]
    for (const c of candidates) if (exists(c)) return c
    return 'orca'
  }
  return 'orca'
}

export function bundledPluginsDir(platform = process.platform, env = process.env, home = homedir(), exists = existsSync) {
  if (platform === 'darwin') return '/Applications/Orca.app/Contents/Resources/plugins/launch'
  if (platform === 'win32') {
    const cli = orcaCliPath(platform, env, home, exists)
    if (cli !== 'orca') {
      const candidate = join(dirname(dirname(cli)), 'plugins', 'launch')
      if (exists(candidate)) return candidate
    }
    const localApp = env.LOCALAPPDATA || join(home, 'AppData', 'Local')
    return join(localApp, 'Programs', 'Orca', 'resources', 'plugins', 'launch')
  }
  return '/opt/Orca/resources/plugins/launch'
}

export function companionExePath(platform = process.platform, env = process.env, home = homedir()) {
  if (platform === 'darwin') {
    return join(home, 'Applications', '需求会话树.app', 'Contents', 'MacOS', 'SessionTree')
  }
  if (platform === 'win32') {
    return join(pluginDataDir(platform, env, home), 'companion', 'SessionTree.exe')
  }
  return ''
}

export async function runOrcaCli(args, options = {}) {
  const cli = orcaCliPath()
  const execOpts = { timeout: 9000, maxBuffer: 12 * 1024 * 1024, encoding: 'utf8', windowsHide: true, ...options }
  if (process.platform === 'win32' && /\.(cmd|bat)$/i.test(cli)) {
    const { stdout } = await run(cli, args, { ...execOpts, shell: true })
    return stdout
  }
  const { stdout } = await run(cli, args, execOpts)
  return stdout
}

let sqliteModulePromise
function loadNodeSqlite() {
  if (!sqliteModulePromise) {
    sqliteModulePromise = import('node:sqlite').catch(() => null)
  }
  return sqliteModulePromise
}

export async function querySqliteReadOnly(dbPath, sql) {
  const mod = await loadNodeSqlite()
  if (mod?.DatabaseSync) {
    let lastError
    for (let attempt = 0; attempt < 2; attempt++) {
      let db
      try {
        db = new mod.DatabaseSync(dbPath, { readOnly: true, timeout: 1500 })
        const rows = db.prepare(sql).all()
        return rows.map(r => ({ ...r }))
      } catch (err) {
        lastError = err
        if (attempt === 0) await delay(120)
      } finally {
        try { db?.close() } catch { /* ignore */ }
      }
    }
    throw lastError
  }

  // Fallback for older POSIX Node runtimes without built-in node:sqlite.
  let lastError
  for (let attempt = 0; attempt < 2; attempt++) {
    try {
      const { stdout } = await run(
        '/usr/bin/sqlite3',
        ['-init', '/dev/null', '-cmd', '.timeout 1500', '-batch', '-readonly', '-json', dbPath, 'PRAGMA query_only=ON; ' + sql],
        { timeout: 4500, maxBuffer: 12 * 1024 * 1024, encoding: 'utf8' }
      )
      return stdout.trim() ? JSON.parse(stdout) : []
    } catch (err) {
      lastError = err
      if (attempt === 0) await delay(120)
    }
  }
  throw lastError
}
