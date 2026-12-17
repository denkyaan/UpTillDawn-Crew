import test from 'node:test'
import assert from 'node:assert/strict'
import {joinInventoryWorkplaceEvents} from '../lib/crew/inventory-event-join.ts'

const bar={id:'bar',event_id:'first'},merch={id:'merch',event_id:'second'}
const first={id:'first',name:'First fixture',status:'published'},second={id:'second',name:'Second fixture',status:'archived'}

test('an absent event join cannot disguise an incomplete inventory, while confirmed rows are preserved',()=>{
 assert.deepEqual(joinInventoryWorkplaceEvents([bar,merch],[first]),{
  rows:[{...bar,events:first},{...merch,events:null}],incomplete:true,
 })
 assert.deepEqual(joinInventoryWorkplaceEvents([bar],[]),{
  rows:[{...bar,events:null}],incomplete:true,
 })
 assert.deepEqual(joinInventoryWorkplaceEvents([],[]),{rows:[],incomplete:false})
})
test('only validated, unambiguous event rows are kept; genuine archival remains visible to the caller',()=>{
 assert.deepEqual(joinInventoryWorkplaceEvents([bar,merch],[null,{},first,{...first,status:'archived'},second]),{
  rows:[{...bar,events:null},{...merch,events:second}],incomplete:true,
 })
 assert.deepEqual(joinInventoryWorkplaceEvents([bar,merch],[second,first]),{
  rows:[{...bar,events:first},{...merch,events:second}],incomplete:false,
 })
})
