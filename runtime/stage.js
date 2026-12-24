// Plays a reel as a pure function of time. The editor, the reviewer and the exporter all call seek(t).
import { gsap } from 'gsap'
import { el, rng, clamp } from 'forge'
import { findCue } from './timing.js'
import { Captions } from './captions.js'
import { BrandLayer, applyBrand, loadFonts, merge, signoff } from './brand.js'

gsap.ticker.lagSmoothing(0); gsap.config({ nullTargetWarn: false })
const $ = (id) => document.getElementById(id), stage = $('stage'), host = $('scenes')
const top = window.parent === window
const problems = []
const say = (m) => { if (!top) window.parent.postMessage({ forge: true, ...m }, '*') }
const problem = (scene, level, message) => { const p = { scene, level, message: String(message).slice(0, 600) }; if (!problems.some((x) => x.scene === scene && x.message === p.message)) { problems.push(p); say({ type: 'problem', ...p }) } }
window.addEventListener('error', (e) => problem(current, 'error', e.message + (e.filename ? ` (${e.filename.split('/').slice(-2).join('/')}:${e.lineno})` : '')))
window.addEventListener('unhandledrejection', (e) => problem(current, 'error', e.reason?.stack?.split('\n').slice(0, 3).join(' ') || e.reason))

let M = null, now = 0, current = null, gen = 0
const live = new Map(), caps = new Captions($('captions')), brandLayer = new BrandLayer($('brand'))
const fit = () => { const k = Math.min(innerWidth / 1080, innerHeight / 1920); stage.style.transform = `translate(${(innerWidth - 1080 * k) / 2}px,${(innerHeight - 1920 * k) / 2}px) scale(${k})` }
addEventListener('resize', fit); fit()

function context(s, root, tl) {
  const words = M.timeline.words.filter((w) => w.scene === s.id).map((w) => ({ ...w, t0: w.t0 - s.start, t1: w.t1 - s.start })), frame = [], after = [], bye = []
  let n = 0
  const ctx = {
    id: s.id, title: s.title, root, tl, W: 1080, H: 1920, duration: s.dur, tail: s.tail, index: M.timeline.scenes.findIndex((x) => x.id === s.id), count: M.timeline.scenes.length,
    words, brand: M.brand, colors: M.brand.colors, reel: { title: M.title, duration: M.timeline.duration },
    safe: { top: 290, bottom: 1290, left: 72, right: 1008 }, rand: rng(M.id + s.id), uid: (k = 'u') => `${s.id}-${k}-${n++}`,
    // Local time at which a word or phrase is spoken.
    cue(phrase, { nth = 0, edge = 'start', offset = 0, or } = {}) {
      const c = findCue(words, phrase, nth)
      if (!c) { if (or == null) problem(s.id, 'warn', `cue("${phrase}") is not in this scene's voiceover`); return clamp(or ?? s.dur * 0.5, 0, s.dur) }
      return clamp((edge === 'end' ? c.t1 : c.t0) + offset, 0, s.dur)
    },
    // 0..1 mouth openness from the voice, for lip sync.
    mouth(t) { const w = words.find((x) => t >= x.t0 && t <= x.t1); if (!w) return 0; const p = (t - w.t0) / (w.t1 - w.t0), beats = Math.max(1, (w.w.match(/[aeiouyअ-औा-ौ]+/gi) || []).length); return Math.abs(Math.sin(p * Math.PI * beats)) * 0.75 + 0.25 * Math.sin(p * Math.PI) },
    speaking: (t) => words.some((x) => t >= x.t0 - 0.05 && t <= x.t1 + 0.05),
    css(text) { root.append(el('style', { text: `@scope (#scene-${s.id}) { ${text} }` })) },
    onFrame: (f) => frame.push(f), afterFrame: (f) => after.push(f), onDispose: (f) => bye.push(f),
    async icon(name, { size = 96, stroke = 2, color = 'currentColor' } = {}) {
      const r = await fetch(`/runtime/vendor/icons/${name}.svg`); if (!r.ok) { problem(s.id, 'warn', `icon "${name}" does not exist`); return el('span') }
      const d = el('div', { html: (await r.text()).replace(/<!--.*?-->/s, '') }).firstElementChild; d.setAttribute('width', size); d.setAttribute('height', size); d.setAttribute('stroke-width', stroke); d.style.color = color; return d
    },
    asset: (p) => `${M.base}/assets/${p}`,
  }
  return { ctx, frame, after, bye }
}

