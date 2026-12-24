import { useState } from 'react'
import { ArrowLeft, Sparkles } from 'lucide-react'
import { act, go, useProject, useList, useStore, useCatalog } from './store.js'
import { B, Dialog, Field } from './ui.jsx'
import { Front, Starters } from './look.jsx'

const LANGS = ['English', 'Hindi']
export const Language = ({ value, onChange }) => { const can = useStore((s) => s.status?.voice?.languages); return <Field label="Language of the voiceover" hint={!can || can.includes(value) ? '' : value === 'Hindi' ? 'The voice service is running without Hindi. Close it and start it again so it loads Maya 2.' : `The voice service on this computer does not list ${value}. You can still upload your own recording.`}><select className="i" value={value} onChange={(e) => onChange(e.target.value)}>{[...new Set([...LANGS, value].filter(Boolean))].map((l) => <option key={l}>{l}</option>)}</select></Field> }
export const Kinds = ({ value, onChange }) => { const cat = useCatalog(); return <div className="styles" role="radiogroup" aria-label="What kind of reels">{Object.entries(cat?.kinds || {}).map(([k, v]) => <button key={k} type="button" role="radio" aria-checked={value === k} className={`style-c ${value === k ? 'on' : ''}`} onClick={() => onChange(k)}><b style={{ fontWeight: 600 }}>{v.name}</b><p className="small dim">{v.line}</p></button>)}</div> }

export function NewProject({ first }) {
  const [v, set] = useState({ name: '', handle: '', niche: '', audience: '', goal: '', language: 'English', kind: 'mix' }), [look, setLook] = useState({ how: 'design' }), [busy, setBusy] = useState(false), pick = useProject((s) => s.pick), others = useList('project', null, (a, b) => a.created - b.created), brands = useStore((s) => s.docs.brand), cat = useCatalog()
  const f = (k) => ({ className: 'i', value: v[k], onChange: (e) => set({ ...v, [k]: e.target.value }) }), design = look.how === 'design', shown = look.how === 'ready' ? cat?.starters?.find((s) => s.id === look.id) : look.how === 'same' ? brands[look.id] : null
  const save = async () => { setBusy(true); const p = await act('project.create', { ...v, starter: look.how === 'ready' ? look.id : undefined, brandFrom: look.how === 'same' ? look.id : undefined, design }); setBusy(false); if (p) { pick(p.id); go('brand') } }
  return <div className="home"><form className="setup" onSubmit={(e) => { e.preventDefault(); save() }}>
    <div className="col" style={{ gap: 30 }}><div>{!first && <B kind="plain sm" icon={ArrowLeft} style={{ marginLeft: -10, marginBottom: 14 }} onClick={() => go('profiles')}>All profiles</B>}<h1>{first ? 'Your first profile' : 'New profile'}</h1><p className="dim" style={{ marginTop: 10, fontSize: 16, maxWidth: 560 }}>Each profile has its own look, voice, ideas and playbook. Nothing carries over from one to another unless you ask for it.</p></div>
      <div className="row top" style={{ gap: 16 }}><div className="grow"><Field label="Name"><input {...f('name')} autoFocus maxLength={60} /></Field></div><div className="grow"><Field label="Instagram handle, if you have one"><input {...f('handle')} placeholder="@" /></Field></div></div>
      <Field label="What is it about?" hint="A sentence or two. The crew reads this before every idea, script and picture."><textarea {...f('niche')} rows={3} placeholder="Quick dinners from one pan, for people who hate washing up" /></Field>
      <div className="col"><span className="lab">What kind of reels?</span><Kinds value={v.kind} onChange={(kind) => set({ ...v, kind })} /></div>
      <div className="row top" style={{ gap: 16 }}><div className="grow"><Field label="Who watches"><input {...f('audience')} /></Field></div><div className="grow"><Field label="What you want from it"><input {...f('goal')} placeholder="Followers, bookings, sales, just for fun" /></Field></div></div>
      <Language value={v.language} onChange={(language) => set({ ...v, language })} />
    </div>
    <aside className="side"><span className="lab">Its look</span><div className="front-p big">{design ? <div className="front blank"><Sparkles size={26} /><p>The Brand designer draws three looks from what you wrote, all unlike your other profiles. You choose one.</p></div> : <Front brand={shown || cat?.brand || { colors: {}, fonts: {} }} name={v.name} handle={v.handle} />}</div>
      <div className="col" style={{ gap: 6 }} role="radiogroup" aria-label="Its look">{[['design', 'Design it for me'], ['ready', 'Choose a ready-made look'], ...(others.length ? [['same', 'Match another profile']] : [])].map(([k, l]) => <button key={k} type="button" role="radio" aria-checked={look.how === k} className={`opt ${look.how === k ? 'on' : ''}`} onClick={() => (k === 'ready' ? setLook({ how: 'ready', id: look.how === 'ready' ? look.id : cat?.starters?.[0]?.id, open: true }) : setLook({ how: k, id: k === 'same' ? others[0].id : undefined }))}><i />{l}{k === 'ready' && look.how === 'ready' && shown && <span className="dim">{shown.name}</span>}</button>)}</div>
      {look.how === 'same' && <select className="i" value={look.id} aria-label="Which profile" onChange={(e) => setLook({ how: 'same', id: e.target.value })}>{others.map((o) => <option key={o.id} value={o.id}>{o.name}</option>)}</select>}
      <B kind={`${design ? 'hot' : 'main-b'} big`} type="submit" disabled={busy || !v.name.trim() || (design && v.niche.trim().length < 8)}>{design ? 'Create and design the look' : 'Create profile'}</B>{design && v.name.trim() && v.niche.trim().length < 8 && <p className="small dim">Say what it is about first, so there is something to design from.</p>}</aside>
    {look.open && <Dialog wide title="Ready-made looks" onClose={() => setLook({ ...look, open: false })}><Starters value={look.id} name={v.name} onPick={(id) => setLook({ how: 'ready', id })} /></Dialog>}
  </form></div>
}
