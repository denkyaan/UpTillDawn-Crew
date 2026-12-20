import assert from 'node:assert/strict'
import test from 'node:test'
import {belgianCalendarDay,operationalClock} from '../lib/events/operational-clock.ts'

test('operational schedule displays venue time in all supported languages for winter and summer',()=>{
 for(const locale of ['nl','fr','en','de']){
  assert.match(operationalClock('2034-01-02T10:00:00Z',locale),/11:00:00/)
  assert.match(operationalClock(new Date('2034-07-02T10:00:00Z'),locale),/12:00:00/)
  assert.match(operationalClock(Date.parse('2034-01-02T18:00:00Z'),locale),/19:00:00/)
  assert.equal(operationalClock('invalid',locale),'—')
  assert.equal(operationalClock(NaN,locale),'—')
 }
})

test('the operational day follows Belgian midnight, including summer and year rollover',()=>{
 for(const [instant,day] of [
  ['2026-03-29T21:59:59Z','2026-03-29'],['2026-03-29T22:00:00Z','2026-03-30'],
  ['2026-10-25T22:59:59Z','2026-10-25'],['2026-10-25T23:00:00Z','2026-10-26'],
  ['2026-12-31T22:59:59Z','2026-12-31'],['2026-12-31T23:00:00Z','2027-01-01'],
 ])assert.equal(belgianCalendarDay(new Date(instant)),day)
})
