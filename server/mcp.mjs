// Two tools for agents, served over plain HTTP: look at real frames, and find icons.
import fs from 'node:fs'
import path from 'node:path'
import { randomBytes } from 'node:crypto'
import { ROOT, reelDir } from './store.mjs'
import { manifest } from './reel.mjs'
import { check, lint, say } from './check.mjs'
import { sheet } from './render.mjs'
import { agentVoice } from './voice.mjs'

const open = new Map() // token -> { reelId, scenes, port }
let PORT = 0; export const setMcpPort = (p) => { PORT = p }
export function grant(ctx) { const token = randomBytes(18).toString('hex'); open.set(token, ctx); return { url: `http://127.0.0.1:${PORT}/mcp/${token}`, close: () => open.delete(token) } }
const TOOLS = [
  { name: 'look', description: 'Draw real frames of a scene (or the whole reel) and see them as a contact sheet, with measured problems. Call it after writing or changing a scene. Without times you get an even spread; pass times to inspect a moment closely.', inputSchema: { type: 'object', properties: { scene: { type: 'string', description: 'Scene id, for example "s3". Leave out for the whole reel.' }, times: { type: 'array', items: { type: 'number' }, maxItems: 8, description: 'Seconds from the start of the scene (or of the reel when no scene is given). Up to 8.' } } } },
  { name: 'icons', description: 'Find icon names for ctx.icon(name) in the Lucide set.', inputSchema: { type: 'object', properties: { query: { type: 'string' } }, required: ['query'] } },
]
const VOICE = { name: 'voice_api', description: 'Call the voice service on this computer, as described in its instructions. Generating and designing always start a job: poll GET /api/jobs/{job_id}?wait=30 until it is done.', inputSchema: { type: 'object', properties: { method: { type: 'string', enum: ['GET', 'POST'] }, path: { type: 'string', description: 'For example /api/voices or /api/jobs/job-1a2b3c4d?wait=30' }, body: { type: 'object', description: 'JSON body for POST', additionalProperties: true } }, required: ['method', 'path'] } }
const START = { name: 'start_crew', description: 'Call this once, as soon as look.md and kit.js (and backdrop.js, if there is one) are good enough to build on. The other producers start on their scenes at once, while you finish the first scene.', inputSchema: { type: 'object', properties: {} } }
let names = null
async function call(ctx, name, a = {}) {
  if (name === 'icons') { names ||= fs.readdirSync(path.join(ROOT, 'runtime', 'vendor', 'icons')).map((f) => f.replace('.svg', '')); const q = String(a.query || '').toLowerCase().split(/[\s,]+/).filter(Boolean), hits = names.map((n) => [n, q.filter((x) => n.includes(x)).length]).filter(([, s]) => s).sort((x, y) => y[1] - x[1] || x[0].length - y[0].length).slice(0, 40).map(([n]) => n); return [{ type: 'text', text: hits.length ? hits.join(', ') : 'Nothing found. Try a simpler word.' }] }
  if (name === 'start_crew' && ctx.ready) {
    const at = (f) => { try { return fs.readFileSync(reelDir(ctx.reelId, 'work', f), 'utf8').trim() } catch { return '' } }, none = ['look.md', 'kit.js'].filter((f) => at(f).length < 80), bad = none.length ? [] : lint(ctx.reelId, ['kit.js', 'backdrop.js']).filter((f) => f.level === 'must')
    if (none.length) return [{ type: 'text', text: `Not started: ${none.join(' and ')} must be written first.` }]
    if (bad.length) return [{ type: 'text', text: `Not started, fix this first:\n${say(bad)}` }]
    ctx.ready(); return [{ type: 'text', text: 'The other producers have started. Finish the first scene. You may still fix bugs in kit.js and add to it, but do not rename, remove or restyle anything they may already be using.' }]
  }
  if (name === 'voice_api' && ctx.voice) return [{ type: 'text', text: await agentVoice(ctx.voice)(a) }]
  if (name !== 'look' || ctx.voice) throw new Error('Unknown tool')
  const m = manifest(ctx.reelId), s = a.scene ? m.timeline.scenes.find((x) => x.id === a.scene) : null
  if (a.scene && !s) return [{ type: 'text', text: `There is no scene "${a.scene}". Scenes: ${m.timeline.scenes.map((x) => x.id).join(', ')}` }]
  if (s?.kind === 'signoff') return [{ type: 'text', text: 'Forge draws the sign-off itself.' }]
  if (s) m.opts = { only: [s.id] }
  // Every picture stays in the agent's context, so each shot has a set number of them. Measured problems are always free.
  const max = ctx.looks?.all || ctx.looks?.each || Infinity, key = ctx.looks?.all ? 'all' : a.scene || 'reel', used = ((ctx.seen ??= {})[key] || 0) + 1, blind = used > max; ctx.seen[key] = used
  const at = s ? s.start : 0; let frames, found
  if (a.times?.length) { const { shoot, measure } = await import('./render.mjs'), ts = a.times.slice(0, 8).map((t) => Math.max(0, Math.min(m.timeline.duration - 0.02, at + Number(t)))), r = await shoot(m, ts), k = await measure(r.frames); frames = r.frames.map((f, i) => ({ ...f, ...k[i] })); found = [...r.problems.map((p) => ({ scene: p.scene, level: p.level === 'error' ? 'must' : 'should', text: p.message })), ...frames.flatMap((f) => [...f.overlaps.map(([x, y]) => `text "${x}" and "${y}" overlap`), ...f.weak.map((w) => `"${w.text}" has weak contrast (${w.ratio}:1)`)].map((text) => ({ level: 'should', text: `${(f.t - at).toFixed(1)} s: ${text}` })))] }
  else { const r = await check(m, { scenes: s ? [s.id] : m.timeline.scenes.filter((x) => x.kind !== 'signoff').map((x) => x.id), step: s ? 0.5 : 1 }), n = s ? 8 : 16; frames = r.frames.filter((_, i, l) => l.length <= n || i === Math.round((Math.round((i * (n - 1)) / (l.length - 1)) * (l.length - 1)) / (n - 1))); found = r.findings }
  const files = s ? [`scenes/${s.id}.js`, 'kit.js'] : undefined, text = `${s ? `Scene ${s.id}: ${s.dur.toFixed(2)} s long, starts at ${s.start.toFixed(2)} s of the reel. Times below are from the start of the scene.` : `Whole reel, ${m.timeline.duration.toFixed(1)} s.`}${max === Infinity ? '' : blind ? '\nNo pictures are left for this shot, so this is only what Forge measured. Correct what is clearly wrong, then finish. The Reviewer looks at it next.' : `\nPicture ${used} of ${max}. Collect everything you want to change, then make all the edits in one message before you look again.`}\nMeasured:\n${say([...lint(ctx.reelId, files), ...found], at)}`
  if (blind) return [{ type: 'text', text }]
  return [{ type: 'text', text }, { type: 'image', mimeType: 'image/jpeg', data: await sheet(frames.map((f) => ({ ...f, t: f.t - at, label: '' })), { cols: frames.length > 8 ? 6 : 4, w: frames.length > 8 ? 250 : frames.length > 4 ? 300 : 372 }) }]
}
export async function mcp(token, msg) {
  const ctx = open.get(token); if (!ctx) return { status: 404 }
  const ok = (result) => ({ status: 200, body: { jsonrpc: '2.0', id: msg.id, result } })
  if (msg.id == null) return { status: 202 }
  if (msg.method === 'initialize') return ok({ protocolVersion: msg.params?.protocolVersion || '2025-06-18', capabilities: { tools: {} }, serverInfo: { name: 'forge', version: '1' } })
  if (msg.method === 'ping') return ok({})
  if (msg.method === 'tools/list') return ok({ tools: ctx.voice ? [VOICE] : ctx.ready ? [...TOOLS, START] : TOOLS })
  if (msg.method === 'tools/call') { try { return ok({ content: await call(ctx, msg.params.name, msg.params.arguments) }) } catch (e) { return ok({ isError: true, content: [{ type: 'text', text: e.message }] }) } }
  return { status: 200, body: { jsonrpc: '2.0', id: msg.id, error: { code: -32601, message: 'Not supported' } } }
}
