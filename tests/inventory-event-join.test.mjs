import test from 'node:test'
import assert from 'node:assert/strict'
import {confirmInventoryMaterialRows,joinInventoryWorkplaceEvents} from '../lib/crew/inventory-event-join.ts'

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


const material={id:'glasses',workplace_id:'bar',name:'Glasses',item_kind:'consumable',
 total_quantity:4,available_quantity:0,issued_quantity:2,damaged_quantity:1,missing_quantity:1}
test('stock needs complete scoped rows; verified zero and an empty collection stay valid',()=>{
 assert.deepEqual(confirmInventoryMaterialRows([material],['bar']),[material])
 assert.deepEqual(confirmInventoryMaterialRows([],[]),[])
 for(const row of [null,{}, {...material,missing_quantity:undefined},{...material,damaged_quantity:-1},
  {...material,available_quantity:0.25},{...material,workplace_id:'merch'},{...material,item_kind:'unknown'}])
  assert.equal(confirmInventoryMaterialRows([row],['bar']),null)
 assert.equal(confirmInventoryMaterialRows([material,material],['bar']),null)
 assert.equal(confirmInventoryMaterialRows(null,['bar']),null)
})

test('stock reconciles all four buckets with the exact total rather than showing contradictory balances',()=>{
 assert.deepEqual(confirmInventoryMaterialRows([material],['bar']),[material])
 assert.deepEqual(confirmInventoryMaterialRows([{...material,total_quantity:0,available_quantity:0,
  issued_quantity:0,damaged_quantity:0,missing_quantity:0}],['bar'])?.map(row=>row.total_quantity),[0])
 for(const row of [
  {...material,total_quantity:3},
  {...material,total_quantity:5},
  {...material,available_quantity:1},
  {...material,issued_quantity:0},
  {...material,damaged_quantity:2},
  {...material,missing_quantity:0},
  {...material,total_quantity:Number.MAX_SAFE_INTEGER,available_quantity:Number.MAX_SAFE_INTEGER},
 ])assert.equal(confirmInventoryMaterialRows([material,{...row,id:'second'}],['bar']),null)
})
