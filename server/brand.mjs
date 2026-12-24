import { edit } from './store.mjs'
// Branding. Every profile gets its own look: it never starts from another profile's, and never from one house style.
// DEFAULT_BRAND is a plain grey stand-in, repeated in runtime/brand.js (which needs a browser) and tested to match.
export const DEFAULT_BRAND = {
  name: '', handle: '', tagline: '', voice: '', cta: '', dos: '', donts: '', logo: null,
  colors: { bg: '#F1F2F1', surface: '#FFFFFF', ink: '#16181A', muted: '#5B6066', c1: '#3A4046', c2: '#7C838A', c3: '#C5CACE', good: '#1E7F48', bad: '#C22F3B' },
  fonts: { display: 'Schibsted Grotesk', body: 'Schibsted Grotesk', caption: 'Schibsted Grotesk' },
  captions: { style: 'boxed', size: 62, y: 1400 }, bug: 'pill', progress: 'bottom',
}
const look = (id, name, colors, fonts, style, bug = 'pill', progress = 'bottom') => { const [bg, surface, ink, muted, c1, c2, c3, good, bad] = colors.split(' ').map((c) => '#' + c), [display, body, caption] = fonts; return { id, name, colors: { bg, surface, ink, muted, c1, c2, c3, good, bad }, fonts: { display, body, caption }, captions: { style, size: 62, y: 1400 }, bug, progress } }
export const STARTERS = [
  look('frontpage', 'Front page', 'E4E7E6 F8F9F8 14171A 565C62 D7263D 1B4D8F F2B705 1E7F48 A81E2E', ['Archivo Black', 'Schibsted Grotesk', 'Archivo Black'], 'boxed', 'corner', 'top'),
  look('lunch', 'Lunch counter', 'FFD84D FFF1B8 2A1A0E 6B5023 D6361F 2F7A3E FFFFFF 1F6B31 B3240F', ['Bricolage Grotesque', 'Bricolage Grotesque', 'Bricolage Grotesque'], 'pop'),
  look('lamplight', 'Lamplight', '10141F 1B2233 EEF1F7 97A1B5 E3B23C B4525F 7FA6C9 6FCF97 FF7B72', ['Fraunces', 'Schibsted Grotesk', 'Fraunces'], 'clean', 'corner', 'none'),
  look('playground', 'Playground', 'BDE7F2 FFFFFF 1D2340 46506E FF5A5F 2E9E5B FFC933 1F7A45 C9303B', ['Baloo 2', 'Baloo 2', 'Baloo 2'], 'pop'),
  look('floor', 'Gym floor', '111111 1F1F1F FFFFFF A8A8A8 FF4D00 D9D9D9 FFE600 54D18A FF5C5C', ['Anton', 'Schibsted Grotesk', 'Anton'], 'stack', 'corner', 'top'),
  look('clearday', 'Clear day', 'EEF6F5 FFFFFF 0F2A33 4B6670 0B7A75 E9793A 9FD3C7 1E7F48 C8323D', ['Outfit', 'Outfit', 'Outfit'], 'clean'),
  look('runway', 'Runway', 'F3DCE1 FFFFFF 1B0F14 6C4B56 B0123B 3E2A33 E28FA3 2C7A4B B0123B', ['Instrument Serif', 'Schibsted Grotesk', 'Schibsted Grotesk'], 'clean', 'none', 'none'),
  look('workshop', 'Workshop', '23413A 2F554C F3F0E4 B4C6BE F2A541 E9E4D0 EC6A45 8FDCA6 FF9C8A', ['Big Shoulders Display', 'Schibsted Grotesk', 'Big Shoulders Display'], 'stack'),
  look('signal', 'Signal', '0A3CFF 0730CC FFFFFF CFD9FF FFE94A FF8FA8 9BF6E6 9BF6B8 FFB3B3', ['Space Grotesk', 'Space Grotesk', 'Space Grotesk'], 'boxed', 'pill', 'top'),
  look('notebook', 'Notebook', 'FBFBF9 EFF1F6 1E2A5A 56608A E0403A 2A7DE1 FFD23F 1E7F48 C22F3B', ['Patrick Hand', 'Patrick Hand', 'Patrick Hand'], 'pop'),
]
const rgb = (h) => { const n = parseInt(h.slice(1), 16); return [n >> 16, (n >> 8) & 255, n & 255] }, hex = (a) => '#' + a.map((v) => Math.round(v).toString(16).padStart(2, '0')).join('').toUpperCase()
const lum = (h) => { const [r, g, b] = rgb(h).map((v) => { v /= 255; return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4 }); return 0.2126 * r + 0.7152 * g + 0.0722 * b }
export const contrast = (a, b) => { const x = lum(a), y = lum(b); return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05) }
const mix = (a, b, t) => { const x = rgb(a), y = rgb(b); return hex(x.map((v, i) => v + (y[i] - v) * t)) }, gap = (a, b) => Math.hypot(...rgb(a).map((v, i) => v - rgb(b)[i])) / 441
const until = (c, to, ok) => { for (let t = 0; t <= 1; t += 0.08) { const m = mix(c, to, t); if (ok(m)) return m } return to }
// Keeps a designed palette readable: text against what it sits on, and an accent that can be seen.
export function readable(c) {
  const o = {}; for (const k of Object.keys(DEFAULT_BRAND.colors)) o[k] = /^#[0-9a-f]{6}$/i.test(c?.[k] || '') ? c[k].toUpperCase() : DEFAULT_BRAND.colors[k]
  const end = lum(o.bg) > 0.35 ? '#0B0B0B' : '#FFFFFF'
  o.ink = until(o.ink, end, (x) => contrast(x, o.bg) >= 7); if (contrast(o.ink, o.surface) < 4.5) o.surface = until(o.surface, o.bg, (x) => contrast(o.ink, x) >= 4.5)
  o.muted = until(o.muted, o.ink, (x) => contrast(x, o.bg) >= 4.5); o.c1 = until(o.c1, o.ink, (x) => contrast(x, o.bg) >= 2); return o
}
// How different two looks are, 0 to about 2.
export const apart = (a, b) => gap(a.colors.bg, b.colors.bg) + gap(a.colors.c1, b.colors.c1) + (a.fonts.display === b.fonts.display ? 0 : 0.15)
// The starting look least like the profiles that already exist.
export function freshLook(others, name = '') {
  const seed = [...name].reduce((a, c) => (a * 31 + c.charCodeAt(0)) >>> 0, 7), order = STARTERS.map((_, i) => STARTERS[(i + seed) % STARTERS.length])
  return others.length ? order.map((s) => [s, Math.min(...others.map((o) => apart(s, o)))]).sort((a, b) => b[1] - a[1])[0][0] : order[0]
}
export const LOOK = ['colors', 'fonts', 'captions', 'bug', 'progress']
const WORDS = ['tagline', 'voice', 'cta', 'dos', 'donts'], some = (o, keys) => structuredClone(Object.fromEntries(keys.filter((k) => o[k] !== undefined).map((k) => [k, o[k]])))
// Takes a ready-made look or one of the designs. Words the owner wrote themselves stay.
export const useLook = (id, { starter, design }) => edit('brand', id, (x) => {
  const d = starter ? STARTERS.find((s) => s.id === starter) : x.designs?.[design]; if (!d) throw Object.assign(new Error('That design is gone.'), { status: 400 })
  if (!x.open) x.before = some(x, [...LOOK, ...WORDS]); x.open = false; Object.assign(x, some(d, LOOK))
  for (const k of WORDS) if (d[k] && (!x[k] || x.designs?.some((y) => y[k] === x[k]))) x[k] = d[k]
})
