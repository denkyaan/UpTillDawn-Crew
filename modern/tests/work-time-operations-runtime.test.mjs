import test from 'node:test'
import assert from 'node:assert/strict'
import {registerHooks} from 'node:module'
import {assertUuid} from '../src/shared/workflow-contracts.ts'

const event='10000000-0000-4000-8000-000000000001'
const person='10000000-0000-4000-8000-000000000002'
const work='10000000-0000-4000-8000-000000000003'
const item='10000000-0000-4000-8000-000000000004'
const bridge='globalThis.__workTimeRuntime'
const hooks=registerHooks({resolve(specifier,ctx,next){
 if(/\/(transactional-operations|break-operations|checkin-review)\.ts$/.test(ctx.parentURL??'')){
  if(specifier==='./supabase')return {url:'data:text/javascript,export const supabase=()=>'+bridge+'.db',shortCircuit:true}
  if(specifier==='./operational-writes')return {url:'data:text/javascript,export const verifyOwnSession=()=>'+bridge+'.verify();export const requireUuid=value=>'+bridge+'.uuid(value)',shortCircuit:true}
  if(specifier.startsWith('../shared/'))return next(new URL(specifier+'.ts',ctx.parentURL).href,ctx)
 }
 return next(specifier,ctx)
}})
const ops=await import('../src/lib/transactional-operations.ts')
const review=await import('../src/lib/checkin-review.ts')
const pauses=await import('../src/lib/break-operations.ts')
hooks.deregister()

const ok={data:null,error:null}
const failure={data:null,error:{message:'unconfirmed'}}
const good=value=>({data:value,error:null})
function setup(t){
 const calls=[],online={onLine:true}
 const state={active:true,responses:{},selection:ok}
 globalThis.__workTimeRuntime={
  verify:async()=>{calls.push({name:'verify'});if(!state.active)throw Error('authentication_required');return person},
  uuid:assertUuid,
  db:{
   rpc(name,args){
    const c={name,args};calls.push(c)
    const value=()=>Promise.resolve(state.responses[name]??ok)
    return {retry(enabled){assert.equal(enabled,false);return this},then:(yes,no)=>value().then(yes,no),abortSignal:signal=>{c.signal=signal;return value()}}
   },
   from(table){
    const c={table,filters:[]};calls.push(c)
    const q={select:value=>{c.select=value;return q},eq:(k,v)=>{c.filters.push([k,v]);return q},
     order:(k,v)=>{c.order=[k,v];return q},limit:v=>{c.limit=v;return q},
     retry:enabled=>{c.retry=enabled;return q},
     abortSignal:signal=>{c.signal=signal;return Promise.resolve(typeof state.selection==='function'?state.selection(signal):state.selection)}}
    return q
   }
  }
 }
 const orig=Object.getOwnPropertyDescriptor(globalThis,'navigator')
 Object.defineProperty(globalThis,'navigator',{configurable:true,value:online})
 t.after(()=>{delete globalThis.__workTimeRuntime;if(orig)Object.defineProperty(globalThis,'navigator',orig);else delete globalThis.navigator})
 return {state,online,calls}
}
const sig=()=>new AbortController().signal

