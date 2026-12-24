// How a reel gets made: idea, script, pictures and sound, your notes, the post. Agents do the work; this decides the order and checks it.
import fs from 'node:fs'
import path from 'node:path'
import { get, need, put, edit, list, del, uid, settings, reelDir, files, DATA, ROOT } from './store.mjs'
import { Turns, plain } from './bus.mjs'
import { readable, freshLook, useLook } from './brand.mjs'
import { stopReel } from './claude.mjs'
import * as crew from './agents.mjs'
import { check, lint, say, sheets, timed } from './check.mjs'
import { grant } from './mcp.mjs'
import { manifest, timelineOf, snapshot, restore, readWork, newReel, sceneKey, secondsOf } from './reel.mjs'
import { shoot, sheet, compare, exportVideo, still, peaks, probe } from './render.mjs'
import { makeMusic } from './music.mjs'
import { hear } from './whisper.mjs'
import { care, nextRound } from './limits.mjs'
import { record, retime } from './speak.mjs'
import { voiceStatus, isHindi, hindiReel } from './voice.mjs'
import { digest, bestTimes, scorePosts, lengthOf } from './learn.mjs'
import { tokenize, splitVoice, spoken, pin, defaults, hindiScript } from '../runtime/timing.js'

// The last thing an agent said, cut at the end of a sentence.
const gist = (s, n = 320) => { const t = String(s).trim().split('\n').filter(Boolean).slice(-2).join(' ').replace(/[*`]/g, ''); if (t.length <= n) return t; const parts = t.match(/[^.!?]+[.!?]+(?=\s|$)/g) || []; let out = ''; for (const p of parts) { if ((out + p).length > n) break; out += p } return out.trim() || brief(t, n) }
const brief = (s, n = 60) => { s = String(s).replace(/\s+/g, ' ').trim(); return s.length > n ? s.slice(0, n - 1).trimEnd() + '…' : s }
const fault = (m, status = 409) => Object.assign(new Error(m), { status })
const oops = (e) => { if (!e?.stopped) console.error(new Date().toLocaleTimeString(), e?.message || e) }

// ---- One job at a time per reel; notes wait their turn.
const jobs = new Map(), idle = new Map()
async function job(kind, key, id, fn, first) {
  if (jobs.has(key)) throw fault('Forge is still working on this one. Wait for it to finish, or stop it.')
  const ac = new AbortController(); jobs.set(key, ac)
  const step = (label, pct) => { if (!ac.signal.aborted) edit(kind, id, (d) => { d.work = { ...d.work, label, pct: pct ?? d.work?.pct ?? 0, since: d.work?.since || Date.now() } }) }
  edit(kind, id, (d) => { d.error = null; d.work = null }); step(first, 0)
  try { return await fn({ signal: ac.signal, step }) } catch (e) { const stopped = ac.signal.aborted || e.stopped; if (get(kind, id)) edit(kind, id, { error: stopped ? null : plain(e), stopped: stopped || undefined }); if (stopped) e.stopped = true; throw e } finally { jobs.delete(key); if (get(kind, id)) edit(kind, id, { work: null }); for (const f of idle.get(key) || []) f(); idle.delete(key) }
}
const free = async (key) => { while (jobs.has(key)) await new Promise((r) => { if (!idle.has(key)) idle.set(key, []); idle.get(key).push(r) }) }
export const stop = (id) => { jobs.get(id)?.abort(Object.assign(new Error('Stopped'), { stopped: true })); stopReel(id); for (const f of list('feedback').filter((f) => f.reelId === id && f.status === 'waiting')) edit('feedback', f.id, { status: 'stopped' }) }
export const busy = (id) => jobs.has(id)
export function sweep() { for (const r of list('reel')) if (r.draft) land(r.id); for (const k of ['reel', 'project', 'brand']) for (const d of list(k)) if (d.work || d.exporting || d.scoring) edit(k, d.id, { work: null, exporting: null, scoring: null, error: d.work ? 'Forge was closed while this was running. You can pick it up where it stopped.' : d.error }); for (const f of list('feedback')) if (f.status === 'working' || f.status === 'waiting') edit('feedback', f.id, { status: 'stopped' }) }

// ---- A look of its own for each profile
export const designBrand = (projectId, ask) => job('brand', 'b' + projectId, projectId, async ({ signal }) => {
  const others = list('brand').filter((b) => b.id !== projectId), fonts = JSON.parse(fs.readFileSync(path.join(ROOT, 'runtime', 'fonts.json'), 'utf8'))
  const { data } = await crew.designer(projectId, { ask, others, fonts }).catch((e) => { if (get('brand', projectId)?.open) edit('brand', projectId, { ...structuredClone(freshLook(others, projectId)), id: projectId, name: need('project', projectId).name, open: false }); throw e }); signal.throwIfAborted()
  edit('brand', projectId, { designs: data.designs.slice(0, 3).map(({ captionStyle, colors, ...d }) => ({ ...d, colors: readable(colors), captions: { style: captionStyle, size: 62, y: 1400 } })) })
  // A new profile wears the first design straight away, unless its owner has already chosen something.
  if (need('brand', projectId).open) useLook(projectId, { design: 0 })
}, 'Designing three brands')

// ---- Ideas
export const findIdeas = (projectId, { focus } = {}) => job('project', 'p' + projectId, projectId, async ({ signal, step }) => {
  const s = await crew.scout(projectId, { focus }); signal.throwIfAborted(); step('Choosing the best five', 0.75)
  const j = await crew.judgeIdeas(projectId, s.data.ideas, s.runId), batch = uid('b')
  const picks = j.data.picks.filter((p) => s.data.ideas[p.n]).slice(0, 5)
  for (const i of list('idea', projectId)) if (i.status === 'new' && i.source === 'scout') edit('idea', i.id, { status: 'old' })
  picks.forEach((p, rank) => { const i = s.data.ideas[p.n]; put('idea', { id: uid('i'), projectId, batch, rank, source: 'scout', status: 'new', ...i, hook: /\S+\s+\S+/.test(p.hook || '') ? p.hook : i.hook, onScreen: p.onScreen || i.onScreen, score: p.score, verdict: p.why }) })
  edit('project', projectId, { research: { ...s.data.brief, focus: focus || '', at: Date.now() } })
}, 'Studying your profile')

// ---- Scripts
export function createReel({ projectId, ideaId, text, kind = 'single', episodes, seconds, style, voice = '', notes = '', reuse = [], auto = false, later = false }) {
  need('project', projectId); const i = ideaId ? need('idea', ideaId) : null, idea = i ? { ...i } : { title: '', idea: String(text || '').trim() }
  const p = get('project', projectId); seconds ||= p.seconds || 50; style ||= p.look || 'auto'
  if (!i && idea.idea.length < 4) throw fault('Tell Forge what the reel is about first.', 400)
  if (i) edit('idea', i.id, { status: 'made' })
  const reel = newReel(projectId, { title: i?.title || brief(idea.idea, 48), idea, ideaId, seconds, style, voice: { engine: 'qwen3', name: voice || get('project', projectId).voice || '' }, notes, reuse, auto, later: !!later })
  if (kind === 'series') planSeries(reel.id, episodes).catch(oops); else writeScript(reel.id).catch(oops)
  return reel
}
const planSeries = (id, count) => job('reel', id, id, async ({ signal, step }) => {
  const reel = need('reel', id), { data } = await crew.planner(reel, count); signal.throwIfAborted()
  const s = put('series', { id: uid('s'), projectId: reel.projectId, title: data.title, tag: data.tag, bible: data.bible, episodes: data.episodes, voice: reel.voice, reels: [] })
  s.reels = data.episodes.map((e, n) => { const own = { seriesId: s.id, episode: n + 1, title: e.title, idea: { title: e.title, idea: e.idea, hook: e.hook, payoff: e.payoff } }; return n ? newReel(reel.projectId, { ...own, stage: 'planned', seconds: reel.seconds, style: reel.style, voice: reel.voice, reuse: reel.reuse, later: reel.later, auto: false }).id : edit('reel', id, own).id }); put('series', s)
  step('Writing episode 1', 0.4); await script(id, {}, { signal, step })
}, 'Planning the series').then(() => after(id))
export const writeScript = (id, o = {}) => job('reel', id, id, (c) => script(id, o, c), o.notes ? 'Rewriting the script' : 'Writing the script').then(() => after(id))
const after = (id) => { const r = get('reel', id); if (r?.auto && r.script && r.stage === 'script') return produce(id) }

const settle = (id, s, v) => edit('reel', id, (x) => { delete x.draft; const drawn = x.built && Object.keys(x.built).length; x.script = s; x.title = s.title || x.title; if (x.style === 'auto') x.look = s.dna.style; x.dna = { ...s.dna, length: lengthOf(secondsOf(s)) }; x.review = { ...x.review, script: v ? { ...v, at: Date.now() } : null }; if (!drawn) { x.stage = 'script'; x.edit = { ...x.edit, sfx: effects(s) } } markStale(x) })
// If writing ends early, a first draft becomes the script, free to edit. A rewrite that did not finish leaves the old script alone.
const land = (id) => { const r = get('reel', id); if (!r?.draft) return; if (r.script) edit('reel', id, (x) => { delete x.draft }); else settle(id, r.draft, null) }
async function script(id, o, c) { try { return await writing(id, o, c) } catch (e) { land(id); throw e } }
async function writing(id, { notes, from }, { signal, step }) {
  let reel = edit('reel', id, (r) => { if (r.stage === 'planned') r.stage = 'script' }); const series = reel.seriesId ? get('series', reel.seriesId) : null, mark = settings().passMark
  let r = await crew.writer(reel, { notes, previous: notes ? from || reel.script : null, series, keep: true }), best = null
  for (let round = 1; ; round++) {
    signal.throwIfAborted(); const s = tidy(r.data), secs = secondsOf(s), facts = faults(s, secs, reel.seconds, isHindi(get('project', reel.projectId)?.language) || hindiScript(s))
    reel = edit('reel', id, (x) => { x.draft = s }); step(round > 1 ? 'Reading it again' : 'The Reviewer is reading it', Math.min(0.9, 0.5 + round * 0.15))
    const v = (await crew.reviewScript(reel, s, secs, r.runId)).data; signal.throwIfAborted()
    v.notes = [...facts, ...v.notes]; const musts = v.notes.filter((n) => n.level === 'must').length, value = v.score - musts * 0.6
    if (!best || value >= best.value) best = { value, s, v }
    if ((v.score >= mark && !musts) || round > settings().reviewRounds) break
    step('Improving it', 0.55 + round * 0.12)
    r = await crew.writer(reel, { resume: r.sessionId, keep: true, notes: v.notes.map((n) => `- [${n.level}] ${n.scene ? n.scene + ': ' : ''}${n.problem} -> ${n.fix}`).join('\n') })
  }
  settle(id, best.s, best.v)
}
function tidy(s) {
  s.scenes = s.scenes.filter((x) => x.kind === 'signoff' || x.vo.trim() || x.seconds > 0 || x.picture.trim())
  const end = s.scenes.findIndex((x) => x.kind === 'signoff'), off = end >= 0 ? s.scenes.splice(end, 1)[0] : { title: 'Sign-off', seconds: 2.3, picture: '', camera: '', onScreen: '', place: '', who: [], transition: 'carry-up', seam: '', hold: 0, sfx: [] }
  if (off.vo?.trim() && s.scenes.length) s.scenes.at(-1).vo = `${s.scenes.at(-1).vo} ${off.vo}`.trim()
  s.scenes.push({ ...off, kind: 'signoff', vo: '', seconds: Math.min(3, Math.max(1.8, off.seconds || 2.3)) })
  const seen = new Set(); s.scenes.forEach((x, i) => { if (!/^s\d+$/.test(x.id) || seen.has(x.id)) x.id = 's' + (Math.max(0, ...s.scenes.map((y) => +(/^s(\d+)$/.exec(y.id)?.[1] || 0))) + 1); seen.add(x.id); if (!i) x.transition = 'cut'; if (x.vo.trim()) delete x.seconds; x.hold = Math.max(0, Math.min(1.5, x.hold ?? 0.3)) })
  return s
}
const effects = (s) => s.scenes.flatMap((x) => (x.sfx || []).map((e) => ({ id: uid('x'), scene: x.id, name: e.name, cue: tokenize(x.vo).length ? e.cue : '', offset: e.offset || 0, gain: 0.7 })))
function faults(s, secs, want, hindi) {
  const out = [], add = (level, scene, problem, fix) => out.push({ level, scene, at: -1, problem, fix, area: 'words', measured: true })
  if (Math.abs(secs - want) > want * 0.2 + 2) add('must', '', `The reel runs ${secs.toFixed(0)} s; it should be about ${want} s.`, secs > want ? 'Cut words, not pace.' : 'Give the example or the turn more room.')
  const first = tokenize(s.scenes[0].vo), hook = first.slice(0, Math.max(1, first.findIndex((t) => /[.!?।]$/.test(t.d)) + 1)); if (hook.length > 15) add('must', s.scenes[0].id, `The first sentence is ${hook.length} words.`, 'Say it in 12 or fewer.')
  for (const x of s.scenes) { const n = tokenize(x.vo).reduce((a, t) => a + t.s.length, 0); if (n > 32) add('should', x.id, `${n} spoken words sit on one picture.`, 'Split the scene, or cut the line.'); if ((x.onScreen || '').split(/\s+/).length > 9) add('should', x.id, 'Too many words on screen.', 'Six or fewer.') }
  if (hindi) for (const x of s.scenes) { const say = spoken(x.vo), n = tokenize(x.vo).length; if (/[a-z]/i.test(say)) add('must', x.id, `The Hindi voice cannot read these Latin letters: ${[...new Set(say.match(/[a-z][\w'.-]*/gi))].slice(0, 6).join(', ')}.`, 'Write the spoken words in Devanagari, with {shown|spoken} where the screen should show the Latin form.'); if (n && n < 3) add('should', x.id, 'The Hindi voice drifts on a line of one or two words.', 'Make it three words or more, or join it to its neighbour.') }
  const text = s.scenes.map((x) => x.vo).join(' '), bad = text.match(/\b(unlock|game[- ]changer|supercharge|seamless(ly)?|delve|in today's (fast-paced )?world|let that sink in|buckle up|dive in|secret sauce)\b/gi); if (bad) add('must', '', `Machine-sounding words: ${[...new Set(bad)].join(', ')}.`, 'Say it the way a person would.')
  return out
}
function markStale(x) { x.stale = x.built ? x.script.scenes.filter((s) => s.kind !== 'signoff' && x.built[s.id] !== sceneKey(s)).map((s) => s.id) : [] }
export function saveScript(id, next) {
  const words = (s) => new Map(s.scenes.map((x) => [x.id, x.vo]))
  return edit('reel', id, (x) => { const was = words(x.script); x.script = { ...x.script, ...next }; for (const s of x.script.scenes) if (was.get(s.id) !== s.vo && x.edit.voice?.[s.id]) delete x.edit.voice[s.id]; x.dna = { ...x.dna, length: lengthOf(secondsOf(x.script)) }; markStale(x) })
}

// ---- Pictures
const chunk = (a, k) => { const out = [], n = Math.min(k, a.length); let i = 0; for (let j = 0; j < n; j++) { const len = Math.ceil((a.length - i) / (n - j)); out.push(a.slice(i, i + len)); i += len } return out.filter((x) => x.length) }
const work = (id, f = '') => reelDir(id, 'work', f), readFile = (id, f) => (fs.existsSync(work(id, f)) ? fs.readFileSync(work(id, f), 'utf8') : '')
const drawable = (tl) => tl.scenes.filter((s) => s.kind !== 'signoff').map((s) => s.id)
const sheetData = (id) => { const reel = need('reel', id); return { reel, tl: timelineOf(reel), look: readFile(id, 'look.md'), kit: readFile(id, 'kit.js'), backdrop: readFile(id, 'backdrop.js') } }

export const unsaid = (reel) => (reel.script?.scenes || []).filter((s) => tokenize(s.vo).length && !reel.edit.voice?.[s.id]).map((s) => s.id)

// While the voice is being recorded, the owner can choose to go on without it.
const skips = new Map()
export const soundLater = (id) => { const s = skips.get(id); if (!s) throw fault('The voice is not being recorded right now.'); edit('reel', id, { later: true }); s.abort(new Error('Skipped')); stopReel(id, 'voice') }
export const produce = (id, { resume, later } = {}) => job('reel', id, id, async ({ signal, step }) => {
  let reel = need('reel', id), reelHeld = null; if (!reel.script) throw fault('There is no script yet.')
  const going = resume && readFile(id, 'look.md') && readFile(id, 'kit.js'), dir = work(id)
  if (!going) { for (const f of Object.keys(files(dir))) if (!f.startsWith('assets/')) fs.rmSync(path.join(dir, f), { force: true }); fs.mkdirSync(path.join(dir, 'scenes'), { recursive: true }) }
  reel = edit('reel', id, (r) => { r.stage = 'produce'; r.publish = null; if (r.style === 'auto') r.look = r.script.dna?.style; r.review = { ...r.review, video: null } })
  if (later != null) reel = edit('reel', id, { later: !!later })
  // Normally the voice comes first, so pictures are timed to real speech. Or the owner wants the video first: then speech is estimated, and every shot moves to the real words once there is a voice.
  if (reel.later) reel = edit('reel', id, (r) => { r.voiceError = r.soundError = null; const pace = need('project', r.projectId).pace?.[r.voice?.name]; if (pace && !Object.keys(r.edit.voice || {}).length) r.edit.wps = Math.max(1.6, Math.min(3.6, pace)) })
  if (unsaid(reel).length && !reel.later) {
    const skip = new AbortController(); skips.set(id, skip); step('Recording the voice', 0.02); edit('reel', id, (r) => { r.work = { ...r.work, skip: true } })
    try { await record(id, { scenes: reel.edit.voice && Object.keys(reel.edit.voice).length ? unsaid(reel) : null, signal: AbortSignal.any([signal, skip.signal]), step: (l) => step(l, 0.04) }); edit('reel', id, { voiceError: null }) } catch (e) { signal.throwIfAborted(); if (!skip.signal.aborted) { if (e.stopped) throw e; oops(e); edit('reel', id, { voiceError: e.message }) } } finally { skips.delete(id) }
    reel = edit('reel', id, (r) => { r.work = { ...r.work, skip: false } })
  }
  const styled = { ...reel, style: reel.look || reel.style }, tl = timelineOf(reel), ids = drawable(tl), g = grant({ reelId: id }), sound = reel.later || (going && reel.edit.music) ? Promise.resolve() : score(id, { signal }).catch((e) => { if (e.stopped || signal.aborted) return; oops(e); edit('reel', id, { soundError: e.message }) })
  try {
    if (!going) {
      const kin = reel.seriesId && list('reel', reel.projectId).filter((r) => r.seriesId === reel.seriesId && r.id !== id && r.built && fs.existsSync(reelDir(r.id, 'work', 'kit.js'))).sort((a, b) => a.episode - b.episode)[0]
      if (kin) for (const f of ['look.md', 'kit.js', 'backdrop.js']) if (fs.existsSync(reelDir(kin.id, 'work', f))) fs.copyFileSync(reelDir(kin.id, 'work', f), work(id, f))
      step(kin ? `Picking up the look of episode ${kin.episode}` : 'Setting the look', 0.05)
      // The lead lets the others start as soon as the shared pieces are settled, then finishes the opening shot alongside them.
      let start; const ready = new Promise((r) => { start = r }), own = grant({ reelId: id, ready: () => start(), looks: { all: care().lead } }), lead = crew.lead(styled, tl, { cwd: dir, mcp: own.url, first: ids[0], inherited: kin?.episode }).finally(own.close); lead.catch(() => {})
      const t0 = Date.now(), title = kin ? `Picking up the look of episode ${kin.episode}` : 'Setting the look', clock = setInterval(() => step(title, 0.05 + 0.23 * (1 - Math.exp((t0 - Date.now()) / 4e5))), 4000)
      try { await Promise.race([ready, lead]) } finally { clearInterval(clock) } signal.throwIfAborted()
      if (!readFile(id, 'kit.js') || !readFile(id, 'look.md')) throw new Error('The lead producer stopped before the look was ready. Try again.')
      await draw(id, styled, ids.slice(1).filter((i) => !fs.existsSync(work(id, `scenes/${i}.js`))), { signal, step, url: g.url, a: 0.3, z: 0.68 })
      if (!readFile(id, `scenes/${ids[0]}.js`)) step('Finishing the opening shot', 0.68)
      try { await lead } catch (e) { signal.throwIfAborted(); if (e.stopped) throw e; oops(e) }
    }
    await draw(id, styled, ids.filter((i) => !fs.existsSync(work(id, `scenes/${i}.js`))), { signal, step, url: g.url, a: 0.3, z: 0.68 })
    edit('reel', id, (r) => { r.built = Object.fromEntries(r.script.scenes.filter((s) => s.kind !== 'signoff').map((s) => [s.id, sceneKey(s)])); markStale(r) })
    // Every shot is drawn by now. If the limits pause the last touches, the owner still gets the reel to edit.
    try { await polish(id, styled, { signal, step, url: g.url }) } catch (e) { if (!e.held) throw e; reelHeld = `The reel is ready to edit, but the last fixes were not made. ${e.message}` }
    if (!reel.later) step('Finishing the sound', 0.97); await sound; signal.throwIfAborted()
  } finally { g.close() }
  snapshot(id, 'First cut'); edit('reel', id, { stage: 'edit', error: reelHeld }); makePoster(id).catch(oops)
}, resume ? 'Picking up where it stopped' : 'Getting the crew together')

// The first Producer loads what they all share. The others start a moment later and re-use it.
export const relay = (groups, fn) => { let go; const loaded = new Promise((r) => { go = r }); return Promise.allSettled(groups.map(async (g, i) => { if (i) { await loaded; return fn(g) } try { return await fn(g, go) } finally { go() } })) }
const build = (id, reel, tl, ids, d, onTalk) => { const g = grant({ reelId: id, looks: { each: care().shot } }); return crew.builder(reel, tl, ids, { cwd: work(id), mcp: g.url, look: d.look, kit: d.kit, backdrop: d.backdrop, onTalk }).finally(g.close) }
const mend = (id, reel, tl, ids, o, onTalk) => { const d = sheetData(id), g = grant({ reelId: id, looks: { each: care().fix + ('rules' in o ? 2 : 0) } }); return crew.fixer(reel, tl, ids, { ...o, look: d.look, kit: d.kit, backdrop: d.backdrop, mcp: g.url, onTalk }).finally(g.close) }
async function draw(id, reel, ids, { signal, step, url, a, z }) {
  if (!ids.length) return
  const total = ids.length, have = () => ids.filter((i) => fs.existsSync(work(id, `scenes/${i}.js`))).length, tick = () => step(`Drawing the shots, ${have()} of ${total} started`, a + (z - a) * (have() / total) * 0.9)
  tick(); const clock = setInterval(tick, 3000), { tl, look, kit, backdrop } = sheetData(id)
  // Neighbouring shots stay with one producer, so their joins match.
  try { const r = await relay(chunk(ids, settings().parallel), (group, onTalk) => build(id, reel, tl, group, { look, kit, backdrop }, onTalk)); signal.throwIfAborted(); const bad = r.find((x) => x.status === 'rejected'); const missing = ids.filter((i) => !fs.existsSync(work(id, `scenes/${i}.js`))); if (missing.length) { if (bad && missing.length === ids.length) throw bad.reason; await build(id, reel, tl, missing, { look, kit, backdrop }) } } finally { clearInterval(clock) }
}

async function polish(id, reel, { signal, step, url }) {
  const S = settings(); let before = null
  for (let round = 1; ; round++) {
    step(round === 1 ? 'Checking every shot' : 'Checking the fixes', round === 1 ? 0.7 : 0.86)
    let r = await check(manifest(id), { signal }), code = [...lint(id), ...r.findings.filter((f) => f.kind === 'code' && f.level === 'must')]
    for (let k = 0; code.length && k < 2; k++) {
      step('Repairing broken code', 0.72); const ids = [...new Set(code.map((f) => f.scene).filter((s) => reel.script.scenes.some((x) => x.id === s)))], wide = code.some((f) => !ids.includes(f.scene))
      await mend(id, reel, timelineOf(need('reel', id)), ids.length ? ids : [reel.script.scenes[0].id], { cwd: work(id), mcp: url, wide, title: 'Repairing broken code', task: `These shots do not run. Fix the cause, change nothing else:\n${say(code)}` }); signal.throwIfAborted()
      r = await check(manifest(id), { signal }); code = [...lint(id), ...r.findings.filter((f) => f.kind === 'code' && f.level === 'must')]
    }
    const images = await sheets(manifest(id), r.frames); step(round === 1 ? 'The Reviewer is watching the first cut' : 'The Reviewer is watching again', round === 1 ? 0.76 : 0.9)
    const v = (await crew.reviewVideo(need('reel', id), { images, measured: say([...code, ...r.findings]), look: readFile(id, 'look.md'), round, before })).data; signal.throwIfAborted()
    const measured = [...code, ...r.findings].map((f) => ({ level: f.level, scene: f.scene, at: f.t ?? -1, problem: timed(f.text), kind: f.kind || 'code' })), musts = v.notes.filter((n) => n.level === 'must').length + measured.filter((m) => m.level === 'must').length
    edit('reel', id, (x) => { x.review = { ...x.review, video: { ...v, measured, round, passed: v.score >= S.passMark && !musts, at: Date.now(), history: [...(x.review?.video?.history || []), { round, score: v.score }] } } })
    const mode = care().name, facts = measured.filter((m) => m.level === 'must'); before = nextRound({ score: v.score, notes: v.notes, facts: facts.length, round, pass: S.passMark, rounds: S.reviewRounds, mode }).filter((n) => !['sound', 'captions'].includes(n.area))
    if (!before.length && (!facts.length || round > S.reviewRounds)) return
    const known = new Set(reel.script.scenes.map((s) => s.id)), bySc = new Map(), wide = []
    for (const n of before) { const line = `- [${n.level}] ${n.at >= 0 ? `at ${n.at.toFixed(1)} s of the reel: ` : ''}${n.problem} -> ${n.fix}`; if (known.has(n.scene)) bySc.set(n.scene, [...(bySc.get(n.scene) || []), line]); else wide.push(line) }
    for (const m of round > 1 && mode !== 'full' ? facts : measured) if (known.has(m.scene) && m.kind !== 'code') bySc.set(m.scene, [...(bySc.get(m.scene) || []), `- [measured] ${m.problem}`])
    const tl = timelineOf(need('reel', id)), ids = drawable(tl)
    step(`Fixing ${before.length} note${before.length === 1 ? '' : 's'} from the Reviewer`, round === 1 ? 0.8 : 0.93)
    if (wide.length) { await mend(id, reel, tl, ids, { cwd: work(id), mcp: url, wide: true, title: 'Fixing the whole reel', task: `From the Reviewer, about the whole reel:\n${wide.join('\n')}` }); signal.throwIfAborted() }
    const mended = await relay(chunk(ids.filter((i) => bySc.has(i)), S.parallel), (group, onTalk) => mend(id, reel, tl, group, { cwd: work(id), mcp: url, title: `Fixing shot${group.length > 1 ? 's' : ''} ${group.map((i) => ids.indexOf(i) + 1).join(', ')}`, task: `From the Reviewer. "must" notes first. Measured notes are facts, but judge whether each one matters to a viewer:\n${group.map((i) => `${i}:\n${bySc.get(i).join('\n')}`).join('\n')}` }, onTalk)); signal.throwIfAborted(); const stop = mended.find((x) => x.reason?.held); if (stop) throw stop.reason
  }
}
export const redraw = (id, ids) => job('reel', id, id, async ({ signal, step }) => {
  ensureSaved(id); const reel = need('reel', id), styled = { ...reel, style: reel.look || reel.style }, g = grant({ reelId: id }), all = drawable(timelineOf(reel)); ids = (ids?.length ? ids : reel.stale || []).filter((i) => all.includes(i)); if (!ids.length) return
  try { const d = sheetData(id); const r = await relay(chunk(ids, settings().parallel), (x, onTalk) => build(id, styled, d.tl, x, d, onTalk)), bad = r.find((x) => x.status === 'rejected'); if (bad) throw bad.reason; signal.throwIfAborted() } finally { g.close() }
  edit('reel', id, (r) => { for (const s of r.script.scenes) if (ids.includes(s.id)) r.built[s.id] = sceneKey(s); markStale(r) }); snapshot(id, `Redrew ${ids.length} shot${ids.length > 1 ? 's' : ''}`); makePoster(id).catch(oops)
}, 'Redrawing')

// ---- Sound
export async function score(id, { signal, prompt, lyrics } = {}) {
  const reel = need('reel', id), tl = timelineOf(reel), say = (label) => edit('reel', id, { scoring: label ? { label } : null }); let plan = null
  say('Choosing the music'); edit('reel', id, { soundError: null })
  try {
    if (!prompt) { plan = (await crew.composer(reel, tl)).data; edit('reel', id, (r) => { r.edit.sfx = plan.sfx.filter((x) => r.script.scenes.some((s) => s.id === x.scene)).map((x) => ({ id: uid('x'), ...x, gain: Math.max(0.1, Math.min(1, x.gain)) })); r.edit.mix.music.under = Math.max(0.15, Math.min(0.6, plan.music.gain)); r.edit.mix.music.gain = r.edit.voice && Object.keys(r.edit.voice).length ? r.edit.mix.music.under : 0.8; r.soundWhy = plan.why }) }
    const m = await makeMusic({ reelId: id, prompt: prompt || plan.music.prompt, lyrics: lyrics ?? plan?.music.lyrics ?? '', seconds: tl.duration + 2, signal, onStep: say })
    edit('reel', id, (r) => { r.edit.music = m; r.tracks = [m, ...(r.tracks || []).filter((t) => t.src !== m.src)].slice(0, 8) }); return m
  } finally { if (get('reel', id)) say(null) }
}
export async function takeVoice(id, file, { language = 'auto' } = {}) {
  return job('reel', id, id, async () => {
    const reel = need('reel', id), h = await hear(file, { language: hindiReel(reel) ? 'hi' : language, hint: reel.script.scenes.map((s) => spoken(s.vo)).join(' ') }), { duration } = await probe(file); if (!h.words.length) throw new Error('Whisper did not hear any words in that recording.')
    const { clips, matched, total } = splitVoice(reel.script.scenes, h.words, duration); if (matched / total < 0.35) throw new Error(`That recording does not match this script (${matched} of ${total} words). Is it the right file?`)
    const src = 'audio/' + path.basename(file), pk = await peaks(file, 900)
    ensureSaved(id); edit('reel', id, (r) => { r.edit.voice = Object.fromEntries(Object.entries(clips).map(([k, c]) => [k, { ...c, src }])); r.edit.mix.music.gain = r.edit.mix.music.under || 0.32; r.voice = { ...r.voice, source: 'own', files: { [src]: { peaks: pk, seconds: duration } }, own: { src, duration, matched, total, device: h.device, at: Date.now() } } }); snapshot(id, 'Added a voice recording')
  }, 'Whisper is timing your recording')
}
export const recordVoice = (id, { all, voice, note } = {}) => job('reel', id, id, async ({ signal, step }) => {
  ensureSaved(id); if (voice != null) edit('reel', id, (r) => { r.voice = { ...r.voice, name: voice } }); const r = need('reel', id), left = unsaid(r)
  await record(id, { scenes: all || voice != null || !left.length ? null : left, note, signal, step: (l) => step(l, 0.4) }); edit('reel', id, { voiceError: null }); snapshot(id, voice ? `Voice: ${voice}` : 'New voice recording')
}, 'Recording the voice')
// The sound for a reel whose video was made first. The voice goes first, so the music gets the right length.
export const addSound = (id) => job('reel', id, id, async ({ signal, step }) => {
  ensureSaved(id); const left = unsaid(need('reel', id)), some = Object.keys(need('reel', id).edit.voice || {}).length
  if (left.length) { step('Recording the voice', 0.05); await record(id, { scenes: some ? left : null, signal, step: (l) => step(l, 0.3) }); edit('reel', id, { voiceError: null }) }
  if (!need('reel', id).edit.music) { step('Making the music', 0.65); await score(id, { signal }).catch((e) => { signal.throwIfAborted(); if (e.stopped) throw e; oops(e); edit('reel', id, { soundError: e.message }) }) }
  edit('reel', id, { later: false }); snapshot(id, 'Added the voice and music')
}, 'Adding the sound')
export const setSpeed = (id, speed) => job('reel', id, id, async () => { ensureSaved(id); await retime(id, Math.max(0.85, Math.min(1.3, speed))); snapshot(id, `Voice speed ${speed}x`) }, 'Re-timing the voice')
export const dropVoice = (id) => edit('reel', id, (r) => { r.edit.voice = {}; r.edit.mix.music.gain = 0.8; r.voice = { ...r.voice, own: null, source: null, takes: {}, files: {} } })

// ---- Your notes on part of the reel
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b)
export function ensureSaved(id, label = 'Your edits') { const r = need('reel', id), v = r.version && get('version', `${id}-${r.version}`); if (!v || !same(v.script, r.script) || !same(v.edit, r.edit)) return snapshot(id, v ? label : 'Saved', 'you').n; return v.n }
export function addNote(reelId, { from, to, target = 'auto', text, pin: p }) {
  const reel = need('reel', reelId), tl = timelineOf(reel); text = String(text || '').trim(); if (text.length < 2) throw fault('Say what should change.', 400)
  from = Math.max(0, Math.min(from ?? 0, tl.duration)); to = Math.max(from + 0.1, Math.min(to ?? tl.duration, tl.duration))
  const f = put('feedback', { id: uid('f'), reelId, projectId: reel.projectId, from, to, a: pin(tl, from), b: pin(tl, to), target, text, pin: p || null, status: 'waiting' }); runNote(f.id).catch(oops); return f
}
const turns = new Turns()
export const runNote = (fid) => turns.take(edit('feedback', fid, { status: 'waiting', error: null }).reelId, async () => {
  const id = need('feedback', fid).reelId
  do { await free(id); if (get('feedback', fid)?.status !== 'waiting') return } while (jobs.has(id))
  return job('reel', id, id, async ({ signal, step }) => {
    let f = edit('feedback', fid, { status: 'working' }); const before = ensureSaved(id)
    try {
      const reel = need('reel', id), whole = f.from <= 0.15 && f.to >= timelineOf(reel).duration - 0.15, parts = f.target === 'auto' ? (await crew.sorter(reel, f.text, f.from, f.to)).data.parts : [{ target: f.target, text: f.text }], replies = []
      signal.throwIfAborted(); f = edit('feedback', fid, { parts: parts.map((p) => p.target), before })
      for (const p of parts) { step({ picture: 'Changing the picture', captions: 'Changing the captions', music: 'Changing the music', sfx: 'Changing the effects', voice: 'Changing the voiceover' }[p.target], 0.2); replies.push(await (p.target === 'picture' ? changePicture : changeSound)(id, { ...f, text: p.text, target: p.target, whole, before, signal, step })); signal.throwIfAborted() }
      const v = snapshot(id, brief(f.text, 70), 'you'); edit('feedback', fid, { status: 'done', reply: replies.filter(Boolean).join(' '), after: v.n, ended: Date.now() }); if (parts.some((p) => p.target === 'picture')) makePoster(id).catch(oops)
      remember(reel.projectId, `The owner's note on "${reel.title}" (${parts.map((p) => p.target).join(', ')}): "${f.text}"`)
    } catch (e) { restore(id, before); edit('feedback', fid, { status: signal.aborted ? 'stopped' : 'failed', error: signal.aborted ? null : plain(e) }); throw e }
  }, 'Reading your note')
})
async function changePicture(id, { from, to, text, pin: at, whole, before, signal, step }) {
  const reel = need('reel', id), styled = { ...reel, style: reel.look || reel.style }, tl = timelineOf(reel), ids = tl.scenes.filter((s) => s.kind !== 'signoff' && s.start < to - 0.05 && s.start + s.dur > from + 0.05).map((s) => s.id)
  if (!ids.length) return 'That part is the sign-off, which comes from your brand. You can change it on the Brand page.'
  const old = readWork(id), was = manifest(id, {}, before), spots = Array.from({ length: 6 }, (_, i) => from + ((to - from) * (i + 0.5)) / 6), prev = (await shoot(was, spots, { signal, width: 400 })).frames, prevSheet = await sheet(prev, { cols: 6, w: 250 }), images = [{ type: 'image/jpeg', data: prevSheet }]
  if (at) images.push({ type: 'image/jpeg', data: (await shoot(was, [at.t], { width: 720, signal })).frames[0].b64 })
  const g = grant({ reelId: id }), where = ids.map((i) => { const s = tl.scenes.find((x) => x.id === i); return `${i} from ${Math.max(0, from - s.start).toFixed(2)} s to ${Math.min(s.dur, to - s.start).toFixed(2)} s of its own time` }).join('; ')
  const guard = () => { if (whole) return; const now = readWork(id), may = new Set(ids.map((i) => `scenes/${i}.js`)); for (const f of new Set([...Object.keys(now), ...Object.keys(old)])) if (!may.has(f) && now[f] !== old[f]) { if (old[f] == null) fs.rmSync(work(id, f), { force: true }); else fs.writeFileSync(work(id, f), old[f]) } }
  const fix = async (task, title) => { const r = await mend(id, styled, tl, ids, { cwd: work(id), mcp: g.url, wide: whole, task, title, pins: images, rules: digest(reel.projectId, ['picture']) }); signal.throwIfAborted(); guard(); return r }
  try {
    let r = await fix(`The owner's note, for ${whole ? 'the whole reel' : `${from.toFixed(1)} s to ${to.toFixed(1)} s of the reel (${where})`}:\n"${text}"\n\nThe first picture shows that range now, in six frames.${at ? ` The second picture is the frame at ${at.t.toFixed(1)} s. The owner pointed at x ${Math.round(at.x)}, y ${Math.round(at.y)} (stage pixels), so the note is about what is there.` : ''}${whole ? '' : '\nThe picture before and after this range must stay exactly as it is.'}`, 'Changing the picture'), extra = ''
    for (let k = 0; k < 2; k++) {
      step('Checking the change', 0.65 + k * 0.15); const m = manifest(id), broken = [...lint(id, whole ? null : ids.map((i) => `scenes/${i}.js`)), ...(await check(m, { scenes: ids, step: 0.8, signal })).findings.filter((x) => x.level === 'must')]; let ask = broken.length ? `Your change left these problems:\n${say(broken)}` : ''; extra = ''
      if (!whole) { const out = []; for (const s of tl.scenes.filter((x) => ids.includes(x.id))) for (let t = s.start + s.trDur + 0.05; t < s.start + s.dur; t += 0.4) if (t < from - 0.12 || t > to + 0.12) out.push(t); if (out.length) { const a = (await shoot(was, out, { inspect: false, width: 270, signal })).frames, b = (await shoot(m, out, { inspect: false, width: 270, signal })).frames, moved = (await compare(a, b)).map((d, i) => [out[i], d]).filter(([, d]) => d > 0.03); if (moved.length) { extra = ` The picture also changed slightly around ${moved[0][0].toFixed(1)} s, just outside your range.`; ask += `\nThe picture outside the range changed at ${moved.slice(0, 6).map(([t]) => t.toFixed(1) + ' s').join(', ')} of the reel. Outside ${from.toFixed(1)}–${to.toFixed(1)} s it must look exactly as before.` } } }
      if (!ask) { const next = await sheet((await shoot(m, spots, { signal, width: 400 })).frames, { cols: 6, w: 250 }), v = (await crew.confirmFix(reel, { images: [images[0], { type: 'image/jpeg', data: next }], text, from, to, parent: r.runId })).data; signal.throwIfAborted(); if (v.done) break; ask = `The Reviewer checked your change against the note "${text}" and it is not done yet: ${v.problem} -> ${v.fix}` }
      if (k) break; await fix(ask, 'Finishing the change')
    }
    return gist(r.text) + extra
  } finally { g.close() }
}
async function changeSound(id, { from, to, text, target, whole, signal, step }) {
  const reel = need('reel', id), tl = timelineOf(reel), { data: d } = await crew.soundEdit(reel, tl, { target, text, from, to, whole }); signal.throwIfAborted()
  const track = { music: 'music', sfx: 'sfx', voice: 'voice' }[target], a = pin(tl, from), b = pin(tl, to), ids = new Set(tl.scenes.filter((s) => s.start < to && s.start + s.dur > from).map((s) => s.id)), lim = (x, lo, hi) => Math.max(lo, Math.min(hi, x))
  const level = (e, g) => { if (!(g >= 0)) return; g = lim(g, 0, 1.5); if (whole) { e.mix[track].gain = g; e.rides = (e.rides || []).filter((r) => r.track !== track) } else { const base = e.mix[track].gain || 0.01; e.rides = [...(e.rides || []).filter((r) => { const x = tl.rides.find((y) => y.id === r.id); return !(r.track === track && x && x.from >= from - 0.1 && x.to <= to + 0.1) }), { id: uid('v'), track, a, b, gain: Math.round((g / base) * 100) / 100 }] } }
  if (target === 'music' && d.action === 'new') { step('Composing new music', 0.4); await score(id, { signal, prompt: d.prompt, lyrics: d.lyrics || '' }) }
  edit('reel', id, (r) => {
    const e = r.edit
    if (target === 'captions') { const ok = new Set(tl.captions.list.filter((c) => c.t1 > from && c.t0 < to).map((c) => c.key)); for (const x of d.edits) if (ok.has(x.key)) { const cur = tl.captions.list.find((c) => c.key === x.key); e.captions.edits = { ...e.captions.edits, [x.key]: { ...e.captions.edits?.[x.key], ...(x.text && x.text !== cur.text ? { text: x.text } : {}), em: x.emphasise?.length ? x.emphasise : e.captions.edits?.[x.key]?.em, hide: x.hide || undefined } } } if (d.style !== 'same') e.captions.style = d.style; if (d.size > 0) e.captions.size = lim(d.size, 40, 96); if (d.y > 0) e.captions.y = lim(d.y, 1150, 1560) }
    if (target === 'music') { if (d.action === 'remove') { if (whole) e.music = null; else level(e, 0) } else if (d.action !== 'new') level(e, d.gain); const m = e.mix.music; if (d.duck >= 0) m.duck = lim(d.duck, 0, 0.9); if (d.fadeIn >= 0) m.fadeIn = lim(d.fadeIn, 0, 8); if (d.fadeOut >= 0) m.fadeOut = lim(d.fadeOut, 0, 8); if (d.offset >= 0) m.offset = d.offset }
    if (target === 'sfx') { const gone = new Set(tl.sfx.filter((x) => x.t >= from - 0.05 && x.t <= to + 0.05).map((x) => x.id)); e.sfx = [...e.sfx.filter((x) => !gone.has(x.id)), ...d.effects.filter((x) => ids.has(x.scene)).map((x) => ({ id: uid('x'), ...x, gain: lim(x.gain, 0.1, 1) }))]; level(e, d.gain) }
    if (target === 'voice') { for (const l of d.lines) { const s = r.script.scenes.find((x) => x.id === l.scene); if (s && ids.has(s.id) && s.kind !== 'signoff' && s.vo !== l.vo) { s.vo = l.vo; delete e.voice[s.id] } } r.voice = { ...r.voice, delivery: { ...r.voice?.delivery, ...Object.fromEntries(d.delivery.filter((x) => ids.has(x.scene)).map((x) => [x.scene, x.how])) } }; level(e, d.gain) }
  })
  if (target === 'voice') {
    const r = need('reel', id), again = [...new Set([...unsaid(r), ...d.delivery.map((x) => x.scene)])].filter((s) => ids.has(s) && tokenize(r.script.scenes.find((x) => x.id === s)?.vo).length)
    if (again.length && r.voice?.source !== 'own') { step('Recording those lines again', 0.4); const out = await record(id, { scenes: again, note: `The owner's note on these lines: "${text}"`, signal, step: (l) => step(l, 0.6) }); return out?.reply ? gist(out.reply) : d.reply }
  }
  return d.reply
}

// ---- The post
export const writePost = (id, ask) => job('reel', id, id, async ({ signal, step }) => {
  const n = ensureSaved(id); let reel = edit('reel', id, (r) => { if (ask) r.publish = { ...r.publish, ask } }); const m = manifest(id, {}, n), tl = m.timeline, t = tl.scenes.filter((s) => s.kind !== 'signoff').flatMap((s) => [s.start + s.trDur + 0.35, s.start + s.dur * 0.72]), fr = (await shoot(m, t, { inspect: false, width: 400, signal })).frames
  const posts = list('post', reel.projectId), taken = list('reel', reel.projectId).filter((r) => r.id !== id).map((r) => r.publish?.when).filter((x) => x > Date.now()), when = bestTimes(posts, { taken })
  const { data } = await crew.publisher(reel, tl, when, [{ type: 'image/jpeg', data: await sheet(fr, { cols: 6, w: 250 }) }]); signal.throwIfAborted(); step('Making the cover', 0.85)
  data.hashtags = [...new Set(data.hashtags.map((h) => '#' + h.replace(/[^\p{L}\p{N}_]/gu, '')).filter((h) => h.length > 1))].slice(0, 5); data.cover.at = Math.max(0, Math.min(tl.duration - 0.1, data.cover.at))
  reel = edit('reel', id, (r) => { r.publish = { ...r.publish, ...data, ask: null, pick: Math.max(0, data.captions.findIndex((c) => c.route === data.best)), slots: when.slots, basis: when.basis, own: when.own, when: r.publish?.when > Date.now() ? r.publish.when : when.slots[0], at: Date.now() }; r.stage = r.stage === 'posted' ? 'posted' : 'publish' }); await makeCover(id)
  if ((get('project', reel.projectId).pending || []).length) learn(reel.projectId).catch(oops)
}, 'Writing the post')
export async function makeCover(id) { const r = need('reel', id), c = r.publish?.cover; if (!c) return; const name = `cover-${uid()}.jpg`, old = c.file; await still(manifest(id, { cover: c.line || null, captions: false }), c.at, reelDir(id, 'exports', name)); edit('reel', id, (x) => { x.publish.cover = { ...x.publish.cover, file: name } }); if (old) fs.rmSync(reelDir(id, 'exports', old), { force: true }) }
// The picture on the reel's card, until it has a cover.
async function makePoster(id) { const r = need('reel', id), m = manifest(id, { captions: false }), s = m.timeline.scenes[0], name = `poster-${uid()}.jpg`, old = r.poster; fs.mkdirSync(reelDir(id, 'exports'), { recursive: true }); await still(m, s.start + s.dur * 0.72, reelDir(id, 'exports', name)); if (!get('reel', id)) return; edit('reel', id, { poster: name }); if (old) fs.rmSync(reelDir(id, 'exports', old), { force: true }) }
const exporting = new Map()
export async function exportReel(id) {
  if (exporting.has(id)) throw fault('This reel is already exporting.')
  const n = ensureSaved(id), reel = need('reel', id), ac = new AbortController(); exporting.set(id, ac)
  const slug = (reel.title.normalize('NFKD').replace(/[^\p{L}\p{N}]+/gu, '-').replace(/^-|-$/g, '').toLowerCase() || 'reel').slice(0, 50), name = `${slug}-v${n}.mp4`, out = reelDir(id, 'exports', name), t0 = Date.now(); fs.mkdirSync(path.dirname(out), { recursive: true })
  edit('reel', id, { exporting: { pct: 0, since: t0 }, exportError: null }); let last = 0
  try {
    const info = await exportVideo(manifest(id, {}, n), out, { signal: ac.signal, onProgress: (p) => { if (Date.now() - last > 400 || p === 1) { last = Date.now(); edit('reel', id, { exporting: { pct: p, since: t0 } }) } } })
    if (reel.publish) { const p = need('reel', id).publish; fs.writeFileSync(reelDir(id, 'exports', `${slug}-post.txt`), postText(p)); if (p.cover?.file) fs.copyFileSync(reelDir(id, 'exports', p.cover.file), reelDir(id, 'exports', `${slug}-cover.jpg`)) }
    return edit('reel', id, (r) => { r.exports = [{ name, version: n, at: Date.now(), bytes: info.bytes, seconds: info.duration, took: Date.now() - t0 }, ...(r.exports || []).filter((e) => e.name !== name)].slice(0, 10) })
  } catch (e) { edit('reel', id, { exportError: ac.signal.aborted ? null : plain(e) }); throw e } finally { exporting.delete(id); edit('reel', id, { exporting: null }) }
}
export const stopExport = (id) => exporting.get(id)?.abort(Object.assign(new Error('Stopped'), { stopped: true }))
export const postText = (p) => `${p.captions?.[p.pick || 0]?.text || ''}\n\n${(p.hashtags || []).join(' ')}\n\n---\nFirst comment: ${p.comment || ''}\nAlt text: ${p.alt || ''}\n`
export function markPosted(id, { url = '', at = Date.now() } = {}) {
  const r = edit('reel', id, (x) => { x.stage = 'posted'; x.posted = { url, at } }), old = list('post', r.projectId).find((p) => p.reelId === id)
  put('post', { ...(old || { id: uid('p'), projectId: r.projectId, metrics: {} }), reelId: id, title: r.title, permalink: url || old?.permalink, postedAt: at, duration: timelineOf(r).duration, dna: r.dna || {}, caption: r.publish?.captions?.[r.publish.pick || 0]?.text || '', source: old?.source || 'forge' }); return r
}

// ---- Learning
export function remember(projectId, note) { const p = edit('project', projectId, (x) => { x.pending = [...(x.pending || []), note].slice(-20) }); if (p.pending.length >= 4) learn(projectId).catch(oops) }
const learning = new Set()
export async function learn(projectId, { results } = {}) {
  if (learning.has(projectId)) return; learning.add(projectId)
  try {
    const p = need('project', projectId), notes = p.pending || [], sc = results ? scorePosts(list('post', projectId)).sort((a, b) => (b.post.postedAt || 0) - (a.post.postedAt || 0)).slice(0, 6) : []
    if (!notes.length && !sc.length) return
    const { data } = await crew.distil(projectId, { notes, results: sc.map((s) => `- "${s.post.title}": ${s.times.toFixed(1)}x the median views, score ${s.score.toFixed(2)} (0 is typical)`).join('\n') })
    for (const r of data.retire) if (get('rule', r.id)) edit('rule', r.id, { status: 'retired', why: r.why })
    for (const r of data.add.slice(0, 4)) put('rule', { id: uid('k'), projectId, text: r.text, side: r.side, stage: r.stage, source: r.source, because: r.because, status: 'active' })
    edit('project', projectId, (x) => { x.pending = (x.pending || []).slice(notes.length); if (data.summary) x.learned = { text: data.summary, at: Date.now() } })
  } finally { learning.delete(projectId) }
}
export const readScreens = async (projectId, o) => (await crew.readNumbers(projectId, o)).data.reels
export async function studyPosts(projectId) {
  const todo = list('post', projectId).filter((p) => !p.dna?.hook && !p.reelId).slice(0, 40); if (!todo.length) return
  const { data } = await crew.tagPosts(projectId, todo); for (const p of data.posts) if (get('post', p.id)) edit('post', p.id, (x) => { x.topic = p.topic; x.dna = { ...x.dna, ...Object.fromEntries(['hook', 'format', 'mood', 'ending'].filter((k) => p[k] !== 'unknown').map((k) => [k, p[k]])) } })
}
export function deleteReel(id) { stop(id); stopExport(id); const r = need('reel', id); for (const k of ['feedback', 'version', 'run']) for (const d of list(k)) if (d.reelId === id) del(k, d.id); if (r.ideaId && get('idea', r.ideaId)) edit('idea', r.ideaId, { status: 'new' }); del('reel', id); const trash = path.join(DATA, 'trash', id); fs.mkdirSync(path.dirname(trash), { recursive: true }); try { fs.renameSync(reelDir(id), trash) } catch {} }
export { defaults }
