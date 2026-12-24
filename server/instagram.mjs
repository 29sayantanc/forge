// Reads the owner's own profile and reel numbers. Read-only: Forge never posts.
import { get, put, edit, list, need, uid } from './store.mjs'
const G = 'https://graph.instagram.com/v27.0'
async function call(p, q, token) {
  const r = await fetch(`${G}${p}?${new URLSearchParams(q)}`, { headers: { authorization: `Bearer ${token}` }, signal: AbortSignal.timeout(20e3) }), j = await r.json().catch(() => ({}))
  if (!r.ok || j.error) { const e = new Error(j.error?.code === 190 ? 'Instagram says this token has expired or is not valid. Make a new one and paste it again.' : `Instagram: ${j.error?.message || r.status}`); e.code = j.error?.code; throw e }
  return j
}
export async function connect(projectId, token) {
  token = String(token || '').trim(); if (token.length < 40) throw new Error('That does not look like an Instagram access token.')
  const me = await call('/me', { fields: 'user_id,username,name,account_type,profile_picture_url,followers_count,media_count' }, token)
  put('secret', { id: 'ig-' + projectId, token, at: Date.now() })
  edit('project', projectId, (p) => { p.instagram = { connected: true, id: me.user_id, username: me.username, name: me.name, followers: me.followers_count, posts: me.media_count, picture: me.profile_picture_url, expires: Date.now() + 60 * 864e5 }; p.handle ||= '@' + me.username })
  return sync(projectId)
}
export function disconnect(projectId) { put('secret', { id: 'ig-' + projectId, token: '', at: Date.now() }); edit('project', projectId, (p) => { p.instagram = null }) }

const METRICS = ['views', 'reach', 'likes', 'comments', 'saved', 'shares', 'ig_reels_avg_watch_time', 'reels_skip_rate']
async function insights(id, token) {
  const read = (j) => Object.fromEntries(j.data.map((d) => [d.name, d.values?.[0]?.value ?? d.total_value?.value]))
  try { return read(await call(`/${id}/insights`, { metric: METRICS.join(',') }, token)) } catch (e) { if (e.code === 190) throw e }
  // One unsupported metric fails the whole request, so ask one by one.
  const out = {}; await Promise.all(METRICS.map(async (m) => { try { Object.assign(out, read(await call(`/${id}/insights`, { metric: m }, token))) } catch {} })); return out
}
export async function sync(projectId) {
  const token = get('secret', 'ig-' + projectId)?.token; if (!token) throw new Error('Connect Instagram first.')
  const me = await call('/me', { fields: 'user_id,username,followers_count,media_count,profile_picture_url' }, token)
  let media = [], page = await call(`/${me.user_id}/media`, { fields: 'id,caption,media_type,media_product_type,permalink,thumbnail_url,timestamp', limit: '50' }, token)
  media.push(...page.data); if (page.paging?.cursors?.after && media.length === 50) { page = await call(`/${me.user_id}/media`, { fields: 'id,caption,media_type,media_product_type,permalink,thumbnail_url,timestamp', limit: '50', after: page.paging.cursors.after }, token); media.push(...page.data) }
  const reels = media.filter((m) => m.media_product_type === 'REELS'), have = new Map(list('post', projectId).filter((p) => p.mediaId).map((p) => [p.mediaId, p]))
  for (let i = 0; i < reels.length; i += 6) await Promise.all(reels.slice(i, i + 6).map(async (m) => {
    const x = await insights(m.id, token), old = have.get(m.id) || list('post', projectId).find((p) => p.permalink && p.permalink === m.permalink), post = old || { id: uid('p'), projectId, dna: {} }
    Object.assign(post, { mediaId: m.id, title: post.title || (m.caption || 'Reel').split('\n')[0].slice(0, 90), caption: m.caption || '', permalink: m.permalink, thumb: m.thumbnail_url, postedAt: Date.parse(m.timestamp), source: 'instagram', syncedAt: Date.now(),
      metrics: { ...post.metrics, ...Object.fromEntries(Object.entries({ views: x.views, reach: x.reach, likes: x.likes, comments: x.comments, saves: x.saved, shares: x.shares, watch: x.ig_reels_avg_watch_time != null ? x.ig_reels_avg_watch_time / 1000 : undefined, skip: x.reels_skip_rate }).filter(([, v]) => v != null)) } })
    put('post', post)
  }))
  edit('project', projectId, (p) => { p.instagram = { ...p.instagram, connected: true, username: me.username, followers: me.followers_count, posts: me.media_count, picture: me.profile_picture_url, syncedAt: Date.now() }; p.history = [...(p.history || []).filter((h) => Date.now() - h.at < 400 * 864e5), { at: Date.now(), followers: me.followers_count }].slice(-400) })
  return { reels: reels.length }
}
