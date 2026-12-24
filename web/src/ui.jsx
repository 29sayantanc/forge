import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { Compass, PenLine, Clapperboard, Mic, Music, ScanEye, Send, FlaskConical, SwatchBook, Split, X, Play, Square } from 'lucide-react'
import { AGENTS, useStore, dismiss } from './store.js'

export const B = ({ kind = '', icon: I, children, className = '', size = 16, ...p }) => <button type="button" className={`b ${kind} ${children == null ? 'icon' : ''} ${className}`} {...p}>{I && <I size={size} strokeWidth={2} />}{children}</button>
export const Field = ({ label, hint, children }) => <label className="f"><span>{label}</span>{children}{hint && <small>{hint}</small>}</label>
export const Seg = ({ value, options, onChange, label }) => <div className="seg" role="radiogroup" aria-label={label}>{options.map(([v, l]) => <button key={v} type="button" role="radio" aria-checked={v === value} className={v === value ? 'on' : ''} onClick={() => onChange(v)}>{l}</button>)}</div>
export const Switch = ({ on, onChange, label }) => <button type="button" role="switch" aria-checked={!!on} aria-label={label} className={`sw ${on ? 'on' : ''}`} onClick={() => onChange(!on)}><i /></button>
export const Range = ({ value, min = 0, max = 1, step = 0.01, onChange, ...p }) => <input type="range" min={min} max={max} step={step} value={value} style={{ '--p': `${((value - min) / (max - min)) * 100}%` }} onChange={(e) => onChange(+e.target.value)} {...p} />
export const Heat = ({ pct, slim }) => <div className={`heat ${slim ? 'slim' : ''}`} role="progressbar" aria-valuenow={Math.round((pct || 0) * 100)}><i style={{ width: `${Math.max(3, (pct || 0) * 100)}%` }} /></div>
const ICON = { scout: Compass, designer: SwatchBook, sorter: Split, writer: PenLine, producer: Clapperboard, voice: Mic, composer: Music, reviewer: ScanEye, publisher: Send, analyst: FlaskConical }
export const Coupon = ({ who, hot }) => { const I = ICON[who] || Clapperboard; return <span className={`coupon ${hot ? 'hot' : ''}`} style={{ '--c': AGENTS[who]?.c }} title={AGENTS[who]?.name}><I size={15} strokeWidth={2.2} /></span> }

// Text that saves when you leave it, and never fights with updates from the server while you type.
export function Draft({ value = '', onSave, area, className = 'i', live, ...p }) {
  const [v, setV] = useState(value), on = useRef(false), ref = useRef()
  useEffect(() => { if (!on.current) setV(value ?? '') }, [value])
  useLayoutEffect(() => { if (area && ref.current && !CSS.supports('field-sizing', 'content')) { ref.current.style.height = 'auto'; ref.current.style.height = ref.current.scrollHeight + 'px' } }, [v, area])
  const T = area ? 'textarea' : 'input'
  return <T ref={ref} className={className} value={v ?? ''} rows={area ? 1 : undefined} style={area ? { fieldSizing: 'content' } : undefined} onFocus={() => (on.current = true)} onChange={(e) => { setV(e.target.value); live?.(e.target.value) }} onBlur={() => { on.current = false; if (v !== (value ?? '')) onSave(v) }} onKeyDown={(e) => { if (!area && e.key === 'Enter') e.target.blur(); e.stopPropagation() }} {...p} />
}
export function Dialog({ title, onClose, children, wide, foot }) {
  const ref = useRef()
  useEffect(() => { const f = (e) => e.key === 'Escape' && onClose(); addEventListener('keydown', f); const was = document.activeElement; ref.current?.querySelector('input,textarea,button:not([data-x])')?.focus(); return () => { removeEventListener('keydown', f); was?.focus?.() } }, [])
  return createPortal(<div className="veil" onMouseDown={(e) => e.target === e.currentTarget && onClose()}><div ref={ref} className={`dialog ${wide ? 'wide' : ''}`} role="dialog" aria-label={title}><div className="row between" style={{ marginBottom: 18 }}><h2>{title}</h2><B kind="plain" icon={X} data-x onClick={onClose} aria-label="Close" /></div>{children}{foot && <div className="row" style={{ justifyContent: 'flex-end', marginTop: 24 }}>{foot}</div>}</div></div>, document.body)
}
// A button that opens a small panel next to it.
export function Pop({ button, children, width, up, right }) {
  const [at, setAt] = useState(null), ref = useRef(), pan = useRef()
  const open = () => { const r = ref.current.getBoundingClientRect(); setAt(at ? null : { ...(right ? { right: innerWidth - r.right } : { left: Math.min(r.left, innerWidth - (width || 240) - 16) }), ...(up || r.bottom > innerHeight - 260 ? { bottom: innerHeight - r.top + 6 } : { top: r.bottom + 6 }) }) }
  useEffect(() => { if (!at) return; const f = (e) => { if (!pan.current?.contains(e.target) && !ref.current?.contains(e.target)) setAt(null) }, k = (e) => e.key === 'Escape' && setAt(null); addEventListener('mousedown', f); addEventListener('keydown', k); return () => { removeEventListener('mousedown', f); removeEventListener('keydown', k) } }, [at])
  return <><span ref={ref} style={{ display: 'inline-flex' }}>{button(open, !!at)}</span>{at && createPortal(<div ref={pan} className="menu" style={{ position: 'fixed', width, maxWidth: width ? 'none' : undefined, ...at }}>{typeof children === 'function' ? children(() => setAt(null)) : children}</div>, document.body)}</>
}
export function Toasts() { const list = useStore((s) => s.toasts); return <div className="toasts" aria-live="polite">{list.map((t) => <div key={t.id} className={`toast ${t.tone}`}><span className="grow">{t.text}</span>{t.action && <button style={{ fontWeight: 700 }} onClick={() => { t.action.go(); dismiss(t.id) }}>{t.action.label}</button>}<button aria-label="Dismiss" onClick={() => dismiss(t.id)}><X size={15} /></button></div>)}</div> }