for(const [fetch,table,order,error] of [
 ['pendingReviewCheckins','check_ins','created_at','pending_checkins_unavailable'],
 ['pendingReviewCheckouts','check_outs','requested_at','pending_checkouts_unavailable'],
])test(fetch+' keeps the selected event and distinguishes no requests from a failed read',async t=>{
 const x=setup(t),signal=sig(),existing={id:item,event_id:event,user_id:person,workplace_id:null,
  requested_at:null,reviewer_kind:null,early_reason:null,type:null}
 x.state.selection=good([existing])
 assert.deepEqual(await review[fetch](event,signal),[existing])
 const first=x.calls[0]
 assert.equal(first.table,table)
 assert.deepEqual(first.filters,[['status','pending'],['event_id',event]])
 assert.deepEqual(first.order,[order,{ascending:false}])
 assert.equal(first.limit,60)
 assert.ok(first.signal instanceof AbortSignal && !first.signal.aborted)
 x.state.selection=good([])
 assert.deepEqual(await review[fetch](null,signal),[])
 assert.deepEqual(x.calls[1].filters,[['status','pending']])
 x.state.selection=failure
 await assert.rejects(review[fetch](event,signal),{message:error})
})
for(const [fetch,error] of [
 ['pendingReviewCheckins','pending_checkins_unavailable'],
 ['pendingReviewCheckouts','pending_checkouts_unavailable'],
])test(fetch+' does not report an unconfirmed review queue as empty',async t=>{
 const x=setup(t)
 const valid={id:item,event_id:event,user_id:person,workplace_id:null,
  requested_at:'2026-12-15T12:00:00Z',reviewer_kind:'responsible',early_reason:null,type:null}
 for(const selection of [ok,{data:[]},{error:null},good({}),good([null]),good([valid,valid]),
  good([{...valid,event_id:work}]),good([{...valid,user_id:null}]),
  good([{...valid,reviewer_kind:false}]),good(Array.from({length:61},(_,i)=>({...valid,id:
   '10000000-0000-4000-8000-'+String(i+10).padStart(12,'0')})))]){
  x.state.selection=selection
  await assert.rejects(review[fetch](event,sig()),{message:error})
 }
 x.state.selection=good([valid])
 assert.deepEqual(await review[fetch](event,sig()),[valid])
 x.state.selection=good([])
 assert.deepEqual(await review[fetch](event,sig()),[])
})
test('a stalled attendance queue stops waiting and an explicit reload can show a confirmed empty list',async t=>{
 const x=setup(t)
 t.mock.timers.enable({apis:['setTimeout']})
 const entered=Promise.withResolvers(),transport=Promise.withResolvers()
 x.state.selection=signal=>{entered.resolve(signal);return transport.promise}
 const failedRead=assert.rejects(review.pendingReviewCheckins(event,sig()),{message:'pending_checkins_unavailable'})
 const dataSignal=await entered.promise
 assert.equal(x.calls[0].retry,false)
 t.mock.timers.tick(5000)
 await failedRead
 assert.equal(dataSignal.aborted,true)
 transport.resolve(good([{id:item,event_id:event,user_id:person}]))
 x.state.selection=good([])
 assert.deepEqual(await review.pendingReviewCheckins(event,sig()),[])
 assert.equal(x.calls.length,2)
})
for(const [action,rpc,param,error] of [
 ['decideAllowedCheckin','upt_decide_check_in','p_check_in','checkin_decision_rejected'],
 ['decideAllowedCheckout','upt_decide_check_out','p_check_out','checkout_decision_rejected'],
])test(action+' keeps approval separate from rejection and requires the rejection reason before writing',async t=>{
 const x=setup(t),send=(...a)=>review[action](...a)
 await assert.rejects(send(item,false,' '),{message:'checkin_rejection_reason_required'})
 assert.deepEqual(x.calls,[])
 x.state.responses[rpc]=good(item)
 await send(item,true,'Not forwarded')
 await send(item,false,' Buiten afgesproken shift ')
 assert.deepEqual(x.calls.map(({name,args})=>args?{name,args}:{name}),[{name:'verify'},{name:rpc,args:{[param]:item,p_approve:true,p_notes:null}},{name:'verify'},{name:rpc,args:{[param]:item,p_approve:false,p_notes:'Buiten afgesproken shift'}}])
 x.state.responses[rpc]=failure
 await assert.rejects(send(item,true,''),{message:error})
})
test('break history stays scoped to the current session and preserves open breaks',async t=>{
 const x=setup(t),signal=sig(),row={id:item,work_session_id:work,started_at:'2026-12-15T12:00:00Z',ended_at:null}
 x.state.selection=good([row])
 assert.deepEqual(await pauses.ownSessionBreaks(person,work,signal),[row])
 assert.deepEqual(x.calls[0].filters,[['user_id',person],['work_session_id',work]])
 assert.equal(x.calls[0].limit,30)
 assert.equal(x.calls[0].signal,signal)
 x.state.selection=good([])
 assert.deepEqual(await pauses.ownSessionBreaks(person,work,signal),[])
 x.state.selection=failure
 await assert.rejects(pauses.ownSessionBreaks(person,work,signal),{message:'break_history_unavailable'})
})
test('work summary rejects invalid totals instead of showing invented or stale payable time',async t=>{
 const x=setup(t),signal=sig(),rpc='upt_work_session_time_summary'
 const total={work_session_id:work,gross_seconds:5400,break_seconds:900,break_allowance_seconds:3600,regular_break_seconds:900,excess_break_seconds:0,break_balance_seconds:2700,net_payable_seconds:5400,active_break:false}
 x.state.responses[rpc]=good([total])
 assert.deepEqual(await pauses.ownSessionTimeSummary(work,signal),total)
 assert.deepEqual(x.calls[0],{name:rpc,args:{p_work_session:work},signal})
 for(const bad of [null,[],[{...total,work_session_id:item}],[total,total]]){
  x.state.responses[rpc]=good(bad)
  await assert.rejects(pauses.ownSessionTimeSummary(work,signal),{message:'time_summary_unavailable'})
 }
 for(const change of [{gross_seconds:-1},{break_seconds:'900'},{net_payable_seconds:1.9},{active_break:null}]){
  x.state.responses[rpc]=good([{...total,...change}])
  await assert.rejects(pauses.ownSessionTimeSummary(work,signal),{message:'invalid_time_summary'})
 }
})
test('break start and stop report uncertainty and do not retry an unconfirmed action',async t=>{
 const x=setup(t)
 x.state.responses.upt_start_break=good(item)
 assert.equal(await pauses.startOwnBreak(work),item)
 await pauses.stopOwnBreak(item)
 assert.deepEqual(x.calls,[{name:'verify'},{name:'upt_start_break',args:{p_work_session:work}},{name:'verify'},{name:'upt_stop_break',args:{p_break:item}}])
 x.state.responses.upt_start_break=ok
 x.state.responses.upt_stop_break=failure
 await assert.rejects(pauses.startOwnBreak(work),{message:'break_start_unconfirmed'})
 await assert.rejects(pauses.stopOwnBreak(item),{message:'break_stop_unconfirmed'})
 assert.equal(x.calls.length,8)
})
test('QR return states remain distinct; offline and malformed inputs do not send a request',async t=>{
 const x=setup(t),rpc='upt_qr_request'
 x.online.onLine=false
 await assert.rejects(ops.requestOwnQr(),{message:'qr_requires_online'})
 x.online.onLine=true
 for(const [args,error] of [[{remote:1},'invalid_remote'],[{contactConfirmed:'yes'},'invalid_contact'],[{earlyReason:'a'.repeat(501)},'invalid_early_reason']])
  await assert.rejects(ops.requestOwnQr(args),{message:error})
 assert.deepEqual(x.calls,[])
 for(const action of ['outside_window','confirm_required','early_reason_required','contact','remote_required','pending','requested']){
  x.state.responses[rpc]=good({action,kind:'start',request_id:item})
  assert.deepEqual(await ops.requestOwnQr({remote:false,contactConfirmed:true,earlyReason:'  Klaar voor opbouw '}),{action,kind:'start',requestId:item,reviewer:null,nextStart:null,items:[]})
  assert.deepEqual(x.calls.at(-1),{name:rpc,args:{p_remote:false,p_contact_confirmed:true,p_early_reason:'Klaar voor opbouw'}})
 }
 x.state.responses[rpc]=failure
 await assert.rejects(ops.requestOwnQr(),{message:'qr_request_rejected'})
 assert.deepEqual(x.calls.at(-1).args,{p_remote:false,p_contact_confirmed:null,p_early_reason:null})
 x.state.responses[rpc]=good({action:'unexpected'})
 await assert.rejects(ops.requestOwnQr(),{message:'invalid_qr_response'})
})
test('timesheet submission, review and locking send distinct decisions, with no silent retries',async t=>{
 const x=setup(t)
 x.state.responses.upt_submit_timesheet=good(item)
 assert.equal(await ops.submitOwnTimesheet(event),item)
 await ops.reviewAllowedTimesheet(item,true)
 await ops.reviewAllowedTimesheet(item,false,' Uren controleren ')
 await ops.lockApprovedTimesheet(item)
 assert.deepEqual(x.calls.filter(c=>c.name!=='verify'),[
  {name:'upt_submit_timesheet',args:{p_event:event}},
  {name:'upt_review_timesheet',args:{p_timesheet:item,p_approve:true,p_reason:undefined}},
  {name:'upt_review_timesheet',args:{p_timesheet:item,p_approve:false,p_reason:'Uren controleren'}},
  {name:'upt_lock_timesheet',args:{p_timesheet:item}},
 ])
 await assert.rejects(ops.reviewAllowedTimesheet(item,false,' '),{message:'reason_required'})
 await assert.rejects(ops.reviewAllowedTimesheet(item,'yes'),{message:'invalid_decision'})
 assert.equal(x.calls.length,8)
 for(const [rpc,fn,error] of [
  ['upt_submit_timesheet',()=>ops.submitOwnTimesheet(event),'timesheet_submit_rejected'],
  ['upt_review_timesheet',()=>ops.reviewAllowedTimesheet(item,true),'timesheet_review_rejected'],
  ['upt_lock_timesheet',()=>ops.lockApprovedTimesheet(item),'timesheet_lock_rejected'],
 ]){
  x.state.responses[rpc]=failure
  await assert.rejects(fn(),{message:error})
 }
 assert.equal(x.calls.length,14)
})
test('an incident retry uses the same local operation ID and never reports a missing receipt as confirmed',async t=>{
 const x=setup(t),input={operationId:work,eventId:event,workplaceId:item,message:' Kapotte kraan ',category:'equipment',urgency:'normal'}
 x.online.onLine=false
 await assert.rejects(ops.submitOwnIncident(input),{message:'incident_requires_online'})
 assert.deepEqual(x.calls,[])
 x.online.onLine=true
 x.state.responses.upt_sync_operation=good({})
 await assert.rejects(ops.submitOwnIncident(input),{message:'incident_unconfirmed'})
 x.state.responses.upt_sync_operation=good({id:item,server_timestamp:'2028-02-29T15:00:00.123456+00:00'})
 assert.equal(await ops.submitOwnIncident(input),item)
 const expected={name:'upt_sync_operation',args:{p_id:work,p_type:'incident',p_payload:{event_id:event,workplace_id:item,message:'Kapotte kraan',category:'equipment',urgency:'normal'}}}
 assert.deepEqual(x.calls,[{name:'verify'},expected,{name:'verify'},expected])
})
test('an expired normal session never submits subsequent work actions',async t=>{
 const x=setup(t);x.state.active=false
 for(const run of [()=>ops.requestOwnQr(),()=>ops.submitOwnTimesheet(event),()=>review.decideAllowedCheckin(item,true,''),()=>pauses.startOwnBreak(work)])
  await assert.rejects(run(),{message:'authentication_required'})
 assert.deepEqual(x.calls,Array.from({length:4},()=>({name:'verify'})))
})

