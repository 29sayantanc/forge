import { Limits } from './usage.jsx'
import { useMemo, useState } from 'react'
import { X, ChevronRight, SlidersHorizontal } from 'lucide-react'
import { AGENTS, useStore, useNow, span, ago, api, go } from './store.js'
import { B, Coupon } from './ui.jsx'

export const useRuns = (f) => { const runs = useStore((s) => s.docs.run); return useMemo(() => Object.values(runs).filter(f).sort((a, b) => b.started - a.started), [runs, f.key]) }
// claude-opus-5-6 reads as Opus 5.6
export const modelName = (id) => { const m = /^(?:claude-)?([a-z]+)(?:-(\d+)(?:-(\d{1,2}))?)?(?![a-z])/.exec(id); return m ? m[1][0].toUpperCase() + m[1].slice(1) + (m[2] ? ' ' + m[2] + (m[3] ? '.' + m[3] : '') : '') : id }
const all = Object.assign(() => true, { key: 'all' })
// The tail of what an agent is writing right now, cut to whole words.
const tail = (s = '', n = 170) => { s = s.replace(/\\n/g, ' ').replace(/[\]}"]*,?\s*[[{]*\s*"\w+"\s*:\s*[[{"]*/g, ' · ').replace(/[{}[\]]|\\"/g, '').replace(/( · )+/g, ' · ').replace(/\s+/g, ' ').trim(); return s.length > n ? '…' + s.slice(-n).replace(/^\S*\s/, '') : s }
export function Run({ run, open: start, reel }) {
  const live = useStore((s) => s.live[run.id]), busy = run.status === 'working', now = useNow(1000, busy), [open, setOpen] = useState(start), log = run.log || [], last = log.at(-1), text = busy ? tail(live) || (now - (last?.at || run.started) > 9000 ? 'Thinking it through' : last?.text) : run.status === 'waiting' ? 'Waiting for a free desk' : run.status === 'failed' ? run.error : [...log].reverse().find((l) => l.k === 'say')?.text || last?.text
  return <div className="run">
    <button className="row top" style={{ width: '100%' }} onClick={() => setOpen(!open)} aria-expanded={!!open}><Coupon who={run.who} hot={busy} /><span className="grow"><span className="row between"><span className="clip" style={{ fontWeight: 600 }}>{run.title}</span><span className="faint small" style={{ flex: 'none' }}>{busy ? span(now - run.started) : run.status === 'done' ? ago(run.ended || run.started) : run.status === 'waiting' ? 'Next' : run.status === 'stopped' ? 'Stopped' : 'Failed'}</span></span>
      <span className="faint small">{AGENTS[run.who]?.name}{reel ? `, ${reel}` : ''}{open && run.model ? `, ${modelName(run.used || run.model)}, ${{ xhigh: 'extra high' }[run.effort] || run.effort} effort` : ''}</span></span><ChevronRight size={15} style={{ transform: open ? 'rotate(90deg)' : '', color: 'var(--faint)', marginTop: 3 }} /></button>
    {!open && text && (busy || run.status === 'failed') && <p className={run.status === 'failed' ? 'small bad' : 'live'} style={{ margin: '6px 0 0 38px' }}>{text}</p>}
    {open && <div className="log">{log.map((l, i) => <div key={i} className={l.k}>{l.k === 'err' ? 'That did not work, trying another way: ' + l.text.replace(/<\/?tool_use_error>/g, '') : l.text}</div>)}{busy && <div className="live">{live ? tail(live, 260) : now - (last?.at || run.started) > 9000 ? 'Thinking it through' : ''}</div>}{run.error && <div className="stop">{run.error}</div>}{!log.length && !run.error && !live && <div>Nothing to show yet.</div>}</div>}
  </div>
}
export function CrewPill({ tight, line }) {
  const runs = useRuns(all), busy = runs.filter((r) => r.status === 'working')
  return <button className="nav" title="The crew" aria-label="The crew" onClick={() => useStore.setState((s) => ({ crew: !s.crew }))} style={{ height: 'auto', minHeight: 38, padding: tight ? '6px 0' : '8px 11px', flexWrap: line ? 'nowrap' : 'wrap', whiteSpace: line ? 'nowrap' : undefined, gap: 8 }}>{busy.length ? <>{busy.slice(0, tight ? 1 : 5).map((r) => <Coupon key={r.id} who={r.who} hot />)}{!tight && <span style={{ width: line ? 'auto' : '100%', fontSize: 13 }}>{busy.length === 1 ? `${AGENTS[busy[0].who].name} is working` : `${busy.length} agents working`}</span>}</> : <><Coupon who="producer" /><span>Crew is idle</span></>}</button>
}
export function Crew() {
  const open = useStore((s) => s.crew), runs = useRuns(all), reels = useStore((s) => s.docs.reel), projects = useStore((s) => s.docs.project), many = Object.keys(projects).length > 1, at = (r) => [reels[r.reelId]?.title, many && projects[r.projectId]?.name].filter(Boolean).join(', '); if (!open) return null
  const now = runs.filter((r) => r.status === 'working' || r.status === 'waiting'), old = runs.filter((r) => !now.includes(r)).slice(0, 40)
  return <aside className="drawer" aria-label="The crew"><div className="row between" style={{ padding: '16px 18px', borderBottom: '1px solid var(--line)' }}><h2>The crew</h2><div className="row" style={{ gap: 4 }}><B kind="plain sm" icon={SlidersHorizontal} size={14} onClick={() => { useStore.setState({ crew: false }); go('settings') }}>Models and effort</B><B kind="plain" icon={X} aria-label="Close" onClick={() => useStore.setState({ crew: false })} /></div></div>
    <div style={{ padding: '14px 18px', borderBottom: '1px solid var(--line)' }}><Limits /></div>
    <div style={{ overflow: 'auto', flex: 1 }}>{now.map((r) => <Run key={r.id} run={r} reel={at(r)} />)}{!now.length && <p className="dim" style={{ padding: 18 }}>Nobody is working right now. Start a reel, look for ideas, or leave a note on a video and you can watch it happen here.</p>}{old.length > 0 && <p className="faint small" style={{ padding: '16px 18px 4px' }}>Earlier</p>}{old.map((r) => <Run key={r.id} run={r} reel={at(r)} />)}</div></aside>
}
