import { useState } from 'react'
import { ArrowRight, Volume2 } from 'lucide-react'
import { act, go, useStore, useNow, span } from './store.js'
import { B, Heat } from './ui.jsx'
import { Run, useRuns } from './crew.jsx'
import { useStage, At } from './stage.jsx'
import { clock } from './store.js'

export function Make({ reel }) {
  const files = useStore((s) => s.files[reel.id]) || {}, runs = useRuns(Object.assign((r) => r.reelId === reel.id, { key: 'm' + reel.id })), { player, tl, view } = useStage(reel), now = useNow(1000, !!reel.work), w = reel.work, live = runs.filter((r) => r.status === 'working' || r.status === 'waiting')
  const shots = tl.scenes.filter((s) => s.kind !== 'signoff'), who = (id, i) => live.find((r) => r.who === 'producer' && r.status === 'working' && (r.scene === id || new RegExp(`\\b${i + 1}\\b`).test(r.title.replace(/^[^\d]*/, '')))), rev = reel.review?.video
  return <div className="make"><div className="col" style={{ minHeight: 0 }}><div className="stagebox" style={{ height: 'min(calc(100vh - 160px), 780px)' }}>{view}</div><div className="row" style={{ justifyContent: 'center' }}><B kind="sm" onClick={() => player.toggle()}>{player.playing ? 'Pause' : 'Play what is ready'}</B><At player={player} f={clock} /></div></div>
    <div style={{ overflow: 'auto', paddingRight: 6 }}>{w ? <><h1>{w.label}</h1><p className="dim" style={{ margin: '10px 0 18px' }}>{span(now - w.since)} so far. You can leave this page, the crew keeps going.</p><div className="row" style={{ gap: 18, marginBottom: 26 }}><span className="grow"><Heat pct={w.pct} /></span>{w.skip && <B kind="sm" onClick={() => act('sound.later', { id: reel.id }, 'Going on without the voice. Add the sound in the edit.')}>Skip the voice for now</B>}<B kind="sm" onClick={() => act('reel.stop', { id: reel.id })}>Stop</B></div></> : <div style={{ marginBottom: 26 }}><h1>{reel.error ? 'Something stopped the crew' : 'Stopped'}</h1>{reel.error && <p className="bad" style={{ margin: '12px 0' }}>{reel.error}</p>}<div className="row" style={{ marginTop: 16 }}><B kind="hot" onClick={() => act('reel.produce', { id: reel.id, resume: true })}>Pick up where it stopped<ArrowRight size={16} /></B><B onClick={() => act('reel.produce', { id: reel.id })}>Start over</B><B kind="plain" onClick={() => go(`reel/${reel.id}/script`)}>Back to the script</B></div></div>}
      {reel.later && <p className="slot-t" style={{ marginBottom: 12, display: 'block' }}><b>Video first.</b> Timing is estimated for now. Add the voice and music in the edit, and the shots move to fit.</p>}
      {reel.voiceError && <p className="slot-t" style={{ marginBottom: 12, display: 'block' }}><b>No voice yet.</b> {reel.voiceError} Timing is estimated for now; you can record the voice later in the edit.</p>}
      <div className="shots">{shots.map((s, i) => { const on = who(s.id, i), done = files[`scenes/${s.id}.js`]; return <button key={s.id} className={`shot ${on ? 'hot' : done ? 'done' : ''}`} onClick={() => player.seek(s.start + s.trDur + 0.4)}><b style={{ fontWeight: 600 }}>{i + 1}. {s.title}</b><p className="small dim">{on ? (done ? 'Refining' : 'Drawing') : done ? 'Drawn' : 'Waiting'}</p></button> })}</div>
      {reel.scoring && <p className="row dim" style={{ marginTop: 16 }}><Volume2 size={16} />{reel.scoring.label}</p>}{reel.soundWhy && !reel.scoring && <p className="dim" style={{ marginTop: 16 }}>Music: {reel.soundWhy}</p>}{reel.soundError && <p className="bad small" style={{ marginTop: 12 }}>Music: {reel.soundError}</p>}
      {rev && <div className="slot-t" style={{ marginTop: 16, alignItems: 'flex-start' }}><span><b>The Reviewer gave it {rev.score.toFixed(1)} on look {rev.round}.</b> <span className="dim">{rev.summary}</span></span></div>}
      <div style={{ marginTop: 20, background: 'var(--panel)', borderRadius: 14, overflow: 'hidden' }}>{(live.length ? live : runs.slice(0, 6)).map((r) => <Run key={r.id} run={r} open={live.length === 1} />)}</div></div></div>
}
