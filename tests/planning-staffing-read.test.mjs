import test from 'node:test'
import assert from 'node:assert/strict'
import {confirmedPlanningShifts,confirmedPlanningResponsibilities,observeWorkplacePlanningResult,observeOwnWorkplaceAssignments,observeResponsibleWorkplaceMembers,observeShiftCandidates,observeShiftChangeLists} from '../lib/crew/planning-staffing-read.ts'

const shift={id:'shift',event_id:'event',workplace_id:'post',user_id:'person',role_name:'Bar',
 status:'scheduled',response_status:'accepted',scheduled_start:'2026-12-17T17:00:00Z',scheduled_end:'2026-12-18T02:00:00Z'}
const assignment={workplace_id:'post',user_id:'person'}

test('detailed planning keeps complete and empty reads, not malformed shifts or someone else’s own shift',()=>{
 assert.deepEqual(confirmedPlanningShifts([],null),[])
 assert.deepEqual(confirmedPlanningShifts([shift],null,'person'),[shift])
 assert.equal(confirmedPlanningShifts([shift],null,'different'),null)
 assert.equal(confirmedPlanningShifts([shift],{code:'PGRST000'}),null)
 for(const data of [null,{},[null],[[]],[shift,shift],[{...shift,scheduled_end:shift.scheduled_start}],
  [{...shift,scheduled_start:'invalid'}],[{...shift,workplace_id:null}],[{...shift,status:null}],
  [{...shift,response_status:{toString:null}}],[{...shift,overlap_allowed:'false'}],
  [{...shift,response_reason:5}],[{...shift,confirmed_at:'invalid'}]])assert.equal(confirmedPlanningShifts(data,null),null)
})

test('responsibility coverage distinguishes empty from incomplete assignments',()=>{
 assert.deepEqual(confirmedPlanningResponsibilities([],null),[])
 assert.deepEqual(confirmedPlanningResponsibilities([assignment,{...assignment,user_id:'other'}],null),
  [assignment,{...assignment,user_id:'other'}])
 assert.equal(confirmedPlanningResponsibilities([assignment],{code:'PGRST000'}),null)
 for(const data of [null,{},[null],[assignment,assignment],[{...assignment,user_id:''}],[{...assignment,workplace_id:5}]])
  assert.equal(confirmedPlanningResponsibilities(data,null),null)
})

const shiftCandidateId='bfe90000-0000-4000-8000-000000000001'
const shiftCandidateActor='bfe90000-0000-4000-8000-000000000002'
const candidate={user_id:'bfe90000-0000-4000-8000-000000000003',full_name:'Fictieve medewerker'}
const swap={...candidate,target_shift_id:'bfe90000-0000-4000-8000-000000000004',workplace_name:'Bar',
 role_name:'Toog',scheduled_start:'2026-12-19T10:00:00Z',scheduled_end:'2026-12-19T12:00:00Z'}
const reply=data=>({data,error:null})

test('workplace scope keeps confirmed empty replies and validates every scoped row',async()=>{
 const lead={event_id:'event',workplace_id:'post'}
 assert.deepEqual(await observeOwnWorkplaceAssignments(async()=>reply([]),async()=>reply([])),
  {ownShifts:[],ownResponsible:[]})
 assert.deepEqual(await observeOwnWorkplaceAssignments(async()=>reply([shift]),async()=>reply([lead])),
  {ownShifts:[shift],ownResponsible:[lead]})
 for(const bad of [null,[null],{},[{event_id:'event'}],[{...lead,event_id:'  '}]])
  assert.equal(await observeOwnWorkplaceAssignments(async()=>reply([shift]),async()=>reply(bad)),null)
 for(const bad of [{...shift,scheduled_start:'unknown'},{...shift,scheduled_end:shift.scheduled_start},{...shift,workplace_id:null}])
  assert.equal(await observeOwnWorkplaceAssignments(async()=>reply([bad]),async()=>reply([lead])),null)
})

test('incomplete workplace scope aborts a blocked sibling immediately and does not replay',async t=>{
 t.mock.timers.enable({apis:['setTimeout']})
 let signal,release,attempts=0
 const pending=observeOwnWorkplaceAssignments(
  s=>{signal=s;attempts++;return new Promise(resolve=>{release=resolve})},async()=>reply(null))
 assert.equal(await pending,null)
 assert.equal(signal.aborted,true)
 release(reply([shift]))
 await new Promise(setImmediate)
 assert.equal(attempts,1)
})

