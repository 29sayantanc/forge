// Keeps the data folder small. Only touches files Forge made and no longer uses.
import fs from 'node:fs'
import path from 'node:path'
import { DATA, list, del, reelDir } from './store.mjs'
const DAY = 864e5
const alive = (pid) => { try { process.kill(pid, 0); return true } catch (e) { return e.code === 'EPERM' } }
// A drawing browser's folder names the Forge that opened it. Closing the Forge window leaves the folder behind.
const orphan = (f) => { const m = /^chrome-(\d+)/.exec(f); return !!m && +m[1] !== process.pid && !alive(+m[1]) }
export function tidy() {
  const tmp = path.join(DATA, 'tmp'); for (const f of fs.readdirSync(tmp)) { const p = path.join(tmp, f); try { if (orphan(f) || Date.now() - fs.statSync(p).mtimeMs > DAY) fs.rmSync(p, { recursive: true, force: true }) } catch {} }
  const runs = list('run').filter((r) => r.status !== 'working'); for (const r of runs.slice(0, -400)) del('run', r.id)
  // Voice and music files that no version, take or saved track points at any more, after two weeks.
  for (const r of list('reel')) { const d = reelDir(r.id, 'audio'); if (!fs.existsSync(d)) continue; const used = JSON.stringify([r, ...list('version').filter((v) => v.reelId === r.id)]); for (const f of fs.readdirSync(d)) { const p = path.join(d, f); try { const s = fs.statSync(p); if (s.isFile() && Date.now() - s.mtimeMs > 14 * DAY && !used.includes(f)) fs.rmSync(p) } catch {} } }
}
