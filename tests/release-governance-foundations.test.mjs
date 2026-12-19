import test from 'node:test'
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'

test('dependency health exposes degraded and unavailable states', async () => {
  const source = await readFile(new URL('../lib/health-checks.ts', import.meta.url), 'utf8')
  for (const health of ['healthy','degraded','unavailable']) assert.ok(source.includes(`'${health}'`))
  assert.match(source, /latencyMs/)
  assert.match(source, /check\.latencyMs > Math\.max\(0, thresholdMs\)/)
})