test('break summary follows the signed paid allowance and cannot display a contradictory payable total',async t=>{
 const x=setup(t),signal=sig(),rpc='upt_work_session_time_summary'
 const active={work_session_id:work,gross_seconds:5400,break_seconds:900,break_allowance_seconds:3600,
  regular_break_seconds:900,excess_break_seconds:0,break_balance_seconds:2700,net_payable_seconds:5400,active_break:true}
 for(const exact of [
  active,
  {...active,break_balance_seconds:0,regular_break_seconds:0,excess_break_seconds:900,net_payable_seconds:4500},
  {...active,break_balance_seconds:1000,active_break:false},
  {...active,gross_seconds:0,break_seconds:0,regular_break_seconds:0,break_balance_seconds:3600,net_payable_seconds:0},
  {...active,break_seconds:4200,regular_break_seconds:3600,excess_break_seconds:600,break_balance_seconds:0,net_payable_seconds:4800},
 ]){
  x.state.responses[rpc]=good([exact])
  assert.deepEqual(await pauses.ownSessionTimeSummary(work,signal),exact)
 }
 for(const change of [
  {net_payable_seconds:4500},
  {net_payable_seconds:5401},
  {break_seconds:905},
  {regular_break_seconds:850},
  {excess_break_seconds:10},
  {break_balance_seconds:2701},
  {break_allowance_seconds:899,break_balance_seconds:0},
 ]){
  x.state.responses[rpc]=good([{...active,...change}])
  await assert.rejects(pauses.ownSessionTimeSummary(work,signal),{message:'invalid_time_summary'})
 }
 x.state.responses[rpc]=good([active])
 assert.deepEqual(await pauses.ownSessionTimeSummary(work,signal),active)
 assert.ok(x.calls.every(call=>call.name===rpc&&call.args.p_work_session===work))
})

