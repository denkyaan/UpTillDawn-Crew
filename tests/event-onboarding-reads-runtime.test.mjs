import test from 'node:test'
import assert from 'node:assert/strict'
import {readOnboardingEvents,readOnboardingProgress} from '../lib/events/onboarding-reads.ts'

const id='10000000-0000-4000-8000-000000000050'
const other='10000000-0000-4000-8000-000000000051'
const event={id,name:'Preparation fixture',start_at:'2034-01-01T10:00:00Z',end_at:'2034-01-01T12:00:00Z',status:'published',onboarding_required:true}
const membership=async()=>({data:[{event_id:id}],error:null})
const noShifts=async()=>({data:[],error:null})
const skip=async()=>assert.fail('event lookup before verified assignment rows')

test('preparation combines assigned membership and shift IDs without duplicates',async()=>{
 const active=await readOnboardingEvents(membership,async()=>({data:[{event_id:id},{event_id:other}],error:null}),async(ids,signal)=>{
  assert.deepEqual(ids,[id,other]);assert.equal(signal.aborted,false)
  return {data:[event,{...event,id:other,status:'archived'}],error:null}
 })
 assert.deepEqual(active,{hasAssignments:true,rows:[event]})
 assert.deepEqual(await readOnboardingEvents(noShifts,noShifts,skip),{hasAssignments:false,rows:[]})
 assert.deepEqual(await readOnboardingEvents(membership,noShifts,async()=>({data:[],error:null})),{hasAssignments:true,rows:[]})
})

test('incomplete assignment or event results never masquerade as an empty schedule',async()=>{
 for(const data of [null,{},[null],[{}],[{event_id:'missing'}]]){
  assert.equal(await readOnboardingEvents(async()=>({data,error:null}),noShifts,skip),null)
 }
 assert.equal(await readOnboardingEvents(membership,async()=>({data:[],error:'offline'}),skip),null)
 for(const data of [null,[null],[event,event],[{...event,name:null}],[{...event,onboarding_required:'unknown'}]]){
  assert.equal(await readOnboardingEvents(membership,noShifts,async()=>({data,error:null})),null)
 }
 assert.equal(await readOnboardingEvents(membership,noShifts,async()=>{throw Error('offline')}),null)
})

test('timed out preparation reads release transport and do not start a later read',async()=>{
 let resolve,signal
 const pending=readOnboardingEvents(s=>{
  signal=s
  return new Promise(r=>{resolve=r})
 },noShifts,skip,20)
 assert.equal(await pending,null)
 assert.equal(signal.aborted,true)
 resolve({data:[{event_id:id}],error:null})
})

test('confirmed progress survives an ordinary response; a timeout stays unverified',async()=>{
 const status={required:true,ready:false,briefingsCurrent:true,completed:['briefing'],requiredCount:7,completedCount:1}
 assert.deepEqual(await readOnboardingProgress(async()=>({data:status,error:null})),{completed:new Set(['briefing']),ready:false,briefingsCurrent:true})
 assert.equal(await readOnboardingProgress(async()=>({data:{ready:true},error:null})),null)
 assert.equal(await readOnboardingProgress(async()=>({data:status,error:'offline'})),null)
 let signal
 assert.equal(await readOnboardingProgress(s=>{signal=s;return new Promise(()=>{})},20),null)
 assert.equal(signal.aborted,true)
})

test('Original onboarding never converts an unacknowledged lookup into an empty agenda or confirmed preparation',async()=>{
 const status={required:true,ready:false,briefingsCurrent:true,completed:['briefing'],requiredCount:7,completedCount:1}
 const ok=data=>({data,error:null})
 const memberships=async()=>ok([{event_id:id}]),shifts=async()=>ok([])
 for(const envelope of [
  {data:[]},{data:[],error:undefined},{data:[],error:false},{data:[],error:''},
  {data:[],error:{code:'timeout'}},
 ]){
  assert.equal(await readOnboardingEvents(async()=>envelope,shifts,skip),null)
  assert.equal(await readOnboardingEvents(memberships,async()=>envelope,skip),null)
  assert.equal(await readOnboardingEvents(memberships,shifts,async()=>envelope),null)
  assert.equal(await readOnboardingProgress(async()=>({...envelope,data:status})),null)
 }
 assert.deepEqual(await readOnboardingEvents(shifts,shifts,skip),{hasAssignments:false,rows:[]})
 assert.deepEqual(await readOnboardingEvents(memberships,shifts,async()=>ok([])),{hasAssignments:true,rows:[]})
 assert.deepEqual(await readOnboardingEvents(memberships,shifts,async()=>ok([event])),{hasAssignments:true,rows:[event]})
 assert.deepEqual(await readOnboardingProgress(async()=>ok(status)),{completed:new Set(['briefing']),ready:false,briefingsCurrent:true})
})
