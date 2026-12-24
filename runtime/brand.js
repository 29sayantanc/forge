// Brand furniture is drawn here, never by an agent, so it is identical in every reel.
import { gsap, SplitText, el, openMasks } from 'forge'
const lum = (hex) => { const n = parseInt(String(hex).replace('#', '').slice(0, 6).padEnd(6, '0'), 16); const f = (v) => { v /= 255; return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4 }; return 0.2126 * f(n >> 16) + 0.7152 * f((n >> 8) & 255) + 0.0722 * f(n & 255) }
export const on = (hex, dark, light) => { const L = lum(hex), c = (a, b) => (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05); return c(L, lum(dark)) >= c(L, lum(light)) ? dark : light }
export const DEFAULT_BRAND = {
  name: '', handle: '', tagline: '', voice: '', cta: '', dos: '', donts: '', logo: null,
  colors: { bg: '#F1F2F1', surface: '#FFFFFF', ink: '#16181A', muted: '#5B6066', c1: '#3A4046', c2: '#7C838A', c3: '#C5CACE', good: '#1E7F48', bad: '#C22F3B' },
  fonts: { display: 'Schibsted Grotesk', body: 'Schibsted Grotesk', caption: 'Schibsted Grotesk' },
  captions: { style: 'boxed', size: 62, y: 1400 }, bug: 'pill', progress: 'bottom',
}
export const merge = (b = {}) => ({ ...DEFAULT_BRAND, ...b, colors: { ...DEFAULT_BRAND.colors, ...b.colors }, fonts: { ...DEFAULT_BRAND.fonts, ...b.fonts }, captions: { ...DEFAULT_BRAND.captions, ...b.captions } })
export function applyBrand(root, b) {
  const s = root.style, c = b.colors, dark = lum(c.bg) < lum(c.ink) ? c.bg : c.ink, light = dark === c.bg ? c.ink : c.bg
  for (const [k, v] of Object.entries(c)) s.setProperty('--' + k, v)
  for (const k of ['c1', 'c2', 'c3', 'good', 'bad', 'ink', 'surface']) s.setProperty('--on-' + k, on(c[k], dark, light))
  for (const [k, v] of Object.entries(b.fonts)) s.setProperty('--' + k, `"${v}","Hind",system-ui,sans-serif`)
}
export async function loadFonts(b) {
  const f = [...new Set(Object.values(b.fonts))].flatMap((n) => [400, 700, 900].map((w) => document.fonts.load(`${w} 40px "${n}"`, 'Aअ1')))
  await Promise.allSettled([...f, document.fonts.load('700 40px "Hind"', 'अ')])
}
export class BrandLayer {
  constructor(host) { this.host = host }
  set(b, tag, tl) {
    this.b = b; this.tl = tl; this.host.innerHTML = ''
    const text = tag || b.handle || b.name
    if (b.bug !== 'none' && text) {
      this.bug = el('div', { parent: this.host, style: { position: 'absolute', top: 204, left: b.bug === 'corner' ? 72 : 0, right: 0, display: 'flex', justifyContent: b.bug === 'corner' ? 'flex-start' : 'center' } },
        el('div', { style: { display: 'flex', alignItems: 'center', gap: 14, padding: b.bug === 'corner' ? '0' : '13px 26px', borderRadius: 99, font: '600 27px var(--body)', letterSpacing: '.02em', color: 'var(--ink)', background: b.bug === 'corner' ? 'none' : 'color-mix(in srgb,var(--surface) 72%,transparent)', boxShadow: b.bug === 'corner' ? 'none' : 'inset 0 0 0 1.5px color-mix(in srgb,var(--ink) 12%,transparent)' } },
          b.logo ? el('img', { src: b.logo, style: { height: 34, width: 'auto' } }) : el('i', { style: { width: 13, height: 13, borderRadius: 99, background: 'var(--c1)' } }), text))
    } else this.bug = null
    this.bar = b.progress === 'none' ? null : el('div', { parent: this.host, style: { position: 'absolute', left: 0, [b.progress === 'top' ? 'top' : 'bottom']: 0, height: 9, width: 1080, background: 'linear-gradient(90deg,var(--c1),var(--c2))', transformOrigin: '0 50%' } })
  }
  draw(t) {
    if (this.bar) this.bar.style.transform = `scaleX(${Math.min(1, t / this.tl.duration)})`
    const end = this.tl.scenes.find((s) => s.kind === 'signoff')
    if (this.bug) this.bug.style.opacity = end ? 1 - Math.min(1, Math.max(0, (t - end.start) / 0.25)) : 1
  }
}
export function signoff(ctx) {
  const { root, tl, brand: b } = ctx, name = b.name || b.handle || 'Your brand', words = name.split(/\s+/), size = Math.min(188, 900 / Math.max(...words.map((w) => w.length)) * 1.62)
  const wrap = el('div', { parent: root, style: { position: 'absolute', left: 80, right: 80, top: 560, display: 'flex', flexDirection: 'column', alignItems: 'center', textAlign: 'center' } })
  if (b.logo) tl.from(el('img', { parent: wrap, src: b.logo, style: { height: 190, maxWidth: 620, objectFit: 'contain', marginBottom: 46 } }), { scale: 0.6, opacity: 0, rotate: -8, duration: 0.7, ease: 'back.out(1.8)' }, 0)
  const h = el('div', { parent: wrap, style: { fontFamily: 'var(--display)', fontWeight: 800, fontSize: size, lineHeight: 0.98, letterSpacing: '-.035em' } })
  words.forEach((w, i) => el('div', { parent: h, text: w, style: { color: words.length > 1 && i === words.length - 1 ? 'var(--c1)' : 'var(--ink)', paddingBottom: '.06em' } }))
  const s = openMasks(new SplitText(h.children, { type: 'chars', mask: 'chars' }))
  tl.from(s.chars, { yPercent: 135, duration: 0.62, stagger: 0.022, ease: 'expo.out' }, 0.02)
  if (b.tagline) tl.from(el('div', { parent: wrap, text: b.tagline, style: { marginTop: 34, font: '500 42px/1.3 var(--body)', color: 'var(--muted)', textWrap: 'balance' } }), { y: 26, opacity: 0, duration: 0.5, ease: 'power3.out' }, 0.3)
  const pill = el('div', { parent: wrap, style: { position: 'relative', marginTop: 62, minWidth: 380, padding: '30px 58px', borderRadius: 99, font: '700 46px/1 var(--body)', background: 'var(--c1)', color: 'var(--on-c1)' } })
  const a = el('div', { parent: pill, text: 'Follow' }), z = el('div', { parent: pill, text: 'Following', style: { position: 'absolute', inset: '0', display: 'grid', placeItems: 'center' } })
  const ring = el('div', { parent: pill, style: { position: 'absolute', inset: '0', borderRadius: 99, boxShadow: '0 0 0 6px var(--c1)' } })
  const press = Math.min(Math.max(1.05, ctx.duration * 0.48), ctx.duration - 0.5)
  tl.from(pill, { scale: 0, duration: 0.6, ease: 'back.out(1.7)' }, 0.34)
    .to(pill, { scale: 0.9, duration: 0.1, ease: 'power2.in' }, press).to(pill, { scale: 1, duration: 0.5, ease: 'back.out(1.8)' }, press + 0.1)
    .to(a, { opacity: 0, y: -14, duration: 0.12 }, press + 0.08).fromTo(z, { opacity: 0, y: 14 }, { opacity: 1, y: 0, duration: 0.2, ease: 'power2.out' }, press + 0.14)
    .to(pill, { backgroundColor: b.colors.ink, color: b.colors.bg, duration: 0.18 }, press + 0.08)
    .fromTo(ring, { scale: 1, opacity: 0 }, { scale: 1.35, opacity: 0, duration: 0.6, ease: 'power2.out', keyframes: { opacity: [0, 0.8, 0], scale: [1, 1.18, 1.35] } }, press + 0.1)
  if (b.handle) tl.from(el('div', { parent: wrap, text: b.handle, style: { marginTop: 40, font: '600 40px/1 var(--body)', color: 'var(--ink)' } }), { opacity: 0, y: 20, duration: 0.45, ease: 'power3.out' }, 0.5)
}