test('shift registration keeps the actual checklist, reviewer and next shift after the QR request',async t=>{
 const x=setup(t),rpc='upt_qr_request'
 const next='2030-07-26T20:00:00+02:00'
 const checklist=Array.from({length:42},(_,index)=>({id:'step-'+index,title:'Step '+index}))
 for(const [row,expected] of [
  [{action:'contact',kind:'start',reviewer:'Security',next_start:next,items:[]},
   {action:'contact',kind:'start',requestId:null,reviewer:'Security',nextStart:next,items:[]}],
  [{action:'outside_window',kind:'unknown',next_start:next,items:null},
   {action:'outside_window',kind:null,requestId:null,reviewer:null,nextStart:next,items:[]}],
  [{action:'confirm_required',kind:'start',request_id:item,reviewer:'Desk',items:checklist},
   {action:'confirm_required',kind:'start',requestId:item,reviewer:'Desk',nextStart:null,items:checklist.slice(0,40)}],
  [{action:'requested',kind:'start',request_id:item,items:[null,'step',{id:'known',title:'Bring badge'},{id:'empty',title:''}]},
   {action:'requested',kind:'start',requestId:item,reviewer:null,nextStart:null,items:[{id:'known',title:'Bring badge'}]}],
 ]){
  x.state.responses[rpc]=good(row)
  assert.deepEqual(await ops.requestOwnQr({remote:true,contactConfirmed:false,earlyReason:'  '+('a'.repeat(500))+'  '}),expected)
  assert.deepEqual(x.calls.slice(-2),[{name:'verify'},
   {name:rpc,args:{p_remote:true,p_contact_confirmed:false,p_early_reason:'a'.repeat(500)}}])
 }
 for(const receipt of [null,[],'pending',{action:'next_shift'}]){
  x.state.responses[rpc]=good(receipt)
  await assert.rejects(ops.requestOwnQr(),{message:'invalid_qr_response'})
  assert.deepEqual(x.calls.slice(-2),[{name:'verify'},
   {name:rpc,args:{p_remote:false,p_contact_confirmed:null,p_early_reason:null}}])
 }
 assert.equal(x.calls.filter(c=>c.name===rpc).length,8)
})

