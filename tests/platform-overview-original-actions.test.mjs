import test from 'node:test'
import assert from 'node:assert/strict'
import {registerHooks} from 'node:module'

const context='globalThis.platformOperationsFixture'
const imports={
 '@/lib/supabase/crew-server':'export const createClient=async()=>'+context+'.db',
 '@/lib/save-success':'export const revalidatePath=async path=>'+context+'.revalidated.push(path)',
 'next/navigation':'export const redirect=path=>{'+context+'.redirected.push(path);throw Error("fixture redirect")}',
}
const hook=registerHooks({resolve(id,s,next){
 if(imports[id])return {url:'data:text/javascript,'+encodeURIComponent(imports[id]),shortCircuit:true}
 if(id.startsWith('@/'))return next(new URL('../'+id.slice(2)+'.ts',import.meta.url).href,s)
 return next(id,s)
}})
const {generatePlanningRecommendations,applyPlanningRecommendation,dismissPlanningRecommendation,generateEventReport,snapshotPlatformConfiguration,captureEventTemplate,applyEventTemplate}=await import('../lib/actions/platform.ts').finally(()=>hook.deregister())

const event='10000000-0000-4000-8000-000000000001'
const proposal='10000000-0000-4000-8000-000000000002'
const other='10000000-0000-4000-8000-000000000003'
const ok=data=>({data,error:null})
const overview={
 eventId:event,generatedAt:'2032-02-29T08:00:00.123456+01:00',plannedCrew:2,attendedCrew:1,noShows:1,
 plannedMinutes:240,workedMinutes:120,breakMinutes:30,netWorkedMinutes:90,varianceMinutes:-150,
 incidents:0,completedTasks:1,incompleteTasks:1,missingItems:0,damagedItems:1,missingValueCents:0,
 damagedValueCents:1200,estimatedStaffCostCents:3000,costEstimateOnly:true,
}
const form=()=>{const f=new FormData();f.set('event_id',event);f.set('recommendation_id',proposal);return f}
function fixture(t,receipt,gate={}){
 const revalidated=[],writes=[],transport=[],redirected=[],checks=[]
 let started
 const sent=new Promise(resolve=>{started=resolve})
 globalThis.platformOperationsFixture={revalidated,redirected,db:{
  auth:{getUser:async()=>{checks.push({name:"user"});return gate.user?gate.user():ok({user:{id:other}})}},
  rpc(name,args){
   if(name==='upt_is_approved'||name==='upt_is_admin'){
    const check={name,args};checks.push(check)
    const result=()=>Promise.resolve(gate[name]?gate[name]():ok(true))
    const query={
     retry(value){check.retry=value;return query},
     abortSignal(signal){check.signal=signal;return query},
     then(resolve,reject){return result().then(resolve,reject)},
    }
    return query
   }
   writes.push([name,args])
   const state={signal:null,retry:null}
   transport.push(state)
   return {
    retry(value){state.retry=value;return this},
    abortSignal(signal){state.signal=signal;return this},
    then(resolve,reject){
     started()
     const result=typeof receipt==='function'?receipt(state.signal):receipt
     return (result instanceof Error?Promise.reject(result):Promise.resolve(result)).then(resolve,reject)
    },
   }
  },
 }}
 t.after(()=>delete globalThis.platformOperationsFixture)
 return {revalidated,writes,transport,redirected,sent,checks}
}
test('original Platform actions accept only their expected signed receipts, including explicit zero recommendations',async t=>{
 for(const [operation,rpc,payload,receipt] of [
  [generatePlanningRecommendations,'upt_generate_planning_recommendations',{p_event:event},0],
  [applyPlanningRecommendation,'upt_apply_planning_recommendation',{p_recommendation:proposal},other],
  [dismissPlanningRecommendation,'upt_dismiss_planning_recommendation',{p_recommendation:proposal},null],
  [generateEventReport,'upt_generate_event_report',{p_event:event},overview],
 ]){
  const f=fixture(t,ok(receipt))
  assert.deepEqual(await operation(form()),{saved:true})
  assert.deepEqual(f.writes,[[rpc,payload]])
  assert.deepEqual(f.revalidated,['/admin/platform','/events','/shifts','/inventory','/operations'])
 }
})
test('original report rejects unknown shape or a different event, and nothing refreshes as saved',async t=>{
 for(const [value,code] of [[ok({...overview,eventId:other}),'unknown'],[ok({...overview,plannedCrew:-1}),'unknown'],
  [ok({...overview,generatedAt:'invalid'}),'unknown'],
  [ok({...overview,generatedAt:'2034-02-29T08:00:00Z'}),'unknown'],
  [ok({...overview,incidents:undefined}),'unknown'],[ok({...overview,estimatedStaffCostCents:2**53}),'unknown'],
  [ok({...overview,netWorkedMinutes:89}),'unknown'],[ok({...overview,varianceMinutes:150}),'unknown'],
  [ok({...overview,costEstimateOnly:false}),'unknown'],
  [Error('interrupted response'),'unknown'],[{error:{code:'P0001',message:'fixture private error'}},'rejected']]){
  const f=fixture(t,value)
  assert.deepEqual(await generateEventReport(form()),{code:'platform_operation_'+code})
  assert.equal(f.writes.length,1)
  assert.deepEqual(f.revalidated,[])
 }
})


