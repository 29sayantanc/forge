// Everything the app can ask for. One function per action.
import fs from 'node:fs'
import path from 'node:path'
import { execFile } from 'node:child_process'
import { get, need, put, edit, del, list, uid, settings, DEFAULTS, reelDir, DATA } from './store.mjs'
import * as P from './pipeline.mjs'
import * as ig from './instagram.mjs'
import { stop as stopRun, claudePath } from './claude.mjs'
import { chromePath } from './render.mjs'
import { comfyStatus } from './music.mjs'
import { voiceStatus, voiceJson, voice, waitJob } from './voice.mjs'
import { manifest, restore, snapshot } from './reel.mjs'
import { insights, TRAITS } from './learn.mjs'
import { STYLES } from './styles.mjs'
import { ROOT } from './store.mjs'
import { DEFAULT_BRAND, STARTERS, LOOK, freshLook, useLook } from './brand.mjs'
import { KINDS } from './kinds.mjs'

const pick = (o, keys) => Object.fromEntries(keys.filter((k) => k in o).map((k) => [k, o[k]]))
const bad = (m) => { throw Object.assign(new Error(m), { status: 400 }) }
// Starts long work without holding the request open. Failures land on the reel itself.
const go = (p) => { p.catch((e) => { if (!e.stopped) console.error(new Date().toLocaleTimeString(), e.message) }); return { started: true } }
const once = (id) => { if (P.busy(id)) throw Object.assign(new Error('Forge is still working on this one. Wait for it to finish, or stop it.'), { status: 409 }) }
const PROJECT = ['name', 'handle', 'niche', 'audience', 'goal', 'language', 'notes', 'similar', 'voice', 'kind', 'look', 'seconds']

