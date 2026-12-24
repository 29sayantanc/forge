// Runs one agent turn through the Claude Code CLI, using the login already on this computer.
import { held, noteLimits } from './limits.mjs'
import { spawn, execFile } from 'node:child_process'
import { randomUUID } from 'node:crypto'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { DATA, uid, put, edit, get, list, settings } from './store.mjs'
import { emit, Gate } from './bus.mjs'

// Drawing takes many minutes, so everyone else has places of their own and never queues behind it.
const drawing = new Gate(() => settings().parallel), quick = new Gate(2)
export const roomFor = (who) => (who === 'producer' ? drawing : quick)
const active = new Map() // runId -> AbortController
export const stop = (runId) => { const a = active.get(runId); if (a) a.abort(new Error('Stopped')); return !!a }
export const stopReel = (reelId, who) => { for (const [id, a] of active) if (a.reelId === reelId && (!who || a.who === who)) a.abort(new Error('Stopped')) }

let bin = null
export function claudePath() {
  const s = settings().claude; if (s && fs.existsSync(s)) return s
  if (bin) return bin
  const names = process.platform === 'win32' ? ['claude.exe', 'claude.cmd'] : ['claude']
  for (const d of [path.join(os.homedir(), '.local', 'bin'), ...(process.env.PATH || '').split(path.delimiter)]) for (const n of names) { const p = path.join(d, n); if (fs.existsSync(p)) return (bin = p) }
  return null
}
// A server started from inside another Claude session must not inherit that session's identity.
// Agents never pause for long, so the five-minute cache is enough. On a subscription Claude Code would otherwise use the one-hour cache, which costs more to fill.
const cleanEnv = () => ({ CLAUDE_CODE_PROMPT_CACHE_TTL: '5m', ...Object.fromEntries(Object.entries(process.env).filter(([k]) => !/^(CLAUDECODE|CLAUDE_CODE_(ENTRYPOINT|SSE_PORT|SESSION|CHILD|EXECPATH|SIMPLE|SAFE)|CLAUDE_AGENT_SDK)/.test(k))) })
const kill = (p) => { if (p.exitCode != null) return; if (process.platform === 'win32') execFile('taskkill', ['/pid', String(p.pid), '/T', '/F'], { windowsHide: true }, () => {}); else p.kill('SIGTERM') }