function animatic(ctx, s, brief) {
  const { root, tl } = ctx
  const box = el('div', { parent: root, style: { position: 'absolute', left: 72, right: 72, top: 470, display: 'flex', flexDirection: 'column', gap: 34 } },
    el('div', { text: `Shot ${ctx.index + 1}`, style: { font: '600 34px var(--body)', color: 'var(--c1)' } }),
    el('div', { text: s.title || '', style: { font: '800 104px/1 var(--display)', letterSpacing: '-.035em', textWrap: 'balance' } }),
    el('div', { text: brief || '', style: { font: '400 38px/1.42 var(--body)', color: 'var(--muted)', maxHeight: 430, overflow: 'hidden' } }))
  tl.from(box.children, { y: 40, opacity: 0, duration: 0.5, stagger: 0.07, ease: 'power3.out' }, 0)
}

function drop(id) { const m = live.get(id); if (!m) return; for (const f of m.bye) try { f() } catch {} m.tl.kill(); m.node.remove(); live.delete(id) }

async function mount(s, my) {
  const file = s.id === '__backdrop' ? 'backdrop.js' : `scenes/${s.id}.js`, v = M.files[file], isBack = s.id === '__backdrop'
  const node = isBack ? el('div', { id: 'scene-__backdrop', style: { position: 'absolute', inset: '0' } }) : el('section', { id: `scene-${s.id}`, class: 'scene' })
  const tl = gsap.timeline({ paused: true }), before = new Set(gsap.globalTimeline.getChildren(false, true, true)), c = context(s, node, tl)
  let mod = null, ret = null, failed = false
  if (v && s.kind !== 'signoff') try { mod = await import(`${M.base}/${file}?v=${v}`) } catch (e) { failed = true; problem(s.id, 'error', `${file} did not load: ${e.message}`) }
  if (my !== gen) return
  ;(isBack ? $('backdrop') : host).append(node)
  const keep = Math.random; Math.random = rng(M.id + s.id + 'm'); current = s.id
  try {
    if (s.kind === 'signoff') signoff(c.ctx)
    else if (mod) { if (typeof mod.default !== 'function') throw new Error(`${file} must export default a function`); ret = await mod.default(c.ctx) }
    else if (!isBack) animatic(c.ctx, s, failed ? 'This shot has an error and is being repaired.' : M.briefs?.[s.id])
  } catch (e) { problem(s.id, 'error', `${e.message} @ ${(e.stack || '').split('\n').find((l) => l.includes(file))?.trim().replace(/https?:\/\/[^/]+/, '') || file}`) }
  Math.random = keep
  if (my !== gen) { node.remove(); return }
  // Tweens created outside tl would run on the wall clock. Adopt them.
  for (const a of gsap.globalTimeline.getChildren(false, true, true)) if (!before.has(a) && a !== tl && a.parent === gsap.globalTimeline && !a.data?.forge) { try { a.paused(false); tl.add(a, 0) } catch {} }
  if (typeof ret === 'function') c.frame.push(ret); else if (ret?.render) c.frame.push(ret.render)
  drop(s.id); live.set(s.id, { ...c, node, tl, s, real: !!mod && !failed })
}

