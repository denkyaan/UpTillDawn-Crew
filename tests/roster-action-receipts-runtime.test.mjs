import assert from 'node:assert/strict'
import test from 'node:test'
import {registerHooks} from 'node:module'
import {encode} from '../lib/migration/wire.ts'
import {finalOperationsActionResponse} from '../modern/src/api/native-final-operations-actions.ts'

const source='app/(app)/portals/administration/rosters/page.tsx'
const generated=new URL('../lib/migration/generated/app___app___portals__administration__rosters__page.ts',import.meta.url).href
const mocks={
 'server-only':'',
 'next/cache':'export const revalidatePath=value=>globalThis.rosterReceiptFixture.refresh.push(value)',
 'next/navigation':"export const redirect=path=>{throw Error('REDIRECT:'+path)}",
 '@/lib/administration/page-access':'export const administrationPageAccess=async()=>globalThis.rosterReceiptFixture.access??({ok:true,...globalThis.rosterReceiptFixture})',
}
const hook=registerHooks({resolve(id,context,next){
 if(context.parentURL===generated&&Object.hasOwn(mocks,id))
  return {url:'data:text/javascript,'+encodeURIComponent(mocks[id]),shortCircuit:true}
 if(id.startsWith('@/'))return next(new URL('../'+id.slice(2)+'.ts',import.meta.url).href,context)
 return next(id,context)
}})
const actions=await import(generated).finally(()=>hook.deregister())
const id=n=>'00000000-0000-4000-8000-'+String(n).padStart(12,'0')
const [actor,proposal,event,shift,staff,workplace,creator]=[1,2,3,4,5,6,7].map(id)
const endpoint='https://fixture.invalid/api/migration/actions'
const tests=[
 ['createProposal',{event,title:'  Night shift  ',start:'2027-03-27T19:30',end:'2027-03-28T01:30'},'create',
  {p_event:event,p_title:'Night shift',p_details:'',p_start:'2027-03-27T18:30:00.000Z',p_end:'2027-03-28T00:30:00.000Z'}],
 ['shiftAction',{id:proposal,action:'target',shift},'target',{p_id:proposal,p_shift:shift}],
 ['shiftAction',{id:proposal,action:'apply'},'apply',{p_id:proposal}],
 ['planNewShift',{id:proposal,workplace,staff,role:'  Inkom  ',kind:'setup',overlap:'on'},'plan_new',
  {p_id:proposal,p_workplace:workplace,p_user:staff,p_role_name:'Inkom',p_shift_kind:'setup',p_overlap_allowed:true}],
 ['changeStatus',{id:proposal,action:'submit'},'submit',{p_id:proposal}],
 ['changeStatus',{id:proposal,action:'approve'},'review',{p_id:proposal,p_approve:true,p_note:''}],
 ['changeStatus',{id:proposal,action:'reject',note:'  No match  '},'review',{p_id:proposal,p_approve:false,p_note:'No match'}],
]
const ok=data=>({data,error:null})
function fixture(result,options={}){
 const calls=[],refresh=[],transport=[]
 const admin=options.admin??true
 const user={id:actor,approved:true,account_blocked:false,isOwner:false,realIsAdmin:admin}
 const db={
  auth:{getUser:async()=>ok({user:{id:actor}})},
  rpc(name,args){
   if(name==='upt_current_session_context')return Promise.resolve(ok([{...user,role:admin?'admin':'staff',is_owner:false}]))
   if(name==='upt_is_admin')return Promise.resolve(ok(admin))
   if(name==='upt_my_portal_assignments')return Promise.resolve(ok([{portal:'administration',role:'administrative_staff',approved:true,revoked_at:null}]))
   calls.push([name,args])
   return {
    retry(value){transport.push(['retry',value]);return this},
    abortSignal(signal){transport.push(['signal',signal]);options.ready?.();return options.hang?new Promise(()=>{}):Promise.resolve(result)}
   }
  },
  from(table){
   assert.equal(table,'admin_roster_proposals')
   return {select(value){assert.equal(value,'id,created_by,status');return this},
    eq(key,value){assert.deepEqual([key,value],['id',proposal]);return this},
    retry(value){transport.push(['review-retry',value]);return this},
    abortSignal(signal){transport.push(['review-signal',signal]);return this},
    async maybeSingle(){
     options.reviewReady?.()
     return options.reviewWait??ok(options.review??{id:proposal,created_by:creator,status:'submitted'})
    }}
  },
 }
 return {db,user,calls,refresh,transport,access:options.access}
}
async function execute(runtime,name,fields,f,{status=200,locale='en',match,signal}={}){
 const form=new FormData()
 for(const [key,value] of Object.entries(fields))form.set(key,value)
 globalThis.rosterReceiptFixture=f
 try{
  if(runtime==='original'){
   if(status===200)await actions[name](form)
   else await assert.rejects(actions[name](form),error=>error.name!=='AssertionError'&&(!match||match.test(error.message)))
   return
  }
  const key=source+'#'+name, body=new FormData()
  body.set('_id',key);body.set('_args',JSON.stringify(encode([form],body)))
  const r=await finalOperationsActionResponse(new Request(endpoint,{
   method:'POST',body,signal,headers:{origin:'https://fixture.invalid','accept-language':locale}}),f.db,key)
  assert.equal(r.status,status)
  const value=await r.json()
  if(status===200)assert.equal(value.refresh,true)
  if(status===409){assert.equal(value.code,'roster_action_unconfirmed');assert.match(value.error,match??/Check the proposal/)}
  if(status===503){assert.equal(value.code,'roster_review_unavailable');assert.match(value.error,match??/Nothing changed/);assert.equal(r.headers.get('cache-control'),'private, no-store')}
  if(status!==200)assert.equal(value.refresh,undefined)
 }finally{delete globalThis.rosterReceiptFixture}
}

