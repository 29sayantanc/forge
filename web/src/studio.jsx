import { useEffect } from 'react'
import { Undo2, Redo2, History, MoreHorizontal, Trash2, Save } from 'lucide-react'
import { act, go, useList, useDoc, undo, ago } from './store.js'
import { B, Draft, Pop, Heat } from './ui.jsx'
import { Script } from './script.jsx'
import { Make } from './make.jsx'
import { Editor } from './editor.jsx'
import { Post } from './post.jsx'

export function Studio({ reel, project, tab }) {
  const drawn = !!reel.built && Object.keys(reel.built).length > 0, versions = useList('version', project.id, (a, b) => b.n - a.n).filter((v) => v.reelId === reel.id), series = useDoc('series', reel.seriesId || ''), sib = useList('reel', project.id, (a, b) => a.episode - b.episode).filter((r) => reel.seriesId && r.seriesId === reel.seriesId)
  const making = reel.stage === 'produce', can = { script: true, make: making, edit: drawn, post: drawn }, best = making ? 'make' : drawn ? (['publish', 'posted'].includes(reel.stage) ? 'post' : 'edit') : 'script', at = can[tab] ? tab : best
  useEffect(() => { if (making && tab === 'script' && reel.auto) go(`reel/${reel.id}/make`) }, [making])
  useEffect(() => { if (tab === 'make' && !making && drawn) go(`reel/${reel.id}/edit`) }, [making, drawn])
  const steps = [['script', 'Script'], ...(making || !drawn ? [['make', 'Make']] : []), ['edit', 'Edit'], ['post', 'Post']]
  return <div className="studio"><header className="bar-t">
    <div className="row grow" style={{ flex: '1 1 0' }}><Draft className="title-i" value={reel.title} aria-label="Title" onSave={(title) => title.trim() && act('reel.save', { id: reel.id, title: title.trim() })} />{series && <Pop width={260} button={(o) => <button className="tag" onClick={o}>Episode {reel.episode} of {sib.length}</button>}>{(close) => sib.map((s) => <button key={s.id} onClick={() => { go(`reel/${s.id}`); close() }}><span className="mono faint">{s.episode}</span><span className="clip">{s.title}</span></button>)}</Pop>}</div>
    <nav className="steps">{steps.map(([k, l]) => <button key={k} className={at === k ? 'on' : ''} disabled={!can[k]} onClick={() => go(`reel/${reel.id}/${k}`)}>{reel.work && ((k === 'script' && !making && !drawn) || (k === 'make' && making)) && <span className="dot" />}{l}</button>)}</nav>
    <div className="row" style={{ flex: '1 1 0', justifyContent: 'flex-end', gap: 4 }}>{at === 'edit' && <><B kind="plain" icon={Undo2} title="Undo (Ctrl+Z)" aria-label="Undo" onClick={() => undo(reel.id)} /><B kind="plain" icon={Redo2} title="Redo (Ctrl+Shift+Z)" aria-label="Redo" onClick={() => undo(reel.id, false)} /></>}
      {versions.length > 0 && <Pop right width={320} button={(o) => <B kind="plain" icon={History} onClick={o}>v{reel.version}</B>}>{(close) => <><button onClick={() => { act('version.save', { id: reel.id, label: 'Saved by you' }, 'Saved'); close() }}><Save size={15} />Save this version</button>{versions.map((v) => <button key={v.id} disabled={!!reel.work} onClick={() => { act('version.restore', { id: reel.id, n: v.n }, `Back to version ${v.n}`); close() }}><span className="mono faint" style={{ width: 24 }}>{v.n}</span><span className="grow"><span className="clip" style={{ display: 'block' }}>{v.label}</span><span className="small faint">{ago(v.at)}</span></span>{v.n === reel.version && <span className="tag ok">Now</span>}</button>)}</>}</Pop>}
      <Pop right width={240} button={(o) => <B kind="plain" icon={MoreHorizontal} aria-label="More" onClick={o} />}>{(close) => <Delete reel={reel} close={close} />}</Pop></div></header>
    <div style={{ minHeight: 0, display: 'flex', flexDirection: 'column' }}>{reel.work && at !== 'make' && <div className="row" style={{ padding: '9px 18px', background: '#1d1612', borderBottom: '1px solid #3b2216' }}><span style={{ fontWeight: 550 }}>{reel.work.label}</span><span className="grow" style={{ maxWidth: 360 }}><Heat slim pct={reel.work.pct} /></span><span className="grow" /><B kind="sm" onClick={() => act('reel.stop', { id: reel.id })}>Stop</B></div>}
      {reel.error && !reel.work && at !== 'make' && <div className="row" style={{ padding: '9px 18px', background: '#2a1412', color: '#ffc9c2' }}><span className="grow">{reel.error}</span></div>}
      <div className="body" style={{ flex: 1 }}>{at === 'script' ? <Script reel={reel} series={series} drawn={drawn} /> : at === 'make' ? <Make reel={reel} /> : at === 'edit' ? <Editor reel={reel} /> : <Post reel={reel} />}</div></div></div>
}
function Delete({ reel, close }) { return <button className="bad" onClick={async () => { if (confirm(`Delete “${reel.title}”? Its files move to the trash folder inside Forge's data.`)) { close(); go('reels'); await act('reel.delete', { id: reel.id }, 'Deleted') } }}><Trash2 size={15} />Delete this reel</button> }
