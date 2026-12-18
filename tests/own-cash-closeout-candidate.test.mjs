import test from 'node:test'
import assert from 'node:assert/strict'
import {discoverCashCloseoutCandidate,signedCashCloseoutCandidate,CASH_CLOSEOUT_CANDIDATE_RPC} from '../lib/sales/own-cash-closeout-candidate.ts'
const id=n=>'f0000000-0000-4000-8000-'+String(n).padStart(12,'0')
const scope={eventId:id(1),workplaceId:id(2),station:'merch',scheduledShiftId:id(3)}

test('default build, wrong role, invalid scope and absent SQL leave the component unmounted',async()=>{
 let count=0
 const denied=()=>({abortSignal:async()=>{count++;return {data:null,error:{code:'PGRST202'}}}})
 const input={enabled:true,approvedAdmin:true,eventId:scope.eventId,workplaceId:scope.workplaceId}
 assert.equal(await discoverCashCloseoutCandidate(denied,{...input,enabled:false}),null)
 assert.equal(await discoverCashCloseoutCandidate(denied,{...input,approvedAdmin:false}),null)
 assert.equal(await discoverCashCloseoutCandidate(denied,{...input,workplaceId:'missing'}),null)
 assert.equal(count,0)
 assert.equal(await discoverCashCloseoutCandidate(denied,input),null)
 assert.equal(count,1)
 for(const patch of [{eventId:id(8)},{workplaceId:id(8)},{station:'bar'},{scheduledShiftId:'invalid'}]){
  assert.equal(await discoverCashCloseoutCandidate(()=>({abortSignal:async()=>({data:{...scope,...patch},error:null})}),input),null)
 }
})

test('verified candidate surface uses one signed RPC and the exact schedule for all commands',async()=>{
 const calls=[],signal=new AbortController().signal
 const rpc=(name,args)=>({abortSignal:async seen=>{
  assert.equal(name,CASH_CLOSEOUT_CANDIDATE_RPC)
  if(args.p_command!=='scope')assert.equal(seen,signal)
  calls.push(args);return {data:args.p_command==='scope'?scope:null,error:null}
 }})
 assert.deepEqual(await discoverCashCloseoutCandidate(rpc,{enabled:true,approvedAdmin:true,eventId:scope.eventId,workplaceId:scope.workplaceId}),scope)
 const signed=signedCashCloseoutCandidate(rpc),exact={p_event:id(1),p_workplace:id(2),p_station:'merch',p_shift:id(3)}
 await signed.read(scope,signal);await signed.preview(scope,signal)
 await signed.confirm(scope,{requestId:id(4),fingerprint:'a'.repeat(64),openingCents:500,countedCents:2735,confirmed:true},signal)
 assert.deepEqual(calls,[
  {p_command:'scope',p_event:id(1),p_workplace:id(2)},
  {p_command:'read',...exact},{p_command:'preview',...exact},
  {p_command:'confirm',...exact,p_request:id(4),p_fingerprint:'a'.repeat(64),p_opening:500,p_counted:2735,p_confirmed:true},
 ])
})

test('a stalled cashier scope read cannot hang the report or authorize the late scope',async t=>{
 t.mock.timers.enable({apis:['setTimeout']})
 let signal,finish
 const rpc=()=>({abortSignal:seen=>{
  signal=seen
  return new Promise(resolve=>{finish=resolve})
 }})
 const input={enabled:true,approvedAdmin:true,eventId:scope.eventId,workplaceId:scope.workplaceId}
 const stalled=discoverCashCloseoutCandidate(rpc,input)
 await Promise.resolve()
 assert.equal(signal.aborted,false)
 t.mock.timers.tick(3_000)
 assert.equal(await stalled,null)
 assert.equal(signal.aborted,true)
 finish({data:scope,error:null})
 assert.deepEqual(await discoverCashCloseoutCandidate(()=>({abortSignal:async()=>({data:scope,error:null})}),input),scope)
})
