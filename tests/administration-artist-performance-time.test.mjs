import test from 'node:test'
import assert from 'node:assert/strict'
import {bookingDraftDetails as draft,bookingCreationFee as creationFee,bookingFollowUpUpdate as followUp,bookingNoteFields as notes,bookingPerformanceTime as time} from '../lib/administration/booking-performance-time.ts'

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

test('draft edit and creation share the exact fee bound; an agency uses the canonical UUID',()=>{
 const agency='abcdefab-0000-4000-8000-000000000003'
 const revision='2026-03-01T10:00:00.123456+00:00'
 const form=(fee,performance='',id=agency.toUpperCase())=>{
  const result=new FormData()
  for(const [key,value] of Object.entries({agency_contact_id:id,performance_at:performance,fee_amount:fee,booking_revision:revision}))
   result.set(key,value)
  return result
 }
 assert.equal(draft(new FormData()),null)
 assert.deepEqual(draft(form('0.00','2027-07-14T20:30:00+02:00')),{
  revision,values:{agency_contact_id:agency,performance_at:'2027-07-14T18:30:00.000Z',fee_amount:0},
 })
 assert.deepEqual(draft(form('','', '')),{revision,values:{agency_contact_id:null,performance_at:null,fee_amount:null}})
 assert.equal(draft(form('999999999.00')).values.fee_amount,999999999)
 for(const fee of ['999999999.01','0.001','1e2',new File(['8.00'],'fee.txt')])assert.equal(draft(form(fee)),undefined)
 assert.equal(draft(form('15.00','2026-02-29T12:00Z')),undefined)
 assert.equal(draft(form('15.00','','not-an-agency')),undefined)
 const repeated=form('15.00')
 repeated.append('fee_amount','20.00')
 assert.equal(draft(repeated),undefined)
 repeated.delete('performance_at')
 assert.equal(draft(repeated),undefined)
})

test('booking notes require single text values and cap each normalized note independently',()=>{
 const form=new FormData()
 assert.deepEqual(notes(form),{})
 form.set('rider_notes','  '+ 'x'.repeat(5000)+'  ')
 form.set('internal_notes','  Witness confirmed.  ')
 assert.deepEqual(notes(form),{rider_notes:'x'.repeat(5000),internal_notes:'Witness confirmed.'})
 form.set('rider_notes','x'.repeat(5001))
 assert.equal(notes(form),null)
 form.set('rider_notes',' ')
 assert.deepEqual(notes(form),{rider_notes:null,internal_notes:'Witness confirmed.'})
 form.append('internal_notes','Another note')
 assert.equal(notes(form),null)
})

test('Original booking draft preserves database precision and refuses offset conversion outside the supported calendar',()=>{
 for(const [value,current] of [
  ['2030-07-12T21:30:01.123456+02:00','2030-07-12T19:30:01.123456Z'],
  ['2030-07-12T21:30:01.0012+02:00','2030-07-12T19:30:01.0012Z'],
  ['2030-07-12T21:30:01.12+02:00','2030-07-12T19:30:01.120Z'],
 ]){
  assert.equal(time(value),current)
  const form=new FormData()
  for(const [key,field] of Object.entries({agency_contact_id:'',performance_at:value,fee_amount:'0',booking_revision:'2026-03-01T10:00:00.123456Z'}))form.set(key,field)
  assert.equal(draft(form)?.values.performance_at,current)
  assert.deepEqual(followUp(current.slice(0,16),current,Date.parse('2030-01-01T00:00:00Z'),false),{})
 }
 for(const value of ['0000-01-01T13:00Z','0001-01-01T00:15+01:00','9999-12-31T23:45-01:00','2030-02-29T21:30Z']){
  assert.equal(time(value),undefined,value)
 }
})
