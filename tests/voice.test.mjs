import test from 'node:test'
import assert from 'node:assert/strict'
import http from 'node:http'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'

process.env.FORGE_DATA = fs.mkdtempSync(path.join(os.tmpdir(), 'forge-voice-'))
const store = await import('../server/store.mjs'), { agentVoice, isHindi } = await import('../server/voice.mjs')
const sent = [], service = http.createServer((q, r) => { let b = ''; q.on('data', (d) => (b += d)); q.on('end', () => { sent.push({ path: q.url, body: b && JSON.parse(b) }); r.setHeader('content-type', 'application/json'); r.end(JSON.stringify(q.url === '/api/health' ? { state: 'idle', queue: 0, languages: ['Auto', 'English'] } : q.url === '/api/voices' ? { voices: [] } : { job_id: 'job-1' })) }) })
await new Promise((ok) => service.listen(0, '127.0.0.1', ok))
store.put('settings', { ...store.settings(), id: 'settings', voiceUrl: `http://127.0.0.1:${service.address().port}` })
test.after(() => service.close())

test('a Hindi reel always goes to the Hindi model', async () => {
  const used = new Set(), call = agentVoice({ used, hindi: true })
  await call({ method: 'POST', path: '/api/generate', body: { voice: 'Vasant', engine: 'qwen', language: 'English', clips: [{ name: 's1', text: '[excited] नमस्ते दोस्तों।', language: 'English' }] } })
  const { body } = sent.at(-1); assert.equal(body.language, 'Hindi'); assert.equal(body.engine, undefined); assert.equal(body.clips[0].language, undefined); assert.equal(body.wait, false); assert.ok(used.has('job-1'))
  const n = sent.length; assert.match(await call({ method: 'POST', path: '/api/voices/design', body: { description: 'x' } }), /ready-made/); assert.equal(sent.length, n)
})
test('an English reel keeps its language and may design a voice', async () => {
  const call = agentVoice({ used: new Set(), hindi: false })
  await call({ method: 'POST', path: '/api/generate', body: { voice: 'Narrator', text: 'Hello there.' } }); assert.equal(sent.at(-1).body.language, 'English')
  await call({ method: 'POST', path: '/api/voices/design', body: { description: 'Warm' } }); assert.equal(sent.at(-1).path, '/api/voices/design')
  assert.ok(isHindi('Hindi') && !isHindi('English') && !isHindi(undefined))
})
test('Hindi on a voice service without it is refused before any agent starts', async () => {
  const { record } = await import('../server/speak.mjs'), { newReel } = await import('../server/reel.mjs')
  store.put('project', { id: 'p', name: 'P', language: 'English' }); const r = newReel('p', { script: { title: 'T', scenes: [{ id: 's1', vo: 'नमस्ते मेरे दोस्तों।' }] } })
  await assert.rejects(record(r.id), /without Hindi/); assert.equal(store.list('run').length, 0)
})
