// Music through the ComfyUI workflow workflows/audio_ace_music_flash.json.
import fs from 'node:fs'
import path from 'node:path'
import { randomUUID, randomInt } from 'node:crypto'
import { ROOT, reelDir, settings, uid } from './store.mjs'
import { peaks, probe } from './render.mjs'

const base = () => settings().comfy.replace(/\/$/, '')
const ask = async (p, o = {}) => { const r = await fetch(base() + p, { ...o, signal: AbortSignal.timeout(o.ms || 15e3) }); if (!r.ok) throw new Error(`ComfyUI said ${r.status}: ${(await r.text()).slice(0, 200)}`); return r }
export async function comfyStatus() { try { const q = await (await ask('/queue', { ms: 2500 })).json(); return { up: true, running: q.queue_running.length, waiting: q.queue_pending.length } } catch { return { up: false } } }

export async function makeMusic({ reelId, prompt, lyrics = '', seconds = 60, seed, onStep = () => {}, signal }) {
  const wf = JSON.parse(fs.readFileSync(path.join(ROOT, 'workflows', 'audio_ace_music_flash.json'), 'utf8')), sung = !!lyrics.trim()
  seed ??= randomInt(1, 2 ** 31)
  wf['2'].inputs.value = sung ? prompt : `${prompt}\nInstrumental only, no vocals.`; wf['3'].inputs.value = sung ? lyrics : '[Instrumental]'
  wf['4'].inputs.value = Math.max(15, Math.min(240, Math.ceil(seconds))); wf['5'].inputs.seed = seed
  if (!(await comfyStatus()).up) throw new Error('ComfyUI is not running, so the music could not be made. Start ComfyUI and try again.')
  const { prompt_id: id, node_errors: bad } = await (await ask('/prompt', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ prompt: wf, client_id: 'forge-' + randomUUID() }) })).json()
  if (!id) throw new Error('ComfyUI refused the music workflow: ' + JSON.stringify(bad).slice(0, 200))
  const t0 = Date.now(); let said = ''
  // Only ever cancel our own job; other work in ComfyUI's queue is not ours.
  const cancel = async () => { const q = await (await ask('/queue')).json().catch(() => null); if (q?.queue_running?.some((x) => x[1] === id)) await ask('/interrupt', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ prompt_id: id }) }).catch(() => {}); else await ask('/queue', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ delete: [id] }) }).catch(() => {}) }
  for (;;) {
    if (signal?.aborted) { await cancel(); throw signal.reason || new Error('Stopped') }
    if (Date.now() - t0 > 20 * 60e3) { await cancel(); throw new Error('The music took longer than 20 minutes, so Forge stopped waiting.') }
    await new Promise((r) => setTimeout(r, 1200))
    const h = (await (await ask('/history/' + id)).json())[id]
    if (h?.status?.status_str === 'error') throw new Error('ComfyUI could not make the music: ' + (h.status.messages?.find((m) => m[0] === 'execution_error')?.[1]?.exception_message || 'unknown error').slice(0, 200))
    const a = h && Object.values(h.outputs || {}).flatMap((o) => o.audio || [])[0]
    if (a) {
      const r = await ask('/view?' + new URLSearchParams({ filename: a.filename, subfolder: a.subfolder || '', type: a.type || 'output' }), { ms: 60e3 }), name = `music-${uid()}.mp3`, file = reelDir(reelId, 'audio', name)
      fs.mkdirSync(path.dirname(file), { recursive: true }); fs.writeFileSync(file, Buffer.from(await r.arrayBuffer()))
      const { duration } = await probe(file); return { src: `audio/${name}`, dur: duration, prompt, lyrics, seed, peaks: await peaks(file, 700), at: Date.now() }
    }
    const q = await (await ask('/queue')).json().catch(() => null), pos = q ? q.queue_pending.findIndex((x) => x[1] === id) : -1
    const now = pos >= 0 ? `Waiting for ComfyUI, ${pos + q.queue_running.length} ahead` : 'Composing'; if (now !== said) onStep((said = now))
  }
}
