import test from 'node:test'
import assert from 'node:assert/strict'
import {bookingCommunicationPage,bookingCommunicationPageLink} from '../lib/administration/booking-communication-pages.ts'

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
