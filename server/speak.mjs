// Records a script line by line with the Voice director, checks every line with Whisper, and hands back word-timed clips.
import fs from 'node:fs'
import path from 'node:path'
import { execFile } from 'node:child_process'
import { promisify } from 'node:util'
import { DATA, edit, get, need, reelDir, uid } from './store.mjs'
import { voiceDirector } from './agents.mjs'
import { grant } from './mcp.mjs'
import { voice, voiceStatus, voiceGuide, restVoice, hindiReel, NO_HINDI } from './voice.mjs'
import { hear } from './whisper.mjs'
import { peaks } from './render.mjs'
import { align, spoken, tokenize } from '../runtime/timing.js'
const run = promisify(execFile), GAP = 0.5, SR = 48000

async function pcm(file) { const { stdout } = await run('ffmpeg', ['-v', 'error', '-i', file, '-ac', '1', '-ar', '16000', '-f', 'f32le', '-'], { encoding: 'buffer', maxBuffer: 1 << 29, windowsHide: true }); return new Float32Array(stdout.buffer.slice(stdout.byteOffset, stdout.byteOffset + (stdout.byteLength & ~3))) }
// First and last moment with real sound, so pauses come from the edit and not from the recording.
export function soundEdges(a, from, to, sr = 16000) { const w = 160, i0 = Math.floor(from * sr), i1 = Math.min(a.length, Math.floor(to * sr)), lv = []; for (let i = i0; i + w <= i1; i += w) { let s = 0; for (let j = i; j < i + w; j++) s += a[j] * a[j]; lv.push(Math.sqrt(s / w)) } const top = [...lv].sort((x, y) => x - y)[Math.floor(lv.length * 0.95)] || 0, th = Math.max(0.0025, top * 0.045), f = lv.findIndex((v) => v > th); let l = lv.length - 1; while (l > 0 && lv[l] <= th) l--; return f < 0 ? null : [from + (f * w) / sr, from + ((l + 1) * w) / sr] }

// One file for the whole take: levelled, optionally a touch faster, half a second between lines.
async function joinTake(files, out, speed) {
  const n = files.length, tempo = Math.abs(speed - 1) > 0.005 ? `atempo=${speed.toFixed(3)},` : '', f = files.map((_, i) => `[${i}:a]aresample=${SR},aformat=channel_layouts=mono,${tempo}apad=pad_dur=${GAP}[a${i}]`).join(';') + ';' + files.map((_, i) => `[a${i}]`).join('') + `concat=n=${n}:v=0:a=1,loudnorm=I=-17:TP=-2:LRA=9,aresample=${SR}[o]`
  await run('ffmpeg', ['-y', '-v', 'error', ...files.flatMap((x) => ['-i', x]), '-filter_complex', f, '-map', '[o]', '-c:a', 'pcm_s16le', out], { windowsHide: true, maxBuffer: 1 << 24 })
}
const lengthOf = async (f) => +(await run('ffprobe', ['-v', 'error', '-show_entries', 'format=duration', '-of', 'csv=p=0', f], { windowsHide: true })).stdout

