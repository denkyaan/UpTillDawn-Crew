import test from 'node:test'
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'

test('service levels cover availability latency sync and push', async () => {
  const source = await readFile(new URL('../lib/service-levels.ts', import.meta.url), 'utf8')
  for (const metric of ['availability','api-latency','sync-success','push-delivery']) assert.ok(source.includes(`'${metric}'`))
  assert.match(source, /observed <= objective\.target/)
  assert.match(source, /observed >= objective\.target/)
})
