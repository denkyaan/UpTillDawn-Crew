import test from 'node:test'
import assert from 'node:assert/strict'
import {bookingPerformanceTime as time} from '../lib/administration/booking-performance-time.ts'

test('artist performance time requires an explicit timezone and distinguishes repeated local hours',()=>{
 assert.equal(time(''),null)
 assert.equal(time('2030-07-12T21:30+02:00'),'2030-07-12T19:30:00.000Z')
 assert.equal(time('2030-01-12T20:30:00.000Z'),'2030-01-12T20:30:00.000Z')
 assert.equal(time('2030-10-27T02:30+02:00'),'2030-10-27T00:30:00.000Z')
 assert.equal(time('2030-10-27T02:30+01:00'),'2030-10-27T01:30:00.000Z')
 for(const value of ['2030-07-12T21:30','2030-02-31T18:00Z','2030-08-01T24:00Z','junk'])
  assert.equal(time(value),undefined,value)
})