const LANG = { english: 'en', chinese: 'zh', japanese: 'ja', korean: 'ko', german: 'de', french: 'fr', russian: 'ru', portuguese: 'pt', spanish: 'es', italian: 'it' }
export async function time(id, takes, { speed = 1, signal } = {}) {
  const reel = need('reel', id), project = get('project', reel.projectId), name = `voice-${uid()}.wav`, file = reelDir(id, 'audio', name), rows = takes.map((t) => ({ ...t, vo: reel.script.scenes.find((s) => s.id === t.scene).vo }))
  await joinTake(rows.map((r) => r.file), file, speed); signal?.throwIfAborted(); let at = 0; for (const r of rows) { r.from = at; r.len = (await lengthOf(r.file)) / speed; at += r.len + GAP }
  const wave = await pcm(file), h = await hear(file, { language: hindiReel(reel) ? 'hi' : LANG[(project?.language || 'english').toLowerCase()] || 'auto', hint: rows.map((r) => spoken(r.vo)).join(' ') }), out = {}, report = []
  for (const r of rows) {
    const mine = h.words.filter((w) => (w.t0 + w.t1) / 2 >= r.from - 0.1 && (w.t0 + w.t1) / 2 < r.from + r.len + GAP / 2), tokens = tokenize(r.vo), flat = tokens.flatMap((t) => t.s), edge = soundEdges(wave, r.from, r.from + r.len + 0.1)
    if (!mine.length || !edge) { report.push({ scene: r.scene, ok: false, share: 0, heard: '', want: spoken(r.vo), why: 'nothing was heard' }); continue }
    const { times, matched, total } = align(flat, mine), a = Math.max(r.from, edge[0] - 0.03), z = Math.min(r.from + r.len + 0.15, edge[1] + 0.07); let k = 0, last = 0
    const words = tokens.map((t) => { const seg = times.slice(k, (k += t.s.length)), t0 = Math.max(last, Math.min(z - a, seg[0].t0 - a)), t1 = Math.max(t0 + 0.04, Math.min(z - a, seg.at(-1).t1 - a)); last = t0 + 0.01; return { t0: Math.round(t0 * 1000) / 1000, t1: Math.round(t1 * 1000) / 1000 } })
    const pause = Math.max(0, ...mine.slice(1).map((w, i) => w.t0 - mine[i].t1)), share = matched / total, extra = mine.length > flat.length * 1.35 + 2
    out[r.scene] = { src: 'audio/' + name, in: a, out: z, words, take: r.clip }
    report.push({ scene: r.scene, ok: share >= (total < 5 ? 0.6 : 0.78) && !extra && pause < 1.6, share, heard: mine.map((w) => w.w).join(' '), want: spoken(r.vo), why: extra ? 'extra words were said' : pause >= 1.6 ? `a ${pause.toFixed(1)} s gap in the middle` : 'words were wrong or missing' })
  }
  const talk = Object.values(out).reduce((s, c) => s + c.out - c.in, 0), n = Object.keys(out).reduce((s, k) => s + tokenize(rows.find((r) => r.scene === k).vo).reduce((a, t) => a + t.s.length, 0), 0)
  return { clips: out, report, src: 'audio/' + name, pace: talk ? n / talk : 0, device: h.device, seconds: at }
}