const templateForm=()=>{
 const f=form()
 f.set('name','Opening crew')
 f.set('template_id',other)
 f.set('start_at','2032-02-29T08:00:00+01:00')
 f.set('end_at','2032-02-29T09:00:00+01:00')
 f.set('platform_origin','administration')
 f.append('section','workplaces')
 return f
}
const bounded=[
 [generatePlanningRecommendations,'upt_generate_planning_recommendations',form,true],
 [applyPlanningRecommendation,'upt_apply_planning_recommendation',form,true],
 [dismissPlanningRecommendation,'upt_dismiss_planning_recommendation',form,true],
 [generateEventReport,'upt_generate_event_report',form,true],
 [snapshotPlatformConfiguration,'upt_snapshot_platform_configuration',form,false],
 [captureEventTemplate,'upt_capture_event_template',templateForm,false],
 [applyEventTemplate,'upt_apply_event_template',templateForm,false],
]
for(const [operation,rpc,payload,isOverview] of bounded){
 test('original '+rpc+' stops waiting and disables network retries on interruption',async t=>{
  t.mock.timers.enable({apis:['setTimeout']})
  let release
  const stuck=new Promise(resolve=>{release=resolve})
  const f=fixture(t,()=>stuck)
  const pending=operation(payload())
  const expected=isOverview?pending.then(value=>assert.deepEqual(value,{code:'platform_operation_unknown'})):
   assert.rejects(pending,{kind:'unknown'})
  await f.sent
  t.mock.timers.tick(8_000)
  await expected
  assert.equal(f.writes.length,1)
  assert.equal(f.writes[0][0],rpc)
  assert.equal(f.transport[0].retry,false)
  assert.ok(f.transport[0].signal instanceof AbortSignal)
  assert.equal(f.transport[0].signal.aborted,true)
  release(ok(other))
  await new Promise(resolve=>setImmediate(resolve))
  assert.equal(f.writes.length,1)
  assert.deepEqual(f.revalidated,[])
  assert.deepEqual(f.redirected,[])
 })
}
test('successful templates retain the correct confirmed portal without altering writes',async t=>{
 const f=fixture(t,ok(other))
 await snapshotPlatformConfiguration(form())
 await captureEventTemplate(templateForm())
 await assert.rejects(applyEventTemplate(templateForm()),{message:'fixture redirect'})
 assert.equal(f.writes.length,3)
 assert.deepEqual(f.redirected,['/portals/administration/modules/events?view=management'])
 assert.equal(f.revalidated.length,15)
})

for(const held of ['user','upt_is_approved','upt_is_admin'])test('original Platform stops a held '+held+' check before any action can start',async t=>{
 t.mock.timers.enable({apis:['setTimeout']})
 const entered=Promise.withResolvers(), response=Promise.withResolvers()
 const f=fixture(t,ok(overview),{[held]:()=>{entered.resolve();return response.promise}})
 const pending=generateEventReport(form())
 let outcome
 const observed=pending.then(value=>{outcome=value},error=>{outcome=error.message})
 try{
  await entered.promise
  t.mock.timers.tick(6_500)
  await new Promise(resolve=>setImmediate(resolve))
  assert.equal(outcome,'Toegang kon niet worden gecontroleerd. Probeer opnieuw.')
  assert.deepEqual(f.writes,[])
  assert.deepEqual(f.revalidated,[])
  assert.equal(f.checks.length,held==='user'?1:3)
  for(const check of f.checks.slice(1)){
   assert.equal(check.retry,false)
   assert.equal(check.signal.aborted,true)
  }
 }finally{
  response.resolve(held==='user'?ok({user:{id:other}}):ok(true))
  await observed
  t.mock.timers.reset()
 }
 assert.deepEqual(f.writes,[])
 assert.deepEqual(f.redirected,[])
 assert.deepEqual(f.revalidated,[])
})

test('original Platform distinguishes rejected permissions and missing identity from a successful zero report',async t=>{
 for(const [gate,message] of [
  [{user:()=>ok({user:null})},'Aanmelden vereist.'],
  [{upt_is_approved:()=>ok(false)},'Geen toegang.'],
  [{upt_is_admin:()=>ok(false)},'Geen toegang.'],
  [{upt_is_approved:()=>ok(null)},'Toegang kon niet worden gecontroleerd. Probeer opnieuw.'],
  [{upt_is_admin:()=>({data:true,error:{message:'unconfirmed'}})},'Toegang kon niet worden gecontroleerd. Probeer opnieuw.'],
 ]){
  const f=fixture(t,ok(0),gate)
  await assert.rejects(generatePlanningRecommendations(form()),{message})
  assert.deepEqual(f.writes,[])
  assert.deepEqual(f.revalidated,[])
 }
})