test('workplace scope stops both stalled reads at its deadline',async t=>{
 t.mock.timers.enable({apis:['setTimeout']})
 const signals=[]
 const stalled=signal=>{signals.push(signal);return new Promise(()=>{})}
 const pending=observeOwnWorkplaceAssignments(stalled,stalled,250)
 await new Promise(setImmediate)
 t.mock.timers.tick(250)
 assert.equal(await pending,null)
 assert.equal(signals.length,2)
 assert.equal(signals.every(signal=>signal.aborted),true)
})

test("shift candidate lists preserve authoritative empty and valid replies independently",async()=>{
 const out=await observeShiftCandidates(shiftCandidateId,shiftCandidateActor,async()=>reply([]),async()=>reply([swap]))
 assert.deepEqual(out,{replacementRows:[],swapRows:[swap]})
 for(const bad of [{...candidate,user_id:shiftCandidateActor},{...candidate,user_id:'bad id'},null,{...candidate,full_name:3},candidate]){
  const broken=await observeShiftCandidates(shiftCandidateId,shiftCandidateActor,async()=>reply([candidate,bad]),async()=>reply([swap]))
  assert.deepEqual(broken,{replacementRows:null,swapRows:[swap]})
 }
 for(const bad of [{...swap,target_shift_id:shiftCandidateId},{...swap,workplace_name:''},{...swap,role_name:7},
  {...swap,scheduled_end:swap.scheduled_start},{...swap,scheduled_start:'tomorrow'},swap]){
  const broken=await observeShiftCandidates(shiftCandidateId,shiftCandidateActor,async()=>reply([candidate]),async()=>reply([swap,bad]))
  assert.deepEqual(broken,{replacementRows:[candidate],swapRows:null})
 }
})

test("one stalled or unavailable candidate list does not discard the other or replay",async t=>{
 t.mock.timers.enable({apis:["setTimeout"]})
 let active,finish,calls=0
 const pending=observeShiftCandidates(shiftCandidateId,shiftCandidateActor,
  async()=>reply([candidate]),signal=>{active=signal;calls++;return new Promise(resolve=>{finish=resolve})})
 await new Promise(setImmediate)
 assert.ok(active)
 t.mock.timers.tick(3500)
 assert.deepEqual(await pending,{replacementRows:[candidate],swapRows:null})
 assert.equal(active.aborted,true)
 finish(reply([swap]))
 await new Promise(setImmediate)
 assert.equal(calls,1)
 const failed=await observeShiftCandidates(shiftCandidateId,shiftCandidateActor,
  async()=>{throw new Error('Temporary service outage')},async()=>reply([swap]))
 assert.deepEqual(failed,{replacementRows:null,swapRows:[swap]})
})

test('responsible workplace names require a confirmed complete list or a confirmed empty list',async()=>{
 const member={id:shiftCandidateActor,full_name:null}
 assert.deepEqual(await observeResponsibleWorkplaceMembers(async()=>reply([member])),[member])
 assert.deepEqual(await observeResponsibleWorkplaceMembers(async()=>reply([])),[])
 for(const malformed of [null,{},[null],[member,null],[{...member,id:'invalid'}],[{...member,full_name:7}],
  [member,{...member,id:member.id.toUpperCase()}]]){
  assert.equal(await observeResponsibleWorkplaceMembers(async()=>reply(malformed)),null)
 }
 assert.equal(await observeResponsibleWorkplaceMembers(async()=>({data:[member],error:Error('unavailable')})),null)
 assert.equal(await observeResponsibleWorkplaceMembers(async()=>{throw Error('interrupted')}),null)
})

test('a stalled member lookup is cancelled without rereading a confirmed sibling or accepting the late list',async t=>{
 t.mock.timers.enable({apis:['setTimeout']})
 const member={id:shiftCandidateActor,full_name:'Fictieve medewerker'}
 let signal,release,attempts=0
 const pending=observeResponsibleWorkplaceMembers(s=>{
  signal=s
  attempts++
  return new Promise(resolve=>{release=resolve})
 },250)
 const sibling=observeResponsibleWorkplaceMembers(async()=>reply([member]),250)
 assert.deepEqual(await sibling,[member])
 t.mock.timers.tick(250)
 assert.equal(await pending,null)
 assert.equal(signal.aborted,true)
 release(reply([member]))
 await new Promise(setImmediate)
 assert.equal(attempts,1)
})

