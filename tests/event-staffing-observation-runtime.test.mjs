import test from 'node:test'
import assert from 'node:assert/strict'
import {observeEventMembership,observeEventAvailability} from '../lib/events/event-staffing-observation.ts'
const pair={event_id:'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',user_id:'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb'}
const availability={...pair,response:'can',setup_available:true,breakdown_available:false,queue_joined_at:null}
const read=data=>({data,error:null})

test('event membership distinguishes an empty roster, an invalid row and a duplicate member',()=>{
 assert.deepEqual(observeEventMembership(read([])),[])
 assert.deepEqual(observeEventMembership(read([pair])),[pair])
 assert.equal(observeEventMembership({data:[pair],error:{code:'PGRST000'}}),null)
 for(const value of [null,undefined,[null],[{...pair,user_id:'unknown'}],[pair,{...pair,user_id:pair.user_id.toUpperCase()}]])
  assert.equal(observeEventMembership(read(value)),null)
})

test('event availability only accepts known signed responses, queue order and the expected worker',()=>{
 assert.deepEqual(observeEventAvailability(read([]),pair.user_id),[])
 for(const row of [availability,{...availability,response:'cannot',queue_joined_at:'2034-01-03T08:00:00Z'},
   {...availability,setup_available:null,breakdown_available:null}])
  assert.deepEqual(observeEventAvailability(read([row]),pair.user_id),[row])
 for(const row of [
  {...availability,response:'pending'},{...availability,setup_available:undefined},{...availability,breakdown_available:0},
  {...availability,queue_joined_at:'not a date'},{...availability,user_id:'cccccccc-cccc-4ccc-8ccc-cccccccccccc'},
 ])assert.equal(observeEventAvailability(read([row]),pair.user_id),null)
 assert.equal(observeEventAvailability(read([availability,availability])),null)
})
