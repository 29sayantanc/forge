import test from 'node:test'
import assert from 'node:assert/strict'
import os from 'node:os'
import path from 'node:path'
import fs from 'node:fs'
process.env.FORGE_DATA = fs.mkdtempSync(path.join(os.tmpdir(), 'forge-test-'))
const { scorePosts, patterns, bestTimes } = await import('../server/learn.mjs')
const now = new Date(2026, 11, 24, 10).getTime(), DAY = 864e5
const post = (i, views, dna, o = {}) => ({ id: 'p' + i, title: 'Reel ' + i, postedAt: now - (10 + i * 3) * DAY, duration: 50, dna, metrics: { views, reach: views * 0.8, likes: views * 0.04, comments: views * 0.004, shares: views * 0.01, saves: views * 0.01, watch: 22 }, ...o })
const posts = [post(0, 9000, { hook: 'mistake' }), post(1, 8000, { hook: 'mistake' }), post(2, 10000, { hook: 'mistake' }), ...[1000, 1100, 900, 1200, 1000, 950].map((v, i) => post(i + 3, v, { hook: 'question' }))]
test('a reel is judged against its own channel', () => {
  const s = scorePosts(posts, now); assert.ok(s[0].times > 5); assert.ok(s[0].score > 0.8); assert.ok(Math.abs(s.find((x) => x.post.metrics.views === 1100).score) < 0.2)
})
test('patterns reward what repeats and stay humble with little data', () => {
  const p = patterns(posts, now), good = p.find((x) => x.value === 'mistake'), meh = p.find((x) => x.value === 'question')
  assert.ok(good.lift > 1.3, 'lift ' + good.lift); assert.equal(good.sure, 'likely'); assert.ok(meh.lift < 1.05)
  const one = patterns([posts[0], ...posts.slice(3)], now).find((x) => x.value === 'mistake'); assert.equal(one.sure, 'early'); assert.ok(one.lift < good.lift)
})
test('reels from the last three days do not count yet', () => { const s = scorePosts([...posts, post(20, 10, { hook: 'pain' }, { postedAt: now - DAY })], now); assert.ok(s.at(-1).young); assert.ok(!patterns([...posts, post(20, 10, { hook: 'pain' }, { postedAt: now - DAY })], now).some((p) => p.value === 'pain')) })
test('posting times start general and move to the channel\'s own', () => {
  const g = bestTimes([], { now }); assert.equal(g.basis, 'general'); assert.equal(g.slots.length, 3); assert.ok(g.slots.every((t) => t > now && new Date(t).getHours() >= 7))
  const own = Array.from({ length: 24 }, (_, i) => { const d = new Date(now - (i + 5) * DAY), hit = i % 2; d.setHours(hit ? 8 : 19, 0, 0, 0); return post(i, hit ? 9000 : 800, {}, { postedAt: d.getTime() }) })
  const o = bestTimes(own, { now }); assert.equal(o.basis, 'yours'); assert.ok(o.slots.every((t) => Math.abs(new Date(t).getHours() - 8) <= 2), o.slots.map((t) => new Date(t).getHours()).join())
})
