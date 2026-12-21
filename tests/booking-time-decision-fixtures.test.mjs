import test from 'node:test'
import assert from 'node:assert/strict'
import {bookingCreationFee,bookingDraftDetails,bookingFollowUpUpdate,bookingNoteFields,bookingPerformanceTime}
 from '../lib/administration/booking-performance-time.ts'

test('artist timetable roundtrips exact timezone offsets and still uses supported calendar years',()=>{
 for(const [local,utc] of [
  ['2028-02-29T23:59:59.000007-01:30','2028-03-01T01:29:59.000007Z'],
  ['2027-01-01T00:01+01:00','2026-12-31T23:01:00.000Z'],
  ['0001-01-01T00:00Z','0001-01-01T00:00:00.000Z'],
  ['9999-12-31T23:59:59.999999Z','9999-12-31T23:59:59.999999Z'],
  ['0001-01-01T00:00+01:00',undefined],
  ['9999-12-31T23:59-01:00',undefined],
  ['2027-02-29T10:00+01:00',undefined],
  ['2027-10-31T02:30',undefined],
  [' ',null],
 ]) assert.equal(bookingPerformanceTime(local),utc,local)
})

test('an unchanged timed booking is not rewritten or rounded, while clearing it remains explicit',()=>{
 const now=Date.parse('2026-12-21T11:00:00Z')
 const prior='2026-12-21T12:00:39.123457+01:00'
 assert.deepEqual(bookingFollowUpUpdate('2026-12-21T11:00',prior,now,false),{})
 assert.deepEqual(bookingFollowUpUpdate(null,prior,now,false),{})
 assert.deepEqual(bookingFollowUpUpdate(' ',null,now,false),{})
 assert.deepEqual(bookingFollowUpUpdate(' ',prior,now,false),{follow_up_at:null})
 assert.deepEqual(bookingFollowUpUpdate(null,prior,now,true),{follow_up_at:null})
 assert.equal(bookingFollowUpUpdate('2026-12-21T10:58',prior,now,false),undefined)
 assert.equal(bookingFollowUpUpdate('2026-02-30T12:00',prior,now,false),undefined)
 assert.equal(bookingFollowUpUpdate(new File(['fixture'],'booking.txt'),prior,now,false),undefined)
 assert.deepEqual(bookingFollowUpUpdate('2026-12-21T10:59',prior,now,false),{follow_up_at:'2026-12-21T10:59:00.000Z'})
})

test('draft edits preserve omitted notes and apply complete compatible money and time values',()=>{
 const fields={agency_contact_id:'ABCDEFAB-0000-4000-8000-000000000001',performance_at:'2027-02-28T17:20+01:00',
  fee_amount:'999999999.00',booking_revision:'2026-12-21T01:02:03.123456Z'}
 const form=new FormData()
 for(const [key,value] of Object.entries(fields))form.set(key,value)
 assert.deepEqual(bookingDraftDetails(form),{revision:fields.booking_revision,values:{
  agency_contact_id:fields.agency_contact_id.toLowerCase(),performance_at:'2027-02-28T16:20:00.000Z',fee_amount:999999999,
 }})
 form.set('fee_amount','999999999.01')
 assert.equal(bookingDraftDetails(form),undefined)
 form.set('fee_amount','')
 form.set('agency_contact_id',new File(['fixture'],'assignment.txt'))
 assert.equal(bookingDraftDetails(form),undefined)
 assert.deepEqual(bookingNoteFields(form),{})
 form.set('rider_notes','  Soundcheck  ')
 form.set('internal_notes',' ')
 assert.deepEqual(bookingNoteFields(form),{rider_notes:'Soundcheck',internal_notes:null})
 form.append('internal_notes','second answer')
 assert.equal(bookingNoteFields(form),null)
 for(const [input,expected] of [[null,null],[' ',null],['0.01',0.01],['0.001',undefined],['not set',undefined]])
  assert.equal(bookingCreationFee(input),expected)
})
