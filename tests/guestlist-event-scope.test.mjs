import test from 'node:test'
import assert from 'node:assert/strict'
import {guestlistRequestedEvent,observeGuestlistAssignments,observeGuestlistEvents,observeGuestlistShifts} from '../lib/events/guestlist-event-scope.ts'

const id='41c1d478-d738-4648-8824-f9ccf21ca701', other='d4e22682-f91f-4d6e-85ea-677123ef9161'
const start='2026-01-01T10:00:00Z',end='2026-01-01T11:00:00Z'
const event={id,name:'Synthetic event',status:'draft',start_at:start,end_at:end}
const shift={event_id:id,scheduled_start:start,scheduled_end:end,status:'confirmed',response_status:'accepted'}
const read=data=>({data,error:null})

test('incomplete guestlist catalogues are unavailable, not an empty or alternate event',()=>{
 assert.deepEqual(observeGuestlistEvents(read([])),[])
 assert.deepEqual(observeGuestlistEvents(read([event]),new Set([id])),[event])
 assert.deepEqual(observeGuestlistEvents(read([{...event,id:id.toUpperCase()}])),[event])
 for(const data of [[event,null],[event,{...event,id:id.toUpperCase()}],[{...event,end_at:'no'}],
  [{...event,end_at:'2026-01-01T09:00:00Z'}],[{...event,status:'archived'}],[{...event,name:' '}],{id},null]){
  assert.equal(observeGuestlistEvents(read(data)),null)
 }
 assert.equal(observeGuestlistEvents({data:[event],error:{code:'PGRST000'}}),null)
 assert.equal(observeGuestlistEvents(null),null)
 assert.equal(observeGuestlistEvents(read([event,{...event,id:other}]),new Set([id])),null)
})

test('partial membership or malformed and reversed shift data cannot establish guestlist scope',()=>{
 assert.deepEqual(observeGuestlistAssignments(read([{event_id:id.toUpperCase()},{event_id:id}])),[{event_id:id},{event_id:id}])
 assert.equal(observeGuestlistAssignments(read([{event_id:id},null])),null)
 assert.equal(observeGuestlistAssignments(read([{event_id:'other'}])),null)
 assert.equal(observeGuestlistAssignments({data:[],error:'unavailable'}),null)
 assert.deepEqual(observeGuestlistShifts(read([shift,shift])),[shift,shift])
 for(const bad of [false,null,[],{...shift,scheduled_start:'bad'}, {...shift,scheduled_start:end,scheduled_end:start},
  {...shift,status:''},{...shift,response_status:undefined},{...shift,event_id:99}])
  assert.equal(observeGuestlistShifts(read([shift,bad])),null)
 assert.equal(guestlistRequestedEvent(id.toUpperCase()),id)
 for(const bad of [null,undefined,[id],' '+id,'/guestlist'])assert.equal(guestlistRequestedEvent(bad),null)
})

test('guestlist data requires real calendar dates and orders shift endpoints at database precision',()=>{
 const malformed='2026-02-29T10:00:00Z'
 const first='2028-02-29T10:00:00.000001+01:00',last='2028-02-29T09:00:00.000002Z'
 assert.equal(observeGuestlistEvents(read([{...event,start_at:malformed,end_at:end.replace('01-01','03-01')}])),null)
 assert.equal(observeGuestlistShifts(read([{...shift,scheduled_start:last,scheduled_end:first}])),null)
 assert.equal(observeGuestlistEvents(read([{...event,start_at:first,end_at:last}]))?.[0].start_at,first)
 assert.equal(observeGuestlistShifts(read([{...shift,scheduled_start:first,scheduled_end:first}]))?.[0].scheduled_start,first)
})
