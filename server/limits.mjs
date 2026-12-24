// What Claude Code last said about the owner's own Claude limits, and when Forge has to hold back.
import { get, put, settings } from './store.mjs'
const WINDOWS = [['five_hour', 'five', 'stopFive', '5-hour'], ['seven_day', 'week', 'stopWeek', 'weekly']]
export const usedNow = (w) => (!w || w.resets <= Date.now() ? 0 : w.used)
export function noteLimits(info) {
  if (!info) return
  const seen = { ...(info.rateLimitType ? { [info.rateLimitType]: info } : {}), ...(info.unifiedWindows || {}) }, d = { ...(get('limits', 'limits') || {}), id: 'limits', at: Date.now() }
  for (const [k, name] of WINDOWS) { const w = seen[k]; if (!w?.resetsAt) continue; const used = w.status === 'rejected' ? 100 : Number.isFinite(w.utilization) ? Math.round(w.utilization * 100) : null; if (used != null) d[name] = { used, resets: w.resetsAt * 1000 } }
  put('limits', d)
}
const when = (ms) => new Date(ms).toLocaleString('en-US', ms - Date.now() < 864e5 ? { hour: 'numeric', minute: '2-digit' } : { weekday: 'long', hour: 'numeric', minute: '2-digit' })
// New work stops at the owner's line. Work already going may use `room` more percent, so it can finish what it is doing.
export function held(room = 0) {
  const s = settings(), d = get('limits', 'limits') || {}
  for (const [, name, key, label] of WINDOWS) { const used = usedNow(d[name]); if (s[key] && used >= Math.min(99, s[key] + room)) return Object.assign(new Error(`Paused to protect your Claude limits: ${used}% of the ${label} limit is used, and Forge stops at ${s[key]}%. It resets ${d[name].resets - Date.now() < 864e5 ? 'at' : 'on'} ${when(d[name].resets)}. Continue then, or raise the line in Settings.`), { status: 409, held: true }) }
  return null
}
// How often a shot may be looked at, and what later rounds are for. Models and effort stay the owner's choice.
export const CARE = { light: { lead: 5, shot: 2, fix: 1 }, balanced: { lead: 8, shot: 4, fix: 2 }, full: { lead: 16, shot: 9, fix: 5 } }
export const care = () => { const k = settings().care; return { name: k, ...CARE[k] } }
// After a review: is it good enough to stop, and if not, which notes are worth another round?
export function nextRound({ score, notes, facts = 0, round, pass, rounds, mode }) {
  const must = notes.filter((n) => n.level === 'must'), worth = notes.filter((n) => n.level !== 'could'), clean = !must.length && !facts, late = round > 1
  if ((score >= pass && clean) || round > rounds) return []
  if (mode === 'full') return worth
  if (clean && score >= pass - (mode === 'light' ? 0.5 : late ? 0.3 : 0)) return []
  if (mode === 'light' || late) return must.length || facts ? must : worth.slice(0, 3)
  return worth
}
