// What a scene can import: import { gsap, el, svg, three, ... } from 'forge'
import { gsap, SplitText, MorphSVGPlugin, DrawSVGPlugin, MotionPathPlugin, CustomEase, CustomBounce, CustomWiggle, Flip } from 'gsap'
import { createNoise2D, createNoise3D } from 'simplex-noise'
export { gsap, SplitText, MorphSVGPlugin, DrawSVGPlugin, MotionPathPlugin, CustomEase, CustomBounce, CustomWiggle, Flip }

CustomEase.create('snap', 'M0,0 C0.12,0.9 0.18,1 1,1')
CustomEase.create('glide', 'M0,0 C0.6,0 0.1,1 1,1')
CustomEase.create('settle', 'M0,0 C0.2,1.18 0.32,1.04 0.55,1 0.75,0.985 0.85,1 1,1')
CustomEase.create('anticipate', 'M0,0 C0.18,-0.18 0.3,-0.08 0.42,0.3 0.56,0.88 0.68,1 1,1')
CustomWiggle.create('shake', { wiggles: 7, type: 'easeOut' })
CustomBounce.create('drop', { strength: 0.45, squash: 2, squashID: 'drop-squash' })

export const clamp = (v, a = 0, b = 1) => Math.min(b, Math.max(a, v))
export const lerp = (a, b, p) => a + (b - a) * p
export const map = (v, a, b, c, d) => lerp(c, d, clamp((v - a) / (b - a)))
export const ease = (name) => gsap.parseEase(name)

export function rng(seed = 1) {
  let h = 1779033703 ^ String(seed).length
  for (const c of String(seed)) { h = Math.imul(h ^ c.charCodeAt(0), 3432918353); h = (h << 13) | (h >>> 19) }
  return () => { h = (h + 0x6d2b79f5) | 0; let t = Math.imul(h ^ (h >>> 15), 1 | h); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296 }
}
export const noise2 = (seed) => createNoise2D(rng(seed))
export const noise3 = (seed) => createNoise3D(rng(seed))

const NS = 'http://www.w3.org/2000/svg'
const SVG = new Set('svg g path circle rect line ellipse polyline polygon text tspan textPath defs linearGradient radialGradient stop clipPath mask pattern filter feGaussianBlur feTurbulence feDisplacementMap feColorMatrix feOffset feMerge feMergeNode feFlood feComposite feBlend feDropShadow feMorphology use symbol image marker foreignObject'.split(' '))
// el('div', { style: { left: 40 }, class: 'card', parent }, ...children). SVG tags work the same way.
export function el(tag, props = {}, ...kids) {
  const n = SVG.has(tag) ? document.createElementNS(NS, tag) : document.createElement(tag)
  for (const [k, v] of Object.entries(props || {})) {
    if (v == null || k === 'parent') continue
    if (k === 'style' && typeof v === 'object') for (const [a, b] of Object.entries(v)) { if (a.startsWith('--')) n.style.setProperty(a, b); else n.style[a] = typeof b === 'number' && !/^(opacity|fillOpacity|strokeOpacity|floodOpacity|stopOpacity|zIndex|fontWeight|lineHeight|flex|flexGrow|flexShrink|order|scale|zoom|aspectRatio|animationIterationCount|columnCount|gridRow|gridColumn|webkitLineClamp|strokeMiterlimit)$/.test(a) ? b + 'px' : b }
    else if (k === 'html') n.innerHTML = v
    else if (k === 'text') n.textContent = v
    else if (k === 'class') n.setAttribute('class', v)
    else n.setAttribute(k, v)
  }
  for (const c of kids.flat()) if (c != null) n.append(c)
  props?.parent?.append(n)
  return n
}
// A full-frame SVG canvas in stage pixels.
export const svg = (parent, props = {}) => el('svg', { width: 1080, height: 1920, viewBox: '0 0 1080 1920', style: { position: 'absolute', left: 0, top: 0 }, parent, ...props })

