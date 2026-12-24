// The part that gets better with time: measures what worked for this profile and turns it into advice for the next reel.
import { list, need, get } from './store.mjs'

export const TRAITS = {
  hook: { name: 'Opening', values: { pain: 'A pain they live', flip: 'A flipped belief', number: 'A number', mistake: 'A mistake', 'mid-scene': 'Starts mid-scene', comparison: 'A comparison', question: 'A question they ask', result: 'Result first', cost: 'A hidden cost', odd: 'Something is off', joke: 'A joke', beauty: 'Something lovely to watch', other: 'Something else' } },
  format: { name: 'Format', values: { story: 'Story', 'worked-example': 'Worked example', explainer: 'Explainer', myth: 'Myth and truth', 'how-to': 'How-to', list: 'Short list', opinion: 'Opinion', versus: 'This or that', skit: 'Skit', showcase: 'Showing a thing', process: 'Something being made', music: 'Led by music' } },
  style: { name: 'Look', values: {} },
  camera: { name: 'Camera', values: { 'one-take': 'One unbroken move', travel: 'Travelling', 'push-in': 'Pushing in', dive: 'Diving into detail', orbit: 'Circling', 'top-down': 'From above', still: 'Held shots, hard cuts' } },
  pace: { name: 'Pace', values: { calm: 'Calm', steady: 'Steady', fast: 'Fast' } },
  character: { name: 'Characters', values: { none: 'No character', guide: 'A recurring guide', person: 'A person in the story', group: 'Several people', object: 'An object with a personality' } },
  mood: { name: 'Mood', values: { playful: 'Playful', tense: 'Tense', warm: 'Warm', dark: 'Dark', energetic: 'Energetic', calm: 'Calm', wry: 'Dry humour' } },
  ending: { name: 'Ending', values: { send: 'Send it to someone', follow: 'Follow', save: 'Save it', comment: 'A question', loop: 'Loops', none: 'No ask' } },
  length: { name: 'Length', values: { short: 'Under 30 s', medium: '30 to 45 s', long: '45 to 60 s', extended: 'Over a minute' } },
}
export const lengthOf = (s) => (s < 30 ? 'short' : s < 45 ? 'medium' : s <= 60.5 ? 'long' : 'extended')
export const traitName = (k, v) => TRAITS[k]?.values[v] || v

const median = (a) => { a = a.filter((x) => x > 0).sort((x, y) => x - y); return a.length ? a[Math.floor(a.length / 2)] : 0 }
const DAY = 864e5, clip = (x) => Math.max(-3, Math.min(3, x))

