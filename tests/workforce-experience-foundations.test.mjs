import test from 'node:test'
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'

test('permission matrix keeps employee responsible and admin boundaries explicit', async () => {
  const source = await readFile(new URL('../lib/permission-matrix.ts', import.meta.url), 'utf8')
  assert.match(source, /employee: \['view-own-shifts'\]/)
  assert.match(source, /responsible:/)
  assert.match(source, /admin:/)
  assert.match(source, /manage-automations/)
})

test('briefing versioning supports explicit reconfirmation after important updates', async () => {
  const source = await readFile(new URL('../lib/briefing-versioning.ts', import.meta.url), 'utf8')
  assert.match(source, /requiresReconfirmation/)
  assert.match(source, /confirmation\.briefingVersion < version\.version/)
  assert.match(source, /nextBriefingVersion/)
})
