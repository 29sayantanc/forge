// Plays a reel live: the picture runs in a sealed frame, the sound on the audio clock, and the picture follows the sound.
import { Mixer, loadBuffers } from '@run/mix.js'
const soundKey = (tl) => JSON.stringify([tl.voice, tl.sfx.map((s) => [s.name, s.t, s.gain]), tl.music?.src, tl.rides, tl.duration, tl.mix.music.duck, tl.mix.music.fadeIn, tl.mix.music.fadeOut, tl.mix.music.offset])
export class Player {
  constructor() { this.t = 0; this.playing = false; this.on = new Set(); this.state = new Set(); this.cache = new Map(); this.range = null; this.solo = null; this.ready = false; this.problems = []; this.up = false }
  frame(node) { this.node = node; this.up = false; this.ready = this.shown = false; this.problems = []; this.sent = null }
  listen = (e) => {
    if (!this.node || e.source !== this.node.contentWindow || !e.data?.forge) return
    const m = e.data
    if (m.type === 'ready') { this.up = true; this.push() } else if (m.type === 'first') { this.shown = true; this.tell() } else if (m.type === 'loaded') { this.ready = this.shown = true; this.problems = m.problems || []; this.cmd('seek', this.t); this.tell() } else if (m.type === 'problem') { this.problems = [...this.problems.filter((p) => p.message !== m.message), m]; this.tell() } else if (m.type === 'reload') this.onReload?.()
  }
  cmd(cmd, data) { this.node?.contentWindow?.postMessage({ forgeCmd: { cmd, data } }, '*') }
  push() { if (!this.up || !this.m) return; if (!this.sent || this.sent.id !== this.m.id || this.sent.base !== this.m.base) { this.ready = false; this.cmd('load', this.m) } else this.cmd('patch', this.m); this.sent = this.m; this.cmd('seek', this.t) }
  set(m) {
    const was = this.m; this.m = m; if (this.t > m.timeline.duration) this.t = Math.max(0, m.timeline.duration - 0.05)
    // Moving a fader must not redraw the picture.
    const look = JSON.stringify([m.base, m.files, m.brand, m.tag, m.opts, m.timeline.scenes, m.timeline.words, m.timeline.captions]); if (look !== this.look || this.sent == null) { this.look = look; this.push() } const key = m.base + soundKey(m.timeline)
    if (key !== this.key) { this.key = key; this.buffers = null; if (was && was.id !== m.id) this.cache.clear(); this.load().then(() => { if (this.playing) this.start() }) }
    this.mix(); this.tick(true)
  }
  audio() { if (!this.ac) { this.ac = new AudioContext({ sampleRate: 48000 }); this.mixer = new Mixer(this.ac) } return this.ac }
  load() { const m = this.m; return (this.buffers ||= loadBuffers(this.audio(), m.timeline, (s) => `/reel/${m.id}/${s}`, this.cache).catch((e) => { this.fault = e.message; this.tell(); return this.cache })) }
  mix(mix = this.m?.timeline.mix) { if (this.mixer && mix) this.mixer.set(mix, this.solo) }
  setSolo(k) { this.solo = this.solo === k ? null : k; this.mix(); this.tell() }
  async play() {
    if (!this.m || this.playing) return; this.playing = true; this.tell(); await this.audio().resume(); await this.load(); if (!this.playing) return
    const D = this.m.timeline.duration, r = this.range; if (r && (this.t < r[0] - 0.05 || this.t >= r[1] - 0.05)) this.t = r[0]; else if (this.t >= D - 0.06) this.t = 0
    this.start(); this.loop()
  }
  start() { this.mix(); this.t0 = this.mixer.play(this.m.timeline, this.cache, this.t); this.from = this.t }
  pause() { if (!this.playing) return; this.playing = false; cancelAnimationFrame(this.raf); this.mixer?.stop(); this.t = Math.round(this.t * 30) / 30; this.tick(true); this.tell() }
  toggle() { this.playing ? this.pause() : this.play() }
  loop = () => {
    if (!this.playing) return
    const lag = Math.min(0.25, this.ac.outputLatency || 0), t = this.from + (this.ac.currentTime - this.t0) - lag, D = this.m.timeline.duration, end = this.range ? Math.min(this.range[1], D) : D
    if (t >= end) { if (this.range) { this.t = this.range[0]; this.start() } else { this.t = D - 0.034; this.pause(); return } } else this.t = Math.max(this.from, t)
    this.tick(); this.raf = requestAnimationFrame(this.loop)
  }
  seek(t) { this.t = Math.max(0, Math.min(t, (this.m?.timeline.duration || 0) - 0.034)); if (this.playing) this.start(); this.tick(true) }
  tick() { this.cmd('seek', this.t); for (const f of this.on) f(this.t) }
  tell() { for (const f of this.state) f() }
  level(k) { return this.playing && this.mixer ? this.mixer.level(k) : 0 }
  destroy() { this.pause(); this.ac?.close(); this.ac = this.mixer = this.buffers = null; this.key = this.look = null; this.cache.clear(); removeEventListener('message', this.listen) }
}