export const fmt = (n, { prefix = '', suffix = '', digits = 0, locale = 'en-US' } = {}) => prefix + Number(n).toLocaleString(locale, { minimumFractionDigits: digits, maximumFractionDigits: digits }) + suffix
// tl.add(count(node, 0, 1200, { prefix: '$', duration: 0.8 }), at)
export function count(node, from, to, { duration = 1, ease = 'power3.out', ...f } = {}) {
  const o = { v: from }, set = () => { node.textContent = fmt(o.v, f) }; set()
  return gsap.fromTo(o, { v: from }, { v: to, duration, ease, onUpdate: set, immediateRender: false })
}
// Lets the tails of g, y and p, and accents, show outside the mask.
export const openMasks = (s) => { for (const m of s.masks) m.style.overflowClipMargin = '.2em'; return s }
// Words, lines or letters that rise out of a mask. Returns a tween for tl.add().
export function reveal(node, { by = 'words', duration = 0.6, stagger = 0.045, y = 135, rotate = 0, ease = 'expo.out' } = {}) {
  if (by === 'chars' && /[\u0900-\u097f]/.test(node.textContent)) by = 'words' // Hindi letters join: apart, they are not the same word
  const s = openMasks(new SplitText(node, { type: by === 'chars' ? 'words,chars' : by, mask: by }))
  return gsap.from(s[by], { yPercent: y, rotate, duration, stagger, ease })
}

// 2.5D camera. Put things in cam.world (or cam.layer(depth) for parallax), then animate cam: tl.to(cam, { zoom: 1.4, x: 300 }).
// x and y are the stage point the camera looks at. tiltX/tiltY/roll are degrees.
export function camera(ctx, { perspective = 1400 } = {}) {
  const host = el('div', { parent: ctx.root, style: { position: 'absolute', inset: '0', perspective: perspective + 'px', perspectiveOrigin: '50% 50%' } })
  const layers = []
  const layer = (depth = 1) => { const n = el('div', { parent: host, style: { position: 'absolute', left: 0, top: 0, width: 1080, height: 1920, transformStyle: 'preserve-3d', transformOrigin: '0 0' } }); layers.push({ n, depth }); return n }
  const cam = { x: 540, y: 960, zoom: 1, tiltX: 0, tiltY: 0, roll: 0, shake: 0, host, layer, world: null }
  cam.world = layer(1)
  const n = noise2(ctx.id + 'cam')
  ctx.onFrame((t) => { for (const { n: node, depth } of layers) {
    const z = 1 + (cam.zoom - 1) * depth, sx = cam.shake * n(t * 14, 1) * depth, sy = cam.shake * n(t * 14, 9) * depth
    node.style.transform = `translate(540px,960px) rotateX(${cam.tiltX * depth}deg) rotateY(${cam.tiltY * depth}deg) rotate(${cam.roll * depth}deg) scale(${z}) translate(${-(540 + (cam.x - 540) * depth) + sx}px,${-(960 + (cam.y - 960) * depth) + sy}px)`
  } })
  return cam
}

// Canvas layer drawn as a pure function of time: canvas(ctx, (g, t) => { ... })
export function canvas(ctx, draw, { parent = ctx.root, width = 1080, height = 1920 } = {}) {
  const c = el('canvas', { width, height, parent, style: { position: 'absolute', left: 0, top: 0, width: 1080, height: 1920 } }), g = c.getContext('2d')
  ctx.onFrame((t) => { g.setTransform(1, 0, 0, 1, 0, 0); g.clearRect(0, 0, width, height); g.scale(width / 1080, height / 1920); draw(g, t) })
  return c
}

// Three.js in one call. const { THREE, scene, camera, renderer } = await three(ctx, { fov: 35 }); animate objects with tl or ctx.onFrame.
export async function three(ctx, { fov = 35, z = 10, alpha = true, shadows = true, exposure = 1, env = true } = {}) {
  const THREE = await import('three')
  const c = el('canvas', { class: 'gl', parent: ctx.root })
  const renderer = new THREE.WebGLRenderer({ canvas: c, alpha, antialias: true, preserveDrawingBuffer: true, powerPreference: 'high-performance' })
  renderer.setPixelRatio(1); renderer.setSize(1080, 1920, false)
  renderer.toneMapping = THREE.ACESFilmicToneMapping; renderer.toneMappingExposure = exposure
  renderer.shadowMap.enabled = shadows; renderer.shadowMap.type = THREE.PCFSoftShadowMap
  const scene = new THREE.Scene(), cam = new THREE.PerspectiveCamera(fov, 1080 / 1920, 0.1, 200); cam.position.set(0, 0, z)
  if (env) {
    const { RoomEnvironment } = await import('three/addons/environments/RoomEnvironment.js')
    const p = new THREE.PMREMGenerator(renderer); scene.environment = p.fromScene(new RoomEnvironment(), 0.04).texture; p.dispose()
  }
  const api = { THREE, scene, camera: cam, renderer, canvas: c, render: () => renderer.render(scene, cam) }
  ctx.afterFrame(() => api.render())
  ctx.onDispose(() => { scene.traverse((o) => { o.geometry?.dispose?.(); for (const m of [o.material].flat()) m?.dispose?.() }); renderer.dispose(); renderer.forceContextLoss() })
  return api
}
