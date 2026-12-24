import { useState } from 'react'
import { useList, useDoc, useStore, go, STAGES, ago, when } from './store.js'
import { B, Heat, Seg } from './ui.jsx'
import { paint } from './plan.jsx'

export const posterOf = (r) => { const f = r.publish?.cover?.file || r.poster; return f ? `/export/${r.id}/${f}` : null }
export function Card({ reel, brand, n }) {
  const img = posterOf(reel), hot = reel.work || reel.exporting || reel.scoring, ep = reel.seriesId ? `Episode ${reel.episode}` : ''
  return <button className="card" onClick={() => go(`reel/${reel.id}`)}><div className={`poster ${hot ? 'hot' : ''}`}>{img ? <img src={img} alt="" loading="lazy" /> : <div className="words" style={paint(brand, n)}>{reel.title}</div>}{hot && <div className="foot"><Heat slim pct={reel.work?.pct ?? reel.exporting?.pct ?? 0.5} /></div>}</div>
    <p style={{ fontWeight: 600, marginTop: 11, lineHeight: 1.3 }}>{reel.title}</p><p className="small dim">{hot ? reel.work?.label || reel.scoring?.label || 'Exporting' : reel.error ? <span className="bad">Stopped, needs you</span> : reel.stage === 'publish' && reel.publish?.when > Date.now() ? `Goes out ${when(reel.publish.when)}` : `${STAGES[reel.stage]}${ep ? ', ' + ep.toLowerCase() : ''}`}</p>{!hot && <p className="small faint">{ago(reel.updated)}</p>}</button>
}
export function Reels({ project }) {
  const reels = useList('reel', project.id, (a, b) => b.updated - a.updated), brand = useDoc('brand', project.id), series = useStore((s) => s.docs.series), [f, setF] = useState('all')
  const show = reels.filter((r) => (f === 'all' ? true : f === 'posted' ? r.stage === 'posted' : r.stage !== 'posted')), groups = [...new Set(show.filter((r) => r.seriesId && series[r.seriesId]).map((r) => r.seriesId))], single = show.filter((r) => !groups.includes(r.seriesId))
  return <div className="page"><div className="row between" style={{ marginBottom: 28 }}><h1>Reels</h1><div className="row"><Seg value={f} onChange={setF} options={[['all', 'All'], ['open', 'In progress'], ['posted', 'Posted']]} /><B kind="main-b" onClick={() => go('plan')}>New reel</B></div></div>
    {!show.length && <div className="empty"><h2>{f === 'posted' ? 'Nothing posted yet' : 'No reels yet'}</h2><p>{f === 'posted' ? 'When you upload a reel, press “I posted it” on its Post page and Forge starts learning from it.' : 'Pick an idea or write your own to start the first one.'}</p><B onClick={() => go('plan')}>Go to Plan</B></div>}
    {groups.map((g) => <section key={g} style={{ marginBottom: 44 }}><h2>{series[g].title}</h2><p className="dim" style={{ margin: '6px 0 18px', maxWidth: 700 }}>{series[g].bible?.promise}</p><div className="grid">{show.filter((r) => r.seriesId === g).sort((a, b) => a.episode - b.episode).map((r, i) => <Card key={r.id} reel={r} brand={brand} n={i} />)}</div></section>)}
    {single.length > 0 && <section>{groups.length > 0 && <h2 style={{ marginBottom: 18 }}>Single reels</h2>}<div className="grid">{single.map((r, i) => <Card key={r.id} reel={r} brand={brand} n={i} />)}</div></section>}</div>
}