for(const [action,rpc,key,failureReason] of [
 ['decideAllowedCheckin','upt_decide_check_in','p_check_in','checkin_decision_rejected'],
 ['decideAllowedCheckout','upt_decide_check_out','p_check_out','checkout_decision_rejected'],
]){
 test(action+' requires the exact selected attendance receipt before refreshing or confirming',async t=>{
  const x=setup(t)
  for(const approve of [false,true]){
   const notes=approve?'':' Schedule confirmed by lead '
   const expectedArgs={[key]:item,p_approve:approve,p_notes:approve?null:notes.trim()}
   for(const receipt of [ok,good(work),good({id:item}),{data:item},failure]){
    x.state.responses[rpc]=receipt
    await assert.rejects(review[action](item,approve,notes),{message:failureReason})
    const write=x.calls.at(-1)
    assert.equal(write.name,rpc)
    assert.ok(write.signal instanceof AbortSignal)
    assert.deepEqual(write.args,expectedArgs)
   }
   x.state.responses[rpc]=good(item)
   await review[action](item,approve,notes)
   assert.deepEqual(x.calls.at(-1).args,expectedArgs)
  }
  assert.equal(x.calls.filter(({name})=>name===rpc).length,12)
 })
}

test('timesheet review and lock cannot appear successful without the confirmed void result',async t=>{
 const x=setup(t)
 for(const [rpc,run,args,error] of [
  ['upt_review_timesheet',()=>ops.reviewAllowedTimesheet(item,true),{p_timesheet:item,p_approve:true,p_reason:undefined},'timesheet_review_rejected'],
  ['upt_review_timesheet',()=>ops.reviewAllowedTimesheet(item,false,'Check duration'),{p_timesheet:item,p_approve:false,p_reason:'Check duration'},'timesheet_review_rejected'],
  ['upt_lock_timesheet',()=>ops.lockApprovedTimesheet(item),{p_timesheet:item},'timesheet_lock_rejected'],
 ]){
  for(const [receipt,confirmed] of [[ok,true],[{data:null},false],[{data:undefined,error:null},false],[good(item),false],[failure,false]]){
   x.state.responses[rpc]=receipt
   x.calls.length=0
   if(confirmed)await run()
   else await assert.rejects(run(),{message:error})
   assert.deepEqual(x.calls,[{name:'verify'},{name:rpc,args}])
  }
 }
 x.state.responses.upt_submit_timesheet={data:item}
 await assert.rejects(ops.submitOwnTimesheet(event),{message:'timesheet_submit_rejected'})
 x.state.responses.upt_submit_timesheet=good(item)
 assert.equal(await ops.submitOwnTimesheet(event),item)
})

