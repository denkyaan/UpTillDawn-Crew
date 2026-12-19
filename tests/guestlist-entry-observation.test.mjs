import test from 'node:test'
import assert from 'node:assert/strict'
import {guestlistCounts,guestlistEntryObservation,guestlistEntryList} from '../lib/guestlist-entry-observation.ts'

const event='6cc7a796-6437-400c-bd2f-dc7ba9fc40a2'
const entry={id:'2ffaf986-e019-4f75-b76a-55df07cfff0c',event_id:event,name:'Fixture visitor',entry_type:'guest',
 spots_total:2,spots_checked_in:1,notes:null,source:'manual',source_document_name:null,
 last_checked_in_at:'2034-01-01T10:00:00Z',arrival_notified_at:null}

test('the entrance list distinguishes confirmed empty and complete rows from partial observations',()=>{
 assert.deepEqual(guestlistEntryList([],event),[])
 assert.deepEqual(guestlistEntryList([entry,{...entry,id:'36ee9432-55e6-4242-8d15-c4fbec287659',entry_type:'artist',notes:'Fixture'}],event)?.map(row=>row.entry_type),['guest','artist'])
 for(const payload of [null,{},[entry,null],[entry,entry],[entry,{...entry,id:entry.id.toUpperCase()}],
  [{...entry,id:'broken'}],[{...entry,event_id:'different event'}],[{...entry,name:''}],[{...entry,name:undefined}],
  [{...entry,entry_type:'unknown'}],[{...entry,source:null}],[{...entry,notes:[]}],[{...entry,source_document_name:2}],
  [{...entry,last_checked_in_at:0}],[{...entry,arrival_notified_at:undefined}],[{...entry,is_active:false}]])
  assert.equal(guestlistEntryList(payload,event),null)
 assert.deepEqual(guestlistEntryObservation({...entry,is_active:true},event),entry)
})

test('verified entrance counts cannot admit fractional, negative or out-of-range guests',()=>{
 assert.deepEqual(guestlistCounts(0,1),{checked:0,total:1})
 assert.deepEqual(guestlistCounts(100,100),{checked:100,total:100})
 for(const count of [['1',2],[0,'2'],[0,0],[0,101],[1.2,2],[0,1.2],[-1,2],[3,2],[1,undefined]])
  assert.equal(guestlistCounts(...count),null)
 assert.equal(guestlistEntryObservation({...entry,spots_checked_in:3},event),null)
})