export async function record(id, { scenes, delivery = {}, signal, step = () => {}, note = '' } = {}) {
  const st = await voiceStatus(); if (!st.up) throw new Error(st.error)
  let reel = need('reel', id); const hindi = hindiReel(reel); if (hindi && !st.hindi) throw new Error(NO_HINDI)
  const say = reel.script.scenes.filter((s) => tokenize(s.vo).length && (!scenes || scenes.includes(s.id))); if (!say.length) return null
  const guide = await voiceGuide(), used = new Set(), g = grant({ reelId: id, voice: { used, hindi } }), notes = { ...reel.voice?.delivery, ...delivery }, takes = new Map(); let chosen = reel.voice?.name || '', session, ask = say, why = note, reply = '', result
  if (chosen && !st.voices.some((v) => v.name === chosen || v.id === chosen)) throw new Error(`The voice "${chosen}" is no longer in the voice service. Pick another one.`)
  try {
    for (let round = 0; round < 3; round++) {
      step(round ? `Recording ${ask.length} line${ask.length > 1 ? 's' : ''} again` : `Recording ${say.length} line${say.length > 1 ? 's' : ''}`)
      const r = await voiceDirector(reel, { guide, mcp: g.url, resume: session, voiceName: chosen, lines: ask.map((s) => ({ scene: s.id, text: spoken(s.vo), feeling: s.feeling, delivery: notes[s.id] })), retakes: round ? why : '', note: round ? '' : note }); signal?.throwIfAborted()
      session = r.sessionId; chosen = r.data.voice || chosen; reply = r.data.reply || reply
      for (const c of r.data.clips) if (ask.some((s) => s.id === c.scene) && /^[\w.-]+$/.test(c.clip)) { const f = path.join(DATA, 'tmp', `${uid('vo')}.wav`); fs.writeFileSync(f, Buffer.from(await (await voice('GET', `/api/clips/${encodeURIComponent(c.clip)}/audio`)).arrayBuffer())); const old = takes.get(c.scene); if (old) fs.rmSync(old.file, { force: true }); takes.set(c.scene, { scene: c.scene, clip: c.clip, file: f }) }
      const missing = say.filter((s) => !takes.has(s.id)); if (missing.length) { ask = missing; why = `No clip came back for: ${missing.map((s) => s.id).join(', ')}.`; if (round < 2) continue; throw new Error(`The voice service returned no audio for ${missing.length} line${missing.length > 1 ? 's' : ''}.`) }
      step('Whisper is checking every line'); result = await time(id, say.map((s) => takes.get(s.id)), { speed: reel.voice?.speed || 1, signal }); signal?.throwIfAborted()
      const bad = result.report.filter((x) => !x.ok); if (!bad.length) break
      ask = say.filter((s) => bad.some((b) => b.scene === s.id)); why = bad.map((b) => `- ${b.scene}: ${b.why}. Wanted "${b.want}". Heard "${b.heard}".`).join('\n')
    }
    // Keep the untouched takes, so a change of speed never needs the voice service.
    const dir = reelDir(id, 'audio', 'takes'); fs.mkdirSync(dir, { recursive: true }); const kept = {}
    for (const t of takes.values()) { const n = `${t.scene}-${uid()}.wav`; fs.copyFileSync(t.file, path.join(dir, n)); kept[t.scene] = { file: n, clip: t.clip, vo: say.find((s) => s.id === t.scene).vo } }
    const pk = await peaks(reelDir(id, result.src), 900)
    reel = edit('reel', id, (x) => {
      x.voice = { ...x.voice, name: chosen, source: 'service', pace: result.pace, takes: { ...(scenes ? x.voice?.takes : {}), ...kept }, files: { ...(scenes ? x.voice?.files : {}), [result.src]: { peaks: pk, seconds: result.seconds } }, doubts: result.report.filter((r) => !r.ok).map(({ scene, heard, want }) => ({ scene, heard, want })), at: Date.now(), own: null }
      x.edit.voice = { ...(scenes ? x.edit.voice : {}), ...result.clips }; x.edit.wps = Math.max(1.6, Math.min(3.6, result.pace)); x.edit.mix.music.gain = x.edit.mix.music.under || 0.3
    })
    edit('project', reel.projectId, (p) => { p.pace = { ...p.pace, [chosen]: Math.round(result.pace * 100) / 100 } })
    return { ...result, reply }
  } finally { if (signal?.aborted) await Promise.allSettled([...used].map((j) => voice('POST', `/api/jobs/${encodeURIComponent(j)}/cancel`, {}, 8000)))
    g.close(); for (const t of takes.values()) fs.rm(t.file, { force: true }, () => {}); restVoice() }
}
// Same takes, new speed. No voice service needed.
export async function retime(id, speed) {
  const reel = edit('reel', id, (x) => { x.voice = { ...x.voice, speed } }), t = reel.voice?.takes || {}, rows = reel.script.scenes.filter((s) => t[s.id] && t[s.id].vo === s.vo).map((s) => ({ scene: s.id, clip: t[s.id].clip, file: reelDir(id, 'audio', 'takes', t[s.id].file) })); if (!rows.length) return reel
  const r = await time(id, rows, { speed }), pk = await peaks(reelDir(id, r.src), 900)
  return edit('reel', id, (x) => { x.edit.voice = r.clips; x.edit.wps = Math.max(1.6, Math.min(3.6, r.pace)); x.voice.files = { [r.src]: { peaks: pk, seconds: r.seconds } }; x.voice.pace = r.pace; x.voice.doubts = r.report.filter((d) => !d.ok).map(({ scene, heard, want }) => ({ scene, heard, want })) })
}
