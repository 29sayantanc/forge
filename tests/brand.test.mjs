import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import { DEFAULT_BRAND } from '../server/brand.mjs'
test('the stage and the server start from the same brand', () => {
  const src = fs.readFileSync(new URL('../runtime/brand.js', import.meta.url), 'utf8'), body = src.match(/export const DEFAULT_BRAND = (\{[\s\S]*?\n\})/)[1]
  assert.deepEqual(new Function(`return ${body}`)(), DEFAULT_BRAND)
})