for(const runtime of ['original','Main']){
 for(const [action,fields,suffix,args] of tests){
  test(runtime+' roster '+suffix+' '+(fields.action??'')+' confirms one exact signed receipt and refuses uncertainty',async()=>{
   const valid=suffix==='create'?proposal:null
   for(const [result,status,match] of [
    [ok(valid),200],
    [ok(suffix==='create'?null:true),409,runtime==='original'?/Controleer het voorstel/:undefined],
    [{data:null,error:{code:'P0001',message:'synthetic database rejection'}},422],
   ]){
    const f=fixture(result)
    await execute(runtime,action,fields,f,{status,match})
    assert.deepEqual(f.calls,[['upt_admin_roster_'+suffix,args]])
    const writeTransport=f.transport.filter(([name])=>name==='retry'||name==='signal')
    assert.deepEqual(writeTransport[0],['retry',false])
    assert.ok(writeTransport[1][1] instanceof AbortSignal)
    assert.deepEqual(f.refresh,runtime==='original'&&status===200?['/portals/administration/rosters','/admin/management/rosters']:[])
   }
  })
 }
 test(runtime+' roster denies invalid transition, DST ambiguity, self-review, wrong proposal and unprivileged apply',async()=>{
  for(const [action,fields,options] of [
   ['shiftAction',{id:proposal,action:'unknown'},{}],
   ['shiftAction',{id:proposal,action:'apply'},{admin:false}],
   ['changeStatus',{id:proposal,action:'reject',note:' '},{}],
   ['changeStatus',{id:proposal,action:'approve'},{review:{id:proposal,created_by:actor,status:'submitted'}}],
   ['changeStatus',{id:proposal,action:'approve'},{review:{id:shift,created_by:creator,status:'submitted'}}],
   ['changeStatus',{id:proposal,action:'approve'},{review:{id:proposal,created_by:{id:creator},status:'submitted'}}],
   ['createProposal',{event,title:'Fixture',start:'2027-10-31T02:30',end:'2027-10-31T04:00'},{}],
  ]){
   const f=fixture(ok(null),options)
   await execute(runtime,action,fields,f,{status:422})
   assert.deepEqual(f.calls,[])
   assert.deepEqual(f.refresh,[])
  }
 })
 test(runtime+' roster timeout aborts the transport, never replays and never refreshes',async t=>{
  t.mock.timers.enable({apis:['setTimeout']})
  let ready
  const started=new Promise(resolve=>{ready=resolve})
  const f=fixture(ok(proposal),{hang:true,ready})
  const pending=execute(runtime,'createProposal',tests[0][1],f,{status:409})
  await started
  t.mock.timers.tick(8000)
  await pending
  assert.equal(f.calls.length,1)
  assert.ok(f.transport[1][1].aborted)
  assert.deepEqual(f.refresh,[])
 })
}

test('Main uncertain roster status tells the operator what to check in all four languages',async()=>{
 for(const [locale,match] of [['nl',/Controleer het voorstel/],['fr',/Vérifiez la proposition/],['en',/Check the proposal/],['de',/Prüfe den Vorschlag/]]){
  await execute('Main','createProposal',tests[0][1],fixture(ok('not an ID')),{status:409,locale,match})
 }
})

