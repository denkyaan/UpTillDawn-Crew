import test from 'node:test'
import assert from 'node:assert/strict'
import {bookingCommunicationPage,bookingCommunicationPageLink,readBookingCommunicationPage} from '../lib/administration/booking-communication-pages.ts'

test('communication paging rejects invalid and unbounded offsets',()=>{
 for(const value of [undefined,0,[],['2'],'-1','1e2',' 4','10001','100000','wrong'])
  assert.equal(bookingCommunicationPage(value),1)
 assert.equal(bookingCommunicationPage('2'),2)
 assert.equal(bookingCommunicationPage('10000'),10000)
})
test('communication page links retain Admin event and booking context and return to the same Office route',()=>{
 const admin='/events/fixture/command?artists=booking&booking=fixture'
 const office='/portals/administration/modules/artists/fixture'
 assert.equal(bookingCommunicationPageLink(admin,2),admin+'&historyPage=2#booking-communication')
 assert.equal(bookingCommunicationPageLink(admin+'&historyPage=3#old',1),admin+'#booking-communication')
 assert.equal(bookingCommunicationPageLink(office,2),office+'?historyPage=2#booking-communication')
 assert.equal(bookingCommunicationPageLink(office+'?historyPage=2',1),office+'#booking-communication')
})

test('communication history keeps only complete, unique rows on the requested booking',()=>{
 const booking='0a000000-0000-4000-8000-000000000001'
 const row={id:'0a000000-0000-4000-8000-000000000002',booking_id:booking,kind:'reply_received',
  details:'Confirmed fixture booking note',actor_id:'0a000000-0000-4000-8000-000000000003',created_at:'2035-07-12T13:00:00Z'}
 assert.deepEqual(readBookingCommunicationPage([],booking),[])
 assert.deepEqual(readBookingCommunicationPage([row],booking.toUpperCase()),[row])
 for(const response of [null,{},[null],['invalid'],[row,null],[row,{...row,id:row.id.toUpperCase()}],
  Array(52).fill(row),[{...row,id:'bad'}],[{...row,booking_id:row.actor_id}],[{...row,booking_id:null}],
  [{...row,kind:'bad'}],[{...row,details:null}],[{...row,actor_id:''}],[{...row,created_at:'yesterday'}]])
  assert.equal(readBookingCommunicationPage(response,booking),null)
})
