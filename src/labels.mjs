// Local view only. Do not persist generated labels or message bodies.
export function clean(value) {
  if (typeof value !== 'string') return ''
  return value.slice(0,480).replace(/[\u0000-\u001f\u007f\u202a-\u202e\u2066-\u2069]/g,' ')
    .replace(/https?:\/\/\S+/gi,'[链接]')
    .replace(/(?:bearer\s+|(?:api[_-]?key|密码|密钥|token|secret|password|cookie|authorization)\s*[:=]\s*)\S+/ig,'[已隐藏]')
    .replace(/\b(?:qijing_\w+\.)?tb_[a-z0-9_]{26,}\b/gi,'业务表')
    .replace(/(?:[A-Za-z0-9_-]{30,}|\b\d{8,}\b|[\w.+-]+@[\w.-]+\.[a-z]{2,})/gi,'[已隐藏]')
    .replace(/\/Users\/[^/\s]+\/\S+/g,'[文件]')
    .replace(/\s+/g,' ').trim().slice(0,125)
}
export function displayQuestion(value) {
  if (typeof value!=='string') return ''
  const raw = value.trim()
  if (/^(?:─+|From:\s|\[Orca\b|\[Agent mail|You are working inside Orca|# AGENTS\.md|<environment_context>|<INSTRUCTIONS>)/i.test(raw)) return ''
  const parts=raw.replace(/(?:orcaTabId|orca_session_id|sessionId):\s*[\w-]+/ig,'')
    .replace(/\[(?:Image|File) #\d+\]|@\x22[^"]+\x22|^\s*#+\s*/g,' ')
    .split(/\r?\n|\x60{3}/).map(v=>v.trim()).filter(Boolean)
  let s = parts.find(line=>!/^([{}]|[-=_]{4}|import |public |\/Users\/|[a-zA-Z]+:\/\/|[.$]|[A-Za-z]+Id:\s)/.test(line) && line.length>2)
  if (!s) return ''
  s=clean(s).replace(/^(?:提问[：:\s]*|请问|麻烦你|你帮我|帮我|我想问下|请你|你先|你)(?=.{5})/,'')
    .replace(/^(?:看一?下|查一?下|分析一?下|确认一?下|看看|核对一?下|整理一?下|解释一?下)[，,:：\s]*(?=.{5})/,'')
    .replace(/^V[\d.]+__([A-Za-z0-9_]+)\.sql[，,]?\s*/i,'$1 · ')
    .replace(/^(?:目前|请问|关于|本次)(?=.{8,})/,'')
    .replace(/(?:，这个|，目前|，是否|，其他|，帮我|，但是|，现在|，不用).*$/,'')
    .replace(/(?:qijing_\w+\.)?(tb_[a-z0-9_]+)/gi,'$1')
    .replace(/^([A-Za-z][a-zA-Z_0-9]{7,}) · (.*(?:库|表|执行).*)$/,'$2 · $1')
    .replace(/^(?:新增了\s*)?业务表\s*表\s*为什么不每次都去查(.+?)而.+$/,'为什么不直接查$1')
    .replace(/业务表\s*表/g,'业务表')
    .replace(/^(?:本次)?(\d+\.\d+)\s*针对/,'$1 ')
    .replace(/^(\d+\.\d+\s*复核)发现\s*(\d+\s*个\s*P\d+、\s*\d+\s*个\s*P\d+).*/, '$1 · $2')
    .replace(/^(?:目前)?客户端的(.+?)上需要有(.+?)字段.*$/, '$1 · $2')
    .replace(/^(?:帮我)?(?:看一下|看下|查下)(?=.{6,})/,'')
    .replace(/^(?:麻烦你)?这个(?=.{7,})/,'')
    .replace(/[：？?。，,\s]+$/g,'').trim()
  if (!s || /^(?:好的?|可以|继续|确认|同意|执行|收到|试试|看下|嗯|[0-9]|ok|帮我看下|看一下|[【\[]已隐藏[】\]])$/i.test(s)) return ''
  return Array.from(s).slice(0,60).join('')
}
export function titleFor(chat, original, parentTitle, short) {
  if (chat.home) return '主聊天'
  if (original && (!parentTitle || original !== parentTitle)) return original
  return short || (parentTitle ? '分支 · ' : '新会话 · ') + chat.id.slice(0,6)
}
export function turnState(turn) {
  const states = [turn?.state, turn?.mainAgent?.state, turn?.activity?.status].filter(Boolean)
  const needSet = new Set(['waiting','needs_user','needs-user','needs_you','needs-you','needs_approval','needs-approval','approval','blocked','awaiting_input','awaiting_approval','input_required','question'])
  const workSet = new Set(['open','working','running','in_progress','in-progress','streaming'])
  const failSet = new Set(['failed','error'])
  if (states.some(s => needSet.has(s))) return 'need'
  if (states.some(s => workSet.has(s))) return 'working'
  if (turn?.outcome === 'failure' || turn?.mainAgent?.outcome === 'failure' || states.some(s => failSet.has(s))) return 'failed'
  return 'idle'
}
