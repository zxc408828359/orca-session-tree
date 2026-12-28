import {lstat,readFile,realpath,writeFile} from 'node:fs/promises'
import {homedir} from 'node:os'
import {dirname,join} from 'node:path'

// A single ordinary, inert note per selected bot. No commands, account data or chat IDs.
// Never accept a path or filename from the panel, and never replace an existing note.
export const launcherText = '# 需求会话树\n\n这是本机的会话导航便签，不保存会话内容。请使用 Orca 的需求会话树插件打开。\n'
export const launcherName = '需求会话树.sessiontree'

export async function ensureLauncher(worktree, bot, base = join(homedir(),'.orca','bots')) {
  if (!bot?.name || worktree?.hostId!=='local' || worktree.isArchived ||
      !worktree.id?.startsWith('folder:') || worktree.displayName!==bot.name ||
      !worktree.repoId?.startsWith('folder-workspace:') || !worktree.path ||
      dirname(worktree.path)!==base || await realpath(worktree.path)!==worktree.path) {
    throw Error('not a local bot folder')
  }
  const path=join(worktree.path,launcherName)
  try {
    await writeFile(path,launcherText,{flag:'wx',mode:0o600})
  } catch(e) {
    if(e.code!=='EEXIST')throw e
    const info=await lstat(path)
    if(!info.isFile() || info.nlink!==1 || info.size!==Buffer.byteLength(launcherText) ||
       (await readFile(path,'utf8'))!==launcherText) throw Error('launcher occupied')
  }
  return path
}

export async function launchInBot(bot, invoke) {
  const {worktree}=await invoke('worktree','show','--worktree','name:'+bot.name)
  const path=await ensureLauncher(worktree,bot)
  await invoke('plugin','open','local.session-tree','--editor',path)
}
