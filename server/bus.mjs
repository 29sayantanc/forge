import { EventEmitter } from 'node:events'
export const bus = new EventEmitter(); bus.setMaxListeners(100)
export const emit = (type, data) => bus.emit('push', { type, ...data })
export class Gate { // counting semaphore with a live limit
  constructor(limit) { this.limit = limit; this.n = 0; this.q = [] }
  get max() { return Math.max(1, typeof this.limit === 'function' ? this.limit() : this.limit) }
  async run(fn, { signal, onWait } = {}) {
    if (this.n >= this.max) { onWait?.(); await new Promise((ok, no) => { const e = { ok }; this.q.push(e); signal?.addEventListener('abort', () => { const i = this.q.indexOf(e); if (i >= 0) { this.q.splice(i, 1); no(signal.reason || new Error('Stopped')) } }, { once: true }) }) } else this.n++
    try { return await fn() } finally { this.n--; this.next() }
  }
  next() { while (this.q.length && this.n < this.max) { this.n++; this.q.shift().ok() } } // the slot is taken here, so nobody else can slip in first
}

// Runs work for one key strictly one after another, in the order it was asked for. A failure does not hold up the next.
export class Turns {
  last = new Map()
  take(key, fn) { const p = (this.last.get(key) || Promise.resolve()).then(fn, fn), done = () => { if (this.last.get(key) === p) this.last.delete(key) }; this.last.set(key, p); p.then(done, done); return p }
}
// What the owner reads when something fails. Programming errors go to the log, not to the screen.
export function plain(e) {
  if (/fetch failed|ECONNREFUSED|ECONNRESET/.test(`${e?.message} ${e?.cause?.code}`)) return 'A program Forge needs is not answering. Settings shows which one.'
  if (e instanceof TypeError || e instanceof ReferenceError || e instanceof RangeError || e instanceof SyntaxError) { console.error(e); return 'Something went wrong inside Forge. Try again. If it keeps happening, the Forge window shows the details.' }
  return e?.message || String(e)
}
