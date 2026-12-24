import test from 'node:test'
import assert from 'node:assert/strict'
import { tokenize, norm, wide, hindiScript, spoken, display, estimate, align, splitVoice, build, findCue, duckCurve, rideCurve, pin } from '../runtime/timing.js'
import { SFX, renderSfx } from '../runtime/sfx.js'

const script = { scenes: [
  { id: 's1', title: 'Hook', vo: 'You spent {$1,200|twelve hundred dollars} to win one customer.' },
  { id: 's2', title: 'Turn', vo: 'When do you get it back?', transition: 'whip' },
  { id: 's3', kind: 'signoff', vo: '', seconds: 2.4 } ] }

test('display and spoken forms stay separate', () => {
  assert.equal(display(script.scenes[0].vo), 'You spent $1,200 to win one customer.')
  assert.equal(spoken(script.scenes[0].vo), 'You spent twelve hundred dollars to win one customer.')
  assert.deepEqual(tokenize('A {80%|eighty percent}, ok').map((t) => t.d), ['A', '80%,', 'ok'])
  assert.deepEqual(tokenize('wait — now').map((t) => t.d), ['wait', 'now'])
})
test('estimated speech lands on the requested pace', () => {
  const t = tokenize('one two three four five six seven eight nine ten'), e = estimate(t, 2.5)
  assert.ok(Math.abs(e.at(-1).t1 - 4) < 0.01)
  for (let i = 1; i < e.length; i++) assert.ok(e[i].t0 >= e[i - 1].t1 - 1e-9)
})
test('cues follow the word, spoken or written', () => {
  const tl = build(script, {}), w = tl.words.filter((x) => x.scene === 's1')
  assert.equal(findCue(w, '$1,200').t0, findCue(w, 'twelve hundred').t0)
  assert.equal(findCue(w, 'missing words'), null)
})
test('a recording re-times scenes and cues', () => {
  const heard = 'You spent $1200 to win one customer When do you get it back'.split(' ').map((w, i) => ({ w, t0: 0.5 + i * 0.5, t1: 0.9 + i * 0.5 }))
  const { clips, matched, total } = splitVoice(script.scenes, heard, 8)
  assert.ok(matched / total > 0.75, `${matched}/${total}`)
  assert.ok(clips.s1.out <= clips.s2.in + 0.3 && clips.s2.in > 3)
  const voice = Object.fromEntries(Object.entries(clips).map(([k, v]) => [k, { ...v, src: 'audio/v.wav' }]))
  const a = build(script, {}), b = build(script, { voice })
  assert.equal(b.recorded, true); assert.notEqual(a.duration, b.duration)
  const cue = findCue(b.words.filter((x) => x.scene === 's2'), 'back'), clip = b.voice.find((v) => v.scene === 's2')
  assert.ok(Math.abs(cue.t0 - (clip.start + (0.5 + 12 * 0.5) - clip.in)) < 0.02)
})
test('scenes tile with no gaps and overlap for transitions', () => {
  const tl = build(script, {}); let t = 0
  for (const s of tl.scenes) { assert.ok(Math.abs(s.start - t) < 0.002); t += s.dur }
  assert.ok(tl.scenes[0].tail > 0); assert.equal(tl.scenes[1].transition, 'whip'); assert.ok(Math.abs(t - tl.duration) < 0.01)
})
test('captions cover every word and edits survive', () => {
  const tl = build(script, {}); assert.equal(tl.captions.list.flatMap((c) => c.words).length, tl.words.length)
  const key = tl.captions.list[0].key, e = build(script, { captions: { on: true, edits: { [key]: { text: 'Totally new words in here' } } } })
  assert.equal(e.captions.list[0].text, 'Totally new words in here'); assert.ok(e.captions.list[0].words.at(-1).t1 <= tl.captions.list[0].t1 + 0.01)
  for (const c of tl.captions.list) assert.ok(c.end > c.t0)
})
test('effects anchored to a word move with it', () => {
  const sfx = [{ id: 'a', name: 'pop', scene: 's2', cue: 'back' }], a = build(script, { sfx }), b = build(script, { sfx, scenes: { s1: { hold: 2 } } })
  assert.ok(b.sfx[0].t - a.sfx[0].t > 1)
  assert.equal(build(script, { sfx: [{ ...sfx[0], cue: 'nope' }] }).sfx[0].lost, true)
})
test('ducking dips under speech and recovers', () => {
  const pts = duckCurve([{ t0: 1, t1: 2 }, { t0: 2.2, t1: 3 }], 0.5)
  for (let i = 1; i < pts.length; i++) assert.ok(pts[i][0] >= pts[i - 1][0]); assert.equal(Math.min(...pts.map((p) => p[1])), 0.5); assert.equal(pts.at(-1)[1], 1)
})
test('alignment tolerates misheard and missing words', () => {
  const r = align('the quick brown fox jumps over'.split(' '), ['the', 'quik', 'fox', 'jumped', 'over'].map((w, i) => ({ w, t0: i, t1: i + 0.8 })))
  assert.equal(r.times.length, 6); for (let i = 1; i < 6; i++) assert.ok(r.times[i].t0 >= r.times[i - 1].t0)
})
test('every sound effect is audible, finite and does not clip hard', () => {
  for (const n of Object.keys(SFX)) { const [L, R] = renderSfx(n), p = Math.max(...[L, R].map((c) => c.reduce((m, v) => (assert.ok(Number.isFinite(v), n), Math.max(m, Math.abs(v))), 0))); assert.ok(p > 0.08 && p < 1.6, `${n} peak ${p}`) }
})
test('volume rides follow their scene when the timing changes', () => {
  const rides = [{ track: 'music', gain: 0.2, a: { scene: 's2', at: 0 }, b: { scene: 's2', at: 1 } }]
  const slow = build(script, { wps: 1.5, rides }), fast = build(script, { wps: 3, rides })
  assert.equal(slow.rides[0].from, slow.scenes[1].start); assert.equal(fast.rides[0].from, fast.scenes[1].start)
  const c = rideCurve(slow.rides, 'music'); assert.equal(c[0][1], 1); assert.ok(c.some((p) => p[1] === 0.2)); assert.equal(c.at(-1)[1], 1)
  for (let i = 1; i < c.length; i++) assert.ok(c[i][0] >= c[i - 1][0])
  assert.deepEqual(pin(slow, slow.scenes[1].start + 0.4), { scene: 's2', at: 0.4 })
})
test('Hindi words keep their vowel signs, pauses and width', () => {
  assert.notEqual(norm('की'), norm('के')); assert.equal(norm('दरवाज़ा'), norm('दरवाजा')); assert.equal(norm('हूँ,'), norm('हूं'))
  assert.equal(norm('Café'), 'cafe'); assert.equal(wide('कीमत'), 3)
  const s = { scenes: [{ id: 's1', title: 'a', vo: '{₹500|पाँच सौ रुपये} की चाय कौन पीता है? राजू पीता है।' }] }, w = build(s, {}).words
  assert.equal(display(s.scenes[0].vo), '₹500 की चाय कौन पीता है? राजू पीता है।')
  assert.equal(spoken(s.scenes[0].vo), 'पाँच सौ रुपये की चाय कौन पीता है? राजू पीता है।')
  assert.ok(hindiScript(s)); assert.ok(!hindiScript(script)); assert.ok(!hindiScript({ scenes: [{ vo: 'She said नमस्ते and left the room.' }] })); assert.ok(!hindiScript(null))
  assert.equal(findCue(w, 'राजू').t0, w.find((x) => x.w === 'राजू').t0); assert.equal(findCue(w, 'के'), null)
  assert.ok(estimate(tokenize('चलो घर। अब'), 2.5)[2].t0 - estimate(tokenize('चलो घर। अब'), 2.5)[1].t1 > 0.1)
})
