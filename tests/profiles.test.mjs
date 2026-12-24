import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
const dir = process.env.FORGE_DATA = fs.mkdtempSync(path.join(os.tmpdir(), 'forge-test-'))
const { put, get, list, settings, reelDir } = await import('../server/store.mjs'), { actions } = await import('../server/api.mjs'), { about } = await import('../server/agents.mjs')
const { STARTERS, DEFAULT_BRAND, readable, contrast, freshLook, apart, useLook } = await import('../server/brand.mjs'), { digest } = await import('../server/learn.mjs')
process.on('exit', () => { try { fs.rmSync(dir, { recursive: true, force: true }) } catch {} })

test('what one profile knows never reaches another', () => {
  const a = actions['project.create']({ name: 'Night Tales', niche: 'Ghost stories from hostels', kind: 'story' }), b = actions['project.create']({ name: 'Pan Club', niche: 'One-pan dinners', kind: 'teach' })
  put('rule', { projectId: a.id, text: 'Never show the ghost', stage: 'script', side: 'do', status: 'active', source: 'you' }); actions['brand.save']({ id: a.id, voice: 'Whispered and slow', cta: 'Sleep well' })
  for (let i = 0; i < 6; i++) put('post', { projectId: a.id, title: 'Lift ' + i, metrics: { views: 1000 * (i + 1) }, dna: { hook: i > 3 ? 'odd' : 'question' }, postedAt: Date.now() - 9 * 864e5 })
  const A = about(a.id, ['idea', 'script']), B = about(b.id, ['idea', 'script'])
  assert.match(A, /Never show the ghost/); assert.match(A, /Whispered and slow/); assert.match(A, /not a lesson/)
  assert.doesNotMatch(B, /ghost|Whispered|Sleep well|Night Tales|Something is off|not a lesson/i); assert.match(B, /One-pan dinners/); assert.match(B, /worked example/)
  assert.notEqual(digest(a.id, ['script']), digest(b.id, ['script']))
})
test('new profiles do not look alike and copy nothing unless asked', () => {
  const ids = ['One', 'Two', 'Three', 'Four', 'Five'].map((name) => actions['project.create']({ name }).id), brands = ids.map((id) => get('brand', id))
  for (let i = 0; i < brands.length; i++) for (let j = 0; j < i; j++) assert.ok(apart(brands[i], brands[j]) > 0.3, `${brands[i].name} looks like ${brands[j].name}`)
  actions['brand.save']({ id: ids[0], voice: 'Loud', logo: 'x.png', cta: 'Buy' }); const copy = get('brand', actions['project.create']({ name: 'Copy', brandFrom: ids[0] }).id)
  assert.deepEqual(copy.colors, get('brand', ids[0]).colors); assert.equal(copy.voice, ''); assert.equal(copy.logo, null); assert.equal(copy.name, 'Copy')
})
test('deleting a profile removes all of it and nothing else', () => {
  const [a, b] = ['Gone', 'Stays'].map((name) => actions['project.create']({ name }).id)
  for (const p of [a, b]) { const r = put('reel', { id: 'r' + p, projectId: p, title: 'x', stage: 'script' }); fs.mkdirSync(reelDir(r.id, 'work'), { recursive: true }); fs.mkdirSync(path.join(dir, 'projects', p), { recursive: true }); for (const k of ['idea', 'series', 'post', 'rule', 'run', 'feedback', 'version']) put(k, { projectId: p }); put('secret', { id: 'ig-' + p, projectId: p, token: 't' }) }
  actions['project.delete']({ id: a })
  for (const k of ['idea', 'series', 'post', 'rule', 'run', 'feedback', 'version', 'reel']) { assert.equal(list(k, a).length, 0, k); assert.equal(list(k, b).length, 1, k) }
  assert.equal(get('secret', 'ig-' + a), null); assert.ok(get('secret', 'ig-' + b)); assert.equal(get('brand', a), null); assert.ok(get('brand', b)); assert.ok(!fs.existsSync(reelDir('r' + a))); assert.ok(fs.existsSync(reelDir('r' + b))); assert.ok(!fs.existsSync(path.join(dir, 'projects', a)))
})
test('every starting look can be read, and designed ones are repaired', () => {
  const fonts = JSON.parse(fs.readFileSync(new URL('../runtime/fonts.json', import.meta.url))).map((f) => f.family)
  for (const s of [...STARTERS, DEFAULT_BRAND]) { assert.deepEqual(readable(s.colors), s.colors, s.id); for (const f of Object.values(s.fonts)) assert.ok(fonts.includes(f), f) }
  const bad = readable({ bg: '#FFFFFF', surface: '#111111', ink: '#DDDDDD', muted: '#EEEEEE', c1: '#FEFEFE', c2: 'red' })
  assert.ok(contrast(bad.ink, bad.bg) >= 7); assert.ok(contrast(bad.ink, bad.surface) >= 4.5); assert.ok(contrast(bad.muted, bad.bg) >= 4.5); assert.equal(bad.c2, DEFAULT_BRAND.colors.c2)
  assert.notEqual(freshLook([STARTERS[0]]).id, STARTERS[0].id)
})
test('taking a design keeps the words the owner wrote, and can be undone', () => {
  const { id } = actions['project.create']({ name: 'Words' }); actions['brand.save']({ id, voice: 'My own voice' }); const was = get('brand', id).colors
  put('brand', { ...get('brand', id), designs: [{ ...structuredClone(STARTERS[3]), voice: 'Designer voice', tagline: 'Theirs' }] }); useLook(id, { design: 0 })
  assert.equal(get('brand', id).voice, 'My own voice'); assert.equal(get('brand', id).tagline, 'Theirs'); assert.deepEqual(get('brand', id).colors, STARTERS[3].colors)
  actions['brand.back']({ id }); assert.deepEqual(get('brand', id).colors, was); assert.equal(get('brand', id).tagline, '')
})
test('model and effort are kept per agent, and nonsense is ignored', () => {
  actions['settings.save']({ agents: { writer: { model: 'haiku', effort: 'max' }, producer: { model: 'x; y', effort: 'ultra' }, scout: { model: 'claude-opus-5-6', effort: 'low' } } }); const a = settings().agents
  assert.deepEqual(a.writer, { model: 'haiku', effort: 'max' }); assert.deepEqual(a.producer, { model: 'opus', effort: 'high' }); assert.equal(a.scout.model, 'claude-opus-5-6')
  const src = fs.readFileSync(new URL('../server/agents.mjs', import.meta.url), 'utf8'); assert.doesNotMatch(src, /\b(model|effort): ?'/, 'an agent overrides the owner\'s choice')
  const ui = fs.readFileSync(new URL('../web/src/store.js', import.meta.url), 'utf8'); for (const k of Object.keys(a)) assert.match(ui, new RegExp(`\\b${k}: \\{ name:`), k)
})
test('a script that was interrupted is not lost or locked', async () => {
  const { sweep } = await import('../server/pipeline.mjs'), { newReel } = await import('../server/reel.mjs'), { id } = actions['project.create']({ name: 'Drafts' })
  const draft = (title) => ({ title, dna: { style: 'ink', hook: 'odd' }, scenes: [{ id: 's1', title: 'One', kind: 'scene', vo: 'A short line.', transition: 'cut', hold: 0.2, sfx: [], picture: 'x' }] })
  const a = newReel(id, { title: 'First', idea: { idea: 'x' }, stage: 'script', style: 'auto', voice: {}, seconds: 30 }), b = newReel(id, { title: 'Again', idea: { idea: 'x' }, stage: 'script', style: 'auto', voice: {}, seconds: 30, script: draft('Old') })
  for (const r of [a, b]) put('reel', { ...get('reel', r.id), draft: draft('New') }); sweep()
  assert.equal(get('reel', a.id).script.title, 'New'); assert.equal(get('reel', a.id).draft, undefined); assert.equal(get('reel', b.id).script.title, 'Old'); assert.equal(get('reel', b.id).draft, undefined)
})
test('quick agents never queue behind drawing, and places are never given out twice', async () => {
  const { roomFor } = await import('../server/claude.mjs'), { Gate } = await import('../server/bus.mjs')
  assert.notEqual(roomFor('producer'), roomFor('designer')); assert.equal(roomFor('writer'), roomFor('scout'))
  let max = 2, now = 0, most = 0; const g = new Gate(() => max), job = () => g.run(async () => { now++; most = Math.max(most, now); await new Promise((r) => setTimeout(r, 4)); now-- }), late = []
  const first = Array.from({ length: 6 }, job); await first[0]; late.push(job(), job()); await Promise.all([...first, ...late]); assert.equal(most, 2); assert.equal(g.n, 0)
  max = 1; const stop = new AbortController(), held = job(), gone = g.run(async () => assert.fail('ran after it was stopped'), { signal: stop.signal }); stop.abort(); await assert.rejects(gone); await held; await job(); assert.equal(g.n, 0)
})
test('folders of browsers from a closed Forge are cleared, and those in use are kept', async () => {
  const { tidy } = await import('../server/housekeeping.mjs'), { DATA } = await import('../server/store.mjs'), fs = await import('node:fs'), path = await import('node:path'), { spawnSync } = await import('node:child_process')
  const gone = spawnSync(process.execPath, ['-e', '0']).pid, dir = (n) => { const d = path.join(DATA, 'tmp', n); fs.mkdirSync(d, { recursive: true }); fs.writeFileSync(path.join(d, 'x'), 'x'); return d }
  const old = dir(`chrome-${gone}-1`), mine = dir(`chrome-${process.pid}-1`), other = dir(`chrome-${process.ppid}`); tidy(); assert.equal(fs.existsSync(old), false); assert.ok(fs.existsSync(mine)); assert.ok(fs.existsSync(other))
})
