import test from 'node:test'
import assert from 'node:assert/strict'
import {observeManagerEventList,observeManagerTemplateList,observeManagerWorkplaceList} from '../lib/events/event-manager-list-observation.ts'
const template={id:'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb',name:'Synthetic fixture'}
const event={...template,status:'draft',start_at:'2034-01-03T08:00:00Z',end_at:'2034-01-03T10:00:00Z'}
const read=data=>({data,error:null})

test('event manager reads do not present incomplete or stale results as a known list',()=>{
 for(const [observe,row] of [[observeManagerEventList,event],[observeManagerTemplateList,template]]){
  assert.deepEqual(observe(read([])),[])
  assert.deepEqual(observe(read([row])),[row])
  assert.equal(observe({data:[row],error:{code:'PGRST000'}}),null)
  for(const rows of [null,{row},[null],[[]],[{...row,name:'   '}],[{...row,id:'invalid'}],[row,{...row,id:row.id.toUpperCase()}]])
   assert.equal(observe(read(rows)),null)
 }
 for(const values of [{start_at:null},{end_at:'unknown'},{end_at:event.start_at},{status:null}])
  assert.equal(observeManagerEventList(read([{...event,...values}])),null)
})

test('only an acknowledged complete event workplace list can establish that a team must create its first workplace',()=>{
 const workplace={...template,event_id:event.id,is_active:true,catalog_workplace_id:null}
 const disabled={...workplace,id:'cccccccc-cccc-4ccc-8ccc-cccccccccccc',is_active:false,catalog_workplace_id:template.id}
 for(const response of [
  {data:[],error:undefined},{data:[],error:false},read(null),read({rows:[]}),
  {data:[workplace],error:{message:'unavailable'}},read([workplace,null]),
  read([{...workplace,event_id:null}]),read([{...workplace,event_id:'missing'}]),
  read([{...workplace,is_active:null}]),read([{...workplace,is_active:'yes'}]),
  read([{...workplace,catalog_workplace_id:undefined}]),read([{...workplace,catalog_workplace_id:''}]),
  read([workplace,{...workplace,id:workplace.id.toUpperCase()}]),
 ]) assert.equal(observeManagerWorkplaceList(response),null)
 const confirmed=[disabled,workplace]
 assert.equal(observeManagerWorkplaceList(read(confirmed)),confirmed)
 assert.deepEqual(observeManagerWorkplaceList(read([])),[])
})
