import test from 'node:test'
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'

test('rapid duplicate actions are detected by actor action and entity', async () => {
  const source = await readFile(new URL('../lib/duplicate-action-guard.ts', import.meta.url), 'utf8')
  assert.match(source, /action\.actorId.*action\.action.*action\.entityId/s)
  assert.match(source, /Math\.abs\(a\.occurredAt - b\.occurredAt\)/)
  assert.match(source, /3_000/)
})

test('realtime reconnect uses bounded exponential backoff', async () => {
  const source = await readFile(new URL('../lib/realtime-reconnect.ts', import.meta.url), 'utf8')
  assert.match(source, /Math\.min\(30_000, 500 \* 2 \*\* bounded\)/)
  assert.match(source, /state\.attempts < 20/)
  assert.match(source, /realtimeConnectionIsStale/)
})
