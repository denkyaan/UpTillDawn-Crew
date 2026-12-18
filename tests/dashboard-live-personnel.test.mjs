import test from 'node:test'
import assert from 'node:assert/strict'
import {readDashboardResponsible,readDashboardStaff} from '../lib/dashboard-live-personnel.ts'

const scope=new Set(['owned'])
const reply=(...data)=>({data,error:null})
const at='2026-12-18T02:00:00Z'
const later='2026-12-18T02:10:00Z'
const staff={workplace_id:'owned',session_id:'s1',full_name:'Crew member',workplace_name:'Bar',status:'PAUZE',started_at:at}
const ignored={...staff,workplace_id:'outside',session_id:null,status:'unknown'}

test('staff renders confirmed statuses and filters other workplaces without treating unknown as working',async()=>{
 const people=await readDashboardStaff(scope,()=>reply(staff,ignored,{...staff,session_id:'s2',status:'WERKT',full_name:null,workplace_name:null}))
 assert.deepEqual(people,[
  {workplaceId:'owned',sessionId:'s1',name:'Crew member',workplaceName:'Bar',status:'PAUZE'},
  {workplaceId:'owned',sessionId:'s2',name:'Personeelslid',workplaceName:'Werkplek',status:'WERKT'},
 ])
 for(const invalid of [reply({...staff,status:'unknown'}),reply(staff,staff),reply(null),reply({...staff,session_id:''}),{data:null,error:null},{data:[],error:{code:'PGRST000'}},null]){
  assert.equal(await readDashboardStaff(scope,()=>invalid),null)
 }
 assert.deepEqual(await readDashboardStaff(scope,()=>reply(ignored)),[])
})

test('responsible reads only visible sessions in one budget and indexes breaks by exact session',async()=>{
 let sessionSignal
 const people=await readDashboardResponsible(scope,signal=>{
  sessionSignal=signal
  return reply(staff,ignored,{...staff,session_id:'s2'})
 },(sessions,signal)=>{
  assert.deepEqual(sessions,['s1','s2'])
  assert.equal(signal,sessionSignal)
  return reply({work_session_id:'s1',started_at:at,ended_at:later},{work_session_id:'s1',started_at:later,ended_at:null})
 })
 assert.deepEqual(people.map(person=>[person.sessionId,person.breaks]),[
  ['s1',[{startedAt:at,endedAt:later},{startedAt:later,endedAt:null}]],['s2',[]],
 ])
})

test('unconfirmed breaks or session date cannot produce a misleading live timer',async()=>{
 for(const bad of [
  reply({work_session_id:'foreign',started_at:at,ended_at:null}),reply({work_session_id:'s1',started_at:'today',ended_at:null}),
  reply({work_session_id:'s1',started_at:later,ended_at:at}),reply({work_session_id:'s1',started_at:at,ended_at:'invalid'}),
  reply({work_session_id:null,started_at:at,ended_at:null}),{data:null,error:null},
 ]){
  assert.equal(await readDashboardResponsible(scope,()=>reply(staff),()=>bad),null)
 }
 let reads=0
 const breaks=()=>{reads++;return reply()}
 assert.equal(await readDashboardResponsible(scope,()=>reply({...staff,started_at:''}),breaks),null)
 assert.deepEqual(await readDashboardResponsible(scope,()=>reply(ignored),breaks),[])
 assert.deepEqual(await readDashboardResponsible(new Set(),breaks,breaks),[])
 assert.deepEqual(await readDashboardStaff(new Set(),breaks),[])
 assert.equal(reads,0)
})

test('held staff, responsible and break reads settle once and abort without a replay',async()=>{
 const never=new Promise(()=>{})
 let calls=0
 const hold=signal=>{signal.addEventListener('abort',()=>{calls++},{once:true});return never}
 assert.equal(await readDashboardStaff(scope,hold,1),null)
 assert.equal(await readDashboardResponsible(scope,hold,()=>assert.fail('break query started without confirmed personnel'),1),null)
 assert.equal(await readDashboardResponsible(scope,()=>reply(staff),(_sessions,signal)=>hold(signal),1),null)
 assert.equal(calls,3)
})
