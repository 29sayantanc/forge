// Forge: one small server on this computer. Pages, live updates, the agents' tools and the reels themselves.
import http from 'node:http'
import fs from 'node:fs'
import path from 'node:path'
import { randomBytes } from 'node:crypto'
import { exec } from 'node:child_process'
import { WebSocketServer } from 'ws'
import { ROOT, DATA, list, get, reelDir, inside, files, settings } from './store.mjs'
import { bus, plain } from './bus.mjs'
import { setPort, closeBrowser } from './render.mjs'
import { mcp, setMcpPort } from './mcp.mjs'
import { actions, uploads } from './api.mjs'
import { voice, sample } from './voice.mjs'
import { sweep as sweepRuns } from './claude.mjs'
import { sweep as sweepJobs } from './pipeline.mjs'
import { tidy } from './housekeeping.mjs'

const PORT = Number(process.env.PORT || 4680), APP = `127.0.0.1:${PORT}`, STAGE = `localhost:${PORT}`, TOKEN = randomBytes(24).toString('hex'), DEV = process.argv.includes('--dev')
const TYPE = { html: 'text/html; charset=utf-8', js: 'text/javascript; charset=utf-8', mjs: 'text/javascript; charset=utf-8', css: 'text/css; charset=utf-8', json: 'application/json', svg: 'image/svg+xml', png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', webp: 'image/webp', gif: 'image/gif', woff2: 'font/woff2', woff: 'font/woff', mp3: 'audio/mpeg', wav: 'audio/wav', m4a: 'audio/mp4', aac: 'audio/aac', ogg: 'audio/ogg', flac: 'audio/flac', webm: 'audio/webm', mp4: 'video/mp4', txt: 'text/plain; charset=utf-8', md: 'text/plain; charset=utf-8', glb: 'model/gltf-binary' }
// Two names for this computer make two separate origins. The app lives on one; reel code, written by agents, runs on the other
// and can only load the runtime and the reel's own files. It can never read the app's page or call its API.
const here = `http://${STAGE}`
const STAGE_CSP = `default-src 'none'; script-src ${here} 'unsafe-inline' blob:; style-src ${here} 'unsafe-inline'; img-src ${here} data: blob:; font-src ${here}; media-src ${here} data: blob:; worker-src blob:; connect-src ${here}/runtime/ ${here}/reel/ data: blob:; form-action 'none'; base-uri 'none'`
const APP_CSP = `default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob: https://*.cdninstagram.com https://*.fbcdn.net; font-src 'self' data:; media-src 'self' blob:; connect-src 'self' ws://${APP}; frame-src http://${STAGE}; object-src 'none'; base-uri 'none'; frame-ancestors 'none'`

function send(req, res, file, { cache = 'no-cache', head = {} } = {}) {
  let st; try { st = fs.statSync(file) } catch { res.writeHead(404).end('Not found'); return } if (!st.isFile()) { res.writeHead(404).end('Not found'); return }
  const h = { 'content-type': TYPE[path.extname(file).slice(1).toLowerCase()] || 'application/octet-stream', 'cache-control': cache, 'x-content-type-options': 'nosniff', 'accept-ranges': 'bytes', etag: `"${st.size}-${Math.round(st.mtimeMs)}"`, ...head }
  if (req.headers['if-none-match'] === h.etag) { res.writeHead(304, h).end(); return }
  const m = /^bytes=(\d*)-(\d*)$/.exec(req.headers.range || ''); let a = 0, z = st.size - 1, code = 200
  if (m && (m[1] || m[2])) { a = m[1] ? +m[1] : Math.max(0, st.size - +m[2]); z = m[1] && m[2] ? Math.min(+m[2], z) : z; if (a > z) { res.writeHead(416, { 'content-range': `bytes */${st.size}` }).end(); return } code = 206; h['content-range'] = `bytes ${a}-${z}/${st.size}` }
  h['content-length'] = Math.max(0, z - a + 1); res.writeHead(code, h); if (req.method === 'HEAD' || !st.size) return res.end()
  fs.createReadStream(file, { start: a, end: z }).on('error', () => res.destroy()).pipe(res)
}
const body = (req, max) => new Promise((ok, no) => { const b = []; let n = 0; req.on('data', (d) => { n += d.length; if (n > max) { no(Object.assign(new Error('That file is too large.'), { status: 413 })); req.destroy() } else b.push(d) }); req.on('end', () => ok(Buffer.concat(b))); req.on('error', no) })
const json = (res, code, x) => { res.writeHead(code, { 'content-type': 'application/json', 'cache-control': 'no-store' }); res.end(JSON.stringify(x ?? null)) }

const server = http.createServer(async (req, res) => {
  try {
    // Only this computer, and only pages from this server: stops other websites from reaching Forge through the browser.
    const host = req.headers.host; if (host !== APP && host !== STAGE) return res.writeHead(421).end('Wrong host')
    const url = new URL(req.url, 'http://x'), p = decodeURIComponent(url.pathname), [, top, ...rest] = p.split('/')
    if (host === STAGE && !['runtime', 'reel', 'brand'].includes(top)) return p === '/' ? res.writeHead(302, { location: `http://${APP}/` }).end() : res.writeHead(404).end()
    if (top === 'mcp') { if (req.method !== 'POST') return res.writeHead(405, { allow: 'POST' }).end(); const r = await mcp(rest[0], JSON.parse(await body(req, 4e6))); return r.body ? json(res, r.status, r.body) : res.writeHead(r.status).end() }
    if (top === 'api') {
      if (req.method !== 'POST') return res.writeHead(405).end(); const o = req.headers.origin; if (o && o !== `http://${APP}`) return res.writeHead(403).end(); if (req.headers['x-forge'] !== TOKEN) return json(res, 403, { error: 'Reload the page: Forge was restarted.' })
      if (rest[0] === 'upload') { const f = uploads[rest[1]]; if (!f) return json(res, 404, { error: 'Unknown upload' }); const q = Object.fromEntries(url.searchParams); return json(res, 200, await f({ ...q, ext: String(q.ext || '').toLowerCase().replace(/[^a-z0-9]/g, ''), body: await body(req, 250e6) })) }
      const f = Object.hasOwn(actions, rest[0]) && actions[rest[0]]; if (!f) return json(res, 404, { error: 'Unknown action' })
      const raw = await body(req, 60e6); return json(res, 200, await f(raw.length ? JSON.parse(raw) : {}))
    }
    if (req.method !== 'GET' && req.method !== 'HEAD') return res.writeHead(405).end()
    if (top === 'runtime') return send(req, res, inside(path.join(ROOT, 'runtime'), rest.join('/')), { cache: /^(vendor|fonts)$/.test(rest[0]) && rest.length > 1 ? 'max-age=86400' : 'no-cache', head: p.endsWith('.html') ? { 'content-security-policy': STAGE_CSP } : {} })
    if (top === 'reel') {
      const [id, v] = rest[0].split('@'), rel = rest.slice(1).join('/')
      return send(req, res, rel.startsWith('audio/') ? inside(reelDir(id, 'audio'), rel.slice(6)) : inside(v ? reelDir(id, 'versions', String(+v)) : reelDir(id, 'work'), rel))
    }
    if (top === 'export') { const f = inside(reelDir(rest[0], 'exports'), rest.slice(1).join('/')); return send(req, res, f, { head: url.searchParams.has('download') ? { 'content-disposition': `attachment; filename*=UTF-8''${encodeURIComponent(path.basename(f))}` } : {} }) }
    if (top === 'brand') return send(req, res, inside(path.join(DATA, 'projects'), rest.join('/')), { head: { 'content-security-policy': "default-src 'none'; style-src 'unsafe-inline'" } })
    if (top === 'voices') { const kind = rest[0] === 'design' ? 'designs' : 'voices', id = rest.at(-1); if (!/^[\w .-]+$/.test(id)) return res.writeHead(404).end(); if (id.startsWith('maya-')) { const b = await sample(id); res.writeHead(200, { 'content-type': 'audio/wav', 'cache-control': 'no-cache' }); return res.end(b) } const r = await voice('GET', `/api/${kind}/${encodeURIComponent(id)}/audio`); res.writeHead(200, { 'content-type': r.headers.get('content-type') || 'audio/wav', 'cache-control': 'no-cache' }); return res.end(Buffer.from(await r.arrayBuffer())) }
    const dist = path.join(ROOT, 'web', 'dist'), f = p === '/' ? null : inside(dist, p.slice(1))
    if (f && fs.existsSync(f) && fs.statSync(f).isFile() && !f.endsWith('index.html')) return send(req, res, f, { cache: 'max-age=31536000, immutable' })
    if (path.extname(p)) return res.writeHead(404).end('Not found')
    if (!fs.existsSync(path.join(dist, 'index.html'))) return res.writeHead(503, { 'content-type': 'text/plain' }).end('The app has not been built yet. Run: npm run build')
    res.writeHead(200, { 'content-type': TYPE.html, 'cache-control': 'no-store', 'content-security-policy': APP_CSP, 'referrer-policy': 'no-referrer' }); res.end(fs.readFileSync(path.join(dist, 'index.html'), 'utf8').replace('__FORGE_TOKEN__', TOKEN))
  } catch (e) { if (!res.headersSent) json(res, e.status || 500, { error: plain(e) }); else res.destroy() }
})

// Live updates: the whole state once, then every change as it happens.
const KINDS = ['project', 'brand', 'idea', 'series', 'reel', 'feedback', 'post', 'rule', 'version', 'run'], slim = (k, d) => (k === 'version' ? { id: d.id, reelId: d.reelId, projectId: d.projectId, n: d.n, label: d.label, by: d.by, at: d.at } : d)
const wss = new WebSocketServer({ noServer: true, maxPayload: 1e6 }), all = (m) => { const s = JSON.stringify(m); for (const c of wss.clients) if (c.readyState === 1) c.send(s) }
server.on('upgrade', (req, sock, head) => { const u = new URL(req.url, 'http://x'); if (req.headers.host !== APP || req.headers.origin !== `http://${APP}` || u.pathname !== '/live' || u.searchParams.get('t') !== TOKEN) return sock.destroy(); wss.handleUpgrade(req, sock, head, (ws) => wss.emit('connection', ws)) })
wss.on('connection', (ws) => { ws.on('error', () => {}); const docs = {}; for (const k of KINDS) { let l = list(k); if (k === 'run') l = l.slice(-150); docs[k] = l.map((d) => slim(k, d)) } ws.send(JSON.stringify({ type: 'hello', docs, settings: settings(), files: Object.fromEntries(list('reel').map((r) => [r.id, files(reelDir(r.id, 'work'))])) })) })
bus.on('push', (m) => { if (m.type === 'doc' && (m.kind === 'settings' || m.kind === 'limits')) return all({ type: 'settings', settings: settings() }); if (m.type === 'doc') return KINDS.includes(m.kind) && all({ ...m, doc: slim(m.kind, m.doc) }); all(m) })
// A scene file changes, every open preview reloads that scene.
const due = new Map()
fs.watch(path.join(DATA, 'reels'), { recursive: true }, (_, f) => { const [id, dir] = String(f || '').split(/[\\/]/); if (dir !== 'work' || !/^[a-z0-9]+$/.test(id)) return; clearTimeout(due.get(id)); due.set(id, setTimeout(() => { due.delete(id); try { if (get('reel', id)) all({ type: 'files', reelId: id, files: files(reelDir(id, 'work')) }) } catch {} }, 180)) }).on('error', () => {})

const quit = async () => { server.close(); for (const c of wss.clients) c.terminate(); await closeBrowser(); process.exit(0) }
process.on('SIGINT', quit); process.on('SIGTERM', quit); process.on('unhandledRejection', (e) => { if (!e?.stopped) console.error(e) })
server.on('error', (e) => { if (e.code === 'EADDRINUSE') { console.log(`Forge is already running at http://127.0.0.1:${PORT}`); if (process.argv.includes('--open')) show(); setTimeout(() => process.exit(0), 300) } else throw e })
const show = () => exec(process.platform === 'win32' ? `start "" "http://127.0.0.1:${PORT}"` : `${process.platform === 'darwin' ? 'open' : 'xdg-open'} http://127.0.0.1:${PORT}`)
server.listen(PORT, '127.0.0.1', () => { setPort(PORT); setMcpPort(PORT); sweepRuns(); sweepJobs(); tidy(); if (DEV) fs.writeFileSync(path.join(DATA, 'tmp', 'dev-token'), TOKEN); console.log(`\n  Forge is ready at http://127.0.0.1:${PORT}\n  Leave this window open while you work.\n`); if (process.argv.includes('--open')) show() })