for(const runtime of ['original','Main']){
 test(runtime+' roster review always finishes an incomplete preflight without writing',async t=>{
  t.mock.timers.enable({apis:['setTimeout']})
  let ready,finish
  const started=new Promise(resolve=>{ready=resolve})
  const reviewWait=new Promise(resolve=>{finish=resolve})
  const f=fixture(ok(null),{reviewReady:ready,reviewWait})
  let settled=false
  const pending=execute(runtime,'changeStatus',{id:proposal,action:'approve'},f,{status:503})
   .finally(()=>{settled=true})
  pending.catch(()=>{})
  await started
  t.mock.timers.tick(6500)
  await new Promise(resolve=>setImmediate(resolve))
  const finishedBeforeRead=settled
  const transport=f.transport.slice()
  finish(ok({id:proposal,created_by:creator,status:'submitted'}))
  await pending
  assert.ok(finishedBeforeRead)
  assert.deepEqual(transport[0],['review-retry',false])
  assert.equal(transport[1][0],'review-signal')
  assert.ok(transport[1][1].aborted)
  assert.deepEqual(f.calls,[])
  assert.deepEqual(f.refresh,[])
 })
}

test('closing Main during roster review cancels the scoped read and never sends the review',async()=>{
 const controller=new AbortController()
 let ready,finish
 const started=new Promise(resolve=>{ready=resolve})
 const reviewWait=new Promise(resolve=>{finish=resolve})
 const f=fixture(ok(null),{reviewReady:ready,reviewWait})
 const pending=execute('Main','changeStatus',{id:proposal,action:'reject',note:'Newer roster'},f,
  {status:503,locale:'fr',match:/Rien n’a été modifié/,signal:controller.signal})
 await started
 controller.abort()
 await pending
 finish(ok({id:proposal,created_by:creator,status:'submitted'}))
 await Promise.resolve()
 assert.equal(f.transport[1][1].aborted,true)
 assert.deepEqual(f.calls,[])
})

test('failed roster review lookup reports no change in every language and does not send the rejection',async()=>{
 for(const [locale,match] of [['nl',/Er is niets gewijzigd/],['en',/Nothing changed/],['fr',/Rien n’a été modifié/],['de',/Es wurde nichts geändert/]]){
  const reviewWait=Promise.resolve({data:null,error:{message:'do not expose this database detail'}})
  const f=fixture(ok(null),{reviewWait})
  await execute('Main','changeStatus',{id:proposal,action:'reject',note:'Newer roster'},f,{status:503,locale,match})
  assert.deepEqual(f.calls,[])
  assert.deepEqual(f.refresh,[])
 }
})

const normalProposal={event,title:'Crew fixture',start:'2027-03-27T18:00',end:'2027-03-28T00:00'}
const normalAssignment={id:proposal,workplace,staff,role:'Inkom'}
function without(fields,key){
 const copy={...fields}
 delete copy[key]
 return copy
}
for(const [action,variations] of [
 ['createProposal',[
  ...['event','title','start','end'].map(key=>[without(normalProposal,key),/Invalid roster proposal/,'missing '+key]),
  [{...normalProposal,title:'x'.repeat(181)},/Invalid roster proposal/,'oversized title'],
  [{...normalProposal,details:'x'.repeat(2001)},/Roster details too long/,'oversized details'],
  [{...normalProposal,end:normalProposal.start},/Invalid roster time range/,'zero duration'],
  [{...normalProposal,end:'2027-03-27T17:59'},/Invalid roster time range/,'end before start'],
 ]],
 ['shiftAction',[
  [{action:'target',shift},/Invalid roster identifier/,'missing proposal'],
  [{id:proposal},/Unknown roster action/,'missing action'],
  [{id:proposal,action:'target'},/Invalid shift identifier/,'missing target shift'],
 ]],
 ['planNewShift',[
  ...['id','workplace','staff','role'].map(key=>[without(normalAssignment,key),/Invalid roster assignment/,'missing '+key]),
  [{...normalAssignment,role:'x'.repeat(201)},/Invalid roster assignment/,'oversized role'],
  [{...normalAssignment,kind:'training'},/Invalid roster assignment/,'unrecognized type'],
 ]],
 ['changeStatus',[
  [{action:'submit'},/Invalid roster identifier/,'missing proposal'],
  [{id:proposal},/Unknown roster status action/,'missing action'],
  [{id:proposal,action:'restore'},/Unknown roster status action/,'unrecognized transition'],
  [{id:proposal,action:'reject',note:'x'.repeat(2001)},/Rejection requires a reason/,'oversized review explanation'],
 ]],
]){
 for(const [fields,match,label] of variations)test('original roster '+action+' rejects '+label+' before any read or write',async()=>{
  const f=fixture(ok(null))
  await execute('original',action,fields,f,{status:422,match})
  assert.deepEqual(f.calls,[])
  assert.deepEqual(f.refresh,[])
  assert.deepEqual(f.transport,[])
 })
}

