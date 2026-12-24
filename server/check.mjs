// Measured checks on real frames, so the reviewer argues from facts.
import { shoot, measure, sheet } from './render.mjs'
import { readWork } from './reel.mjs'

const FORBIDDEN = [[/\bset(Timeout|Interval)\s*\(/, 'uses a timer; time may only come from ctx.tl or t'], [/\brequestAnimationFrame\s*\(/, 'uses requestAnimationFrame; use ctx.onFrame'], [/\b(Date\.now|performance\.now|new Date)\b/, 'reads the clock; use t'], [/repeat\s*:\s*-1/, 'repeats forever; give a finite repeat count'], [/\bfetch\s*\(|https?:\/\/(?!www\.w3\.org)/, 'reaches for the network; draw it in code'], [/\btransition\s*:\s*['"`]?[a-z-]+\s+[\d.]+m?s/, 'uses a CSS transition; tween it on ctx.tl'], [/gsap\.ticker/, 'uses the GSAP ticker; use ctx.onFrame']]
export function lint(id, only) {
  const out = []
  for (const [f, text] of Object.entries(readWork(id))) if (f.endsWith('.js') && (!only || only.includes(f))) for (const [re, why] of FORBIDDEN) { const lines = text.split('\n'), i = lines.findIndex((l) => re.test(l) && !/^\s*(\/\/|\*)/.test(l)); if (i >= 0) out.push({ scene: f.match(/scenes\/(.+)\.js/)?.[1] || f, level: 'must', text: `${f} line ${i + 1} ${why}` }) }
  return out
}

// Times are written «12.3» so they can be shown from the scene's start or the reel's start.
const f1 = (n) => n.toFixed(1), T = (n) => `«${n.toFixed(2)}»`
export const timed = (text, at = 0) => text.replace(/«([\d.]+)»/g, (_, n) => Math.max(0, Number(n) - at).toFixed(1))
export async function check(manifest, { scenes, step = 0.5, signal, from, to, width = 540 } = {}) {
  const tl = manifest.timeline, times = []
  for (const s of tl.scenes) {
    if (scenes && !scenes.includes(s.id)) continue
    const a = Math.max(from ?? -1, s.start + (s.trDur ? s.trDur + 0.04 : s === tl.scenes[0] ? 0 : 0.08)), z = Math.min(to ?? 1e9, s.start + s.dur - 0.05); if (z <= a) { if (from == null) times.push({ t: s.start + s.dur / 2, s }); continue }
    const n = Math.max(2, Math.ceil((z - a) / step) + 1); for (let i = 0; i < n; i++) times.push({ t: a + ((z - a) * i) / (n - 1), s })
  }
  if (!times.length) return { frames: [], findings: [] }
  const { frames, problems } = await shoot(manifest, times.map((x) => x.t), { signal, width }), m = await measure(frames)
  frames.forEach((f, i) => Object.assign(f, { scene: times[i].s.id, local: f.t - times[i].s.start }, m[i]))
  return { frames, problems, findings: findings(tl, frames, problems) }
}

function findings(tl, frames, problems) {
  const out = [], add = (scene, t, level, kind, text) => out.push({ scene, t, level, kind, text })
  for (const p of problems) if (!frames.length || p.scene === '__backdrop' || p.scene === null || frames.some((f) => f.scene === p.scene)) add(p.scene, null, p.level === 'error' ? 'must' : 'should', 'code', p.message)
  for (const s of tl.scenes) {
    const fs = frames.filter((f) => f.scene === s.id); if (fs.length < 2 || s.kind === 'signoff') continue
    const gap = (fs.at(-1).t - fs[0].t) / (fs.length - 1), runs = (test, min, cb) => { let a = -1; for (let i = 0; i <= fs.length; i++) { const hit = i < fs.length && test(fs[i], i); if (hit && a < 0) a = i; if (!hit && a >= 0) { if (i - a >= min) cb(fs[a], fs[i - 1]); a = -1 } } }
    runs((f) => f.detail < 0.008, 1, (a, b) => add(s.id, a.t, b.t - a.t > 0.4 ? 'must' : 'should', 'empty', `almost empty from ${T(a.t)} s to ${T(b.t)} s`))
    runs((f, i) => i > 0 && f.moved < 0.0035, Math.ceil(2.2 / gap), (a, b) => add(s.id, a.t, 'should', 'still', `nothing visibly changes from ${T(a.t - gap)} s to ${T(b.t)} s`))
    const group = (get, min, level, kind, say) => { const seen = new Map(); fs.forEach((f, i) => get(f).forEach((x) => { const k = x.key; if (!seen.has(k)) seen.set(k, { n: 0, at: f.t, last: -2, x }); const g = seen.get(k); g.n = g.last === i - 1 ? g.n + 1 : 1; g.last = i; g.max = Math.max(g.max || 0, g.n) })); for (const g of seen.values()) if (g.max >= min) add(s.id, g.at, level, kind, say(g.x, g.at)) }
    const two = Math.min(2, fs.length)
    group((f) => f.overlaps.map(([a, b, r]) => ({ key: a + b, a, b, r })), two, 'should', 'overlap', (x, t) => `text "${x.a}" and "${x.b}" overlap by ${Math.round(x.r * 100)}% around ${T(t)} s`)
    const own = (f) => f.texts.filter((x) => !x.caption)
    group((f) => own(f).filter((x) => x.size < 30 && x.text.length > 1).map((x) => ({ key: x.text, ...x })), two, 'should', 'small', (x, t) => `"${x.text}" is ${x.size} px at ${T(t)} s, too small on a phone (34 or more)`)
    group((f) => own(f).filter((x) => (x.x0 < 20 || x.x1 > 1060) && x.text.length > 1 && x.x1 > 40 && x.x0 < 1040).map((x) => ({ key: x.text, ...x })), two, 'should', 'edge', (x, t) => `"${x.text}" runs to x ${x.x0}–${x.x1} at ${T(t)} s, past the frame edge`)
    group((f) => own(f).filter((x) => x.y1 > 1325 && x.y0 < 1500 && x.size < 400 && x.text.length > 1).map((x) => ({ key: x.text, ...x })), two, 'should', 'captions', (x, t) => `"${x.text}" sits in the caption area (y ${x.y0}–${x.y1}) at ${T(t)} s; keep words above 1290`)
    group((f) => own(f).filter((x) => x.y0 < 262 && x.y1 > 180 && x.size < 300 && x.text.length > 1).map((x) => ({ key: x.text, ...x })), two, 'should', 'top', (x, t) => `"${x.text}" collides with the brand tag at the top at ${T(t)} s; keep words below 290`)
    group((f) => own(f).filter((x) => x.covered && x.text.length > 1).map((x) => ({ key: x.text, ...x })), Math.min(3, fs.length), 'should', 'covered', (x, t) => `something is painted over about ${x.covered}% of "${x.text}" from ${T(t)} s`)
    group((f) => f.weak.map((x) => ({ key: x.text, ...x })), two, 'should', 'contrast', (x, t) => `"${x.text}" has weak contrast (${x.ratio}:1) at ${T(t)} s`)
    const reads = new Map(); for (const f of fs) for (const x of own(f)) { if (!reads.has(x.text)) reads.set(x.text, { a: f.t, b: f.t }); reads.get(x.text).b = f.t }
    for (const [text, r] of reads) { const n = text.split(/\s+/).length, need = 0.4 + 0.24 * n; if (n >= 3 && !/^\W*[\d.,$%]+/.test(text) && r.b - r.a + gap < need) add(s.id, r.a, 'should', 'short', `"${text}" is on screen for about ${f1(r.b - r.a + gap)} s; ${n} words need ${f1(need)} s`) }
  }
  return out
}
export const say = (list, at = 0) => (list.length ? list.map((f) => `- [${f.level}] ${f.scene ? f.scene + ': ' : ''}${timed(f.text, at)}`).join('\n') : '- No measured problems.')

// Frames chosen to tell the whole story: just after each cut, on the way, and before the next.
export async function sheets(manifest, frames, { per = 15, cols = 5, w = 300, n = 45 } = {}) {
  const scenes = manifest.timeline.scenes.filter((s) => frames.some((f) => f.scene === s.id)), total = manifest.timeline.duration, pick = []
  for (const s of scenes) { const fs = frames.filter((f) => f.scene === s.id), k = Math.max(2, Math.min(fs.length, Math.round((s.dur / total) * n))); for (let i = 0; i < k; i++) { const f = fs[Math.round((i * (fs.length - 1)) / Math.max(1, k - 1))]; if (!pick.includes(f)) pick.push(f) } }
  const out = []; for (let i = 0; i < pick.length; i += per) out.push({ type: 'image/jpeg', data: await sheet(pick.slice(i, i + per).map((f) => ({ ...f, label: f.scene })), { cols, w }) })
  return out
}
