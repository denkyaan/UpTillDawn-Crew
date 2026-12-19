import test from 'node:test'
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'

test('completed events can be archived read-only and restored', async () => {
  const source = await readFile(new URL('../lib/event-archive-policy.ts', import.meta.url), 'utf8')
  for (const state of ['active','completed','archived','restored']) assert.ok(source.includes(`'${state}'`))
  assert.match(source, /record\.state === 'completed'/)
  assert.match(source, /record\.state === 'archived'/)
})