const E = Object.fromEntries(['expo.out', 'power3.inOut', 'power4.inOut', 'power4.in', 'power4.out', 'power2.in', 'power2.out'].map((n) => [n, gsap.parseEase(n)]))
function transition(kind, p, a, b) {
  const A = a?.style || {}, B = b.style
  // Both shots move the same way and the cut happens while they are fastest, so the eye reads one move.
  const carry = kind.match(/^carry-(up|left|right)$/)
  if (carry) {
    const [ax, s] = { up: ['Y', -1], left: ['X', -1], right: ['X', 1] }[carry[1]], x = clamp(p / 0.46), y = clamp((p - 0.34) / 0.66)
    A.transform = `translate${ax}(${s * 260 * E['power4.in'](x)}px)`; A.opacity = 1 - clamp((x - 0.68) / 0.24)
    B.transform = `translate${ax}(${-s * 250 * (1 - E['power4.out'](y))}px)`; B.opacity = p < 0.34 ? 0 : clamp(0.35 + y * 4)
  }
  else if (kind === 'push-up') { const q = E['power4.inOut'](p); A.transform = `translateY(${-q * 1920}px)`; B.transform = `translateY(${(1 - q) * 1920}px)` }
  else if (kind === 'push-left') { const q = E['power4.inOut'](p); A.transform = `translateX(${-q * 1080}px)`; B.transform = `translateX(${(1 - q) * 1080}px)` }
  else if (kind === 'whip') { const q = E['power3.inOut'](p), bl = Math.sin(p * Math.PI) * 26; A.transform = `translateX(${-q * 1500}px) skewX(${-Math.sin(p * Math.PI) * 9}deg)`; B.transform = `translateX(${(1 - q) * 1500}px) skewX(${-Math.sin(p * Math.PI) * 9}deg)`; A.filter = B.filter = `blur(${bl}px)` }
  else if (kind === 'zoom-through') { const x = clamp(p / 0.42), y = clamp((p - 0.3) / 0.7); A.transform = `scale(${1 + 0.32 * E['power2.in'](x)})`; A.filter = `blur(${10 * x * x}px)`; A.opacity = 1 - clamp((x - 0.6) / 0.4); B.transform = `scale(${0.76 + 0.24 * E['expo.out'](y)})`; B.opacity = p < 0.3 ? 0 : clamp(0.3 + y * 5) }
  else if (kind === 'zoom-out') { const x = clamp(p / 0.4), y = clamp((p - 0.28) / 0.72); A.transform = `scale(${1 - 0.2 * E['power2.in'](x)})`; A.opacity = 1 - clamp((x - 0.55) / 0.45); B.transform = `scale(${1.28 - 0.28 * E['expo.out'](y)})`; B.opacity = p < 0.28 ? 0 : clamp(0.3 + y * 5) }
  else if (kind === 'iris') { const r = E['power3.inOut'](p) * 1180; B.clipPath = `circle(${r}px at 540px 860px)`; A.maskImage = `radial-gradient(circle at 540px 860px,transparent ${r - 1}px,#000 ${r}px)` }
  else if (kind === 'wipe') { const q = E['power4.inOut'](p) * 100; B.clipPath = `inset(${100 - q}% 0 0 0)`; A.clipPath = `inset(0 0 ${q}% 0)` }
  else if (kind === 'fade') { A.opacity = 1 - p; B.opacity = p }
}

function drawOne(m, local) {
  const t = clamp(local, 0, m.s.dur + (m.s.tail || 0)), full = m.tl.duration()
  current = m.s.id
  try {
    m.tl.time(Math.min(t, full), false)
    for (const a of m.node.getAnimations({ subtree: true })) { if (a.playState !== 'paused') a.pause(); a.currentTime = t * 1000 }
    for (const f of m.frame) f(t, clamp(t / m.s.dur))
    for (const f of m.after) f(t)
  } catch (e) { problem(m.s.id, 'error', `at ${t.toFixed(2)}s: ${e.message}`) }
}

function seek(t) {
  if (!M || !brandLayer.tl) { now = Math.max(0, t || 0); return }
  now = t = clamp(t, 0, M.timeline.duration - 0.0001)
  const back = live.get('__backdrop'); if (back) drawOne(back, t)
  const list = M.timeline.scenes
  for (const s of list) {
    const m = live.get(s.id); if (!m) continue
    const local = t - s.start, vis = local >= 0 && local < s.dur + s.tail
    m.node.classList.toggle('on', vis)
    if (!vis) continue
    for (const k of ['transform', 'opacity', 'filter', 'clipPath', 'maskImage']) m.node.style[k] = ''
    drawOne(m, local)
  }
  const i = list.findIndex((s) => t >= s.start && t < s.start + s.trDur)
  if (i > 0 && live.get(list[i].id)) transition(list[i].transition, (t - list[i].start) / list[i].trDur, live.get(list[i - 1].id)?.node, live.get(list[i].id).node)
  if (M.opts.furniture !== false) brandLayer.draw(t)
  caps.draw(t); cover()
}

// The still used as the reel's cover: one frame with its line set in the brand's type.
function cover() {
  const line = M.opts.cover; let n = $('cover'); if (!line) { n?.remove(); return } if (n) return
  n = el('div', { id: 'cover', parent: stage, style: { position: 'absolute', inset: '0', display: 'flex', alignItems: 'flex-end', padding: '0 80px 520px', background: 'linear-gradient(to top,color-mix(in srgb,var(--bg) 88%,transparent) 22%,transparent 62%)' } })
  const long = Math.max(...line.split(/\s+/).map((w) => w.length)), size = Math.min(190, 900 / Math.max(long * 0.6, Math.sqrt(line.length) * 1.5))
  el('div', { parent: n, text: line, style: { font: `900 ${size}px/.96 var(--display)`, letterSpacing: '-.035em', color: 'var(--ink)', textWrap: 'balance' } }); $('captions').style.display = 'none'; if (M.opts.cover) $('brand').style.display = 'none'
}

