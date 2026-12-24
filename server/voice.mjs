// The voice service (Qwen3-TTS on this computer). Its own agent.md is read live and given to the Voice director,
// so if the service changes, the agent follows. Other engines can sit behind the same few functions later.
import { settings } from './store.mjs'
export const voiceBase = () => settings().voiceUrl.replace(/\/$/, '')
const say = (e) => (typeof e?.detail === 'string' ? e.detail : Array.isArray(e?.detail) ? e.detail.map((d) => `${d.loc?.slice(1).join('.')}: ${d.msg}`).join('; ') : null)
export async function voice(method, path, body, ms = 60e3) {
  let r; try { r = await fetch(voiceBase() + path, { method, signal: AbortSignal.timeout(ms), ...(body ? (body instanceof FormData ? { body } : { headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) }) : {}) }) } catch (e) { throw new Error(e.name === 'TimeoutError' ? 'The voice service took too long to answer.' : `The voice service is not running at ${voiceBase()}. Start it and try again.`) }
  if (!r.ok) throw Object.assign(new Error(say(await r.json().catch(() => null)) || `The voice service answered ${r.status}.`), { status: r.status }); return r
}
export const voiceJson = async (...a) => (await voice(...a)).json()
export async function voiceStatus() { try { const [h, v] = await Promise.all([voiceJson('GET', '/api/health', null, 3000), voiceJson('GET', '/api/voices', null, 3000)]); return { up: true, state: h.state, queue: h.queue, warning: h.warning, languages: h.languages, voices: v.voices.map(({ id, name, kind, description, duration }) => ({ id, name, kind, description, duration })) } } catch (e) { return { up: false, error: e.message, voices: [] } } }
export const voiceGuide = async () => (await voice('GET', new URL(settings().voiceGuide || voiceBase() + '/agent.md').pathname, null, 8000)).text()
export async function waitJob(id, signal) { for (;;) { signal?.throwIfAborted(); const j = await voiceJson('GET', `/api/jobs/${id}?wait=20`, null, 40e3); if (j.status === 'done') return j; if (j.status === 'failed' || j.status === 'cancelled') throw new Error(j.error || `The voice job was ${j.status}.`) } }
// Gives the graphics card back before music is made, but only if nobody else is using the voice service.
export async function restVoice() { try { const h = await voiceJson('GET', '/api/health', null, 3000); if (!h.queue && !h.current_job && h.loaded_model) await voiceJson('POST', '/api/unload', {}, 20e3) } catch {} }

// What the agent may call. It can read, record and design; it can never delete, rename or clone.
export const agentVoice = (used) => async ({ method = 'GET', path = '', body }) => {
  method = String(method).toUpperCase(); path = String(path).replace(/^https?:\/\/[^/]+/, ''); const clean = path.split('?')[0]
  const may = method === 'GET' ? /^\/(api\/|openapi\.json|agent\.md)/.test(clean) : method === 'POST' && (/^\/api\/(generate|voices\/design|voices)$/.test(clean) || (/^\/api\/jobs\/([^/]+)\/cancel$/.test(clean) && used.has(clean.split('/')[3])))
  if (!may || clean.includes('..')) return `Not allowed here: ${method} ${clean}. You can read anything, generate clips, design a voice and save a design.`
  if (/\/audio$/.test(clean)) return 'Audio cannot be listened to here. Forge checks every clip with Whisper after you finish.'
  if (method === 'POST' && /generate|design$/.test(clean)) body = { ...body, wait: false }
  const r = await voice(method, path, method === 'GET' ? null : body || {}, 45e3), text = await r.text()
  try { const j = JSON.parse(text); if (j.job_id) used.add(j.job_id) } catch {}
  return text.length > 14000 ? text.slice(0, 14000) + '\n… (cut)' : text
}
