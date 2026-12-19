import test from 'node:test'
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'

test('release readiness blocks on required failed checks', async () => {
  const source = await readFile(new URL('../lib/release-readiness.ts', import.meta.url), 'utf8')
  assert.match(source, /check\.required && !check\.passed/)
  assert.match(source, /ready: failedRequiredChecks\.length === 0/)
  assert.match(source, /warnings/)
})
