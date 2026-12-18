import test from 'node:test'
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'


test('mobile navigation follows operational role and active shift context', async () => {
  const [policy, nav] = await Promise.all([
    readFile(new URL('../lib/mobile-navigation-policy.ts', import.meta.url), 'utf8'),
    readFile(new URL('../components/layout/mobile-nav.tsx', import.meta.url), 'utf8'),
  ])
  assert.match(policy, /\['events','briefing','shifts','workplaces'\]/)
  assert.match(policy, /\['work-hours','shifts','workplaces','help'\]/)
  assert.match(policy, /\['work-hours','shifts','briefing','tasks'\]/)
  assert.match(nav, /ASSIGNED_EVENT_KEYS=\["events","briefings","workplaces"\]/)
  assert.match(nav, /RESPONSIBLE_ASSIGNED_EVENT_KEYS=\["events","briefings","workplaces","inventory"\]/)
})
