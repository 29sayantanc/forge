import { DatabaseSync } from 'node:sqlite'
import fs from 'node:fs'
import path from 'node:path'
import { randomBytes } from 'node:crypto'
import { fileURLToPath } from 'node:url'
import { emit } from './bus.mjs'

export const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
export const DATA = path.resolve(process.env.FORGE_DATA || path.join(ROOT, 'data'))
fs.mkdirSync(path.join(DATA, 'reels'), { recursive: true }); fs.mkdirSync(path.join(DATA, 'projects'), { recursive: true }); fs.mkdirSync(path.join(DATA, 'tmp'), { recursive: true })
const db = new DatabaseSync(path.join(DATA, 'forge.db'))
db.exec(`PRAGMA journal_mode=WAL; PRAGMA synchronous=NORMAL;
CREATE TABLE IF NOT EXISTS docs(kind TEXT, id TEXT, project TEXT, data TEXT NOT NULL, created INTEGER, updated INTEGER, PRIMARY KEY(kind,id));
CREATE INDEX IF NOT EXISTS by_project ON docs(kind,project,created);`)
const q = {
  get: db.prepare('SELECT data FROM docs WHERE kind=? AND id=?'), all: db.prepare('SELECT data FROM docs WHERE kind=? ORDER BY created'), of: db.prepare('SELECT data FROM docs WHERE kind=? AND project=? ORDER BY created'),
  put: db.prepare('INSERT INTO docs VALUES(?,?,?,?,?,?) ON CONFLICT(kind,id) DO UPDATE SET data=excluded.data, project=excluded.project, updated=excluded.updated'), del: db.prepare('DELETE FROM docs WHERE kind=? AND id=?'),
}
export const uid = (p = '') => p + randomBytes(5).toString('hex')
const SECRET = new Set(['secret'])
export const get = (kind, id) => { const r = q.get.get(kind, String(id)); return r ? JSON.parse(r.data) : null }
export const need = (kind, id) => { const d = get(kind, id); if (!d) throw Object.assign(new Error(`That ${kind} no longer exists.`), { status: 404 }); return d }
export const list = (kind, project) => (project ? q.of.all(kind, project) : q.all.all(kind)).map((r) => JSON.parse(r.data))
export function put(kind, doc) {
  const now = Date.now(); doc.id ||= uid(); doc.created ||= now; doc.updated = now
  q.put.run(kind, doc.id, doc.projectId || null, JSON.stringify(doc), doc.created, now)
  if (!SECRET.has(kind)) emit('doc', { kind, doc }); return doc
}
// Read-modify-write in one step, so two agents finishing together cannot overwrite each other's fields.
export function edit(kind, id, fn) { const d = need(kind, id), r = typeof fn === 'function' ? fn(d) || d : Object.assign(d, fn); return put(kind, r) }
export function del(kind, id) { q.del.run(kind, id); if (!SECRET.has(kind)) emit('gone', { kind, id }) }

const AGENT = (effort, model = 'opus') => ({ model, effort })
export const MODELS = ['opus', 'fable', 'sonnet', 'haiku'], EFFORTS = ['low', 'medium', 'high', 'xhigh', 'max']
export const agentChoice = (c) => ({ ...(MODELS.includes(c?.model) || /^claude-[a-z0-9.-]{3,60}$/.test(c?.model || '') ? { model: c.model } : {}), ...(EFFORTS.includes(c?.effort) ? { effort: c.effort } : {}) })
export const DEFAULTS = { id: 'settings', comfy: 'http://127.0.0.1:8188', voiceUrl: 'http://127.0.0.1:8010', parallel: 3, reviewRounds: 2, passMark: 8.5, care: 'balanced', stopFive: 80, stopWeek: 90, claude: '', chrome: '', python: 'python',
  agents: { scout: AGENT('medium'), designer: AGENT('medium'), writer: AGENT('high'), producer: AGENT('high'), voice: AGENT('low'), composer: AGENT('low'), reviewer: AGENT('high'), publisher: AGENT('medium'), analyst: AGENT('low'), sorter: AGENT('low', 'haiku') } }
export const settings = () => { const s = get('settings', 'settings') || {}; return { ...DEFAULTS, ...s, care: ['light', 'balanced', 'full'].includes(s.care) ? s.care : DEFAULTS.care, limits: get('limits', 'limits'), agents: Object.fromEntries(Object.entries(DEFAULTS.agents).map(([k, v]) => [k, { ...v, ...agentChoice(s.agents?.[k]) }])) } }

export const reelDir = (id, ...p) => { if (!/^[a-z0-9]+$/.test(id)) throw new Error('Bad reel id'); return path.join(DATA, 'reels', id, ...p) }
export function files(dir, base = dir, out = {}) { if (fs.existsSync(dir)) for (const f of fs.readdirSync(dir, { withFileTypes: true })) { const p = path.join(dir, f.name); if (f.isDirectory()) files(p, base, out); else out[path.relative(base, p).replaceAll('\\', '/')] = Math.round(fs.statSync(p).mtimeMs) } return out }
export const inside = (base, rel) => { const p = path.resolve(base, rel); if (p !== base && !p.startsWith(base + path.sep)) throw Object.assign(new Error('Path outside folder'), { status: 403 }); return p }
