import assert from 'node:assert/strict'
import test from 'node:test'
import {operationalClock} from '../lib/events/operational-clock.ts'

test('operational schedule displays venue time in all supported languages for winter and summer',()=>{
 for(const locale of ['nl','fr','en','de']){
  assert.match(operationalClock('2034-01-02T10:00:00Z',locale),/11:00:00/)
  assert.match(operationalClock(new Date('2034-07-02T10:00:00Z'),locale),/12:00:00/)
  assert.match(operationalClock(Date.parse('2034-01-02T18:00:00Z'),locale),/19:00:00/)
  assert.equal(operationalClock('invalid',locale),'—')
  assert.equal(operationalClock(NaN,locale),'—')
 }
})