// How a reel did against this profile's own middle. 0 = typical, 1 = twice as good, -1 = half.
export function scorePosts(posts, now = Date.now()) {
  const rate = (p, ...k) => { const r = p.metrics?.reach || p.metrics?.views, v = k.map((x) => p.metrics?.[x]).filter((x) => x != null); return r && v.length ? v.reduce((a, b) => a + b, 0) / r : null }
  const kept = (p) => (p.metrics?.watch && p.duration ? p.metrics.watch / p.duration : p.metrics?.skip != null ? 1 - p.metrics.skip / (p.metrics.skip > 1 ? 100 : 1) : p.metrics?.watch ? p.metrics.watch / 60 : null)
  const f = { views: [0.4, (p) => p.metrics?.views], sent: [0.25, (p) => rate(p, 'shares', 'saves')], kept: [0.25, kept], liked: [0.1, (p) => rate(p, 'likes', 'comments')] }
  const ready = posts.filter((p) => p.metrics?.views > 0), grown = ready.filter((p) => !p.postedAt || now - p.postedAt > 3 * DAY)
  const mid = Object.fromEntries(Object.entries(f).map(([k, [, get]]) => [k, median((grown.length ? grown : ready).map(get))]))
  return ready.map((p) => {
    let sum = 0, w = 0; const parts = {}
    for (const [k, [wt, get]] of Object.entries(f)) { const v = get(p); if (v == null || !mid[k]) continue; parts[k] = clip(Math.log2(Math.max(v, mid[k] / 16) / mid[k])); sum += parts[k] * wt; w += wt }
    return { post: p, score: w ? sum / w : 0, parts, times: mid.views ? p.metrics.views / mid.views : 1, young: !!p.postedAt && now - p.postedAt <= 3 * DAY }
  })
}
export function patterns(posts, now = Date.now()) {
  const scored = scorePosts(posts, now).filter((s) => !s.young), bag = new Map()
  for (const s of scored) {
    const d = { ...s.post.dna }; if (s.post.duration) d.length ||= lengthOf(s.post.duration)
    const w = Math.pow(0.5, Math.max(0, now - (s.post.postedAt || now)) / (150 * DAY))
    for (const [k, v] of Object.entries(d)) { if (!TRAITS[k] || !v) continue; const id = k + ':' + v; if (!bag.has(id)) bag.set(id, { trait: k, value: v, n: 0, w: 0, sum: 0, sq: 0, best: null }); const b = bag.get(id); b.n++; b.w += w; b.sum += w * s.score; b.sq += s.score ** 2; if (!b.best || s.score > b.best.score) b.best = { score: s.score, title: s.post.title, id: s.post.id } }
  }
  return [...bag.values()].map((b) => {
    const est = b.sum / (b.w + 2.5), mean = b.sum / b.w, se = b.n > 1 ? Math.sqrt(Math.max(0.05, b.sq / b.n - mean ** 2) / b.n) : 1
    return { trait: b.trait, value: b.value, name: traitName(b.trait, b.value), n: b.n, lift: Math.round(2 ** est * 100) / 100, sure: b.n >= 6 && Math.abs(mean) > 1.3 * se ? 'strong' : b.n >= 3 && Math.abs(mean) > 0.8 * se ? 'likely' : 'early', best: b.best?.title }
  }).sort((a, b) => Math.abs(Math.log2(b.lift)) - Math.abs(Math.log2(a.lift)))
}

// When to post. Starts from common evening and lunch habits, then this profile's own results take over.
const PRIOR = (day, h) => (h >= 18 && h <= 20 ? 0.32 : h >= 12 && h <= 13 ? 0.2 : h === 21 || h === 17 ? 0.16 : h >= 7 && h <= 9 ? 0.08 : h < 7 || h > 22 ? -0.6 : 0) + (day === 0 || day === 6 ? -0.06 : 0)
export function bestTimes(posts, { now = Date.now(), taken = [], count = 3 } = {}) {
  const s = scorePosts(posts, now).filter((x) => !x.young && x.post.postedAt).map((x) => { const d = new Date(x.post.postedAt); return { day: d.getDay(), h: d.getHours() + d.getMinutes() / 60, score: x.score } }), avg = s.reduce((a, x) => a + x.score, 0) / (s.length || 1)
  for (const x of s) x.score -= avg
  const at = (day, h) => { let sum = 0, w = 3; for (const x of s) { const dh = Math.min(Math.abs(x.h - h), 24 - Math.abs(x.h - h)), k = Math.exp(-((dh / 1.6) ** 2)) * (x.day === day ? 1 : (day % 6 === 0) === (x.day % 6 === 0) ? 0.45 : 0.15); sum += k * x.score; w += k } return sum / w + PRIOR(day, h) * (3 / w) }
  const out = [], busy = new Set(taken.map((t) => new Date(t).toDateString()))
  for (let i = 0; i < 9; i++) { const d = new Date(now + i * DAY); if (busy.has(d.toDateString())) continue; let best = null; for (let h = 7; h <= 22; h++) { const t = new Date(d); t.setHours(h, 0, 0, 0); if (t.getTime() < now + 45 * 6e4) continue; const v = at(t.getDay(), h); if (!best || v > best.v) best = { at: t.getTime(), v } } if (best) out.push({ ...best, v: best.v - i * 0.025 }) }
  const grid = Array.from({ length: 7 }, (_, d) => Array.from({ length: 24 }, (_, h) => Math.round(at(d, h) * 100) / 100))
  return { slots: out.sort((a, b) => b.v - a.v).slice(0, count).sort((a, b) => a.at - b.at).map(({ at }) => at), own: s.length, basis: s.length >= 8 ? 'yours' : s.length >= 3 ? 'mixed' : 'general', grid }
}