let loading = Promise.resolve()
function load(m) {
  const my = ++gen
  return (loading = (async () => {
    M = { ...m, opts: m.opts || {}, brand: merge(m.brand), files: m.files || {} }; problems.length = 0
    applyBrand(stage, M.brand); $('brand').style.display = M.opts.furniture === false ? 'none' : ''; $('captions').style.display = M.opts.captions === false ? 'none' : ''
    await loadFonts(M.brand); if (my !== gen) return
    for (const id of [...live.keys()]) drop(id)
    const want = M.timeline.scenes.filter((s) => !M.opts.only || M.opts.only.includes(s.id))
    if (M.files['backdrop.js']) await mount({ id: '__backdrop', start: 0, dur: M.timeline.duration, tail: 0, title: '' }, my)
    caps.set(M.timeline.captions, M.brand); brandLayer.set(M.brand, M.tag, M.timeline)
    // The shot under the playhead goes first, so there is something to see while the rest loads.
    const here = want.find((s) => now >= s.start && now < s.start + s.dur) || want[0], order = here ? [here, ...want.filter((s) => s !== here)] : want
    for (const s of order) { if (my !== gen) return; await mount(s, my); if (s === here && my === gen) { seek(now); say({ type: 'first' }) } }
    if (my !== gen) return
    for (const s of want) { const m = live.get(s.id); if (m) host.append(m.node) }
    await Promise.all([...document.images].map((i) => i.decode().catch(() => {}))); seek(now); say({ type: 'loaded', problems })
  })())
}

// Cheap path for edits that only touch captions, or one scene's file.
async function patch(m) {
  await loading; const my = gen
  const was = M; M = { ...M, ...m, opts: { ...M.opts, ...m.opts }, brand: m.brand ? merge(m.brand) : M.brand }
  const key = (s) => JSON.stringify([s.start, s.dur, s.tail, s.transition]), old = new Map(was.timeline.scenes.map((s) => [s.id, s])), wordsOf = (T, id) => JSON.stringify(T.words.filter((w) => w.scene === id).map((w) => [w.w, w.t0 - (T.scenes.find((s) => s.id === id)?.start || 0)].map((x) => (typeof x === 'number' ? Math.round(x * 500) : x))))
  if (['kit.js'].some((f) => was.files[f] !== M.files[f])) { say({ type: 'reload' }); return }
  if (was.files['backdrop.js'] !== M.files['backdrop.js'] || (M.files['backdrop.js'] && was.timeline.duration !== M.timeline.duration)) await mount({ id: '__backdrop', start: 0, dur: M.timeline.duration, tail: 0, title: '' }, my)
  for (const id of [...live.keys()]) if (id !== '__backdrop' && !M.timeline.scenes.some((s) => s.id === id)) drop(id)
  for (const s of M.timeline.scenes) {
    const o = old.get(s.id), f = `scenes/${s.id}.js`, m = live.get(s.id)
    if (!m || !o || was.files[f] !== M.files[f] || o.dur !== s.dur || wordsOf(was.timeline, s.id) !== wordsOf(M.timeline, s.id)) await mount(s, my)
    else { m.s = s; if (key(o) !== key(s)) m.node.after(m.node) }
  }
  // DOM order decides which scene is on top during a transition.
  for (const s of M.timeline.scenes) { const m = live.get(s.id); if (m) host.append(m.node) }
  $('captions').style.display = M.opts.captions === false ? 'none' : ''
  caps.set(M.timeline.captions, M.brand); if (m.brand) applyBrand(stage, M.brand); brandLayer.set(M.brand, M.tag, M.timeline)
  seek(now); say({ type: 'loaded', problems })
}

