import test from 'node:test'
import assert from 'node:assert/strict'
import {registerHooks} from 'node:module'
import {assertUuid} from '../src/shared/workflow-contracts.ts'

const fixture='globalThis.__crewDecisionsFixture'
const self='10000000-0000-4000-8000-000000000001'
const record='10000000-0000-4000-8000-000000000002'
const assignment='10000000-0000-4000-8000-000000000003'
const hooks=registerHooks({resolve(specifier,context,next){
 const parent=context.parentURL??''
 if(/\/(promotion-evidence|operational-mutations)\.ts(?:\?display-only)?$/.test(parent)){
  if(specifier==='./supabase')return {url:'data:text/javascript,export const supabase=()=>'+fixture+'.db',shortCircuit:true}
  if(specifier==='./operational-writes')return {url:'data:text/javascript,export const MIGRATION_WRITES_ENABLED='+!parent.endsWith('?display-only')+';export const verifyOwnSession=()=>'+fixture+'.verify();export const requireUuid=value=>'+fixture+'.uuid(value)',shortCircuit:true}
  if(specifier==='../../../lib/request-deadline')return next(new URL(specifier+'.ts',parent).href,context)
  if(specifier.startsWith('../shared/'))return next(new URL(specifier+'.ts',parent).href,context)
 }
 return next(specifier,context)
}})
const ops=await import('../src/lib/operational-mutations.ts')
const readOnly=await import('../src/lib/operational-mutations.ts?display-only')
const promo=await import('../src/lib/promotion-evidence.ts')
hooks.deregister()

const ok={data:null,error:null}
const failure={data:null,error:{message:'unconfirmed'}}
function setup(t){
 const calls=[]
 const state={active:true,selection:ok,result:ok}
 globalThis.__crewDecisionsFixture={
  uuid:assertUuid,
  verify:async()=>{calls.push({kind:'verify'});if(!state.active)throw Error('authentication_required');return self},
  db:{
   rpc(name,args){
    calls.push({kind:'rpc',name,args})
    if(typeof state.result==='function')return state.result()
    return state.result instanceof Error?Promise.reject(state.result):Promise.resolve(state.result)
   },
   from(table){
    const c={kind:'read',table};calls.push(c)
    const q={select:value=>{c.fields=value.split(',');return q},order:(key,option)=>{c.order=[key,option];return q},limit:n=>{c.limit=n;return q},
     abortSignal:signal=>{c.signal=signal;return Promise.resolve(state.selection)}}
    return q
   }
  }
 }
 t.after(()=>delete globalThis.__crewDecisionsFixture)
 return {state,calls}
}
const rpc=(name,args)=>({kind:'rpc',name,args})
const verified={kind:'verify'}
for(const [action,target,key,error] of [
 ['acknowledgeOwnBriefing','upt_acknowledge_briefing','p_briefing','briefing_rejected'],
 ['confirmOwnShift','upt_confirm_shift','p_shift','shift_confirmation_rejected'],
 ['acknowledgeAllowedIncident','upt_acknowledge_incident','p_incident','incident_acknowledgement_rejected'],
])test(action+' keeps the chosen record and does not retry if the action is unconfirmed',async t=>{
 const x=setup(t)
 const run=id=>ops[action](id)
 await assert.rejects(run('missing'),{message:'invalid_identifier'})
 assert.deepEqual(x.calls,[])
 await run(record)
 assert.deepEqual(x.calls,[verified,rpc(target,{[key]:record})])
 x.state.result=failure
 await assert.rejects(run(record),{message:error})
 assert.deepEqual(x.calls,[verified,rpc(target,{[key]:record}),verified,rpc(target,{[key]:record})])
})
test('shift decline requires a usable reason and preserves the exact chosen shift',async t=>{
 const x=setup(t)
 for(const bad of [' ', 'ok','x'.repeat(501)])await assert.rejects(ops.declineOwnShift(record,bad),{message:'invalid_shift_decline_reason'})
 assert.deepEqual(x.calls,[])
 const expected=rpc('upt_respond_shift',{p_shift:record,p_response:'declined',p_reason:'Overlapt met bestaande shift'})
 await ops.declineOwnShift(record,' Overlapt met bestaande shift  ')
 x.state.result=failure
 await assert.rejects(ops.declineOwnShift(record,'Overlapt met bestaande shift'),{message:'shift_decline_rejected'})
 assert.deepEqual(x.calls,[verified,expected,verified,expected])
})
test('normal session expiry blocks operational actions and promotion reviews before the service is called',async t=>{
 const x=setup(t);x.state.active=false
 for(const run of [
  ()=>ops.confirmOwnShift(record),()=>ops.declineOwnShift(record,'Planning is gewijzigd'),
  ()=>ops.acknowledgeOwnBriefing(record),()=>ops.acknowledgeAllowedIncident(record),
  ()=>promo.reviewPromotionEvidence(record,'verified','Alles is zichtbaar'),
 ])await assert.rejects(run(),{message:'authentication_required'})
 assert.deepEqual(x.calls,Array.from({length:5},()=>verified))
})
test('the controls can distinguish writable sessions from display-only mode',()=>{
 assert.equal(ops.writesAvailable(),true)
 assert.equal(readOnly.writesAvailable(),false)
})
test('promotion review list bounds and cancels the real projection, keeping empty and failed separate',async t=>{
 const x=setup(t),signal=new AbortController().signal
 const row={id:record,assignment_id:assignment,verification_status:'pending',submitted_at:'2026-12-15T12:40:00Z',verified_at:null}
 x.state.selection={data:[row],error:null}
 assert.deepEqual(await promo.adminPromotionEvidence(signal),[row])
 assert.deepEqual(x.calls[0],{kind:'read',table:'promotion_evidence',fields:Object.keys(row),limit:80,order:['submitted_at',{ascending:false}],signal})
 x.state.selection={data:[],error:null}
 assert.deepEqual(await promo.adminPromotionEvidence(signal),[])
 for(const data of [null,{},[null],[{...row,id:'invalid'}],[{...row,assignment_id:null}],
  [{...row,verification_status:'stale'}],[{...row,submitted_at:'unconfirmed'}],
  [{...row,verified_at:42}],[row,row],Array(81).fill(row)]){
  x.state.selection={data,error:null}
  await assert.rejects(promo.adminPromotionEvidence(signal),{message:'promotion_evidence_review_unavailable'})
 }
 x.state.selection=failure
 await assert.rejects(promo.adminPromotionEvidence(signal),{message:'promotion_evidence_review_unavailable'})
})
for(const verdict of ['verified','rejected','inconclusive'])test('promotion review forwards '+verdict+' only once per explicit action',async t=>{
 const x=setup(t), reason='De foto is gecontroleerd'
 const call=rpc('upt_admin_review_promotion_evidence',{p_evidence:record,p_status:verdict,p_details:reason})
 await promo.reviewPromotionEvidence(record,verdict,'  '+reason+'  ')
 assert.deepEqual(x.calls,[verified,call])
 x.state.result=failure
 await assert.rejects(promo.reviewPromotionEvidence(record,verdict,reason),{message:'evidence_review_unconfirmed'})
 assert.deepEqual(x.calls,[verified,call,verified,call])
})
test('invalid promotion review decisions do not issue a request',async t=>{
 const x=setup(t)
 await assert.rejects(promo.reviewPromotionEvidence(record,'pending','Een duidelijke reden'),{message:'invalid_verdict'})
 for(const why of ['   te kort  ','x'.repeat(1001)])await assert.rejects(promo.reviewPromotionEvidence(record,'rejected',why),{message:'review_reason_required'})
 assert.deepEqual(x.calls,[])
})
test('promotion review treats malformed and interrupted void receipts as unconfirmed',async t=>{
 const x=setup(t)
 const reason='De foto is gecontroleerd'
 const call=rpc('upt_admin_review_promotion_evidence',{p_evidence:record,p_status:'verified',p_details:reason})
 for(const result of [{data:false,error:null},{data:{},error:null},{error:null},new TypeError('Fixture interrupted')]){
  x.state.result=result
  await assert.rejects(promo.reviewPromotionEvidence(record,'verified',reason),{message:'evidence_review_unconfirmed'})
 }
 assert.deepEqual(x.calls,Array.from({length:4},()=>[verified,call]).flat())
})

