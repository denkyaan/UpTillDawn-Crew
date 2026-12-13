import test from 'node:test'
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { emergencyInformationIsUsable, emergencyCacheKey } from '../lib/emergency-mode.ts'

test('inventory foundation tracks operational conditions and stock', async () => {
  const source = await readFile(new URL('../lib/inventory.ts', import.meta.url), 'utf8')
  for (const status of ['available','issued','damaged','missing','returned']) assert.ok(source.includes(`'${status}'`))
  assert.match(source, /availableQuantity \/ item\.totalQuantity <= 0\.2/)
  assert.match(source, /item\.availableQuantity >= quantity/)
})

test('transport foundation prevents silent capacity overflow', async () => {
  const source = await readFile(new URL('../lib/transport.ts', import.meta.url), 'utf8')
  assert.match(source, /Math\.max\(0, vehicle\.capacity - occupied\)/)
  assert.match(source, /passengerUserIds\.length > Math\.max\(0, vehicle\.capacity\)/)
})

test('document access supports role audiences and offline critical documents', async () => {
  const source = await readFile(new URL('../lib/document-access.ts', import.meta.url), 'utf8')
  for (const kind of ['briefing','safety','map','procedure','permit','technical','crew']) assert.ok(source.includes(`'${kind}'`))
  assert.match(source, /offlineCritical === true/)
})

test('emergency mode requires minimum offline-safe event information', () => {
  const valid={eventName:'Event',eventAddress:'Venue',emergencyNumber:'112',updatedAt:0}
  assert.equal(emergencyInformationIsUsable(valid),true)
  for(const field of ['eventName','eventAddress','emergencyNumber'])
    assert.equal(emergencyInformationIsUsable({...valid,[field]:' '}),false)
  assert.equal(emergencyInformationIsUsable({...valid,emergencyNumber:'112 of 101'}),false)
  assert.equal(emergencyCacheKey('event-id'),'uptilldawn:emergency:event-id')
})