let playing = null
export function Listen({ src, label }) {
  const [on, setOn] = useState(false), [wait, setWait] = useState(false), a = useRef()
  const stop = () => { a.current?.pause(); setOn(false); setWait(false); if (playing === stop) playing = null }
  useEffect(() => stop, [])
  return <B kind="sm" icon={on || wait ? Square : Play} size={13} className={wait ? 'waiting' : ''} title={wait ? 'Getting this voice ready' : undefined} aria-label={on || wait ? 'Stop' : `Play ${label || ''}`} onClick={(e) => { e.stopPropagation(); if (on || wait) return stop(); playing?.(); playing = stop; a.current = new Audio(src); a.current.onended = stop; a.current.onerror = stop; setWait(true); a.current.play().then(() => { setWait(false); setOn(true) }, stop) }} />
}
export function Wave({ peaks = [], from = 0, to = 1, color, height, shade }) {
  const ref = useRef()
  useEffect(() => {
    const c = ref.current; if (!c) return
    const draw = () => { const w = c.clientWidth, h = c.clientHeight, d = devicePixelRatio || 1; if (!w) return; c.width = Math.min(8000, w * d); c.height = h * d; const g = c.getContext('2d'), k = c.width / w; g.scale(k, d); g.fillStyle = color; const n = peaks.length; for (let x = 0; x < w; x += 2) { const a = from + ((to - from) * x) / w, i = Math.floor((((a % 1) + 1) % 1) * n), p = Math.min(1, (peaks[i] || 0) * (shade ? shade(x / w) : 1)), y = Math.max(1, p * (h - 4)); g.fillRect(x, (h - y) / 2, 1.3, y) } }
    draw(); const o = new ResizeObserver(draw); o.observe(c); return () => o.disconnect()
  }, [peaks, from, to, color, shade])
  return <canvas ref={ref} style={{ width: '100%', height: height || '100%', display: 'block' }} />
}
export const Drop = ({ onFiles, accept, children, multiple }) => { const [over, setOver] = useState(false), ref = useRef(); return <button type="button" className={`drop ${over ? 'over' : ''}`} style={{ width: '100%' }} onClick={() => ref.current.click()} onDragOver={(e) => { e.preventDefault(); setOver(true) }} onDragLeave={() => setOver(false)} onDrop={(e) => { e.preventDefault(); setOver(false); onFiles([...e.dataTransfer.files]) }}>{children}<input ref={ref} type="file" hidden accept={accept} multiple={multiple} onClick={(e) => e.stopPropagation()} onChange={(e) => { onFiles([...e.target.files]); e.target.value = '' }} /></button> }