test('a stalled promotion review settles as unconfirmed and does not replay a late receipt',async t=>{
 const x=setup(t)
 t.mock.timers.enable({apis:['setTimeout']})
 const reason='De foto is gecontroleerd'
 const call=rpc('upt_admin_review_promotion_evidence',{p_evidence:record,p_status:'verified',p_details:reason})
 let finish
 x.state.result=new Promise(resolve=>{finish=resolve})
 const review=promo.reviewPromotionEvidence(record,'verified',reason)
 const unconfirmed=assert.rejects(review,{message:'evidence_review_unconfirmed'})
 await Promise.resolve()
 await Promise.resolve()
 assert.deepEqual(x.calls,[verified,call])
 t.mock.timers.tick(8000)
 await unconfirmed
 finish(ok)
 await Promise.resolve()
 assert.deepEqual(x.calls,[verified,call])
})

const crewDecisions=[
 [()=>ops.acknowledgeOwnBriefing(record),'upt_acknowledge_briefing',{p_briefing:record},'briefing_rejected'],
 [()=>ops.confirmOwnShift(record),'upt_confirm_shift',{p_shift:record},'shift_confirmation_rejected'],
 [()=>ops.declineOwnShift(record,'Planning is gewijzigd'),'upt_respond_shift',{p_shift:record,p_response:'declined',p_reason:'Planning is gewijzigd'},'shift_decline_rejected'],
 [()=>ops.acknowledgeAllowedIncident(record),'upt_acknowledge_incident',{p_incident:record},'incident_acknowledgement_rejected'],
]
for(const [run,name,args,error] of crewDecisions)test(name+' only treats the completed void reply as confirmation',async t=>{
 const x=setup(t)
 for(const result of [{}, {error:null},{data:null},{data:true,error:null},{data:null,error:{message:'Offline'}},new Error('Connection interrupted')]){
  x.state.result=result
  x.calls.length=0
  await assert.rejects(run(),{message:error})
  assert.deepEqual(x.calls,[verified,rpc(name,args)])
 }
 x.calls.length=0
 x.state.result=ok
 await run()
 assert.deepEqual(x.calls,[verified,rpc(name,args)])
})
test('a held crew decision releases the controls at the deadline without replaying the action',async t=>{
 const x=setup(t)
 t.mock.timers.enable({apis:['setTimeout']})
 for(const [run,name,args,error] of crewDecisions){
  x.calls.length=0
  const entered=Promise.withResolvers(),transport=Promise.withResolvers(),retries=[]
  const q={
   retry(enabled){retries.push(enabled);return q},
   abortSignal(signal){entered.resolve(signal);return transport.promise}
  }
  x.state.result=()=>q
  const settled=assert.rejects(run(),{message:error})
  const signal=await entered.promise
  assert.equal(signal.aborted,false)
  assert.deepEqual(retries,[false])
  t.mock.timers.tick(7000)
  await settled
  assert.equal(signal.aborted,true)
  transport.resolve(ok)
  await new Promise(setImmediate)
  assert.deepEqual(x.calls,[verified,rpc(name,args)])
 }
})
