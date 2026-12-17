import test from 'node:test'
import assert from 'node:assert/strict'
import {confirmedInactiveWorkplaces} from '../lib/crew/inactive-workplace-read.ts'

const event={name:'Fixture event',start_at:'2034-01-02T10:00:00Z',end_at:'2034-01-02T18:00:00Z'}
const events=new Map([['event',event]])
const row={id:'a',event_id:'event',name:'Fixture Workplace',description:null,sort_order:0,is_active:false,minimum_staff:0,target_staff:0,maximum_staff:null,
 default_shift_start:null,default_shift_end:event.end_at}
const inspect=data=>confirmedInactiveWorkplaces({data,error:null},events)

test('inactive workspace rows require exact event and complete editable fields',()=>{
 assert.deepEqual(inspect([]),[])
 assert.deepEqual(inspect([{...row,event_id:'archived'}]),[])
 assert.deepEqual(inspect([{...row,events:{name:'Foreign embedded data'}}]),[{...row,events:event}])
})
test('unavailable maintenance data cannot produce a reactivation editor',()=>{
 assert.equal(confirmedInactiveWorkplaces(null,events),null)
 assert.equal(confirmedInactiveWorkplaces({data:[row],error:true},events),null)
 for(const data of [[null],[row,row],[{...row,is_active:true}],[{...row,name:null}],[{...row,description:2}],
  [{...row,sort_order:0.33}],[{...row,maximum_staff:undefined}],[{...row,target_staff:-1}],[{...row,default_shift_start:'not a date'}]])assert.equal(inspect(data),null)
})
