import test from 'node:test'
import assert from 'node:assert/strict'
import {administrationAssignmentNames,readAdministrationAssignmentSample} from '../lib/administration/role-assignment-summary.ts'

const id=n=>'10000000-0000-4000-8000-'+String(n).padStart(12,'0')
const assignment={id:id(1),user_id:id(2),approved:true,revoked_at:null}
const read=data=>({data,error:null})

test('role samples distinguish acknowledged absence and genuine states from an unverified list',()=>{
 assert.deepEqual(readAdministrationAssignmentSample(read([])),[])
 assert.deepEqual(readAdministrationAssignmentSample(read([assignment])),[assignment])
 for(const response of [null,{data:[]},read(null),read([null]),read([{...assignment,id:'wrong'}]),
  read([{...assignment,user_id:'wrong'}]),read([{...assignment,approved:'true'}]),read([{...assignment,revoked_at:'2030-02-31T12:00:00Z'}]),
  read([assignment,assignment]),read(Array.from({length:51},(_,i)=>({...assignment,id:id(10+i)})))])
  assert.equal(readAdministrationAssignmentSample(response),null)
 const revoked={...assignment,approved:false,revoked_at:'2030-01-03T19:00:00.123456Z'}
 assert.deepEqual(readAdministrationAssignmentSample(read([revoked])),[revoked])
})

test('names never replace a visible account label unless independently confirmed and unambiguous',()=>{
 const full={id:assignment.user_id,full_name:'Crew member'}
 assert.deepEqual([...administrationAssignmentNames(read([full]),[full.id])],[[full.id,full.full_name]])
 for(const response of [null,{data:[full]},read(null),read([null,full,{...full,full_name:'Conflicting label'}]),
  read([{...full,full_name:null}]),read([{...full,full_name:'  '}]),read([{...full,id:id(9)}])]){
  assert.deepEqual([...administrationAssignmentNames(response,[full.id])],[])
 }
})