const knownShiftRequest={
 id:'bfe90000-0000-4000-8000-000000000005',type:'replacement',shift_id:shiftCandidateId,requester_id:shiftCandidateActor,
 requester_name:null,status:'pending',replacement_response:'pending',reason:'Fictieve aanvraag',
 source_scheduled_start:swap.scheduled_start,source_scheduled_end:swap.scheduled_end,source_role_name:'Bar',
 source_workplace_name:'Bar',is_stale:false,
}
const knownOpenShift={shift_id:swap.target_shift_id,event_name:'Test',workplace_name:'Bar',role_name:'Bar',
 shift_kind:'event',scheduled_start:swap.scheduled_start,scheduled_end:swap.scheduled_end}

test('shift request and claim lists independently keep confirmed rows, including authoritative empty lists',async()=>{
 assert.deepEqual(await observeShiftChangeLists(async()=>reply([knownShiftRequest]),async()=>reply([knownOpenShift])),
  {requestRows:[knownShiftRequest],claimRows:[knownOpenShift]})
 assert.deepEqual(await observeShiftChangeLists(async()=>reply([]),async()=>reply([])),{requestRows:[],claimRows:[]})
 for(const bad of [null,knownShiftRequest,{...knownShiftRequest,status:'unknown'},{...knownShiftRequest,is_stale:'false'},
  {...knownShiftRequest,replacement_user_id:'invalid'}, {...knownShiftRequest,target_scheduled_start:swap.scheduled_start}]){
  assert.deepEqual(await observeShiftChangeLists(async()=>reply([knownShiftRequest,bad]),async()=>reply([knownOpenShift])),
   {requestRows:null,claimRows:[knownOpenShift]})
 }
 for(const bad of [null,knownOpenShift,{...knownOpenShift,shift_kind:null},{...knownOpenShift,scheduled_end:swap.scheduled_start}]){
  assert.deepEqual(await observeShiftChangeLists(async()=>reply([knownShiftRequest]),async()=>reply([knownOpenShift,bad])),
   {requestRows:[knownShiftRequest],claimRows:null})
 }
})

test('a stalled shift workflow read aborts only itself and never retries or displaces its verified peer',async t=>{
 t.mock.timers.enable({apis:['setTimeout']})
 let signal,release,attempts=0
 const pending=observeShiftChangeLists(async()=>reply([knownShiftRequest]),s=>{
  signal=s
  attempts++
  return new Promise(resolve=>{release=resolve})
 },250)
 await new Promise(setImmediate)
 t.mock.timers.tick(250)
 assert.deepEqual(await pending,{requestRows:[knownShiftRequest],claimRows:null})
 assert.equal(signal.aborted,true)
 release(reply([knownOpenShift]))
 await new Promise(setImmediate)
 assert.equal(attempts,1)
})


test('a stalled detailed roster read aborts after one attempt without discarding confirmed data',async t=>{
 t.mock.timers.enable({apis:['setTimeout']})
 let signal,release,attempts=0
 const pending=observeWorkplacePlanningResult(()=>({
  retry(enabled){assert.equal(enabled,false);attempts++;return this},
  abortSignal(current){
   signal=current
   return new Promise(resolve=>{release=resolve})
  },
 }),250)
 const sibling=observeWorkplacePlanningResult(()=>Promise.resolve(reply([assignment])),250)
 assert.deepEqual(await sibling,reply([assignment]))
 t.mock.timers.tick(250)
 const result=await pending
 assert.equal(result.data,null)
 assert.ok(result.error instanceof Error)
 assert.equal(signal.aborted,true)
 release(reply([shift]))
 await new Promise(setImmediate)
 assert.equal(attempts,1)
 assert.deepEqual(await observeWorkplacePlanningResult(()=>Promise.resolve(reply([]))),reply([]))
 const failed=await observeWorkplacePlanningResult(()=>Promise.reject(new Error('fixture outage')))
 assert.equal(failed.data,null)
 assert.match(failed.error.message,/fixture outage/)
})

