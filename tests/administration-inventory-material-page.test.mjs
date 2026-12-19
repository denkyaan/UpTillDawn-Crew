import test from 'node:test'
import assert from 'node:assert/strict'
import {confirmInventoryMaterialPage} from '../lib/administration/inventory-material-page.ts'
const row={id:'material-id',name:'Fictional material',event_id:'event-id',missing_quantity:0,damaged_quantity:1}
test('inventory material pages preserve real zeroes and scope without inventing fields',()=>{
 assert.deepEqual(confirmInventoryMaterialPage([row],'event-id',2),[row])
 assert.deepEqual(confirmInventoryMaterialPage([],null,2),[])
 assert.deepEqual(confirmInventoryMaterialPage([{...row,event_id:null}],null,2),[{...row,event_id:null}])
})
test('unconfirmed inventory pages cannot render false zeroes or cross-event rows',()=>{
 for(const page of [null,{data:[]},[null],[[]],[{...row,id:''}],[{...row,name:'  '}],[row,row],
  [{...row,event_id:'other-event'}],[{...row,event_id:null}],[{...row,event_id:99}],
  [{...row,missing_quantity:undefined}],[{...row,damaged_quantity:-1}],[{...row,missing_quantity:'0'}],
  [{...row,damaged_quantity:0.5}],[{...row,missing_quantity:Infinity}],
  [row,{...row,id:'second'},{...row,id:'third'}]])assert.equal(confirmInventoryMaterialPage(page,'event-id',2),null)
})