export const actions = {
  async status() { const [comfy, v] = await Promise.all([comfyStatus(), voiceStatus()]); return { claude: !!claudePath(), chrome: !!chromePath(), comfy, voice: v } },
  catalog: () => ({ styles: STYLES.map(({ recipe, ...s }) => s), traits: TRAITS, fonts: JSON.parse(fs.readFileSync(path.join(ROOT, 'runtime', 'fonts.json'), 'utf8')), brand: DEFAULT_BRAND, starters: STARTERS, kinds: Object.fromEntries(Object.entries(KINDS).map(([k, { craft, ...v }]) => [k, v])), defaults: DEFAULTS }),

  'project.create': (b) => { if (!b.name?.trim()) bad('Give the profile a name.'); const p = put('project', { id: uid('c'), language: 'English', similar: [], ...pick(b, PROJECT), name: b.name.trim() }); put('brand', { ...structuredClone(DEFAULT_BRAND), ...pick(structuredClone((b.brandFrom && get('brand', b.brandFrom)) || STARTERS.find((s) => s.id === b.starter) || (b.design && b.niche?.trim() ? DEFAULT_BRAND : freshLook(list('brand'), b.name))), LOOK), id: p.id, projectId: p.id, name: b.name.trim(), handle: b.handle || '', open: !!(b.design && b.niche?.trim()) }); if (b.design && b.niche?.trim()) go(P.designBrand(p.id)); return p },
  'brand.stop': (b) => { P.stop('b' + b.id); for (const r of list('run', b.id)) if (r.who === 'designer' && (r.status === 'working' || r.status === 'waiting')) stopRun(r.id) },
  'brand.design': (b) => { once('b' + b.id); return go(P.designBrand(b.id, b.ask?.trim())) },
  // Takes a starting look or one of the designs. What the owner has written themselves stays.
  'brand.use': (b) => useLook(b.id, b),
  'brand.back': (b) => edit('brand', b.id, (x) => { if (x.before) Object.assign(x, x.before, { before: null }) }),
  'project.save': (b) => edit('project', b.id, pick(b, PROJECT)),
  'project.delete': (b) => { need('project', b.id); P.stop('b' + b.id); P.stop('p' + b.id); for (const r of list('reel', b.id)) P.deleteReel(r.id); for (const k of ['idea', 'series', 'post', 'rule', 'run', 'feedback', 'version']) for (const d of list(k, b.id)) del(k, d.id); del('brand', b.id); del('secret', 'ig-' + b.id); del('project', b.id); if (/^[a-z0-9]+$/.test(b.id)) fs.rmSync(path.join(DATA, 'projects', b.id), { recursive: true, force: true }) },
  'brand.save': (b) => edit('brand', b.id, (x) => { x.open = false; for (const k of ['colors', 'fonts', 'captions']) if (b[k]) x[k] = { ...x[k], ...b[k] }; Object.assign(x, pick(b, ['name', 'handle', 'tagline', 'voice', 'cta', 'dos', 'donts', 'logo', 'bug', 'progress'])) }),

  'ideas.find': (b) => { once('p' + b.projectId); return go(P.findIdeas(b.projectId, { focus: b.focus?.trim() })) },
  'ideas.stop': (b) => { P.stop('p' + b.projectId); for (const r of list('run', b.projectId)) if (!r.reelId && ['scout', 'reviewer'].includes(r.who) && (r.status === 'working' || r.status === 'waiting')) stopRun(r.id) },
  'idea.drop': (b) => { const i = edit('idea', b.id, { status: 'dropped', reason: b.reason || '' }); if (b.reason) P.remember(i.projectId, `The owner turned down the idea "${i.title}" (${i.idea}): "${b.reason}"`); return i },
  'idea.keep': (b) => edit('idea', b.id, { status: 'kept' }),

  'reel.create': (b) => P.createReel(b),
  'reel.save': (b) => edit('reel', b.id, pick(b, ['title', 'style', 'seconds', 'notes', 'auto', 'later'])),
  'reel.delete': (b) => P.deleteReel(b.id),
  'reel.stop': (b) => P.stop(b.id),
  'reel.produce': (b) => { once(b.id); return go(P.produce(b.id, { resume: b.resume, later: b.later })) },
  'sound.later': (b) => P.soundLater(b.id),
  'sound.add': (b) => { once(b.id); return go(P.addSound(b.id)) },
  'reel.redraw': (b) => { once(b.id); return go(P.redraw(b.id, b.scenes)) },
  'reel.manifest': (b) => manifest(b.id, b.opts || {}, b.version),
  'script.write': (b) => { once(b.id); return go(P.writeScript(b.id, { notes: b.notes?.trim() })) },
  'script.save': (b) => P.saveScript(b.id, pick(b, ['title', 'scenes', 'logline'])),

  'edit.save': (b) => edit('reel', b.id, (r) => { const e = b.edit; for (const k of ['scenes', 'sfx', 'rides', 'wps']) if (e[k] !== undefined) r.edit[k] = e[k]; if (e.mix) for (const k of Object.keys(r.edit.mix)) r.edit.mix[k] = { ...r.edit.mix[k], ...e.mix[k] }; if (e.captions) r.edit.captions = { ...r.edit.captions, ...e.captions }; if (e.music !== undefined) r.edit.music = e.music }),
  'note.add': (b) => P.addNote(b.id, b),
  'note.retry': (b) => { go(P.runNote(b.id)) },
  'note.undo': (b) => { const f = need('feedback', b.id); once(f.reelId); if (f.before) { P.ensureSaved(f.reelId); restore(f.reelId, f.before); edit('feedback', f.id, { status: 'undone' }) } },
  'note.delete': (b) => del('feedback', b.id),
  'version.save': (b) => snapshot(b.id, b.label || 'Saved by you', 'you'),
  'version.restore': (b) => { once(b.id); P.ensureSaved(b.id); return restore(b.id, b.n) },

  'music.make': (b) => go(P.score(b.id, { prompt: b.prompt?.trim(), lyrics: b.lyrics })),
  'music.use': (b) => edit('reel', b.id, (r) => { r.edit.music = r.tracks?.find((t) => t.src === b.src) || null }),
  'voice.record': (b) => { once(b.id); return go(P.recordVoice(b.id, b)) },
  'voice.choose': (b) => edit('reel', b.id, (r) => { r.voice = { ...r.voice, name: b.voice || '' } }),
  'voice.speed': (b) => { once(b.id); return go(P.setSpeed(b.id, b.speed)) },
  'voice.drop': (b) => P.dropVoice(b.id),
  'voice.list': () => voiceStatus(),
  'voice.design': async (b) => { if ((b.description || '').trim().length < 8) bad('Describe the voice in a sentence.'); const j = await voiceJson('POST', '/api/voices/design', { description: b.description, ...(b.text ? { text: b.text.slice(0, 400) } : {}), language: b.language || 'English', variations: 3, wait: false }); const d = j.status === 'done' ? j : await waitJob(j.job_id); return { designs: d.designs || [] } },
  'voice.keep': (b) => voiceJson('POST', '/api/voices', { design_id: b.design_id, name: b.name }),

  'post.write': (b) => { once(b.id); return go(P.writePost(b.id, b.ask?.trim())) },
  'post.save': async (b) => { const r = edit('reel', b.id, (x) => { x.publish = { ...x.publish, ...pick(b, ['captions', 'hashtags', 'pick', 'when', 'alt', 'comment', 'story']), cover: { ...x.publish.cover, ...b.cover } } }); if (b.cover) await P.makeCover(b.id); return r },
  'reel.export': (b) => go(P.exportReel(b.id)),
  'export.stop': (b) => { P.stopExport(b.id) },
  'export.show': (b) => { const r = need('reel', b.id), e = r.exports?.[0], f = reelDir(b.id, 'exports', e?.name || ''); if (process.platform === 'win32') execFile('explorer.exe', e && fs.existsSync(f) ? ['/select,', f] : [reelDir(b.id, 'exports')], () => {}); else execFile(process.platform === 'darwin' ? 'open' : 'xdg-open', [path.dirname(f)], () => {}) },
  'reel.posted': (b) => P.markPosted(b.id, b),

  insights: (b) => insights(b.projectId),
  'result.save': (b) => { const n = (x) => (x === '' || x == null || !(Number(x) >= 0) ? undefined : Number(x)), m = Object.fromEntries(Object.entries(b.metrics || {}).map(([k, v]) => [k, n(v)]).filter(([, v]) => v !== undefined)); const old = b.id ? need('post', b.id) : null; return put('post', { ...(old || { id: uid('p'), projectId: b.projectId, dna: {}, source: 'you' }), ...pick(b, ['title', 'permalink', 'postedAt', 'duration', 'dna', 'reelId']), metrics: { ...old?.metrics, ...m } }) },
  'result.delete': (b) => del('post', b.id),
  'result.read': (b) => P.readScreens(b.projectId, { images: b.images, text: b.text }),
  'results.learn': async (b) => { go((async () => { await P.studyPosts(b.projectId); await P.learn(b.projectId, { results: true }) })()) },
  'rule.save': (b) => (b.id ? edit('rule', b.id, pick(b, ['text', 'side', 'stage', 'pinned', 'status'])) : put('rule', { id: uid('k'), projectId: b.projectId, text: b.text, side: b.side || 'do', stage: b.stage || 'script', source: 'you', status: 'active', because: 'You added this' })),
  'rule.delete': (b) => del('rule', b.id),
  'instagram.connect': (b) => ig.connect(b.projectId, b.token),
  'instagram.sync': async (b) => { const r = await ig.sync(b.projectId); go((async () => { await P.studyPosts(b.projectId); await P.learn(b.projectId, { results: true }) })()); return r },
  'instagram.disconnect': (b) => ig.disconnect(b.projectId),
  'settings.save': (b) => put('settings', { ...(get('settings', 'settings') || { id: 'settings' }), ...pick(b, ['comfy', 'voiceUrl', 'parallel', 'reviewRounds', 'passMark', 'care', 'stopFive', 'stopWeek', 'claude', 'chrome', 'python', 'agents', 'seen']) }) && settings(),
}
export const uploads = {
  // Your own recording of the script.
  async voice({ id, ext, body, language }) { need('reel', id); once(id); if (!['mp3', 'wav', 'm4a', 'aac', 'ogg', 'webm', 'flac', 'mp4'].includes(ext)) bad('Use an audio file such as mp3, wav or m4a.'); const f = reelDir(id, 'audio', `own-${uid()}.${ext}`); fs.mkdirSync(path.dirname(f), { recursive: true }); fs.writeFileSync(f, body); return go(P.takeVoice(id, f, { language: language || 'auto' })) },
  async music({ id, ext, body }) { need('reel', id); if (!['mp3', 'wav', 'm4a', 'ogg', 'flac'].includes(ext)) bad('Use an audio file such as mp3 or wav.'); const { peaks, probe } = await import('./render.mjs'), src = `audio/music-${uid()}.${ext}`, f = reelDir(id, src); fs.mkdirSync(path.dirname(f), { recursive: true }); fs.writeFileSync(f, body); const { duration } = await probe(f), m = { src, dur: duration, prompt: 'Your own track', peaks: await peaks(f, 700), at: Date.now() }; edit('reel', id, (r) => { r.edit.music = m; r.tracks = [m, ...(r.tracks || [])].slice(0, 8) }) },
  async logo({ id, ext, body }) { need('brand', id); if (!['png', 'svg', 'webp', 'jpg', 'jpeg'].includes(ext)) bad('Use a png, svg, webp or jpg.'); const d = path.join(DATA, 'projects', id); fs.mkdirSync(d, { recursive: true }); const name = `logo-${uid()}.${ext}`; fs.writeFileSync(path.join(d, name), body); return edit('brand', id, { logo: `/brand/${id}/${name}` }) },
  async clone({ ext, body, name, transcript }) { if (!name?.trim()) bad('Name the voice.'); const f = new FormData(); f.append('name', name.trim()); if (transcript) f.append('transcript', transcript); f.append('file', new Blob([body]), 'voice.' + ext); return (await voice('POST', '/api/voices/clone', f, 10 * 60e3)).json() },
}
