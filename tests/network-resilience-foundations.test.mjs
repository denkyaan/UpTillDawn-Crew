import test from 'node:test'
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'

test('request classes have explicit bounded timeout budgets', async () => {
  const source = await readFile(new URL('../lib/request-timeout-policy.ts', import.meta.url), 'utf8')
  for (const value of ['interactive','mutation','search','export','background']) assert.ok(source.includes(`${value}:`) || source.includes(`'${value}'`))
  assert.match(source, /requestTimeoutMs\(requestClass\)/)
})

test('optimistic UI only applies when rollback is available', async () => {
  const source = await readFile(new URL('../lib/optimistic-update-policy.ts', import.meta.url), 'utf8')
  assert.match(source, /update\.rollbackAvailable && !update\.serverConfirmed && !update\.failed/)
  assert.match(source, /update\.failed && update\.rollbackAvailable/)
})
