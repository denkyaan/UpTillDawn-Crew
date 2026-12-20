import test from 'node:test'
import assert from 'node:assert/strict'
import {bookingCreationFee as creationFee,bookingFollowUpUpdate as followUp,bookingPerformanceTime as time} from '../lib/administration/booking-performance-time.ts'

test('artist performance time requires an explicit timezone and distinguishes repeated local hours',()=>{
 assert.equal(time(''),null)
 assert.equal(time('2030-07-12T21:30+02:00'),'2030-07-12T19:30:00.000Z')
 assert.equal(time('2030-01-12T20:30:00.000Z'),'2030-01-12T20:30:00.000Z')
 assert.equal(time('2030-10-27T02:30+02:00'),'2030-10-27T00:30:00.000Z')
 assert.equal(time('2030-10-27T02:30+01:00'),'2030-10-27T01:30:00.000Z')
 for(const value of ['2030-07-12T21:30','2030-02-31T18:00Z','2030-08-01T24:00Z','junk'])
  assert.equal(time(value),undefined,value)
})

test('artist follow-up keeps an existing exact instant without introducing a past or invalid date',()=>{
 const now=Date.parse('2030-07-12T12:00:00Z')
 const saved='2029-01-08T19:34:12.123456+00:00'
 assert.deepEqual(followUp('2029-01-08T19:34',saved,now,false),{})
 assert.deepEqual(followUp(null,saved,now,false),{})
 assert.deepEqual(followUp('',saved,now,false),{follow_up_at:null})
 assert.deepEqual(followUp('2029-01-08T19:34',saved,now,true),{follow_up_at:null})
 assert.deepEqual(followUp('2030-07-12T12:05',saved,now,false),{follow_up_at:'2030-07-12T12:05:00.000Z'})
 for(const value of ['2029-01-08T19:35','2031-02-31T12:15','2031-01-01T12:15Z'])
  assert.equal(followUp(value,saved,now,false),undefined,value)
})

test('artist fees keep zero distinct from a missing amount and reject sub-cent or out-of-range values',()=>{
 for(const [value,expected] of [
  [null,null],['  ',null],['0.00',0],['0.01',0.01],[' 25.50 ',25.50],['999999999.00',999999999],
  ['999999999.01',undefined],['0.001',undefined],['1e2',undefined],['0x20',undefined],
  ['-0.01',undefined],[new File(['125.50'],'fee.txt'),undefined],
 ])assert.equal(creationFee(value),expected,String(value))
})
