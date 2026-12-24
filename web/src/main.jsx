import { StrictMode, useEffect } from 'react'
import { createRoot } from 'react-dom/client'
import { Lightbulb, Clapperboard, BookOpen, Palette, Settings, ChevronsUpDown, Plus, Check, Flame, LayoutGrid } from 'lucide-react'
import './app.css'
import { useStore, useRoute, useProject, useList, useDoc, go, refreshStatus, loadCatalog } from './store.js'
import { Pop, Toasts, B } from './ui.jsx'
import { Crew, CrewPill } from './crew.jsx'
import { Plan } from './plan.jsx'
import { Reels } from './reels.jsx'
import { Studio } from './studio.jsx'
import { Playbook } from './playbook.jsx'
import { Brand } from './brand.jsx'
import { SettingsPage } from './settings.jsx'
import { NewProject } from './project.jsx'
import { Profiles } from './profiles.jsx'
import { over } from './look.jsx'

const NAV = [['plan', 'Plan', Lightbulb], ['reels', 'Reels', Clapperboard], ['playbook', 'Playbook', BookOpen], ['brand', 'Brand', Palette]]
function Mark({ project }) { const b = useDoc('brand', project?.id), c = b?.colors; return <span className="mark" style={c && { background: c.c1, color: over(c, c.c1) }}>{(project?.name || 'F')[0].toUpperCase()}</span> }
function App() {
  const { loaded, online } = useStore(), route = useRoute(), projects = useList('project', null, (a, b) => a.created - b.created), pick = useProject(), reel = useDoc('reel', route.page === 'reel' ? route.id : '')
  const project = projects.find((p) => p.id === (reel?.projectId || pick.id)), reels = useList('reel', project?.id || '-'), tight = route.page === 'reel'
  useEffect(() => { loadCatalog(); refreshStatus(); const t = setInterval(refreshStatus, 20000); return () => clearInterval(t) }, [])
  // Opening a reel also moves you into its profile, so Reels and Plan stay on the same one.
  useEffect(() => { if (reel && reel.projectId !== pick.id) pick.pick(reel.projectId) }, [reel?.projectId])
  useEffect(() => { document.title = reel ? `${reel.title} · Forge` : project && !['profiles', 'new', 'settings'].includes(route.page) ? `${project.name} · Forge` : 'Forge' }, [reel?.title, project?.name, route.page])
  if (!loaded) return <div className="empty" style={{ height: '100%', justifyContent: 'center' }}><Flame size={30} color="#ff5b1f" /><p>Connecting to Forge</p></div>
  const off = !online && <div className="offline" role="alert">Lost the connection to Forge. Trying again.</div>
  if (!projects.length || route.page === 'new') return <><NewProject first={!projects.length} /><Crew /><Toasts />{off}</>
  if (route.page === 'profiles' || (!project && route.page !== 'settings')) return <><Profiles /><Crew /><Toasts />{off}</>
  const Page = { plan: Plan, reels: Reels, playbook: Playbook, brand: Brand, settings: SettingsPage }[route.page]
  return <div className={`app ${tight ? 'tight' : ''}`}>
    <nav className="rail">
      <Pop width={250} button={(open) => <button className="who" onClick={open} aria-label="Switch profile"><Mark project={project} /><span className="grow clip" style={{ fontWeight: 600 }}>{project?.name || 'Choose a profile'}</span><ChevronsUpDown size={15} color="#76777c" /></button>}>{(close) => <>
        {projects.map((p) => <button key={p.id} onClick={() => { pick.pick(p.id); go('plan'); close() }}><Mark project={p} /><span className="grow clip">{p.name}</span>{p.id === project?.id && <Check size={16} />}</button>)}
        <button onClick={() => { go('profiles'); close() }} style={{ borderTop: '1px solid var(--line)' }}><span className="mark" style={{ background: 'var(--lift)', color: 'var(--text)' }}><LayoutGrid size={16} /></span>All profiles</button>
        <button onClick={() => { go('new'); close() }}><span className="mark" style={{ background: 'var(--lift)', color: 'var(--text)' }}><Plus size={16} /></span>New profile</button></>}</Pop>
      {project && NAV.map(([k, l, I]) => <button key={k} className={`nav ${route.page === k || (k === 'reels' && tight) ? 'on' : ''}`} onClick={() => go(k)} title={tight ? l : undefined} aria-label={l}><I size={18} /><span>{l}</span>{k === 'reels' && !tight && reels.length > 0 && <span className="n">{reels.length}</span>}</button>)}
      <div className="grow" />
      <CrewPill tight={tight} />
      <button className={`nav ${route.page === 'settings' ? 'on' : ''}`} onClick={() => go('settings')} title={tight ? 'Settings' : undefined} aria-label="Settings"><Settings size={18} /><span>Settings</span></button>
    </nav>
    <main className="main" style={tight ? { overflow: 'hidden' } : undefined}>
      {tight ? (reel ? <Studio key={reel.id} reel={reel} project={project} tab={route.tab} /> : <div className="empty"><h2>That reel is gone</h2><B onClick={() => go('reels')}>All reels</B></div>) : Page ? <Page key={project?.id || 'none'} project={project} /> : <Plan project={project} />}
    </main>
    <Crew /><Toasts />{off}
  </div>
}
createRoot(document.getElementById('root')).render(<StrictMode><App /></StrictMode>)
