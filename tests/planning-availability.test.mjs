import test from 'node:test'
import assert from 'node:assert/strict'
import {confirmedPlanningAvailability} from '../lib/crew/planning-availability.ts'

const row={event_id:'event',user_id:'person',response:'can',setup_available:null,breakdown_available:null}
const read=data=>confirmedPlanningAvailability({data,error:null})

test('planning accepts known empty availability and distinct eligible combinations',()=>{
 assert.deepEqual(read([]),[])
 const rows=[row,{...row,event_id:'other'},{...row,user_id:'setup',response:'cannot',setup_available:true},
  {...row,user_id:'breakdown',response:'cannot',breakdown_available:true}]
 assert.deepEqual(read(rows),rows)
})

test('planning refuses interrupted, contradictory, partial and duplicate availability',()=>{
 assert.equal(confirmedPlanningAvailability(null),null)
 assert.equal(confirmedPlanningAvailability({data:[row],error:{code:'PGRST000'}}),null)
 for(const data of [null,{unexpected:true},[row,row],[row,null],[{...row,event_id:''}],[{...row,user_id:5}],
  [{...row,response:'unknown'}],[{...row,setup_available:'true'}],[{...row,breakdown_available:undefined}],
  [{...row,response:'cannot',setup_available:false,breakdown_available:false}]])assert.equal(read(data),null)
})
