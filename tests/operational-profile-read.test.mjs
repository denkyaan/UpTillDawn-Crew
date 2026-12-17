import test from 'node:test'
import assert from 'node:assert/strict'
import {confirmedOperationalProfiles} from '../lib/crew/operational-profile-read.ts'

const row={id:'synthetic-person',full_name:null,role:'staff'}
const read=data=>confirmedOperationalProfiles({data,error:null})

test('verified operational roster accepts known empty results and nullable optional profile values',()=>{
 assert.deepEqual(read([]),[])
 assert.deepEqual(read([row,{id:'second-person',full_name:'Fixture member',role:null}]),[row,{id:'second-person',full_name:'Fixture member',role:null}])
})
test('unreadable operational roster never acknowledges new shift assignments',()=>{
 assert.equal(confirmedOperationalProfiles(null),null)
 assert.equal(confirmedOperationalProfiles({data:[row],error:true}),null)
 for(const data of [{},[null],[row,row],[{...row,id:' '}],[{...row,full_name:6}],[{...row,role:true}]])assert.equal(read(data),null)
})