test('urgent incident retry keeps its operation until both the real incident ID and server timestamp are confirmed',async t=>{
 const x=setup(t),input={operationId:work,eventId:event,workplaceId:null,message:'Fixture missing equipment',category:'equipment',urgency:'urgent'}
 const rpc='upt_sync_operation',stamp='2028-02-29T15:00:00.123456+00:00'
 for(const [receipt,confirmed] of [
  [good({id:item,server_timestamp:stamp}),true],
  [{data:{id:item,server_timestamp:stamp}},false],
  [good({id:'00000000-0000-0000-0000-000000000000',server_timestamp:stamp}),false],
  [good({id:item}),false],
  [good({id:item,server_timestamp:'2027-02-29T15:00:00Z'}),false],
  [good({id:item,server_timestamp:null}),false],
  [failure,false],
  [good({id:item,server_timestamp:stamp}),true],
 ]){
  x.state.responses[rpc]=receipt
  x.calls.length=0
  if(confirmed)assert.equal(await ops.submitOwnIncident(input),item)
  else await assert.rejects(ops.submitOwnIncident(input),{message:'incident_unconfirmed'})
  assert.deepEqual(x.calls,[{name:'verify'},{name:rpc,args:{
   p_id:work,p_type:'incident',p_payload:{event_id:event,message:input.message,category:'equipment',urgency:'urgent'},
  }}])
 }
})


test('Worker break history never turns an unconfirmed read into a new pause action',async t=>{
 const x=setup(t),signal=sig()
 const open={id:item,work_session_id:work,started_at:'2026-12-15T12:00:00.000005Z',ended_at:null}
 const prior={...open,id:event,started_at:'2026-12-15T13:00:00.000004+01:00',ended_at:open.started_at}
 for(const response of [
  ok,{data:[]},{data:[],error:false},good([null]),good([open,open]),good([open,{...open,id:event}]),
  good([{...open,work_session_id:event}]),good([{...open,id:''}]),
  good([{...open,started_at:'2026-02-31T12:00:00Z'}]),good([{...open,ended_at:undefined}]),
  good([{...open,ended_at:'2026-12-15T12:00:00.000004Z'}]),
 ]){
  x.state.selection=response
  await assert.rejects(pauses.ownSessionBreaks(person,work,signal),{message:'break_history_unavailable'})
 }
 x.state.selection=good([open,prior])
 assert.deepEqual(await pauses.ownSessionBreaks(person,work,signal),[open,prior])
})

test('Worker only confirms pause writes and payable summaries with exact acknowledgements',async t=>{
 const x=setup(t)
 for(const response of [{data:item},{data:item,error:false},good({id:item}),good(null)]){
  x.state.responses.upt_start_break=response
  await assert.rejects(pauses.startOwnBreak(work),{message:'break_start_unconfirmed'})
 }
 for(const response of [{data:null},{data:null,error:false},good({ok:true}),good(item)]){
  x.state.responses.upt_stop_break=response
  await assert.rejects(pauses.stopOwnBreak(item),{message:'break_stop_unconfirmed'})
 }
 const summary={work_session_id:work,gross_seconds:5400,break_seconds:900,break_allowance_seconds:3600,regular_break_seconds:900,excess_break_seconds:0,break_balance_seconds:2700,net_payable_seconds:5400,active_break:false}
 x.state.responses.upt_work_session_time_summary={data:[summary]}
 await assert.rejects(pauses.ownSessionTimeSummary(work,sig()),{message:'time_summary_unavailable'})
 assert.equal(x.calls.filter(c=>c.name==='upt_start_break').length,4)
 assert.equal(x.calls.filter(c=>c.name==='upt_stop_break').length,4)
})
