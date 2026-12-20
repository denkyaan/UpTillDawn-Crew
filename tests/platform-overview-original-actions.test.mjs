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
const {savePayRate,createKnowledgeArticle,generatePlanningRecommendations,applyPlanningRecommendation,dismissPlanningRecommendation,generateEventReport,snapshotPlatformConfiguration,captureEventTemplate,applyEventTemplate}=await import('../lib/actions/platform.ts').finally(()=>hook.deregister())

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
  [Error('interrupted response'),'unknown'],[{error:{code:{toString:null}}},'unknown'],[{error:{code:'P0001',message:'fixture private error'}},'rejected']]){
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
  assert.equal(outcome,'De aanvraag kon niet worden verwerkt. Probeer opnieuw.')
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
  [{upt_is_approved:()=>ok(null)},'De aanvraag kon niet worden verwerkt. Probeer opnieuw.'],
  [{upt_is_admin:()=>({data:true,error:{message:'unconfirmed'}})},'De aanvraag kon niet worden verwerkt. Probeer opnieuw.'],
 ]){
  const f=fixture(t,ok(0),gate)
  await assert.rejects(generatePlanningRecommendations(form()),{message})
  assert.deepEqual(f.writes,[])
  assert.deepEqual(f.revalidated,[])
 }
})

test('knowledge articles with a selected workplace use its confirmed event',async t=>{
 for(const [pickedEvent,receipt,expectedEvent] of [
  ['',ok({id:proposal,event_id:event}),event],
  [other,ok({id:proposal,event_id:event}),null],
  [event,ok(null),null],
  [event,null,null],
  [event,{data:{id:proposal,event_id:event}},null],
  [event,ok({id:other,event_id:event}),null],
  [event,{data:null,error:{message:'unavailable'}},null],
 ]){
  const f=fixture(t,ok(null)),calls=[]
  const fd=new FormData()
  for(const [key,value] of Object.entries({event_id:pickedEvent,workplace_id:proposal,title:'Preparation',body:'Print the checklist'}))fd.set(key,value)
  globalThis.platformOperationsFixture.db.from=name=>{
   if(name==='workplaces')return workplaceRead(proposal,receipt)
   assert.equal(name,'knowledge_articles')
   return {insert(row){
    calls.push(row)
    return {select(){return this},retry(){return this},abortSignal(){return this},async maybeSingle(){return ok({id:row.id})}}
   }}
  }
  assert.deepEqual(await createKnowledgeArticle(fd),expectedEvent?{saved:true}:{code:'platform_operation_rejected'})
  assert.deepEqual(calls.map(row=>[row.event_id,row.workplace_id]),expectedEvent?[[expectedEvent,proposal]]:[])
  assert.equal(f.revalidated.length,expectedEvent?5:0)
 }
})

test('blank knowledge article text and invalid selections are correctable without saving',async t=>{
 for(const fields of [{title:'   '},{body:'   '},{event_id:'wrong'},{workplace_id:'wrong'}]){
  const f=fixture(t,ok(null)),fd=new FormData()
  for(const [key,value] of Object.entries({title:'Preparation',body:'Print the checklist',...fields}))fd.set(key,value)
  globalThis.platformOperationsFixture.db.from=()=>assert.fail('invalid article must never reach storage')
  assert.deepEqual(await createKnowledgeArticle(fd),{code:'platform_operation_rejected'})
  assert.deepEqual(f.revalidated,[])
 }
})

function workplaceRead(workplace,receipt){
 return {
  select(value){assert.equal(value,'id,event_id');return this},
  eq(key,value){assert.deepEqual([key,value],['id',workplace]);return this},
  retry(value){assert.equal(value,false);return this},
  abortSignal(signal){assert.ok(signal instanceof AbortSignal);return this},
  async maybeSingle(){return receipt},
 }
}

