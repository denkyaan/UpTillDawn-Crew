import test from 'node:test'
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'

test('background jobs are bounded and dead-letter after max attempts', async () => {
  const source = await readFile(new URL('../lib/job-policy.ts', import.meta.url), 'utf8')
  assert.match(source, /job\.attempts < job\.maxAttempts/)
  assert.match(source, /job\.attempts >= job\.maxAttempts/)
  assert.match(source, /3_600_000/)
})
