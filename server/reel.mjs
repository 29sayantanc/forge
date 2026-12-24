// A reel on disk and in the database: manifests, versions, files.
import fs from 'node:fs'
import path from 'node:path'
import { build, defaults, display } from '../runtime/timing.js'
import { get, need, put, edit, list, files, reelDir, uid } from './store.mjs'

export const brandOf = (projectId) => get('brand', projectId) || { id: projectId, projectId }
export const timelineOf = (reel) => build(reel.script, reel.edit)
const tagOf = (reel) => { const s = reel.seriesId && get('series', reel.seriesId); return s ? s.tag || s.title : '' }
export function manifest(id, opts = {}, version) {
  const reel = need('reel', id), v = version ? need('version', `${id}-${version}`) : null, script = v?.script || reel.script, e = v?.edit || reel.edit
  return { id, base: v ? `/reel/${id}@${v.n}` : `/reel/${id}`, title: reel.title, brand: brandOf(reel.projectId), tag: tagOf(reel), timeline: build(script, e), files: files(v ? reelDir(id, 'versions', String(v.n)) : reelDir(id, 'work')), briefs: Object.fromEntries((script?.scenes || []).map((s) => [s.id, s.picture || ''])), opts }
}
export function snapshot(id, label, by = 'forge') {
  const reel = need('reel', id), n = Math.max(0, ...list('version').filter((v) => v.reelId === id).map((v) => v.n)) + 1
  const to = reelDir(id, 'versions', String(n)); fs.mkdirSync(to, { recursive: true }); if (fs.existsSync(reelDir(id, 'work'))) fs.cpSync(reelDir(id, 'work'), to, { recursive: true })
  const v = put('version', { id: `${id}-${n}`, reelId: id, projectId: reel.projectId, n, label, by, script: reel.script, edit: reel.edit, look: reel.style, at: Date.now() })
  edit('reel', id, { version: n }); return v
}
export function restore(id, n) {
  const v = need('version', `${id}-${n}`), from = reelDir(id, 'versions', String(n)), work = reelDir(id, 'work')
  fs.mkdirSync(work, { recursive: true }); for (const f of Object.keys(files(work))) if (!fs.existsSync(path.join(from, f))) fs.rmSync(path.join(work, f), { force: true })
  // Copy without timestamps so every open preview notices the change.
  for (const f of Object.keys(files(from))) { const a = path.join(from, f), b = path.join(work, f); if (fs.existsSync(b) && fs.readFileSync(a).equals(fs.readFileSync(b))) continue; fs.mkdirSync(path.dirname(b), { recursive: true }); fs.writeFileSync(b, fs.readFileSync(a)) }
  return edit('reel', id, { script: v.script, edit: v.edit, version: v.n })
}
export const readWork = (id) => Object.fromEntries(Object.keys(files(reelDir(id, 'work'))).filter((f) => !f.startsWith('assets/')).map((f) => [f, fs.readFileSync(reelDir(id, 'work', f), 'utf8')]))
export function newReel(projectId, o) {
  const e = defaults(), r = put('reel', { id: uid(), projectId, stage: 'script', title: 'New reel', style: 'auto', seconds: 50, voice: { engine: 'qwen3' }, reuse: [], script: null, ...o, edit: e })
  fs.mkdirSync(reelDir(r.id, 'work', 'scenes'), { recursive: true }); fs.mkdirSync(reelDir(r.id, 'audio'), { recursive: true }); return r
}
// What a scene looked like when it was drawn, so the editor can say "the script moved on, redraw this".
export const sceneKey = (s) => [s.vo, s.picture, s.camera, s.onScreen, s.seconds].map((x) => String(x ?? '').trim()).join('|')
export const secondsOf = (script) => build(script, defaults()).duration
export const readable = (script) => script.scenes.map((s) => display(s.vo)).filter(Boolean).join(' ')
