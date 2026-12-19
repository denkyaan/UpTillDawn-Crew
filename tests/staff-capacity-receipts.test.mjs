import test from 'node:test'
import assert from 'node:assert/strict'
import {confirmedStaffCapacity} from '../lib/events/staff-capacity.ts'

test('staff capacity accepts explicit zero, over-capacity and only the requested events',()=>{
 assert.deepEqual([...confirmedStaffCapacity(['a','b'],[
  {event_id:'foreign',confirmed:4},{event_id:'a',confirmed:0},
  false,null,{event_id:1,confirmed:2},{event_id:'b',confirmed:11},
 ])],[['a',0],['b',11]])
})

test('incomplete or conflicting counts cannot become zero or a false capacity warning',()=>{
 for(const data of [null,undefined,{},[],[{event_id:'a'}],...[null,-1,1.5,'1',NaN,Number.MAX_SAFE_INTEGER+1].map(confirmed=>[{event_id:'a',confirmed}])]){
  assert.equal(confirmedStaffCapacity(['a'],data).size,0)
 }
 for(const duplicate of [0,null,5]){
  const a={event_id:'a',confirmed:2}, b={event_id:'a',confirmed:duplicate}
  for(const rows of [[a,b],[b,a]])assert.deepEqual([...confirmedStaffCapacity(['a','b'],[...rows,{event_id:'b',confirmed:1}])],[['b',1]])
 }
})
