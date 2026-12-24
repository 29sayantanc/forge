// Captions and timing from a recording. Whisper runs on this computer.
import { execFile } from 'node:child_process'
import fs from 'node:fs'
import path from 'node:path'
import { promisify } from 'node:util'
import { DATA, ROOT, settings, uid } from './store.mjs'
import { Gate } from './bus.mjs'
const run = promisify(execFile), one = new Gate(1)
export const hear = (file, { language = 'auto', hint = '' } = {}) => one.run(async () => {
  const out = path.join(DATA, 'tmp', uid('w') + '.json')
  try {
    await run(settings().python || 'python', [path.join(ROOT, 'python', 'hear.py'), file, out, language, hint], { windowsHide: true, timeout: 15 * 60e3, maxBuffer: 1 << 24, env: { ...process.env, PYTHONIOENCODING: 'utf-8' } })
    return JSON.parse(fs.readFileSync(out, 'utf8'))
  } catch (e) { throw new Error('Whisper could not read that recording: ' + String(e.stderr || e.message).trim().split('\n').at(-1).slice(0, 240)) } finally { fs.rmSync(out, { force: true }) }
})
