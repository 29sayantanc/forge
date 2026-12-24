import { useState } from 'react'
import { Sparkles, Undo2, Square } from 'lucide-react'
import { act, useCatalog } from './store.js'
import { B, Dialog, Heat } from './ui.jsx'
import { Run, useRuns } from './crew.jsx'

const lum = (h) => { const n = parseInt(String(h).slice(1), 16), f = (v) => { v /= 255; return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4 }; return 0.2126 * f(n >> 16) + 0.7152 * f((n >> 8) & 255) + 0.0722 * f(n & 255) }
export const over = (c, on) => { const L = lum(on), r = (x) => { const l = lum(x); return (Math.max(l, L) + 0.05) / (Math.min(l, L) + 0.05) }; return r(c.ink) >= r(c.bg) ? c.ink : c.bg }
export const type = (f) => `"${f}", "Hind", var(--ui)`
// A profile's look at a glance: its ground, its lettering, its caption and its colours, all real.
export function Front({ brand: b, name, handle, tag, small, className = '', children }) {
  const c = b.colors, n = (name || 'Your profile').trim(), long = Math.max(...n.split(/\s+/).map((w) => w.length)), size = Math.max(24, Math.min(58, 470 / Math.max(long, n.length * 0.52))) * (small ? 0.6 : 1)
  return <div className={`front ${className}`} style={{ background: c.bg, color: c.ink, fontFamily: type(b.fonts.body) }}>
    <div className="front-t">{b.logo && <img src={b.logo} alt="" />}<b style={{ fontFamily: type(b.fonts.display), fontSize: size }}>{n}</b>{handle && <span style={{ color: c.muted }}>{handle.startsWith('@') ? handle : '@' + handle}</span>}</div>
    {children || <div className="front-b"><span style={{ fontFamily: type(b.fonts.caption), background: b.captions?.style === 'clean' ? 'none' : c.c1, color: b.captions?.style === 'clean' ? c.ink : over(c, c.c1), padding: b.captions?.style === 'clean' ? 0 : '3px 9px' }}>{tag || b.tagline || 'Captions look like this'}</span></div>}
    <div className="front-c">{[c.c1, c.c2, c.c3].map((x, i) => <i key={i} style={{ background: x, flex: 3 - i }} />)}</div></div>
}
export function Starters({ value, name, onPick }) { const cat = useCatalog(); return <div className="fronts">{(cat?.starters || []).map((s) => <button key={s.id} type="button" aria-pressed={value === s.id} className={`front-p ${value === s.id ? 'on' : ''}`} onClick={() => onPick(s.id)}><Front small brand={s} name={name} /><span className="small">{s.name}</span></button>)}</div> }

// The Brand designer's proposals on the Brand page.
export function Looks({ project, brand }) {
  const [ask, setAsk] = useState(''), [ready, setReady] = useState(false), runs = useRuns(Object.assign((r) => r.projectId === project.id && r.who === 'designer' && (r.status === 'working' || r.status === 'waiting'), { key: 'ds' + project.id })), work = brand.work, designs = brand.designs || [], use = async (p) => { if (await act('brand.use', { id: project.id, ...p })) setReady(false) }
  const same = (d) => d.colors.bg === brand.colors.bg && d.colors.c1 === brand.colors.c1 && d.fonts.display === brand.fonts.display
  return <section className="looks"><div className="row between wrap"><h2>{designs.length ? 'Three looks for this profile' : 'The look'}</h2><div className="row">{brand.before && !work && <B kind="plain sm" icon={Undo2} size={14} onClick={() => act('brand.back', { id: project.id })}>Go back to the look before</B>}<B kind="sm" onClick={() => setReady(true)}>Ready-made looks</B></div></div>
    {brand.error && !work && <p className="bad" style={{ marginTop: 10 }}>{brand.error}</p>}
    {designs.length > 0 && <div className="fronts three" style={{ marginTop: 16, opacity: work ? 0.45 : 1 }}>{designs.map((d, i) => <div key={i} className={`front-p ${same(d) ? 'on' : ''}`}><Front small brand={d} name={project.name} handle={project.handle} /><div className="row between" style={{ minHeight: 29 }}><b style={{ fontWeight: 600 }}>{d.name}</b>{same(d) ? <span className="small dim">In use</span> : <B kind="sm" disabled={!!work} onClick={() => use({ design: i })}>Use this</B>}</div><p className="small dim">{d.why}</p></div>)}</div>}
    {work ? <div className="panel-w" style={{ marginTop: 16 }}><div style={{ padding: '16px 18px 6px' }}><div className="row between" style={{ marginBottom: 10 }}><b>{work.label}</b><B kind="plain sm" icon={Square} size={12} onClick={() => act('brand.stop', { id: project.id })}>Stop</B></div><Heat slim pct={Math.max(0.12, work.pct || 0)} /></div>{runs.map((r) => <Run key={r.id} run={r} />)}</div>
      : <form className="row" style={{ marginTop: 16 }} onSubmit={(e) => { e.preventDefault(); act('brand.design', { id: project.id, ask }); setAsk('') }}><input className="i grow" value={ask} onChange={(e) => setAsk(e.target.value)} placeholder={designs.length ? 'What should be different? (optional)' : 'Anything it should feel like? (optional)'} aria-label="What the look should feel like" /><B type="submit" kind={designs.length ? '' : 'hot'} icon={Sparkles}>{designs.length ? 'Design three more' : 'Design three looks'}</B></form>}
    {ready && <Dialog wide title="Ready-made looks" onClose={() => setReady(false)}><Starters name={project.name} onPick={(starter) => use({ starter })} /><p className="small dim" style={{ marginTop: 14 }}>Changes colours, lettering, captions and tags. Your name, logo and words stay.</p></Dialog>}</section>
}
