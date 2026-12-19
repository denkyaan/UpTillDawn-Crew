import test from 'node:test'
import assert from 'node:assert/strict'
import {observeManagerEventList,observeManagerTemplateList} from '../lib/events/event-manager-list-observation.ts'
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