test('original roster permissions preserve Administration sign-in and do not write on temporary failure',async()=>{
 for(const [status,match] of [
  [401,/REDIRECT:\/login\/administration/],
  [403,/REDIRECT:\/portals/],
  [503,/Administration access temporarily unavailable/],
 ]){
  const f=fixture(ok(null),{access:{ok:false,status}})
  await execute('original','createProposal',normalProposal,f,{status,match})
  assert.deepEqual(f.calls,[])
  assert.deepEqual(f.refresh,[])
  assert.deepEqual(f.transport,[])
 }
})

test('original assigned Administration colleague can submit but cannot perform an admin review',async()=>{
 const input={id:proposal,action:'submit'}
 const draft=fixture(ok(null),{admin:false})
 await execute('original','changeStatus',input,draft)
 assert.deepEqual(draft.calls,[['upt_admin_roster_submit',{p_id:proposal}]])
 assert.deepEqual(draft.refresh,['/portals/administration/rosters','/admin/management/rosters'])
 for(const action of ['approve','reject']){
  const privileged=fixture(ok(null),{admin:false})
  await execute('original','changeStatus',{...input,action,note:'Staffing changed'},privileged,{status:422,match:/Admin required for roster review/})
  assert.deepEqual(privileged.calls,[])
  assert.deepEqual(privileged.refresh,[])
  assert.deepEqual(privileged.transport,[])
 }
})

test('original roster assignment defaults to an event shift without overlapping',async()=>{
 const f=fixture(ok(null))
 await execute('original','planNewShift',normalAssignment,f)
 assert.deepEqual(f.calls,[['upt_admin_roster_plan_new',{
  p_id:proposal,p_workplace:workplace,p_user:staff,p_role_name:'Inkom',p_shift_kind:'event',p_overlap_allowed:false,
 }]])
 assert.deepEqual(f.refresh,['/portals/administration/rosters','/admin/management/rosters'])
})

for(const runtime of ['original','Main']){
 test(runtime+' roster preserves the local midnight boundary in winter and summer proposals',async()=>{
  for(const [date,start,end,expectedStart,expectedEnd] of [
   ['winter','2027-01-15T23:30','2027-01-16T00:30','2027-01-15T22:30:00.000Z','2027-01-15T23:30:00.000Z'],
   ['summer','2027-07-15T23:30','2027-07-16T00:30','2027-07-15T21:30:00.000Z','2027-07-15T22:30:00.000Z'],
  ]){
   const f=fixture(ok(proposal))
   await execute(runtime,'createProposal',{event,title:'Fixture '+date,details:'Setup handover',start,end},f)
   assert.deepEqual(f.calls,[['upt_admin_roster_create',{p_event:event,p_title:'Fixture '+date,p_details:'Setup handover',p_start:expectedStart,p_end:expectedEnd}]])
  }
 })
 test(runtime+' roster preserves explicit teardown and rejects later stale review before any write',async()=>{
  const ready=fixture(ok(null))
  await execute(runtime,'planNewShift',{id:proposal,workplace,staff,role:' Last shift ',kind:'breakdown'},ready)
  assert.deepEqual(ready.calls,[['upt_admin_roster_plan_new',{
   p_id:proposal,p_workplace:workplace,p_user:staff,p_role_name:'Last shift',p_shift_kind:'breakdown',p_overlap_allowed:false,
  }]])
  for(const status of ['draft','approved','rejected','applied']){
   const stale=fixture(ok(null),{review:{id:proposal,created_by:creator,status}})
   await execute(runtime,'changeStatus',{id:proposal,action:'approve'},stale,{status:422})
   assert.deepEqual(stale.calls,[])
   assert.deepEqual(stale.refresh,[])
  }
 })
}
