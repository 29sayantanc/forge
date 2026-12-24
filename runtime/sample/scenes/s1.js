// The picture behind the Brand page: your type and colours doing a small job.
import { el, reveal } from 'forge'
export default (ctx) => {
  const { root, tl, brand } = ctx, box = (s, p = root) => el('div', { parent: p, style: { position: 'absolute', ...s } })
  const words = box({ left: 72, width: 936, top: 300, height: 480, display: 'flex', flexDirection: 'column', justifyContent: 'flex-end', gap: '26px' })
  const h = el('div', { parent: words, text: 'Made to look like you', style: { font: '800 136px/.98 var(--display)', letterSpacing: '-.03em', color: 'var(--ink)' } }); tl.add(reveal(h), 0.05)
  const card = box({ left: 72, right: 72, top: 830, height: 470, background: 'var(--surface)', borderRadius: '36px' }); tl.from(card, { y: 90, opacity: 0, duration: 0.7, ease: 'expo.out' }, 0.25)
  const svg = (html, st) => { const d = box(st, card); d.innerHTML = html; return d }, leaf = 'M0 0C-46 -30 -58 -96 0 -150C58 -96 46 -30 0 0Z'
  const art = svg(`<svg viewBox="0 0 936 470" width="936" height="470" style="display:block"><circle class="sun" cx="742" cy="152" r="86" fill="var(--c3)"/><path d="M0 402H936V470H0Z" fill="var(--c1)" opacity=".18"/><path class="stem" d="M330 330C326 260 340 200 330 120" fill="none" stroke="var(--c2)" stroke-width="13" stroke-linecap="round"/>${[[330, 300, -62], [332, 262, 58], [334, 214, -48], [333, 172, 42], [330, 126, -4]].map(([x, y, r]) => `<g transform="translate(${x} ${y}) rotate(${r}) scale(.76)"><path class="leaf" d="${leaf}" fill="var(--c2)"/></g>`).join('')}<path class="pot" d="M232 322H428L402 440Q400 450 388 450H272Q260 450 258 440Z" fill="var(--c1)"/><rect class="pot" x="220" y="298" width="220" height="40" rx="9" fill="var(--c1)"/></svg>`, { inset: 0, overflow: 'hidden', borderRadius: '36px' }), $ = (q) => art.querySelectorAll(q)
  tl.from($('.sun'), { attr: { cy: 420 }, duration: 1.1, ease: 'power3.out' }, 0.4); tl.from($('.pot'), { y: 190, duration: 0.6, ease: 'back.out(1.3)' }, 0.35)
  tl.fromTo($('.stem'), { strokeDasharray: 230, strokeDashoffset: 230 }, { strokeDashoffset: 0, duration: 0.7, ease: 'power2.out' }, 0.65); tl.from($('.leaf'), { scale: 0, transformOrigin: '50% 100%', duration: 0.55, stagger: 0.09, ease: 'back.out(1.5)' }, 0.8)
  tl.from(el('div', { parent: words, text: brand.tagline || brand.name, style: { font: '500 38px/1.3 var(--body)', color: 'var(--muted)' } }), { opacity: 0, duration: 0.4 }, 0.5)
}