// Models sometimes escape quotes twice inside structured answers.
const clean = (v) => typeof v === 'string' ? v.replace(/\\"/g, '"').replace(/\\n/g, '\n') : Array.isArray(v) ? v.map(clean) : v && typeof v === 'object' ? Object.fromEntries(Object.entries(v).map(([k, x]) => [k, clean(x)])) : v
const short = (s, n = 160) => { s = String(s ?? '').replace(/\s+/g, ' ').trim(); return s.length > n ? s.slice(0, n - 1) + '…' : s }
function describe(name, i = {}) {
  const f = i.file_path ? path.basename(i.file_path) : ''
  switch (name) {
    case 'Write': return { text: `Wrote ${f}`, n: String(i.content || '').split('\n').length }
    case 'Edit': return { text: `Changed ${f}` }
    case 'Read': return { text: `Read ${f}` }
    case 'Glob': case 'Grep': return { text: `Searched files for ${short(i.pattern, 50)}` }
    case 'WebSearch': return { text: `Searched the web: ${short(i.query, 90)}` }
    case 'WebFetch': return { text: `Read ${short(String(i.url).replace(/^https?:\/\/(www\.)?/, ''), 80)}` }
    case 'mcp__forge__look': return { text: i.times?.length ? `Looked at ${i.scene || 'the reel'} at ${i.times.map((t) => Number(t).toFixed(1) + 's').join(', ')}` : `Looked at ${i.scene || 'the reel'}` }
    case 'mcp__forge__start_crew': return { text: 'The look is ready, so the other Producers can start' }
    case 'mcp__forge__icons': return { text: `Looked for icons: ${short(i.query, 40)}` }
    case 'mcp__forge__voice_api': { const p = String(i.path || ''); return { text: /generate/.test(p) ? `Recording ${i.body?.clips?.length || 1} line${(i.body?.clips?.length || 1) > 1 ? 's' : ''} as ${i.body?.voice || 'the voice'}` : /design/.test(p) ? `Designing a voice: ${short(i.body?.description, 80)}` : /jobs\//.test(p) ? 'Waiting for the recording' : /voices/.test(p) ? 'Looked at the saved voices' : /health/.test(p) ? 'Checked the voice service' : `Asked the voice service: ${short(p, 50)}` } }
    case 'StructuredOutput': return null
    default: return { text: name }
  }
}

export async function agent({ who, title, projectId, reelId, scene, system, prompt, images = [], schema, cwd, tools = '', mcp, allowed = [], model, effort, resume, keep = false, parent, onTalk, timeout = 40 * 60e3 }) {
  const id = uid('r'), ac = new AbortController(); ac.reelId = reelId; ac.who = who; active.set(id, ac)
  put('run', { id, projectId, reelId, who, title, scene, parent, status: 'waiting', log: [], started: Date.now() })
  const log = (item) => { const d = get('run', id); if (!d) return; d.log.push({ at: Date.now(), ...item }); if (d.log.length > 160) d.log.splice(20, d.log.length - 160); put('run', d) }
  try {
    const r = await roomFor(who).run(() => go(), { signal: ac.signal })
    edit('run', id, { status: 'done', ended: Date.now(), cost: r.cost, tokens: r.tokens, live: '' })
    return { ...r, runId: id }
  } catch (e) {
    const stopped = ac.signal.aborted
    edit('run', id, { status: stopped ? 'stopped' : 'failed', ended: Date.now(), error: stopped ? null : e.message, live: '' })
    if (stopped) e.stopped = true
    throw e
  } finally { active.delete(id) }

  function go() {
    ac.signal.throwIfAborted(); const stop = held(); if (stop) throw stop; const cfg = settings().agents[who] || {}
    const exe = claudePath(); if (!exe) throw new Error('Claude Code is not installed, or Forge cannot find it. Set its path in Settings.')
    edit('run', id, { status: 'working', started: Date.now(), model: model || cfg.model, effort: effort || cfg.effort })
    const sys = path.join(DATA, 'tmp', id + '.md'); fs.writeFileSync(sys, system)
    const sessionId = resume || randomUUID()
    const args = ['-p', '--input-format', 'stream-json', '--output-format', 'stream-json', '--verbose', '--include-partial-messages', '--strict-mcp-config', '--setting-sources', '', '--disable-slash-commands', '--permission-mode', 'acceptEdits', '--permission-prompts', 'none',
      '--model', model || cfg.model || 'opus', '--effort', effort || cfg.effort || 'medium', '--system-prompt-file', sys, '--tools', tools]
    if (!/WebFetch/.test(tools)) args.push('--restricted')
    if (allowed.length) args.push('--allowedTools', allowed.join(','))
    if (mcp) args.push('--mcp-config', JSON.stringify({ mcpServers: { forge: { type: 'http', url: mcp } } }))
    if (schema) args.push('--json-schema', JSON.stringify(schema))
    if (resume) args.push('--resume', resume); else if (keep) args.push('--session-id', sessionId); else args.push('--no-session-persistence')
    return new Promise((ok, no) => {
      const p = spawn(exe, args, { cwd: cwd || path.join(DATA, 'tmp'), env: cleanEnv(), windowsHide: true, stdio: ['pipe', 'pipe', 'pipe'] })
      let buf = '', err = '', result = null, live = '', due = 0, last = Date.now(), told = false
      const bye = (e) => { kill(p); no(e) }
      const onAbort = () => bye(ac.signal.reason || new Error('Stopped')); ac.signal.addEventListener('abort', onAbort, { once: true })
      const clock = setInterval(() => { if (Date.now() - last > 12 * 60e3) bye(new Error('The agent went quiet for 12 minutes, so Forge stopped it. Try again.')) }, 15e3), hard = setTimeout(() => bye(new Error('The agent ran past its time limit.')), timeout)
      const push = (force) => { const now = Date.now(); if (!force && now < due) return; due = now + 220; emit('live', { id, text: live.slice(-420) }) }
      const line = (s) => {
        let m; try { m = JSON.parse(s) } catch { return }
        last = Date.now()
        if (m.type === 'rate_limit_event') { noteLimits(m.rate_limit_info); const h = held(told ? 10 : 0); told = true; if (h) bye(h); return }
        if (m.type === 'stream_event') { onTalk?.(); const d = m.event?.delta; if (m.event?.type === 'content_block_start') live = ''; if (d?.type === 'text_delta') { live += d.text; push() } else if (d?.type === 'thinking_delta' && d.thinking) { live += d.thinking; push() } else if (d?.type === 'input_json_delta') { live += d.partial_json; push() } return }
        if (m.type === 'assistant') for (const c of m.message?.content || []) {
          if (c.type === 'text' && c.text.trim()) log({ k: 'say', text: short(c.text, 700) })
          else if (c.type === 'thinking' && c.thinking?.trim()) log({ k: 'think', text: short(c.thinking, 260) })
          else if (c.type === 'tool_use') { const d = describe(c.name, c.input); if (d) log({ k: 'do', ...d }) }
        }
        if (m.type === 'user') for (const c of [m.message?.content].flat()) if (c?.type === 'tool_result' && c.is_error) log({ k: 'err', text: short(typeof c.content === 'string' ? c.content : c.content?.map?.((x) => x.text).join(' '), 220) })
        // Which exact model answered, as Claude Code reports it.
        if (m.type === 'system' && m.subtype === 'init' && m.model) edit('run', id, { used: String(m.model) })
        if (m.type === 'result') result = m
      }
      p.stdout.setEncoding('utf8'); p.stderr.setEncoding('utf8')
      p.stdout.on('data', (d) => { buf += d; let i; while ((i = buf.indexOf('\n')) >= 0) { line(buf.slice(0, i)); buf = buf.slice(i + 1) } })
      p.stderr.on('data', (d) => { err = (err + d).slice(-4000) })
      p.on('error', (e) => no(new Error('Could not start Claude Code: ' + e.message)))
      p.on('close', (code) => {
        clearInterval(clock); clearTimeout(hard); ac.signal.removeEventListener('abort', onAbort); fs.rm(sys, { force: true }, () => {})
        if (buf.trim()) line(buf)
        if (!result) return no(new Error(short(err, 400) || `Claude Code closed early (code ${code}).`))
        const u = result.usage || {}, tokens = { in: (u.input_tokens || 0) + (u.cache_creation_input_tokens || 0) + (u.cache_read_input_tokens || 0), out: u.output_tokens || 0, write: u.cache_creation_input_tokens || 0, read: u.cache_read_input_tokens || 0, turns: result.num_turns || 0 }
        if (result.is_error || (result.subtype && result.subtype !== 'success')) return no(new Error(short(result.result || result.errors?.join(' ') || err || result.subtype, 400)))
        let data = result.structured_output ?? null
        if (schema && !data) { try { const s = result.result; data = JSON.parse(s.slice(s.indexOf('{'), s.lastIndexOf('}') + 1)) } catch { return no(new Error('The agent finished without the structured answer Forge needs. Try again.')) } }
        ok({ text: result.result || '', data: clean(data), sessionId: result.session_id || sessionId, cost: result.total_cost_usd || 0, tokens })
      })
      p.stdin.on('error', () => {})
      const content = [...images.map((b) => ({ type: 'image', source: { type: 'base64', media_type: b.type || 'image/jpeg', data: b.data } })), { type: 'text', text: prompt }]
      p.stdin.end(JSON.stringify({ type: 'user', message: { role: 'user', content } }) + '\n')
    })
  }
}
// Runs that were alive when the server last closed did not finish.
export function sweep() { for (const r of list('run')) if (r.status === 'working' || r.status === 'waiting') edit('run', r.id, { status: 'stopped', ended: Date.now(), live: '' }) }