const pct = (x) => (x == null ? '' : Math.round(x * 100) + '%')
export function digest(projectId, stage) {
  const posts = list('post', projectId), scored = scorePosts(posts).sort((a, b) => b.score - a.score), pats = patterns(posts), rules = list('rule', projectId).filter((r) => r.status !== 'retired' && (!stage || !r.stage || stage.includes(r.stage)))
  const line = (s) => `- "${s.post.title}" (${s.post.metrics.views} views, ${s.times.toFixed(1)}x the median${s.post.metrics.reach && s.post.metrics.shares != null ? `, sent by ${pct(s.post.metrics.shares / s.post.metrics.reach)}` : ''}${s.post.metrics.watch ? `, ${s.post.metrics.watch.toFixed(0)} s watched` : ''}${s.young ? ', still growing' : ''}) ${Object.entries(s.post.dna || {}).map(([k, v]) => traitName(k, v)).join(', ')}`
  const parts = []
  if (rules.length) parts.push(`## Rules this profile has learned (follow them)\n${rules.sort((a, b) => (b.source === 'you') - (a.source === 'you')).slice(0, 24).map((r) => `- ${r.side === 'avoid' ? 'Avoid: ' : ''}${r.text}${r.source === 'you' ? ' (the owner said so)' : ''}`).join('\n')}`)
  if (scored.length) parts.push(`## Results so far\nBest:\n${scored.slice(0, 5).map(line).join('\n')}${scored.length > 6 ? `\nWeakest:\n${scored.slice(-3).map(line).join('\n')}` : ''}`)
  const p = pats.filter((x) => Math.abs(Math.log2(x.lift)) > 0.12).slice(0, 10); if (p.length) parts.push(`## Patterns (against this profile's own middle)\n${p.map((x) => `- ${TRAITS[x.trait].name}: ${x.name}, ${x.lift}x over ${x.n} reel${x.n > 1 ? 's' : ''} (${{ early: 'early hint', likely: 'likely', strong: 'solid' }[x.sure]})`).join('\n')}`)
  return parts.join('\n\n') || 'No results or rules yet for this profile. Use judgement and general craft.'
}
// Chips offered when starting a new reel.
export function reuse(projectId) {
  const pats = patterns(list('post', projectId)).filter((p) => p.lift > 1.08 && p.trait !== 'length').slice(0, 6).map((p) => ({ id: p.trait + ':' + p.value, kind: 'result', text: `${TRAITS[p.trait].name}: ${p.name}`, why: `${p.lift}x your usual, ${p.n} reel${p.n > 1 ? 's' : ''}`, sure: p.sure }))
  const rules = list('rule', projectId).filter((r) => r.status !== 'retired' && r.side !== 'avoid' && r.pinned).map((r) => ({ id: r.id, kind: 'rule', text: r.text, why: r.source === 'you' ? 'You asked for this' : 'From your playbook', sure: 'likely' }))
  return [...rules, ...pats]
}
export function insights(projectId) {
  need('project', projectId); const posts = list('post', projectId), taken = list('reel', projectId).map((r) => r.publish?.when).filter((t) => t > Date.now())
  return { patterns: patterns(posts), posts: scorePosts(posts).map((s) => ({ id: s.post.id, score: Math.round(s.score * 100) / 100, times: Math.round(s.times * 100) / 100, young: s.young, parts: s.parts })), times: bestTimes(posts, { taken }), reuse: reuse(projectId) }
}
