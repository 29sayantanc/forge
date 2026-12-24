// The mixing desk. The editor runs it on a live AudioContext, the exporter on an OfflineAudioContext.
import { duckCurve, rideCurve } from './timing.js'
import { renderSfx } from './sfx.js'

export async function loadBuffers(ac, tl, url, cache = new Map()) {
  const need = new Set([...tl.voice.map((v) => v.src), tl.music?.src].filter(Boolean))
  await Promise.all([...need].filter((s) => !cache.has(s)).map(async (s) => { const r = await fetch(url(s)); if (!r.ok) throw new Error(`Audio file missing: ${s}`); cache.set(s, await ac.decodeAudioData(await r.arrayBuffer())) }))
  for (const c of tl.sfx) if (!cache.has('sfx:' + c.name)) { const d = renderSfx(c.name, ac.sampleRate); if (d) { const b = ac.createBuffer(2, d[0].length, ac.sampleRate); b.copyToChannel(d[0], 0); b.copyToChannel(d[1], 1); cache.set('sfx:' + c.name, b) } }
  return cache
}

export class Mixer {
  constructor(ac) {
    this.ac = ac; this.nodes = []; const g = () => ac.createGain()
    this.voice = g(); this.music = g(); this.duck = g(); this.fade = g(); this.sfx = g(); this.master = g()
    const lim = ac.createDynamicsCompressor(); lim.threshold.value = -3; lim.knee.value = 3; lim.ratio.value = 12; lim.attack.value = 0.002; lim.release.value = 0.12
    this.ride = { voice: g(), music: g(), sfx: g() }; for (const k of ['voice', 'music', 'sfx']) { this[k].connect(this.ride[k]); this.ride[k].connect(this.master) } this.fade.connect(this.duck); this.duck.connect(this.music); this.master.connect(lim); lim.connect(ac.destination)
    this.meters = {}
    if (ac.createAnalyser && !(typeof OfflineAudioContext !== 'undefined' && ac instanceof OfflineAudioContext)) for (const k of ['voice', 'music', 'sfx', 'master']) { const a = ac.createAnalyser(); a.fftSize = 1024; (this.ride[k] || this[k]).connect(a); this.meters[k] = a }
  }
  set(mix, solo) {
    const t = this.ac.currentTime
    for (const k of ['voice', 'music', 'sfx']) this[k].gain.setTargetAtTime(mix[k].mute || (solo && solo !== k) ? 0 : mix[k].gain, t, 0.015)
    this.master.gain.setTargetAtTime(mix.master.gain, t, 0.015)
  }
  play(tl, buf, from = 0) {
    this.stop(); const ac = this.ac, t0 = ac.currentTime + (ac.currentTime ? 0.03 : 0), when = (t) => t0 + Math.max(0, t - from), D = tl.duration
    const src = (b, out) => { const s = ac.createBufferSource(); s.buffer = b; s.connect(out); this.nodes.push(s); return s }
    for (const v of tl.voice) { const b = buf.get(v.src), len = v.out - v.in; if (!b || v.start + len <= from) continue; const skip = Math.max(0, from - v.start), g = ac.createGain(); g.connect(this.voice); this.nodes.push(g); g.gain.setValueAtTime(0, when(v.start)); g.gain.linearRampToValueAtTime(1, when(v.start) + 0.012); g.gain.setValueAtTime(1, Math.max(when(v.start) + 0.013, when(v.start + len) - 0.03)); g.gain.linearRampToValueAtTime(0, when(v.start + len)); src(b, g).start(when(v.start), v.in + skip, len - skip) }
    const m = tl.music && buf.get(tl.music.src), x = tl.mix.music
    for (const p of [this.fade.gain, this.duck.gain, ...Object.values(this.ride).map((r) => r.gain)]) p.cancelScheduledValues(0)
    const curve = (pts, param) => { const at = (t) => { for (let i = 1; i < pts.length; i++) if (t <= pts[i][0]) { const [a, va] = pts[i - 1], [b, vb] = pts[i]; return b === a ? vb : va + ((vb - va) * (t - a)) / (b - a) } return pts.at(-1)[1] }; param.setValueAtTime(at(from), t0); for (const [t, v] of pts) if (t > from) param.linearRampToValueAtTime(v, when(t)) }
    for (const k of ['voice', 'music', 'sfx']) curve(rideCurve(tl.rides || [], k), this.ride[k].gain)
    if (m) {
      const s = src(m, this.fade), off = (x.offset || 0) % m.duration; s.loop = m.duration - off < D; s.loopStart = 0; s.loopEnd = m.duration
      s.start(t0, (off + from) % m.duration); s.stop(when(D) + 0.02)
      const fi = Math.max(0.01, x.fadeIn), fo = Math.max(0.01, x.fadeOut); curve([[0, 0], [fi, 1], [Math.max(fi, D - fo), 1], [D, 0]], this.fade.gain)
      const speech = tl.recorded || tl.voice.length ? tl.words.filter((w) => tl.voice.some((v) => v.scene === w.scene)) : []
      curve(speech.length ? duckCurve(speech, x.duck ?? 0.55) : [[0, 1]], this.duck.gain)
    }
    for (const c of tl.sfx) { const b = buf.get('sfx:' + c.name); if (!b || c.t < from - 0.02) continue; const g = ac.createGain(); g.gain.value = c.gain ?? 1; g.connect(this.sfx); this.nodes.push(g); src(b, g).start(when(c.t)) }
    this.t0 = t0; this.from = from
    return t0
  }
  stop() { for (const n of this.nodes) { try { n.stop?.() } catch {} n.disconnect() } this.nodes = [] }
  level(k) { const a = this.meters[k]; if (!a) return 0; const d = (this._b ||= new Float32Array(1024)); a.getFloatTimeDomainData(d); let m = 0; for (const v of d) m = Math.max(m, Math.abs(v)); return m }
}

export function toWav(b) {
  const n = b.length, L = b.getChannelData(0), R = b.getChannelData(1), out = new DataView(new ArrayBuffer(44 + n * 4)), s = (o, t) => [...t].forEach((c, i) => out.setUint8(o + i, c.charCodeAt(0)))
  s(0, 'RIFF'); out.setUint32(4, 36 + n * 4, true); s(8, 'WAVEfmt '); out.setUint32(16, 16, true); out.setUint16(20, 1, true); out.setUint16(22, 2, true); out.setUint32(24, b.sampleRate, true); out.setUint32(28, b.sampleRate * 4, true); out.setUint16(32, 4, true); out.setUint16(34, 16, true); s(36, 'data'); out.setUint32(40, n * 4, true)
  for (let i = 0; i < n; i++) { out.setInt16(44 + i * 4, Math.max(-1, Math.min(1, L[i])) * 32767, true); out.setInt16(46 + i * 4, Math.max(-1, Math.min(1, R[i])) * 32767, true) }
  return out.buffer
}
export async function bounce(tl, url) {
  const ac = new OfflineAudioContext(2, Math.ceil(tl.duration * 48000), 48000), buf = await loadBuffers(ac, tl, url), m = new Mixer(ac)
  for (const k of ['voice', 'music', 'sfx']) m[k].gain.value = tl.mix[k].mute ? 0 : tl.mix[k].gain
  m.master.gain.value = tl.mix.master.gain
  m.play(tl, buf, 0); return toWav(await ac.startRendering())
}
