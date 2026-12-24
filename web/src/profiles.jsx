import { useMemo } from 'react'
import { Plus, Settings, Flame } from 'lucide-react'
import { go, useCatalog, useList, useProject, useStore, when, big } from './store.js'
import { B, Heat } from './ui.jsx'
import { CrewPill } from './crew.jsx'
import { Front } from './look.jsx'
import { posterOf } from './reels.jsx'
import { paint } from './plan.jsx'

const s = (n, one, many = one + 's') => `${n} ${n === 1 ? one : many}`
// What is waiting for the owner in one profile, most pressing first.
export function waiting(reels, ideas) {
  const idle = reels.filter((r) => !r.work && !r.scoring && !r.exporting), n = (f) => idle.filter(f).length, out = []
  const stopped = n((r) => r.error || (r.stage === 'produce' && r.script)), read = n((r) => r.stage === 'script' && r.script && !r.error), edit = n((r) => r.stage === 'edit' && !r.error), post = n((r) => r.stage === 'publish' && !r.error)
  if (stopped) out.push(s(stopped, 'reel stopped', 'reels stopped')); if (read) out.push(s(read, 'script to read', 'scripts to read')); if (edit) out.push(s(edit, 'reel to watch', 'reels to watch')); if (post) out.push(s(post, 'reel to post', 'reels to post')); if (ideas) out.push(s(ideas, 'new idea'))
  return out
}
function ProfileCard({ project, brand, reels, ideas, open }) {
  const cat = useCatalog(), b = brand && cat ? { ...cat.brand, ...brand } : null, made = reels.filter((r) => r.script || r.poster).sort((x, y) => y.updated - x.updated), shots = made.slice(0, 3), live = reels.find((r) => r.work || r.scoring || r.exporting), work = project.work || brand?.work, w = waiting(reels, ideas), next = reels.filter((r) => r.stage !== 'posted' && r.publish?.when > Date.now()).sort((x, y) => x.publish.when - y.publish.when)[0]
  if (!b) return null
  return <button className="prof" onClick={open} aria-label={`Open ${project.name}`}><Front brand={b} name={project.name} handle={project.handle} tag={b.tagline}>{!shots.length ? (b.tagline ? null : <span />) : <div className="front-s">{shots.map((r, i) => { const img = posterOf(r); return <span key={r.id}>{img ? <img src={img} alt="" loading="lazy" /> : <i style={{ ...paint(b, i), fontFamily: `"${b.fonts.display}", var(--head)` }}>{r.title}</i>}</span> })}</div>}</Front>
    <div className="prof-f">{live || work ? <><p className="clip"><b>{live ? live.work?.label || live.scoring?.label || 'Exporting' : work.label}</b>{live && <span className="dim"> {live.title}</span>}</p><Heat slim pct={(live ? live.work?.pct ?? live.exporting?.pct : work.pct) || 0.2} /></> : <p>{w.length ? <b>{w.slice(0, 2).join(', ')}</b> : <span className="dim">{reels.length ? 'All caught up' : 'Nothing started yet'}</span>}</p>}
      <p className="small dim">{!reels.length && !next ? cat.kinds?.[project.kind]?.name : [next && `Next goes out ${when(next.publish.when)}`, project.instagram?.followers != null && `${big(project.instagram.followers)} followers`, reels.length > 0 && s(reels.length, 'reel')].filter(Boolean).join('  ·  ')}</p></div></button>
}
export function Profiles() {
  const projects = useList('project', null, (a, b) => a.created - b.created), docs = useStore((x) => x.docs), pick = useProject((x) => x.pick), all = useMemo(() => ({ reels: Object.values(docs.reel), ideas: Object.values(docs.idea) }), [docs.reel, docs.idea])
  const soon = all.reels.filter((r) => r.stage !== 'posted' && r.publish?.when > Date.now()).sort((a, b) => a.publish.when - b.publish.when).slice(0, 6), open = (id, to = 'plan') => { pick(id); go(to) }
  return <div className="home"><header className="home-t"><span className="row" style={{ gap: 9 }}><Flame size={20} color="#ff5b1f" /><b style={{ font: '800 22px/1 var(--head)' }}>Forge</b></span><span className="grow" /><CrewPill line /><B kind="plain" icon={Settings} aria-label="Settings" onClick={() => go('settings')} /></header>
    <div className="page"><div className="row between wrap" style={{ marginBottom: 30 }}><h1>Profiles</h1>{projects.length > 1 && <B kind="main-b" icon={Plus} onClick={() => go('new')}>New profile</B>}</div>
      <div className="profs">{projects.map((p) => <ProfileCard key={p.id} project={p} brand={docs.brand[p.id]} reels={all.reels.filter((r) => r.projectId === p.id)} ideas={all.ideas.filter((i) => i.projectId === p.id && i.status === 'new').length} open={() => open(p.id)} />)}<button className="prof new" onClick={() => go('new')}><Plus size={30} strokeWidth={1.6} /><b>New profile</b><span className="dim">Its own look, voice, ideas and playbook</span></button></div>
      {soon.length > 0 && <section style={{ marginTop: 54, maxWidth: 760 }}><h2>Going out next</h2>{soon.map((r) => <button key={r.id} className="row rule-t" style={{ width: '100%', gap: 16 }} onClick={() => open(r.projectId, `reel/${r.id}/post`)}><span className="mark" style={{ background: docs.brand[r.projectId]?.colors?.c1 }} /><span className="grow clip"><b style={{ fontWeight: 600 }}>{r.title}</b> <span className="dim">{docs.project[r.projectId]?.name}</span></span><span className="dim">{when(r.publish.when)}</span></button>)}</section>}</div></div>
}
