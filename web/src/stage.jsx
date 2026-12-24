// The live preview: a sealed page that draws the reel, driven by a Player.
import { useEffect, useMemo, useRef, useState } from 'react'
import { build } from '@run/timing.js'
import { Player } from './player.js'
import { useStore, useDoc } from './store.js'

// Reel code runs on the computer's other name, so the browser keeps it apart from the app.
const STAGE = `http://localhost:${location.port}/runtime/stage.html`
export function useStage(reel, { edit = reel.edit, script = reel.script, opts, override } = {}) {
  const [player] = useState(() => new Player()), [n, setN] = useState(0), [, tell] = useState(0), brand = useDoc('brand', reel.projectId), series = useDoc('series', reel.seriesId || ''), files = useStore((s) => s.files[reel.id])
  const tl = useMemo(() => build(script, edit), [script, edit]), o = JSON.stringify(opts || {})
  const m = useMemo(() => override || { id: reel.id, base: `/reel/${reel.id}`, title: reel.title, brand: brand || {}, tag: series ? series.tag || series.title : '', timeline: tl, files: files || {}, briefs: Object.fromEntries((script?.scenes || []).map((s) => [s.id, s.picture || ''])), opts: JSON.parse(o) }, [tl, brand, series, files, o, override, reel.title])
  useEffect(() => { const f = () => tell((x) => x + 1); player.state.add(f); player.onReload = () => setN((x) => x + 1); addEventListener('message', player.listen); return () => { player.state.delete(f); player.destroy() } }, [player])
  useEffect(() => { if (m.timeline.scenes.length) player.set(m) }, [player, m])
  const ref = useRef(null), view = <><iframe key={n} title="Preview" sandbox="allow-scripts allow-same-origin" src={STAGE} ref={(x) => { if (x && x !== ref.current) { ref.current = x; player.frame(x) } }} />{!player.shown && <div className="stage-wait" role="status">Loading the picture</div>}</>
  return { player, tl: m.timeline, view }
}
// A number that follows the playhead without redrawing the page around it.
export function At({ player, f }) { const ref = useRef(); useEffect(() => { const d = (t) => { if (ref.current) ref.current.textContent = f(t) }; d(player.t); player.on.add(d); return () => player.on.delete(d) }, [player, f]); return <span ref={ref} className="mono" /> }
