// Turns a script plus the user's edits into a timeline. Pure functions, shared by the server, the editor and the tests.
// Everything downstream is anchored to words, so a new voice recording re-times the visuals, captions and effects by itself.

export const FPS = 30, W = 1080, H = 1920
// Accents go, but the vowel signs of Hindi stay: without them "की" and "के" would be the same word. The nukta and the two nasal signs are written either way, so they count as equal.
export const norm = (s) => String(s).normalize('NFKD').toLowerCase().replace(/[\u0300-\u036f\u093c]/g, '').replace(/\u0901/g, '\u0902').replace(/[^\p{L}\p{M}\p{N}]+/gu, '')
// How wide a word looks: vowel signs sit on their letter and take no room of their own.
export const wide = (s) => String(s).replace(/\p{M}+/gu, '').length

// "You spent {$1,200|twelve hundred dollars} today." shows $1,200 and speaks the words.
export function tokenize(text = '') {
  const out = []
  for (const m of String(text).matchAll(/\{([^|{}]+)\|([^{}]+)\}([^\s{]*)|(\S+)/g)) {
    if (m[4]) { if (norm(m[4])) out.push({ d: m[4], s: [m[4]] }); else if (out.length) out.at(-1).d += /^[.,!?;:…।]+$/.test(m[4]) ? m[4] : '' }
    else out.push({ d: m[1].trim() + (m[3] || ''), s: m[2].trim().split(/\s+/) })
  }
  return out
}
export const spoken = (text) => tokenize(text).map((t) => { const tail = t.d.match(/[.,!?;:…।]+$/)?.[0] || ''; const s = t.s.join(' '); return /[.,!?;:…।]$/.test(s) ? s : s + tail }).join(' ')
// The script decides, not the profile: an English profile can make a Hindi reel.
export const hindiScript = (script) => { const w = (script?.scenes || []).flatMap((s) => tokenize(s.vo).flatMap((t) => t.s)); return w.length > 0 && w.filter((x) => /[\u0900-\u097f]/.test(x)).length >= w.length / 2 }
export const display = (text) => tokenize(text).map((t) => t.d).join(' ')

const pauseAfter = (d) => /[.!?…।]["')\]]*$/.test(d) ? 0.34 : /[,;:]["')\]]*$/.test(d) ? 0.16 : /[—–]$/.test(d) ? 0.2 : 0

export function estimate(tokens, wps = 2.5) {
  let t = 0, n = 0
  const raw = tokens.map((k) => {
    const len = k.s.reduce((a, w) => a + 0.11 + 0.052 * Math.min(14, wide(norm(w)) || 1), 0)
    n += k.s.length
    const r = [t, t + len]; t += len + pauseAfter(k.d); return r
  })
  if (!raw.length) return []
  const end = raw.at(-1)[1], scale = (n / wps) / end
  return raw.map(([a, b]) => ({ t0: a * scale, t1: b * scale }))
}

// Global alignment of the script's spoken words with what Whisper heard.
export function align(words, heard) {
  const a = words.map(norm), b = heard.map((h) => norm(h.w))
  const sim = (x, y) => {
    if (!x || !y) return -0.6
    if (x === y) return 2
    if (x.length > 3 && y.length > 3 && (x.startsWith(y) || y.startsWith(x))) return 1.2
    const big = (s) => new Set(Array.from({ length: Math.max(1, s.length - 1) }, (_, i) => s.slice(i, i + 2)))
    const A = big(x), B = big(y); let c = 0; for (const g of A) if (B.has(g)) c++
    const d = (2 * c) / (A.size + B.size); return d > 0.45 ? d * 1.4 : -0.8
  }
  const m = a.length, n = b.length, S = Array.from({ length: m + 1 }, () => new Float32Array(n + 1)), gap = -0.45
  for (let i = 1; i <= m; i++) S[i][0] = i * gap
  for (let j = 1; j <= n; j++) S[0][j] = j * gap
  for (let i = 1; i <= m; i++) for (let j = 1; j <= n; j++) S[i][j] = Math.max(S[i - 1][j - 1] + sim(a[i - 1], b[j - 1]), S[i - 1][j] + gap, S[i][j - 1] + gap)
  const hit = new Array(m).fill(null)
  for (let i = m, j = n; i > 0 && j > 0;) {
    const s = sim(a[i - 1], b[j - 1])
    if (Math.abs(S[i][j] - (S[i - 1][j - 1] + s)) < 1e-4) { if (s > 0) hit[i - 1] = { t0: heard[j - 1].t0, t1: heard[j - 1].t1 }; i--; j-- }
    else if (Math.abs(S[i][j] - (S[i - 1][j] + gap)) < 1e-4) i--; else j--
  }
  const matched = hit.filter(Boolean).length
  // Fill what Whisper wrote differently ("$1200" for "twelve hundred dollars") from its neighbours.
  const last = heard.at(-1)?.t1 || 0
  for (let i = 0; i < m; i++) if (!hit[i]) {
    let j = i; while (j < m && !hit[j]) j++
    const from = i ? hit[i - 1].t1 : heard[0]?.t0 || 0, to = j < m ? hit[j].t0 : Math.max(last, from + (j - i) * 0.3)
    const w = words.slice(i, j).map((x) => 1 + norm(x).length), sum = w.reduce((x, y) => x + y, 0); let t = from
    for (let k = i; k < j; k++) { const d = Math.max(0.02, ((to - from) * w[k - i]) / sum); hit[k] = { t0: t, t1: t + d }; t += d }
    i = j - 1
  }
  return { times: hit, matched, total: m }
}

// One recording of the whole reel, cut into a clip per scene.
export function splitVoice(scenes, heard, duration) {
  const spokenScenes = scenes.map((s) => ({ id: s.id, tokens: tokenize(s.vo) })).filter((s) => s.tokens.length)
  const flat = spokenScenes.flatMap((s) => s.tokens.flatMap((t) => t.s))
  const { times, matched, total } = align(flat, heard)
  let k = 0
  const parts = spokenScenes.map((s) => ({ id: s.id, words: s.tokens.map((t) => { const seg = times.slice(k, k += t.s.length); return { t0: seg[0].t0, t1: seg.at(-1).t1 } }) }))
  const clips = {}
  parts.forEach((p, i) => {
    const a = p.words[0].t0, z = p.words.at(-1).t1
    const prev = i ? parts[i - 1].words.at(-1).t1 : 0, next = i < parts.length - 1 ? parts[i + 1].words[0].t0 : duration
    const from = Math.max(0, i ? Math.max(a - 0.25, (prev + a) / 2) : a - 0.12), to = Math.min(duration, Math.max(z + 0.04, Math.min(z + 0.3, (z + next) / 2)))
    clips[p.id] = { in: from, out: to, words: p.words.map((w) => ({ t0: Math.max(0, w.t0 - from), t1: w.t1 - from })) }
  })
  return { clips, matched, total }
}

export function findCue(words, phrase, nth = 0) {
  const want = String(phrase).split(/\s+/).map(norm).filter(Boolean)
  if (!want.length) return null
  const flat = words.flatMap((w) => [{ k: norm(w.w), w }])
  const said = words.flatMap((w) => (w.s || [w.w]).map((x) => ({ k: norm(x), w })))
  for (const list of [flat, said]) {
    let seen = 0
    for (let i = 0; i + want.length <= list.length; i++) if (want.every((x, j) => list[i + j].k === x) && seen++ === nth) return { t0: list[i].w.t0, t1: list[i + want.length - 1].w.t1 }
  }
  return null
}

export function phrases(words, { max = 4, chars = 20 } = {}) {
  const out = []; let cur = []
  const flush = () => { if (cur.length) out.push(cur); cur = [] }
  for (const w of words) {
    const len = cur.reduce((a, x) => a + wide(x.w) + 1, 0) + wide(w.w)
    if (cur.length && (cur[0].scene !== w.scene || cur.length >= max || len > chars || w.t0 - cur.at(-1).t1 > 0.6)) flush()
    cur.push(w)
    if (/[.!?…;:।]["')\]]*$/.test(w.w) || (/,$/.test(w.w) && cur.length > 1)) flush()
  }
  flush()
  // No lonely last word when it can join its neighbour.
  for (let i = out.length - 1; i > 0; i--) if (out[i].length === 1 && out[i - 1].length < max + 1 && out[i][0].scene === out[i - 1][0].scene && !/[.!?…।]["')\]]*$/.test(out[i - 1].at(-1).w) && out[i - 1].reduce((a, x) => a + wide(x.w) + 1, wide(out[i][0].w)) <= chars + 5) { out[i - 1].push(...out[i]); out.splice(i, 1) }
  return out
}

// Name -> [seconds, what it feels like]. The picker, the writer and the stage all read this.
export const CUTS = {
  cut: [0, 'Hard cut'], 'carry-up': [0.6, 'Both shots travel up, cut mid-move'], 'carry-left': [0.6, 'Both shots travel left, cut mid-move'], 'carry-right': [0.6, 'Both shots travel right, cut mid-move'],
  'zoom-through': [0.55, 'Push through into the next place'], 'zoom-out': [0.6, 'Pull back to reveal, for payoffs'], 'push-up': [0.5, 'The next shot shoves this one up'], 'push-left': [0.5, 'The next shot shoves this one left'],
  whip: [0.45, 'Fast whip pan'], iris: [0.5, 'Opens from a circle'], wipe: [0.45, 'Clean edge wipes up'], fade: [0.5, 'Soft dissolve, for time passing'],
}
export const TRANSITIONS = Object.keys(CUTS)
const r3 = (n) => Math.round(n * 1000) / 1000
const snap = (n) => Math.round(n * FPS) / FPS

export const defaults = () => ({
  wps: 2.5, scenes: {}, voice: {}, sfx: [],
  music: null, rides: [],
  mix: { voice: { gain: 1, mute: false }, music: { gain: 0.32, mute: false, fadeIn: 0.4, fadeOut: 1.4, offset: 0, duck: 0.55 }, sfx: { gain: 0.6, mute: false }, master: { gain: 1 } },
  captions: { on: true, edits: {} },
})

export function build(script, edit) {
  const e = { ...defaults(), ...edit }, scenes = [], words = [], voice = []
  let t = 0
  const list = script?.scenes || []
  list.forEach((s, i) => {
    const mine = e.scenes[s.id] || {}, tokens = tokenize(s.vo), clip = e.voice[s.id]
    const lead = tokens.length ? (mine.lead ?? (i ? 0.14 : 0.06)) : 0
    const recorded = clip && clip.words?.length === tokens.length
    const est = recorded ? clip.words : estimate(tokens, e.wps)
    const talk = recorded ? clip.out - clip.in : est.length ? est.at(-1).t1 : 0
    const hold = Math.max(0, mine.hold ?? s.hold ?? (tokens.length ? 0.35 : 0))
    const dur = snap(Math.max(tokens.length ? 0.8 : 0.5, tokens.length ? lead + talk + hold : (mine.seconds ?? s.seconds ?? 2.5)))
    const own = tokens.map((k, j) => ({ w: k.d, s: k.s, scene: s.id, i: j, t0: r3(t + lead + est[j].t0), t1: r3(t + lead + est[j].t1) }))
    if (recorded && clip.src) voice.push({ scene: s.id, src: clip.src, in: clip.in, out: clip.out, start: r3(t + lead) })
    let tr = mine.transition ?? s.transition ?? (i ? 'carry-up' : 'cut'); if (!TRANSITIONS.includes(tr)) tr = 'cut'
    const trDur = i && tr !== 'cut' ? Math.min(CUTS[tr][0], dur / 3) : 0
    scenes.push({ id: s.id, title: s.title, kind: s.kind || 'scene', start: r3(t), dur: r3(dur), transition: tr, trDur: r3(trDur), tail: 0, captions: s.captions !== false, hold, talk: r3(talk), spoken: tokens.length > 0, cta: s.cta })
    words.push(...own); t = snap(t + dur)
  })
  scenes.forEach((s, i) => { s.tail = scenes[i + 1]?.trDur || 0 })
  const duration = r3(t), at = (id) => scenes.find((s) => s.id === id)
  const sfx = e.sfx.flatMap((c) => {
    const s = at(c.scene); if (!s) return []
    const hit = c.cue ? findCue(words.filter((w) => w.scene === c.scene), c.cue, c.nth || 0) : null
    return [{ ...c, t: r3(Math.max(0, (hit ? hit.t0 : s.start) + (c.offset || 0))), lost: !!c.cue && !hit }]
  }).sort((a, b) => a.t - b.t)
  // Volume changes for part of the reel are pinned to scenes, so they survive re-timing.
  const spot = (p) => { const s = p && at(p.scene); return s ? s.start + Math.min(p.at, s.dur) : null }
  const rides = (e.rides || []).map((r) => ({ ...r, from: spot(r.a), to: spot(r.b) })).filter((r) => r.from != null && r.to != null && r.to > r.from)
  const quiet = new Set(scenes.filter((s) => !s.captions).map((s) => s.id))
  const caps = phrases(words.filter((w) => !quiet.has(w.scene))).map((g) => {
    const key = `${g[0].scene}:${g[0].i}`, edit = e.captions.edits?.[key]
    if (edit?.hide) return { key, scene: g[0].scene, t0: g[0].t0, t1: g.at(-1).t1, words: [], text: '', hidden: true }
    let ws = g.map((w) => ({ w: w.w, t0: w.t0, t1: w.t1 }))
    if (edit?.text != null) {
      const parts = edit.text.split(/\s+/).filter(Boolean)
      if (parts.length === ws.length) ws = ws.map((w, i) => ({ ...w, w: parts[i] }))
      else { const a = g[0].t0, z = g.at(-1).t1, sum = parts.reduce((x, p) => x + p.length + 1, 0); let c = a; ws = parts.map((p) => { const d = ((z - a) * (p.length + 1)) / sum; const o = { w: p, t0: r3(c), t1: r3(c + d) }; c += d; return o }) }
    }
    const em = new Set((edit?.em || []).map(norm)); ws.forEach((w) => { if (em.has(norm(w.w))) w.em = true })
    return { key, scene: g[0].scene, t0: ws[0]?.t0 ?? g[0].t0, t1: ws.at(-1)?.t1 ?? g.at(-1).t1, words: ws, text: ws.map((w) => w.w).join(' '), edited: edit?.text != null }
  })
  caps.forEach((c, i) => { const n = caps[i + 1], s = at(c.scene), end = s.start + s.dur; c.end = r3(Math.min(n && n.t0 - c.t1 < 0.7 ? n.t0 : c.t1 + 0.35, Math.max(end, c.t1), duration)) })
  return { fps: FPS, W, H, duration, scenes, words, captions: { ...e.captions, list: caps }, voice, sfx, rides, music: e.music, mix: { ...defaults().mix, ...e.mix }, recorded: voice.length > 0 && voice.length === scenes.filter((s) => s.spoken).length }
}

// Which scene a moment belongs to, as a pin that survives re-timing.
export const pin = (tl, t) => { const s = tl.scenes.find((x) => t >= x.start && t < x.start + x.dur) || tl.scenes.at(-1); return { scene: s.id, at: r3(Math.min(s.dur, Math.max(0, t - s.start))) } }
export function rideCurve(rides, track) { const pts = [[0, 1]]; for (const r of rides.filter((x) => x.track === track).sort((a, b) => a.from - b.from)) { const p = pts.at(-1)[0], a = Math.max(p, r.from - 0.08); pts.push([a, 1], [Math.max(a, r.from + 0.08), r.gain], [Math.max(a, r.to - 0.08), r.gain], [r.to + 0.08, 1]) } return pts }

// How loud the music should be at t: dips under speech with a soft shoulder on both sides.
export function duckCurve(words, depth) {
  const spans = []
  for (const w of words) { const p = spans.at(-1); if (p && w.t0 - p[1] < 0.55) p[1] = w.t1; else spans.push([w.t0, w.t1]) }
  const pts = [[0, 1]], low = 1 - depth
  for (const [a, z] of spans) { const p = pts.at(-1); pts.push([Math.max(p[0], a - 0.18), p[1]], [Math.max(p[0], a), low], [z + 0.08, low], [z + 0.5, 1]) }
  return pts
}
