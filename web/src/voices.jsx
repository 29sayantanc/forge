import { useState } from 'react'
import { Check, Plus, Upload } from 'lucide-react'
import { act, api, upload, toast, useStore, refreshStatus } from './store.js'
import { B, Dialog, Drop, Field, Heat, Listen, Seg } from './ui.jsx'

const src = (v) => `/voices/${encodeURIComponent(v)}`
// Pick a saved voice, describe a new one, or copy one from a recording.
export function Voices({ value, onPick, allowAuto = true }) {
  const v = useStore((s) => s.status?.voice), [make, setMake] = useState(false)
  if (!v) return <p className="dim small">Checking the voice service.</p>
  if (!v.up) return <div className="col"><p className="small bad">{v.error}</p><p className="small dim">Reels can still be made: timing is estimated until a voice is recorded.</p><B kind="sm" onClick={refreshStatus} style={{ alignSelf: 'flex-start' }}>Check again</B></div>
  const Row = ({ id, name, text, play }) => <div className="row top" style={{ padding: '9px 10px', borderRadius: 9, background: value === id ? 'var(--lift)' : 'none' }}>{play ? <Listen src={src(play)} label={name} /> : <span style={{ width: 29 }} />}<button className="grow" onClick={() => onPick(id)}><span style={{ fontWeight: 600 }}>{name}</span><span className="small dim" style={{ display: '-webkit-box', WebkitLineClamp: 2, WebkitBoxOrient: 'vertical', overflow: 'hidden' }}>{text}</span></button>{value === id && <Check size={17} />}</div>
  return <div className="col" style={{ gap: 2 }}>{allowAuto && <Row id="" name="Let the Voice director choose" text="Picks the saved voice that suits the story" />}{v.voices.map((x) => <Row key={x.id} id={x.name} name={x.name} text={x.description} play={x.id} />)}<div style={{ padding: '8px 10px' }}><B kind="sm" icon={Plus} size={14} onClick={() => setMake(true)}>New voice</B></div>{make && <NewVoice onClose={() => setMake(false)} onDone={(n) => { setMake(false); refreshStatus(); onPick(n) }} />}</div>
}
function NewVoice({ onClose, onDone }) {
  const [how, setHow] = useState('design'), [d, setD] = useState(''), [text, setText] = useState(''), [name, setName] = useState(''), [list, setList] = useState(null), [pick, setPick] = useState(null), [busy, setBusy] = useState(false), [file, setFile] = useState(null)
  const wrap = async (fn) => { setBusy(true); try { await fn() } catch (e) { toast(e.message, 'bad') } setBusy(false) }
  const design = () => wrap(async () => { setList(null); setPick(null); const r = await api('voice.design', { description: d, text }); setList(r.designs) })
  const keep = () => wrap(async () => { await api('voice.keep', { design_id: pick, name: name.trim() }); toast(`Saved ${name.trim()}`); onDone(name.trim()) })
  const clone = () => wrap(async () => { await upload('clone', file, { name: name.trim(), transcript: text }); toast(`Saved ${name.trim()}`); onDone(name.trim()) })
  return <Dialog title="New voice" onClose={onClose}><div className="col" style={{ gap: 16 }}><div><Seg value={how} onChange={(x) => { setHow(x); setText('') }} options={[['design', 'Describe it'], ['clone', 'Copy a recording']]} /></div>
    {how === 'design' ? <><Field label="What does the voice sound like?" hint="Age, pitch, pace, mood, accent, how close to the microphone."><textarea className="i" rows={3} value={d} onChange={(e) => setD(e.target.value)} placeholder="A woman in her late twenties, bright and quick, like a friend with great news" /></Field><Field label="A line to try, in the mood you want" hint="The mood of this line carries into everything the voice says."><textarea className="i" rows={2} value={text} maxLength={400} onChange={(e) => setText(e.target.value)} placeholder="Wait. You did what with the whole budget?" /></Field>
      <div><B kind="hot" disabled={busy || d.trim().length < 8} onClick={design}>{list ? 'Try three more' : 'Make three to choose from'}</B></div>{busy && !list && <><Heat pct={0.5} slim /><p className="small dim">Making three voices. This takes about a minute.</p></>}
      {list && <><div className="col" style={{ gap: 6 }}>{list.map((x, i) => <button key={x.design_id} className="slot-t" onClick={() => setPick(x.design_id)}><span className="row"><Listen src={`/voices/design/${x.design_id}`} label={`option ${i + 1}`} />Option {i + 1}</span>{pick === x.design_id && <Check size={17} />}</button>)}</div>{pick && <Field label="Name it"><input className="i" value={name} onChange={(e) => setName(e.target.value)} /></Field>}<div><B kind="main-b" disabled={busy || !pick || !name.trim()} onClick={keep}>Save this voice</B></div></>}</>
      : <><Drop accept="audio/*,video/mp4" onFiles={(f) => setFile(f[0])}><Upload size={20} /><p>{file ? file.name : 'Drop a clean recording, 3 to 30 seconds, one person, no music'}</p></Drop><Field label="What is said in it" hint="Leave empty and the service will listen for itself."><textarea className="i" rows={2} value={text} onChange={(e) => setText(e.target.value)} /></Field><Field label="Name it"><input className="i" value={name} onChange={(e) => setName(e.target.value)} /></Field><p className="small dim">Only copy a voice that is yours, or that you have permission to use.</p><div><B kind="main-b" disabled={busy || !file || !name.trim()} onClick={clone}>{busy ? 'Listening to it' : 'Save this voice'}</B></div></>}
  </div></Dialog>
}
