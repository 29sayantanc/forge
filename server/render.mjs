// Draws frames of a reel in the installed Chrome: previews for agents, checks for the reviewer, and the final export.
import puppeteer from 'puppeteer-core'
import { spawn, execFile } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { promisify } from 'node:util'
import { Gate } from './bus.mjs'
import { DATA, settings, reelDir } from './store.mjs'
const run = promisify(execFile)
let PORT = 0; export const setPort = (p) => { PORT = p }
const origin = () => `http://localhost:${PORT}`

export function chromePath() {
  const s = settings().chrome; if (s && fs.existsSync(s)) return s
  const e = process.env, c = process.platform === 'win32'
    ? [e.PROGRAMFILES, e['PROGRAMFILES(X86)'], e.LOCALAPPDATA].filter(Boolean).flatMap((d) => [path.join(d, 'Google/Chrome/Application/chrome.exe'), path.join(d, 'Microsoft/Edge/Application/msedge.exe')])
    : ['/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', '/usr/bin/google-chrome', '/usr/bin/chromium']
  return c.find((p) => fs.existsSync(p)) || null
}
let browser = null, idle = null, users = 0, count = 0
async function withBrowser(fn) {
  clearTimeout(idle); users++
  try {
    if (!browser) { const mine = browser = (async () => {
      const exe = chromePath(); if (!exe) throw new Error('Forge needs Chrome or Edge to draw frames. Set its path in Settings.')
      const home = path.join(DATA, 'tmp', `chrome-${process.pid}-${++count}`), b = await puppeteer.launch({ executablePath: exe, headless: true, userDataDir: home, protocolTimeout: 120e3, args: ['--force-color-profile=srgb', '--hide-scrollbars', '--font-render-hinting=none', '--disable-background-timer-throttling', '--disable-renderer-backgrounding', '--disable-backgrounding-occluded-windows', '--mute-audio', '--no-first-run', '--disable-extensions', '--ignore-gpu-blocklist', '--autoplay-policy=no-user-gesture-required'] })
      b.home = home; b.on('disconnected', () => { if (browser === mine) browser = null }); return b
    })().catch((e) => { if (browser === mine) browser = null; throw e }) }
    return await fn(await browser)
  } finally { if (--users === 0) idle = setTimeout(closeBrowser, 90e3) }
}
export async function closeBrowser() { const b = browser; browser = null; if (b) try { const x = await b; await x.close(); await fs.promises.rm(x.home, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 }) } catch {} }

const pages = new Gate(() => (os.freemem() < 2.2e9 ? 1 : 2))
async function openStage(b, manifest, w, h) {
  const page = await b.newPage(); await page.setViewport({ width: w, height: h, deviceScaleFactor: 1 })
  await page.goto(`${origin()}/runtime/stage.html`, { waitUntil: 'load' }); await page.waitForFunction('window.__forge', { timeout: 20e3 })
  await page.evaluate((m) => window.__forge.load(m), manifest); return page
}
const snap = async (cdp, q = 82) => (await cdp.send('Page.captureScreenshot', { format: 'jpeg', quality: q, optimizeForSpeed: true })).data

// Frames plus measurements at the given times.
export const shoot = (manifest, times, { width = 540, quality = 82, inspect = true, signal } = {}) => pages.run(() => withBrowser(async (b) => {
  const page = await openStage(b, manifest, width, Math.round((width * 16) / 9)), cdp = await page.createCDPSession()
  try {
    const frames = []
    for (const t of times) { signal?.throwIfAborted(); const info = await page.evaluate((x, i) => { window.__forge.seek(x); return i ? window.__forge.inspect() : null }, t, inspect); frames.push({ t, b64: await snap(cdp, quality), ...info }) }
    return { frames, problems: await page.evaluate(() => window.__forge.problems()) }
  } finally { await page.close().catch(() => {}) }
}))
export const lab = (fn, ...args) => withBrowser(async (b) => { const page = await b.newPage(); try { await page.goto(`${origin()}/runtime/lab.html`); await page.waitForFunction('window.labReady', { timeout: 20e3 }); return await page.evaluate((f, a) => window.lab[f](...a), fn, args) } finally { await page.close().catch(() => {}) } })
export const sheet = (frames, o) => lab('sheet', frames.map(({ t, b64, label }) => ({ t, b64, label })), o || {})
export const measure = (frames) => lab('measure', frames.map(({ t, b64, texts }) => ({ t, b64, texts })))

export const compare = (a, b) => lab('compare', a.map((f) => f.b64), b.map((f) => f.b64))

export async function probe(file) { const { stdout } = await run('ffprobe', ['-v', 'error', '-show_entries', 'format=duration:stream=codec_type,width,height,r_frame_rate,codec_name', '-of', 'json', file], { windowsHide: true }); const j = JSON.parse(stdout); return { duration: +j.format.duration, streams: j.streams } }
export async function peaks(file, n = 900) {
  const { stdout } = await run('ffmpeg', ['-v', 'error', '-i', file, '-ac', '1', '-ar', '8000', '-f', 'f32le', '-'], { encoding: 'buffer', maxBuffer: 1 << 28, windowsHide: true })
  const a = new Float32Array(stdout.buffer.slice(stdout.byteOffset, stdout.byteOffset + (stdout.byteLength & ~3))), step = Math.max(1, Math.floor(a.length / n)), out = []
  for (let i = 0; i < a.length; i += step) { let m = 0; for (let j = i; j < Math.min(a.length, i + step); j++) m = Math.max(m, Math.abs(a[j])); out.push(Math.round(m * 100) / 100) }
  return out
}

