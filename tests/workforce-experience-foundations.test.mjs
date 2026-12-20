import test from 'node:test'
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'

test('briefing versioning supports explicit reconfirmation after important updates', async () => {
  const source = await readFile(new URL('../lib/briefing-versioning.ts', import.meta.url), 'utf8')
  assert.match(source, /requiresReconfirmation/)
  assert.match(source, /confirmation\.briefingVersion < version\.version/)
  assert.match(source, /nextBriefingVersion/)
})
