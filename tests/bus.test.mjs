import test from 'node:test'
import assert from 'node:assert/strict'
import { Turns, plain } from '../server/bus.mjs'
const wait = (ms) => new Promise((r) => setTimeout(r, ms))
test('notes on one reel run one at a time and in order, even after one fails', async () => {
  const t = new Turns(), log = []; let live = 0
  const work = (n, fail) => t.take('a', async () => { assert.equal(live++, 0); await wait(5); live--; log.push(n); if (fail) throw new Error('no') })
  const all = await Promise.allSettled([work(1), work(2, true), work(3)])
  assert.deepEqual(log, [1, 2, 3]); assert.deepEqual(all.map((r) => r.status), ['fulfilled', 'rejected', 'fulfilled']); await wait(0); assert.equal(t.last.size, 0)
})
test('two reels do not wait for each other', async () => { const t = new Turns(), log = []; await Promise.all([t.take('a', async () => { await wait(20); log.push('a') }), t.take('b', async () => log.push('b'))]); assert.deepEqual(log, ['b', 'a']) })
test('programming errors are not shown to the owner', () => {
  const keep = console.error; console.error = () => {}
  try { null.x } catch (e) { assert.match(plain(e), /inside Forge/) }
  assert.match(plain(Object.assign(new TypeError('fetch failed'), { cause: { code: 'ECONNREFUSED' } })), /not answering/); console.error = keep
  assert.equal(plain(new Error('ComfyUI is not running.')), 'ComfyUI is not running.')
})