// Measures what is on screen, for the reviewer.
function inspect() {
  const k = stage.getBoundingClientRect().width / 1080, o = stage.getBoundingClientRect(), blocks = new Map()
  const vis = (n) => { let a = 1; for (let e = n; e && e !== stage; e = e.parentElement) { const c = getComputedStyle(e); if (c.visibility === 'hidden' || c.display === 'none') return 0; a *= +c.opacity; if (a < 0.05) return 0 } return a }
  for (const area of [host, $('captions')]) {
    const w = document.createTreeWalker(area, NodeFilter.SHOW_TEXT)
    for (let n; (n = w.nextNode());) {
      if (!n.textContent.trim() || n.parentElement.closest('style,title,defs')) continue
      const r = document.createRange(); r.selectNodeContents(n); const q = r.getBoundingClientRect(); if (q.width < 2) continue
      if (vis(n.parentElement) < 0.4) continue
      let b = n.parentElement; while (b.parentElement && b.parentElement !== area && !b.classList.contains('cap') && (/^inline/.test(getComputedStyle(b).display) || b.tagName === 'tspan')) b = b.parentElement
      // Text still sliding out from behind a mask is not on screen yet.
      let hid = false; for (let e = n.parentElement; e && e !== area; e = e.parentElement) if (/hidden|clip/.test(getComputedStyle(e).overflow) && !e.classList.contains('scene')) { const m = e.getBoundingClientRect(); if (q.top > m.bottom - q.height * 0.4 || q.bottom < m.top + q.height * 0.4) { hid = true; break } }
      if (hid) continue
      const cs = getComputedStyle(n.parentElement), sc = n.parentElement.offsetHeight ? n.parentElement.getBoundingClientRect().height / n.parentElement.offsetHeight : k
      const box = { x0: (q.left - o.left) / k, y0: (q.top - o.top) / k, x1: (q.right - o.left) / k, y1: (q.bottom - o.top) / k }
      const g = blocks.get(b)
      if (g) { g.x0 = Math.min(g.x0, box.x0); g.y0 = Math.min(g.y0, box.y0); g.x1 = Math.max(g.x1, box.x1); g.y1 = Math.max(g.y1, box.y1); g.text += /\s$/.test(g.text) || n.textContent.length < 2 ? n.textContent : ' ' + n.textContent }
      else blocks.set(b, { ...box, text: n.textContent, size: Math.round((parseFloat(cs.fontSize) * sc) / k), color: cs.webkitTextFillColor || cs.color, caption: area !== host, node: b })
    }
  }
  const list = [...blocks.values()], hits = []
  // Words hidden behind something that is painted over them.
  const solid = (n) => { if (/^(path|circle|rect|ellipse|polygon|image|use)$/.test(n.tagName)) { const c = getComputedStyle(n), f = c.fill; return f !== 'none' && !/, 0\)$/.test(f) && +c.fillOpacity > 0.7 && vis(n) > 0.8 } if (n.tagName === 'IMG') return vis(n) > 0.8; const c = getComputedStyle(n), m = c.backgroundColor.match(/[\d.]+/g); return !!m && (m[3] == null || +m[3] > 0.7) && vis(n) > 0.8 }
  for (const b of list) if (!b.caption) {
    let hid = 0, n = 0
    for (const fx of [0.12, 0.37, 0.63, 0.88]) for (const fy of [0.3, 0.56, 0.82]) { const px = o.left + (b.x0 + (b.x1 - b.x0) * fx) * k, py = o.top + (b.y0 + (b.y1 - b.y0) * fy) * k; if (px < o.left || py < o.top || px > o.right || py > o.bottom) continue; n++; for (const h of document.elementsFromPoint(px, py)) { if (h === b.node || b.node.contains(h) || h.contains(b.node)) break; if (host.contains(h) && solid(h)) { hid++; break } } }
    if (n && hid / n >= 0.15) b.covered = Math.round((hid / n) * 100)
  }
  for (let i = 0; i < list.length; i++) for (let j = i + 1; j < list.length; j++) {
    const a = list[i], b = list[j]; if (a.node.contains(b.node) || b.node.contains(a.node)) continue
    const w = Math.min(a.x1, b.x1) - Math.max(a.x0, b.x0), h = Math.min(a.y1, b.y1) - Math.max(a.y0, b.y0)
    if (w > 6 && h > 6) { const f = (w * h) / Math.min((a.x1 - a.x0) * (a.y1 - a.y0), (b.x1 - b.x0) * (b.y1 - b.y0)); if (f > 0.14) hits.push([a.text.trim().slice(0, 50), b.text.trim().slice(0, 50), Math.round(f * 100) / 100]) }
  }
  return { texts: list.map(({ node, ...x }) => ({ ...x, text: x.text.trim().slice(0, 80), x0: Math.round(x.x0), y0: Math.round(x.y0), x1: Math.round(x.x1), y1: Math.round(x.y1) })), overlaps: hits }
}

window.__forge = { load, seek, inspect, problems: () => problems, patch, ready: () => loading }
addEventListener('message', async (e) => {
  if (e.source !== window.parent || !e.data?.forgeCmd) return
  const { cmd, data } = e.data.forgeCmd
  if (cmd === 'load') await load(data); else if (cmd === 'patch') await patch(data); else if (cmd === 'seek') seek(data); else if (cmd === 'opts') { M.opts = { ...M.opts, ...data }; $('captions').style.display = M.opts.captions === false ? 'none' : ''; seek(now) }
})
say({ type: 'ready' })
