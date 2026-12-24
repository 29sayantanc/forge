import { gsap } from 'gsap'
const back = gsap.parseEase('back.out(2.2)'), out = gsap.parseEase('power3.out')
// An edge in the background colour keeps words readable over any picture.
const EDGE = '.17em var(--bg)'
export const CAPTION_STYLES = ['boxed', 'pop', 'stack', 'clean']
export class Captions {
  constructor(host) { this.host = host; this.key = null }
  set(data, brand) { this.data = data; this.brand = brand; this.key = null; this.host.innerHTML = '' }
  draw(t) {
    const d = this.data; if (!d) return
    const p = d.on === false ? null : d.list.find((c) => !c.hidden && t >= c.t0 - 0.06 && t < c.end)
    if (!p) { if (this.key) { this.host.innerHTML = ''; this.key = null } return }
    const style = d.style || this.brand.captions?.style || 'boxed', size = d.size || this.brand.captions?.size || 62, y = d.y || this.brand.captions?.y || 1400
    const key = p.key + p.text + style + size + y
    if (key !== this.key) {
      this.key = key
      const big = style === 'stack', px = Math.round(big ? size * 1.5 : size)
      this.host.innerHTML = `<div class="cap" style="top:${y}px;font-size:${px}px;font-weight:${big ? 900 : 700};${big ? 'text-transform:uppercase;letter-spacing:-.02em;line-height:1.02;' : ''}"></div>`
      this.box = this.host.firstChild
      this.spans = p.words.map((w) => {
        const s = document.createElement('span'); s.textContent = w.w
        s.style.cssText = `padding:.04em .2em;margin:0 ${style === 'boxed' ? '.02em' : '-.06em'};border-radius:.2em;-webkit-text-stroke:${EDGE};paint-order:stroke fill;stroke-linejoin:round;text-shadow:0 .05em .3em color-mix(in srgb,var(--bg) 45%,transparent)`
        this.box.append(s, document.createTextNode(' ')); return s
      })
    }
    const inn = Math.min(1, Math.max(0, (t - p.t0 + 0.06) / 0.16))
    this.box.style.opacity = out(inn); this.box.style.transform = `translateY(calc(-50% + ${(1 - out(inn)) * 26}px))`
    p.words.forEach((w, i) => {
      const s = this.spans[i], next = p.words[i + 1]?.t0 ?? p.end, on = t >= w.t0 - 0.03 && t < next - 0.03, done = t >= next - 0.03, k = Math.min(1, Math.max(0, (t - w.t0 + 0.03) / 0.14))
      let c = 'var(--ink)', bg = 'transparent', sc = 1, op = 1
      if (style === 'boxed') { if (on) { bg = 'var(--c1)'; c = 'var(--on-c1)'; sc = 0.94 + 0.06 * back(k) } else if (!done) op = 0.94; if (w.em && !on) c = 'var(--c2)' }
      else if (style === 'pop') { if (on) { c = 'var(--c1)'; sc = 0.9 + 0.2 * back(k) } else if (!done) op = 0.7; if (w.em && !on) c = 'var(--c2)' }
      else if (style === 'stack') { op = on || done ? 1 : 0; sc = on || done ? 0.7 + 0.3 * back(k) : 0.7; if (on || w.em) c = 'var(--c1)' }
      else if (w.em) c = 'var(--c1)'
      s.style.color = c; s.style.background = bg; s.style.opacity = op; s.style.transform = `scale(${sc})`
      // The word in the box sits on its own colour and needs no edge.
      const boxed = style === 'boxed' && on; s.style.textShadow = boxed ? 'none' : ''; s.style.webkitTextStroke = boxed ? '0' : EDGE
    })
  }
}
