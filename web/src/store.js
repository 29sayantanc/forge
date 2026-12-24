// The app's memory: every document from the server, kept live over one socket.
import { create } from 'zustand'
import { useEffect, useMemo, useState } from 'react'

const TOKEN = document.querySelector('meta[name=forge-token]').content
const KINDS = ['project', 'brand', 'idea', 'series', 'reel', 'feedback', 'post', 'rule', 'version', 'run']
export const useStore = create(() => ({ online: false, loaded: false, docs: Object.fromEntries(KINDS.map((k) => [k, {}])), files: {}, live: {}, settings: null, drafts: {}, toasts: [], status: null, catalog: null, crew: false }))
const { getState: get, setState: set } = useStore

export async function api(name, body = {}) {
  const r = await fetch('/api/' + name, { method: 'POST', headers: { 'content-type': 'application/json', 'x-forge': TOKEN }, body: JSON.stringify(body) }).catch(() => { throw new Error('Forge is not running. Start it again, then reload this page.') })
  const j = await r.json().catch(() => null)
  if (!r.ok) throw Object.assign(new Error(j?.error || 'Something went wrong.'), { status: r.status })
  return j
}
export async function upload(kind, file, q = {}) {
  const ext = (file.name?.split('.').pop() || file.type?.split('/')[1] || '').toLowerCase()
  const r = await fetch(`/api/upload/${kind}?` + new URLSearchParams({ ...q, ext }), { method: 'POST', headers: { 'x-forge': TOKEN }, body: file }), j = await r.json().catch(() => null)
  if (!r.ok) throw new Error(j?.error || 'The upload did not work.')
  return j
}
let tid = 0
export function toast(text, tone = 'ok', action) { const id = ++tid; set((s) => ({ toasts: [...s.toasts.slice(-2), { id, text, tone, action }] })); setTimeout(() => dismiss(id), tone === 'bad' ? 9000 : 4500) }
export const dismiss = (id) => set((s) => ({ toasts: s.toasts.filter((t) => t.id !== id) }))
// Runs an action and shows a plain message if it fails.
export const act = async (name, body, done) => { try { const r = await api(name, body); if (done) toast(done); return r ?? true } catch (e) { toast(e.message, 'bad'); return null } }

let wait = 400
function connect() {
  const ws = new WebSocket(`${location.protocol === 'https:' ? 'wss' : 'ws'}://${location.host}/live?t=${TOKEN}`)
  ws.onmessage = (e) => {
    const m = JSON.parse(e.data)
    if (m.type === 'hello') { wait = 400; set({ online: true, loaded: true, settings: m.settings, files: m.files, docs: Object.fromEntries(KINDS.map((k) => [k, Object.fromEntries((m.docs[k] || []).map((d) => [d.id, d]))])) }) }
    else if (m.type === 'doc') set((s) => ({ docs: { ...s.docs, [m.kind]: { ...s.docs[m.kind], [m.doc.id]: m.doc } } }))
    else if (m.type === 'gone') set((s) => { const k = { ...s.docs[m.kind] }; delete k[m.id]; return { docs: { ...s.docs, [m.kind]: k } } })
    else if (m.type === 'live') set((s) => ({ live: { ...s.live, [m.id]: m.text } }))
    else if (m.type === 'files') set((s) => ({ files: { ...s.files, [m.reelId]: m.files } }))
    else if (m.type === 'settings') set({ settings: m.settings })
  }
  // Each start of Forge has its own key. If Forge was restarted, this page needs the new one, so load it again.
  ws.onclose = async () => { set({ online: false }); try { const t = (await (await fetch('/', { cache: 'no-store' })).text()).match(/name="forge-token" content="([^"]+)"/)?.[1]; if (t && t !== TOKEN) return location.reload() } catch {} wait = Math.min(5000, wait * 1.6); setTimeout(connect, wait) }
}
connect()
export const refreshStatus = async () => { try { set({ status: await api('status') }) } catch {} }
export const loadCatalog = async () => { if (!get().catalog) try { set({ catalog: await api('catalog') }) } catch {} }

// ---- Reading
export const useDoc = (kind, id) => useStore((s) => s.docs[kind][id])
export function useList(kind, projectId, sort = (a, b) => b.created - a.created) { const all = useStore((s) => s.docs[kind]); return useMemo(() => Object.values(all).filter((d) => !projectId || d.projectId === projectId).sort(sort), [all, projectId]) }
export const useCatalog = () => useStore((s) => s.catalog)
export function useNow(ms = 1000, on = true) { const [n, setN] = useState(Date.now()); useEffect(() => { if (!on) return; const t = setInterval(() => setN(Date.now()), ms); return () => clearInterval(t) }, [ms, on]); return n }

// ---- Editing a reel: changes show at once, save a moment later, and can be undone.
const timers = {}, stacks = {}
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b)
const stack = (id) => (stacks[id] ||= { undo: [], redo: [], at: 0, group: null })
export const editOf = (reel) => get().drafts[reel.id] || reel.edit
export const useEdit = (reel) => useStore((s) => s.drafts[reel?.id]) || reel?.edit
function stage(id, next) {
  set((s) => ({ drafts: { ...s.drafts, [id]: next } })); clearTimeout(timers[id])
  timers[id] = setTimeout(async () => {
    const reel = get().docs.reel[id], draft = get().drafts[id]; if (!reel || !draft) return
    const diff = Object.fromEntries(['scenes', 'sfx', 'rides', 'wps', 'mix', 'captions', 'music'].filter((k) => !same(draft[k], reel.edit[k])).map((k) => [k, draft[k]]))
    try { if (Object.keys(diff).length) await api('edit.save', { id, edit: diff }) } catch (e) { toast(e.message, 'bad') }
    if (get().drafts[id] === draft) set((s) => { const d = { ...s.drafts }; delete d[id]; return { drafts: d } })
  }, 350)
}
export function change(id, fn, group) {
  const reel = get().docs.reel[id], was = get().drafts[id] || reel.edit, next = structuredClone(was); fn(next); if (same(was, next)) return
  const k = stack(id), now = Date.now(); if (!(group && k.group === group && now - k.at < 1200)) k.undo.push(was); if (k.undo.length > 80) k.undo.shift(); k.redo = []; k.group = group; k.at = now; stage(id, next)
}
export function undo(id, back = true) { const k = stack(id), from = back ? k.undo : k.redo, to = back ? k.redo : k.undo; if (!from.length) return false; to.push(get().drafts[id] || get().docs.reel[id].edit); const now = get().docs.reel[id].edit, e = from.pop(); k.group = null; stage(id, { ...now, ...Object.fromEntries(['scenes', 'sfx', 'rides', 'wps', 'mix', 'captions', 'music'].map((x) => [x, e[x]])) }); return true }

