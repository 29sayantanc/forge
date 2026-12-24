// The voice service on this computer: Qwen3-TTS for English, Maya 2 for Hindi. Its own agent.md is read live and given
// to the Voice director, so if the service changes, the agent follows.
import fs from 'node:fs'
import path from 'node:path'
import { DATA, get, settings } from './store.mjs'
import { hindiScript } from '../runtime/timing.js'
export const isHindi = (language) => /^hin/i.test(language || '')
export const hindiReel = (reel) => isHindi(get('project', reel.projectId)?.language) || hindiScript(reel.script)
export const voiceBase = () => settings().voiceUrl.replace(/\/$/, '')
const say = (e) => (typeof e?.detail === 'string' ? e.detail : Array.isArray(e?.detail) ? e.detail.map((d) => `${d.loc?.slice(1).join('.')}: ${d.msg}`).join('; ') : null)
export async function voice(method, path, body, ms = 60e3) {
  let r; try { r = await fetch(voiceBase() + path, { method, signal: AbortSignal.timeout(ms), ...(body ? (body instanceof FormData ? { body } : { headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) }) : {}) }) } catch (e) { throw new Error(e.name === 'TimeoutError' ? 'The voice service took too long to answer.' : `The voice service is not running at ${voiceBase()}. Start it and try again.`) }
  if (!r.ok) throw Object.assign(new Error(say(await r.json().catch(() => null)) || `The voice service answered ${r.status}.`), { status: r.status }); return r
}
export const voiceJson = async (...a) => (await voice(...a)).json()
export async function voiceStatus() { try { const [h, v] = await Promise.all([voiceJson('GET', '/api/health', null, 3000), voiceJson('GET', '/api/voices', null, 3000)]); return { up: true, state: h.state, queue: h.queue, warning: h.warning, languages: h.languages, hindi: h.languages.includes('Hindi'), voices: v.voices.map(({ id, name, kind, description, duration, gender, use_for, languages }) => ({ id, name, kind, description, duration, gender, use_for, languages })) } } catch (e) { return { up: false, error: e.message, voices: [] } } }
export const voiceGuide = async () => (await voice('GET', new URL(settings().voiceGuide || voiceBase() + '/agent.md').pathname, null, 8000)).text()
export async function waitJob(id, signal) { for (;;) { signal?.throwIfAborted(); const j = await voiceJson('GET', `/api/jobs/${id}?wait=20`, null, 40e3); if (j.status === 'done') return j; if (j.status === 'failed' || j.status === 'cancelled') throw new Error(j.error || `The voice job was ${j.status}.`) } }
// Gives the graphics card back before music is made, but only if nobody else is using the voice service.
export async function restVoice() { try { const h = await voiceJson('GET', '/api/health', null, 3000); if (!h.queue && !h.current_job && h.loaded_model) await voiceJson('POST', '/api/unload', {}, 20e3) } catch {} }

export const NO_HINDI = 'The voice service is running without Hindi. Close it and start it again so it loads Maya 2, then record the voice.'
// The ready-made voices come without a sample. Forge records one line with each, once, and keeps it.
const HELLO = 'नमस्ते! मेरी आवाज़ ऐसी सुनाई देती है। चलिए, एक नई कहानी शुरू करते हैं।', making = new Map()
export async function sample(id) {
  const file = path.join(DATA, 'voices', id + '.wav'); if (fs.existsSync(file)) return fs.readFileSync(file)
  if (!making.has(id)) making.set(id, (async () => { const j = await voiceJson('POST', '/api/generate', { voice: id, language: 'Hindi', seed: 7, clips: [{ name: 'forge-sample', text: HELLO }] }, 5 * 60e3), b = Buffer.from(await (await voice('GET', `/api/clips/${encodeURIComponent(j.clips[0].id)}/audio`)).arrayBuffer()); fs.mkdirSync(path.dirname(file), { recursive: true }); fs.writeFileSync(file, b); return b })().finally(() => making.delete(id)))
  return making.get(id)
}

// What the agent may call. It can read, record and design; it can never delete, rename or clone.
// The language is the reel's, and the service picks the engine for it: a slip by the agent cannot send Hindi to an English model.
export const agentVoice = ({ used, hindi }) => async ({ method = 'GET', path = '', body }) => {
  method = String(method).toUpperCase(); path = String(path).replace(/^https?:\/\/[^/]+/, ''); const clean = path.split('?')[0]
  const may = method === 'GET' ? /^\/(api\/|openapi\.json|agent\.md)/.test(clean) : method === 'POST' && (/^\/api\/(generate|voices\/design|voices)$/.test(clean) || (/^\/api\/jobs\/([^/]+)\/cancel$/.test(clean) && used.has(clean.split('/')[3])))
  if (!may || clean.includes('..')) return `Not allowed here: ${method} ${clean}. You can read anything, generate clips, design a voice and save a design.`
  if (/\/audio$/.test(clean)) return 'Audio cannot be listened to here. Forge checks every clip with Whisper after you finish.'
  if (hindi && method === 'POST' && /\/voices(\/design)?$/.test(clean)) return 'Do not design a voice for Hindi. Pick a ready-made one: GET /api/voices lists them with what each is for (kind "builtin").'
  if (method === 'POST' && /generate$/.test(clean)) { const { engine, clips, ...b } = body || {}; body = { ...b, ...(clips ? { clips: clips.map(({ language, ...c }) => c) } : {}), language: hindi ? 'Hindi' : b.language || 'English' } }
  if (method === 'POST' && /generate|design$/.test(clean)) body = { ...body, wait: false }
  const r = await voice(method, path, method === 'GET' ? null : body || {}, 45e3), text = await r.text()
  try { const j = JSON.parse(text); if (j.job_id) used.add(j.job_id) } catch {}
  return text.length > 14000 ? text.slice(0, 14000) + '\n… (cut)' : text
}
