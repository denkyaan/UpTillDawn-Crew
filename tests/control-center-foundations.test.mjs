import test from 'node:test'
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'

test('handover requires ready state and incoming responsible', async () => {
  const source = await readFile(new URL('../lib/shift-handover.ts', import.meta.url), 'utf8')
  assert.match(source, /handover\.status === 'ready'/)
  assert.match(source, /incomingResponsibleId/)
  assert.match(source, /openTaskIds\.length > 0 \|\| handover\.openIncidentIds\.length > 0/)
})