// ---- Where you are
const parse = () => { const [, a, b, c] = location.hash.split('/'); return { page: a || 'profiles', id: b, tab: c } }
export const useRoute = () => { const [r, setR] = useState(parse); useEffect(() => { const f = () => setR(parse()); addEventListener('hashchange', f); return () => removeEventListener('hashchange', f) }, []); return r }
export const go = (path) => { location.hash = '/' + path }
export const useProject = create((set) => ({ id: sessionStorage.getItem('forge-project') || localStorage.getItem('forge-project') || '', pick: (id) => { sessionStorage.setItem('forge-project', id); localStorage.setItem('forge-project', id); set({ id }) } }))

// ---- Words and numbers
export const clock = (t, f = 1) => { t = Math.max(0, t || 0); const m = Math.floor(t / 60), s = t - m * 60; return `${m}:${s.toFixed(f).padStart(f ? 3 + f : 2, '0')}` }
export const ago = (t) => { const s = (Date.now() - t) / 1000; return s < 50 ? 'just now' : s < 3300 ? `${Math.round(s / 60)} min ago` : s < 80000 ? `${Math.round(s / 3600)} h ago` : s < 86400 * 12 ? `${Math.round(s / 86400)} days ago` : new Date(t).toLocaleDateString(undefined, { day: 'numeric', month: 'short' }) }
export const span = (ms) => { const s = Math.max(0, Math.floor(ms / 1000)); return s < 60 ? `${s} s` : s < 3600 ? `${Math.floor(s / 60)} min ${String(s % 60).padStart(2, '0')} s` : `${Math.floor(s / 3600)} h ${Math.floor((s % 3600) / 60)} min` }
export const big = (n) => (n == null ? '' : n >= 1e6 ? (n / 1e6).toFixed(1).replace('.0', '') + 'M' : n >= 1e4 ? Math.round(n / 1e3) + 'K' : n >= 1e3 ? (n / 1e3).toFixed(1).replace('.0', '') + 'K' : String(Math.round(n)))
export const when = (t) => { const d = new Date(t), days = Math.round((new Date(d).setHours(0, 0, 0, 0) - new Date().setHours(0, 0, 0, 0)) / 864e5), h = d.toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' }); return `${days === 0 ? 'Today' : days === 1 ? 'Tomorrow' : d.toLocaleDateString(undefined, { weekday: 'long', ...(Math.abs(days) > 6 ? { day: 'numeric', month: 'short' } : {}) })}, ${h}` }
export const AGENTS = {
  scout: { name: 'Scout', does: 'Finds what to make next', c: '#F0D98C' }, designer: { name: 'Brand designer', does: 'Gives each profile a look of its own', c: '#D87FA6' }, writer: { name: 'Writer', does: 'Writes scripts and plans series', c: '#D99A4E' }, producer: { name: 'Producer', does: 'Draws and animates every shot in code', c: '#A873D1' },
  voice: { name: 'Voice director', does: 'Records the voiceover', c: '#7F8BE8' }, composer: { name: 'Composer', does: 'Chooses music, effects and levels', c: '#5C7CE6' }, reviewer: { name: 'Reviewer', does: 'Checks everything before you see it', c: '#62B6E8' },
  sorter: { name: 'Dispatcher', does: 'Reads your note and hands it to the right agent', c: '#8FB59A' }, publisher: { name: 'Publisher', does: 'Writes the post and the cover', c: '#A9B8C0' }, analyst: { name: 'Analyst', does: 'Learns from results and your notes', c: '#C86B4A' },
}
export const STAGES = { planned: 'Planned', script: 'Script', produce: 'In production', edit: 'Ready to edit', publish: 'Ready to post', posted: 'Posted' }