for(const [action,table,payload,expected] of [
 [savePayRate,"staff_pay_rates",{user_id:event,hourly_rate:"20.35",employer_multiplier:"1.25",effective_from:"2032-02-29",notes:" shift "},
  {user_id:event,hourly_rate_cents:2035,employer_cost_multiplier_bps:12500,currency:"EUR",effective_from:"2032-02-29",notes:"shift",created_by:other}],
 [createKnowledgeArticle,"knowledge_articles",{event_id:event,workplace_id:proposal,title:" Start ",body:" Checklist ",category:" Site ",offline_critical:"on"},
  {event_id:event,workplace_id:proposal,title:"Start",body:"Checklist",category:"Site",offline_critical:true,is_published:true,created_by:other}],
]){
 test("original Platform "+table+" refreshes only after the exact created row",async t=>{
  const fd=new FormData()
  for(const [key,value] of Object.entries(payload))fd.set(key,value)
  for(const kind of ["confirmed","rejected","unknown","timeout"]){
   const f=fixture(t,ok(null)),calls=[],ready=Promise.withResolvers(),pending=Promise.withResolvers()
   globalThis.platformOperationsFixture.db.from=name=>{
    if(table==='knowledge_articles'&&name==='workplaces')return workplaceRead(proposal,ok({id:proposal,event_id:event}))
    assert.equal(name,table)
    return {insert(row){
     const record={row};calls.push(record)
     return {select(fields){record.fields=fields;return this},retry(value){record.retry=value;return this},
      abortSignal(signal){record.signal=signal;return this},maybeSingle(){
       ready.resolve()
       if(kind==="timeout")return pending.promise
       if(kind==="rejected")return Promise.resolve({error:{code:"23505"},data:null})
       return Promise.resolve(ok({id:kind==="confirmed"?row.id:other}))
      }}
    }}
   }
   if(kind==="timeout")t.mock.timers.enable({apis:["setTimeout"]})
   try{
    const result=action(fd)
    await ready.promise
    if(kind==="timeout")t.mock.timers.tick(8_000)
    assert.deepEqual(await result,kind==="confirmed"?{saved:true}:{code:"platform_operation_"+(kind==="rejected"?"rejected":"unknown")})
    const [{row,fields,retry,signal}]=calls
    assert.match(row.id,/^[0-9a-f-]{36}$/)
    assert.deepEqual(row,{id:row.id,...expected})
    assert.equal(fields,"id")
    assert.equal(retry,false)
    assert.equal(signal.aborted,kind==="timeout")
    pending.resolve(ok({id:row.id}))
    await new Promise(resolve=>setImmediate(resolve))
    assert.equal(calls.length,1)
    assert.equal(f.revalidated.length,kind==="confirmed"?5:0)
    assert.deepEqual(f.redirected,[])
   }finally{if(kind==="timeout")t.mock.timers.reset()}
  }
 })
}

test('original pay rates preserve blank defaults and reject ambiguous amounts before creating a rate',async t=>{
 const f=fixture(t,ok(null)),writes=[]
 globalThis.platformOperationsFixture.db.from=table=>{
  assert.equal(table,'staff_pay_rates')
  return {insert(row){
   writes.push(row)
   return {select(){return this},retry(){return this},abortSignal(){return this},maybeSingle:async()=>ok({id:row.id})}
  }}
 }
 const valid=()=>{
  const input=new FormData()
  for(const [key,value]of Object.entries({user_id:event,hourly_rate:'20,10',effective_from:'2032-02-29'}))input.set(key,value)
  return input
 }
 for(const edit of [
  form=>form.set('employer_multiplier','0x2'),
  form=>form.set('employer_multiplier','1e0'),
  form=>form.set('employer_multiplier','1.00001'),
  form=>form.set('employer_multiplier','5,0001'),
  form=>form.append('hourly_rate','12.50'),
  form=>form.set('effective_from','2031-02-29'),
  form=>form.set('effective_from','0000-01-01'),
  form=>form.set('notes',new File(['fixture only'],'notes.txt')),
 ]){
  const form=valid();edit(form)
  await assert.rejects(savePayRate(form))
 }
 assert.deepEqual(writes,[])
 assert.deepEqual(f.revalidated,[])
 for(const [field,bps] of [[undefined,10000],['',10000],['1,0050',10050],['5',50000]]){
  const form=valid()
  if(field!==undefined)form.set('employer_multiplier',field)
  assert.deepEqual(await savePayRate(form),{saved:true})
  const row=writes.at(-1)
  assert.equal(row.hourly_rate_cents,2010)
  assert.equal(row.employer_cost_multiplier_bps,bps)
  assert.equal(row.effective_from,'2032-02-29')
  assert.equal(row.notes,null)
 }
 assert.equal(writes.length,4)
})