test('rosters reject impossible dates but preserve exact positive database intervals',async()=>{
 const leap={...shift,scheduled_start:'2028-02-29T10:00:00.000001+01:00',scheduled_end:'2028-02-29T09:00:00.000002Z'}
 const impossible={...leap,scheduled_start:'2026-02-29T10:00:00+01:00'}
 const lead={event_id:shift.event_id,workplace_id:shift.workplace_id}
 assert.equal(confirmedPlanningShifts([impossible],null),null)
 assert.deepEqual(confirmedPlanningShifts([leap],null),[leap])
 assert.equal(confirmedPlanningShifts([{...leap,confirmed_at:'2026-02-29T10:00:00Z'}],null),null)
 assert.equal(await observeOwnWorkplaceAssignments(async()=>reply([impossible]),async()=>reply([lead])),null)
 assert.deepEqual(await observeOwnWorkplaceAssignments(async()=>reply([leap]),async()=>reply([lead])),
  {ownShifts:[leap],ownResponsible:[lead]})
 const proposed={...swap,scheduled_start:leap.scheduled_start,scheduled_end:leap.scheduled_end}
 assert.equal((await observeShiftCandidates(shiftCandidateId,shiftCandidateActor,async()=>reply([candidate]),async()=>reply([proposed]))).swapRows?.[0],proposed)
 const brokenRequest={...knownShiftRequest,source_scheduled_start:impossible.scheduled_start,source_scheduled_end:leap.scheduled_end}
 const confirmedClaim={...knownOpenShift,scheduled_start:leap.scheduled_start,scheduled_end:leap.scheduled_end}
 const results=await observeShiftChangeLists(async()=>reply([brokenRequest]),async()=>reply([confirmedClaim]))
 assert.deepEqual(results,{requestRows:null,claimRows:[confirmedClaim]})
})

test('Original roster distinguishes a documented swap, a closed replacement and a claim for an open shift',async()=>{
 const target={target_scheduled_start:'2028-02-29T22:00:00+01:00',target_scheduled_end:'2028-03-01T04:30:00+01:00',
  target_shift_id:swap.target_shift_id,target_role_name:'Closing bar',target_workplace_name:'Bar',
  replacement_user_id:candidate.user_id,replacement_name:'Fictieve medewerker'}
 const requestRows=[
  {...knownShiftRequest,type:'swap',...target,replacement_response:'accepted',status:'approved',decision_reason:'Accepted by Lead'},
  {...knownShiftRequest,id:shiftCandidateId,requester_name:'Crew Lead',type:'replacement',status:'cancelled',replacement_response:'declined'},
  {...knownShiftRequest,id:shiftCandidateActor,type:'claim-open-shift',replacement_response:'not-required',is_stale:true},
 ]
 const claimRows=[
  {...knownOpenShift,shift_kind:'setup',workplace_name:'Setup entrance'},
  {...knownOpenShift,shift_id:shiftCandidateId,shift_kind:'breakdown',workplace_name:'Closing entrance'},
 ]
 const ready=await observeShiftChangeLists(async()=>reply(requestRows),async()=>reply(claimRows))
 assert.deepEqual(ready,{requestRows,claimRows})
 for(const patch of [
  {type:'other'},{replacement_response:'unread'},{requester_id:'missing'},{target_shift_id:'missing'},
  {source_role_name:null},{source_workplace_name:null},{reason:undefined},{requester_name:42},
  {replacement_name:5},{decision_reason:[]},{target_role_name:[]},{target_workplace_name:false},
  {target_scheduled_start:'2028-02-30T00:00:00Z'},{target_scheduled_end:target.target_scheduled_start},
 ]){
  assert.deepEqual(await observeShiftChangeLists(async()=>reply([{...requestRows[0],...patch}]),async()=>reply(claimRows)),
   {requestRows:null,claimRows})
 }
 for(const patch of [{shift_id:'missing'},{event_name:' '},{workplace_name:''},{role_name:false},{shift_kind:'day'}]){
  assert.deepEqual(await observeShiftChangeLists(async()=>reply(requestRows),async()=>reply([{...claimRows[0],...patch}])),
   {requestRows,claimRows:null})
 }
})

test('Original staffing editor keeps note and overlap choices from the confirmed staff row instead of a sibling’s stale assignment',()=>{
 for(const detailed of [
  {...shift,role_name:'Welkom',overlap_allowed:null,response_reason:null,confirmed_at:null},
  {...shift,overlap_allowed:true,response_reason:'Shared desk at close',response_status:'accepted',confirmed_at:'2026-12-17T17:00:00.123456Z'},
  {...shift,overlap_allowed:false,response_reason:'Changed travel arrangements',response_status:'declined'},
 ]){
  assert.deepEqual(confirmedPlanningShifts([detailed],null,'person'),[detailed])
 }
 for(const patch of [{id:' '},{event_id:''},{user_id:' '},{role_name:undefined},{response_status:'unknown'},{confirmed_at:false}]){
  assert.equal(confirmedPlanningShifts([{...shift,...patch}],null,'person'),null)
 }
})