async function loudness(file) {
  const { stderr } = await run('ffmpeg', ['-hide_banner', '-i', file, '-af', 'loudnorm=I=-14:TP=-1.5:LRA=11:print_format=json', '-f', 'null', '-'], { windowsHide: true, maxBuffer: 1 << 24 })
  try { return JSON.parse(stderr.slice(stderr.lastIndexOf('{'), stderr.lastIndexOf('}') + 1)) } catch { return null }
}
export async function exportVideo(manifest, out, { onProgress = () => {}, signal, workers, crf = 17 } = {}) {
  const tl = manifest.timeline, N = Math.round(tl.duration * tl.fps), tmp = out.replace(/\.mp4$/, '')
  const free = os.freemem() / 1e9, k = workers || Math.max(1, Math.min(4, Math.floor((free - 1.2) / 0.6), Math.ceil(os.cpus().length / 4)))
  const hasSound = tl.voice.length || tl.music || tl.sfx.length; let af = []
  if (hasSound) {
    fs.writeFileSync(tmp + '.wav', Buffer.from(await lab('bounce', tl, manifest.base), 'base64'))
    const l = await loudness(tmp + '.wav')
    if (l && +l.input_i > -60) af = ['-af', `loudnorm=I=-14:TP=-1.5:LRA=11:measured_I=${l.input_i}:measured_TP=${l.input_tp}:measured_LRA=${l.input_lra}:measured_thresh=${l.input_thresh}:offset=${l.target_offset}:linear=true,aresample=48000`]
  }
  const sound = hasSound ? ['-i', tmp + '.wav'] : ['-f', 'lavfi', '-i', 'anullsrc=r=48000:cl=stereo']
  const enc = spawn('ffmpeg', ['-y', '-hide_banner', '-loglevel', 'error', '-f', 'image2pipe', '-framerate', String(tl.fps), '-c:v', 'mjpeg', '-i', '-', ...sound, '-map', '0:v', '-map', '1:a', '-vf', 'scale=in_range=full:out_range=tv:in_color_matrix=bt601:out_color_matrix=bt709:flags=accurate_rnd,format=yuv420p', '-c:v', 'libx264', '-preset', 'medium', '-crf', String(crf), '-profile:v', 'high', '-g', '60', '-color_range', 'tv', '-colorspace', 'bt709', '-color_primaries', 'bt709', '-color_trc', 'bt709', ...af, '-c:a', 'aac', '-b:a', '256k', '-ar', '48000', '-t', String(tl.duration), '-movflags', '+faststart', tmp + '.part.mp4'], { windowsHide: true, stdio: ['pipe', 'ignore', 'pipe'] })
  let err = ''; enc.stderr.on('data', (d) => (err += d)); enc.stdin.on('error', () => {})
  const done = new Promise((ok, no) => { enc.on('error', no); enc.on('close', (c) => (c ? no(new Error('ffmpeg: ' + err.slice(-300))) : ok())) }); done.catch(() => {})
  const ready = new Map(), room = []; let next = 0, take = 0, fail = null
  try {
    await withBrowser(async (b) => {
      const drain = async () => { while (ready.has(next)) { const f = ready.get(next); ready.delete(next); next++; if (!enc.stdin.write(f)) await new Promise((r) => { const go = () => { enc.stdin.off('drain', go); enc.off('close', go); r() }; enc.stdin.on('drain', go); enc.on('close', go) }); if (next % 15 === 0 || next === N) onProgress(next / N) } for (const r of room.splice(0)) r() }
      let chain = Promise.resolve(), problems = []
      await Promise.all(Array.from({ length: k }, async () => {
        const page = await openStage(b, manifest, 1080, 1920), cdp = await page.createCDPSession()
        try {
          for (;;) {
            if (fail) return; signal?.throwIfAborted(); if (enc.exitCode != null) throw new Error('ffmpeg: ' + err.slice(-300))
            const i = take++; if (i >= N) break
            while (i - next > 48 && !fail) await new Promise((r) => room.push(r))
            await page.evaluate((t) => window.__forge.seek(t), (i + 0.001) / tl.fps)
            ready.set(i, Buffer.from(await snap(cdp, 95), 'base64')); chain = chain.then(drain); await chain
          }
          problems.push(...(await page.evaluate(() => window.__forge.problems())))
        } catch (e) { fail = e; for (const r of room.splice(0)) r(); throw e } finally { await page.close().catch(() => {}) }
      }))
      await chain
      const bad = problems.find((p) => p.level === 'error'); if (bad) throw new Error(`Shot ${bad.scene} has an error, so the export stopped: ${bad.message}`)
    })
    enc.stdin.end(); await done
    fs.renameSync(tmp + '.part.mp4', out)
  } catch (e) { enc.stdin.destroy(); enc.kill(); await done.catch(() => {}); fs.rmSync(tmp + '.part.mp4', { force: true }); throw e } finally { fs.rmSync(tmp + '.wav', { force: true }) }
  const info = await probe(out); return { ...info, workers: k, bytes: fs.statSync(out).size, frames: N }
}
export async function still(manifest, t, file) { const { frames } = await shoot(manifest, [t], { width: 1080, quality: 94, inspect: false }); fs.mkdirSync(path.dirname(file), { recursive: true }); fs.writeFileSync(file, Buffer.from(frames[0].b64, 'base64')); return file }
