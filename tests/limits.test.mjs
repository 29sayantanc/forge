import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
process.env.FORGE_DATA = fs.mkdtempSync(path.join(os.tmpdir(), 'forge-test-'))
const { put, get, list, settings } = await import('../server/store.mjs'), { noteLimits, held, nextRound, care } = await import('../server/limits.mjs'), { actions } = await import('../server/api.mjs'), { scout } = await import('../server/agents.mjs'), { relay } = await import('../server/pipeline.mjs')
const later = Math.round(Date.now() / 1000) + 7200, event = (five, week, more) => ({ status: 'allowed', rateLimitType: 'five_hour', resetsAt: later, utilization: five, unifiedWindows: { five_hour: { utilization: five, resetsAt: later, status: 'allowed' }, seven_day: { utilization: week, resetsAt: later + 4e5, status: 'allowed' } }, ...more })
test('Forge stops at the line the owner set, and gives running work a little room', () => {
  assert.equal(held(), null); noteLimits(event(0.79, 0.1)); assert.equal(held(), null); noteLimits(event(0.84, 0.1)); assert.match(held().message, /84% of the 5-hour limit is used, and Forge stops at 80%/); assert.equal(held(10), null); noteLimits(event(0.96, 0.1)); assert.ok(held(10))
  actions['settings.save']({ stopFive: 0 }); assert.equal(held(), null); noteLimits(event(0.96, 0.93)); assert.match(held().message, /weekly/); actions['settings.save']({ stopFive: 80 })
  put('limits', { id: 'limits', five: { used: 100, resets: Date.now() - 1 }, week: { used: 20, resets: Date.now() + 1e6 } }); assert.equal(held(), null)
})
test('no agent starts past the line, and it says why', async () => {
  noteLimits(event(0.96, 0.1)); const { id } = actions['project.create']({ name: 'Quiet' }); await assert.rejects(scout(id, {}), (e) => e.held && /resets at/.test(e.message)); assert.equal(list('run').at(-1).status, 'failed'); assert.equal(settings().limits.five.used, 96)
})
test('later rounds are spent only on what matters', () => {
  const must = { level: 'must' }, should = { level: 'should' }, could = { level: 'could' }, r = (o) => nextRound({ facts: 0, pass: 8.5, rounds: 2, mode: 'balanced', ...o }).length
  assert.equal(r({ score: 7.6, round: 1, notes: [must, should, should, could] }), 3); assert.equal(r({ score: 8.4, round: 2, notes: [should, should, should] }), 0); assert.equal(r({ score: 8.4, round: 2, notes: [should, should], mode: 'full' }), 2)
  assert.equal(r({ score: 8, round: 2, notes: [must, should, should] }), 1); assert.equal(r({ score: 6, round: 3, notes: [must] }), 0); assert.equal(r({ score: 9, round: 1, notes: [should] }), 0); assert.equal(r({ score: 9, round: 1, notes: [must] }), 1); assert.equal(r({ score: 7.6, round: 1, notes: [must, should], mode: 'light' }), 1)
  assert.equal(care().name, 'balanced'); put('settings', { ...get('settings', 'settings'), care: 'nonsense' }); assert.equal(care().shot, 4)
})
test('Producers wait for the first to load what they share, even if it fails', async () => {
  const log = [], one = await relay(['a', 'b', 'c'], async (g, go) => { log.push(g); if (g === 'a') { await new Promise((r) => setTimeout(r, 15)); assert.deepEqual(log, ['a']); go(); await new Promise((r) => setTimeout(r, 15)) } return g }); assert.deepEqual(one.map((x) => x.value), ['a', 'b', 'c'])
  const two = await relay(['a', 'b'], async (g) => { if (g === 'a') throw new Error('x'); return g }); assert.deepEqual(two.map((x) => x.status), ['rejected', 'fulfilled'])
})
