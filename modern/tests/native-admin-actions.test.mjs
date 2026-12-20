import test from "node:test"
import assert from "node:assert/strict"
import {readFileSync} from "node:fs"
import {encode} from "../../lib/migration/wire.ts"
import app from "../src/api/worker.ts"
import {nativeAdminActionAllowed,nativeAdminActionIds,originalAdminCommand,nativeAdminActionResponse} from "../src/api/native-admin-actions.ts"

const origin="https://uptilldawn-modern-main.uptilldawn.workers.dev"
const qa="https://npbjrtiolqperdgljnhi.supabase.co"
const user="aaaabbbb-cccc-4ddd-8eee-000000000001"
const event="aaaabbbb-cccc-4ddd-8eee-000000000002"
const entry="aaaabbbb-cccc-4ddd-8eee-000000000003"
const workplace="aaaabbbb-cccc-4ddd-8eee-000000000004"
const task="aaaabbbb-cccc-4ddd-8eee-000000000005"
const item="aaaabbbb-cccc-4ddd-8eee-000000000006"
const sale="aaaabbbb-cccc-4ddd-8eee-000000000007"
const report={
 eventId:event,generatedAt:"2034-01-03T08:00:00Z",plannedCrew:0,attendedCrew:0,noShows:0,
 plannedMinutes:0,workedMinutes:0,breakMinutes:0,netWorkedMinutes:0,varianceMinutes:0,
 incidents:0,completedTasks:0,incompleteTasks:0,missingItems:0,damagedItems:0,missingValueCents:0,
 damagedValueCents:0,estimatedStaffCostCents:0,costEstimateOnly:true,
}
const sourceIds=nativeAdminActionIds
const prefix=id=>"lib/actions/"+id
const cases=[
 [prefix("guestlist.ts#addGuestlistEntry"),{event_id:event,name:" Guest name ",entry_type:"artist",spots:"2",notes:" Thanks "},"upt_guestlist_add_entry",{p_event:event,p_name:"Guest name",p_entry_type:"artist",p_spots:2,p_notes:"Thanks"}],
 [prefix("guestlist.ts#updateGuestlistEntry"),{entry_id:entry,name:" Alice ",entry_type:"guest",spots:"9",notes:""},"upt_guestlist_update_entry",{p_entry:entry,p_name:"Alice",p_entry_type:"guest",p_spots:9,p_notes:undefined}],
 [prefix("guestlist.ts#removeGuestlistEntry"),{entry_id:entry},"upt_guestlist_remove_entry",{p_entry:entry}],
 [prefix("guestlist.ts#setBackstageWorkplace"),{event_id:event,workplace_id:workplace},"upt_guestlist_set_backstage_workplace",{p_event:event,p_workplace:workplace}],
 [prefix("guestlist.ts#setArtistHospitality"),{entry_id:entry,drinks:" Water ",hospitality_notes:" Vegan "},"upt_guestlist_set_artist_hospitality",{p_entry:entry,p_drinks:"Water",p_notes:"Vegan"}],
 [prefix("sales.ts#configureSaleItem"),{item_id:item,enabled:"on",sale_category:"merch",price:"13,45"},"upt_sales_configure_item",{p_item:item,p_enabled:true,p_category:"merch",p_price_cents:1345}],
 [prefix("sales.ts#setOpeningCash"),{event_id:event,workplace_id:workplace,opening_cash:"150.23"},"upt_sales_set_opening_cash",{p_event:event,p_workplace:workplace,p_opening_cash_cents:15023}],
 [prefix("sales.ts#refundSale"),{sale_id:sale,quantity:"4",notes:"Test reversal"},"upt_sales_refund",{p_sale:sale,p_quantity:4,p_notes:"Test reversal"}],
 [prefix("platform.ts#generatePlanningRecommendations"),{event_id:event},"upt_generate_planning_recommendations",{p_event:event}],
 [prefix("platform.ts#applyPlanningRecommendation"),{recommendation_id:task},"upt_apply_planning_recommendation",{p_recommendation:task}],
 [prefix("platform.ts#dismissPlanningRecommendation"),{recommendation_id:task},"upt_dismiss_planning_recommendation",{p_recommendation:task}],
 [prefix("platform.ts#generateEventReport"),{event_id:event},"upt_generate_event_report",{p_event:event}]
]
function form(values={}){const f=new FormData();for(const [key,value]of Object.entries(values))f.append(key,value);return f}
function request(id,fields={},other={}){
 const attachments=new FormData()
 const args=other.args??[form(fields)]
 attachments.set("_id",other.actualId??id)
 attachments.set("_args",other.payload??JSON.stringify(encode(args,attachments)))
 return new Request(origin+"/api/migration/actions",{
  method:"POST",
  headers:{Origin:other.origin??origin,...(other.headers??{})},
  body:attachments,signal:other.signal
 })
}
function stub({approved=true,admin=true,authorized=true,rpcError=null,guestReceipt=entry,platformResult={}}={}){
 const calls=[]
 const db={
  auth:{getUser:async()=>({data:{user:authorized?{id:user}:null},error:null})},
  rpc:async(name,args)=>{
   calls.push([name,args])
   if(name==="upt_is_approved")return {data:approved,error:null}
   if(name==="upt_is_admin")return {data:admin,error:null}
   const expected={
    upt_generate_planning_recommendations:0,upt_apply_planning_recommendation:task,
    upt_dismiss_planning_recommendation:null,upt_generate_event_report:report
   }
   const data=name==="upt_guestlist_add_entry"?guestReceipt:Object.hasOwn(platformResult,name)?platformResult[name]:expected[name]??null
   return {data,error:rpcError}
  }
 }
 return {db,calls}
}
test("exact 12 original action IDs, no caller-selected modules or accidental duplicate handlers",()=>{
 assert.equal(sourceIds.length,12)
 assert.deepEqual([...new Set(sourceIds)].sort(),[...sourceIds].sort())
 assert.deepEqual([...sourceIds].sort(),cases.map(x=>x[0]).sort())
 const registry=readFileSync(new URL("../../lib/migration/original-action-registry.ts",import.meta.url),"utf8")
 for(const id of sourceIds){
  assert.equal(nativeAdminActionAllowed(id),true)
  assert.ok(registry.includes('"'+id+'"'),"Only actions already reviewed by original source may be native")
 }
 for(const id of ["lib/actions/auth.ts#signOut","lib/actions/uptilldawn.ts#createEvent","__proto__","../../",""]){
  assert.equal(nativeAdminActionAllowed(id),false)
 }
 const originalGuest=readFileSync(new URL("../../lib/actions/guestlist.ts",import.meta.url),"utf8")
 const originalSales=readFileSync(new URL("../../lib/actions/sales.ts",import.meta.url),"utf8")
 const originalPlatform=readFileSync(new URL("../../lib/actions/platform.ts",import.meta.url),"utf8")
 for(const [id,fields,rpc,expected]of cases){
  const original=id.includes("guestlist.ts")?originalGuest:id.includes("sales.ts")?originalSales:originalPlatform
  assert.ok(original.includes('rpc(\''+rpc+'\''),"Source RPC changed for "+id)
  assert.deepEqual(originalAdminCommand(id,form(fields)),{rpc,args:expected})
 }
})
test("all 12 native administrator commands authenticate, check original admin RPC and preserve exact wire response",async()=>{
 for(const [id,fields,rpc,expected]of cases){
  const f=stub()
  const response=await nativeAdminActionResponse(request(id,fields),f.db,id)
  assert.equal(response.status,200,id)
  assert.deepEqual(await response.json(),{value:id.includes("platform.ts#")?encode({saved:true},new FormData()):["undefined"],refresh:true},id)
  assert.equal(response.headers.get("cache-control"),"private, no-store")
  assert.deepEqual(f.calls,[
   ["upt_is_approved",undefined],
   ["upt_is_admin",{uid:user}],
   [rpc,expected]
  ],id)
 }
})
test("platform planning and reports never report a missing, mismatched or malformed result as saved",async()=>{
 const values={
  upt_generate_planning_recommendations:-1,upt_apply_planning_recommendation:"invalid-shift",
  upt_dismiss_planning_recommendation:{unexpected:true},
  upt_generate_event_report:{...report,eventId:item},
 }
 for(const [id,fields,rpc] of cases.filter(([name])=>name.includes("platform.ts#"))){
  const f=stub({platformResult:{[rpc]:values[rpc]}})
  const response=await nativeAdminActionResponse(request(id,fields),f.db,id)
  assert.equal(response.status,409)
  const body=await response.json()
  assert.equal(body.code,"platform_operation_unknown")
  assert.equal(body.refresh,undefined)
  assert.equal(f.calls.filter(([name])=>name===rpc).length,1)
 }
})
test("event reports without a complete and consistent snapshot require a refresh without replay",async()=>{
 const [id,fields,rpc]=cases.at(-1)
 for(const receipt of [{...report,generatedAt:"2034-02-31T08:00:00Z"},
  {...report,missingItems:undefined},{...report,plannedMinutes:30},{...report,costEstimateOnly:false}]){
  const f=stub({platformResult:{[rpc]:receipt}})
  const response=await nativeAdminActionResponse(request(id,fields),f.db,id)
  assert.equal(response.status,409)
  assert.equal((await response.json()).code,"platform_operation_unknown")
  assert.equal(f.calls.filter(([name])=>name===rpc).length,1)
 }
})
test("guestlist creation without a verified row ID asks the operator to check the list before trying again",async()=>{
 const [id,fields,rpc]=cases[0]
 for(const guestReceipt of [null,"","record unknown"]){
  const f=stub({guestReceipt})
  const response=await nativeAdminActionResponse(request(id,fields),f.db,id)
  assert.equal(response.status,409)
  const data=await response.json()
  assert.equal(data.code,"guestlist_add_unconfirmed")
  assert.match(data.error,/Controleer eerst de gastenlijst/)
  assert.equal(data.refresh,undefined)
  assert.equal(f.calls.filter(([name])=>name===rpc).length,1)
 }
})
test("a stopped guestlist write is bounded, single-attempt and never refreshes after a late success",async()=>{
 const [id,fields,rpc]=cases[0]
 const {db,calls}=stub()
 const proceed=db.rpc
 const requestAbort=new AbortController()
 let querySignal,attempts=0,settle,started
 const inFlight=new Promise(resolve=>{started=resolve})
 db.rpc=(name,args)=>{
  if(name!==rpc)return proceed(name,args)
  attempts++
  const pending=new Promise(resolve=>{settle=resolve})
  pending.retry=enabled=>{assert.equal(enabled,false);return pending}
  pending.abortSignal=signal=>{querySignal=signal;started();return pending}
  return pending
 }
 const response=nativeAdminActionResponse(request(id,fields,{signal:requestAbort.signal}),db,id)
 await inFlight
 requestAbort.abort()
 const result=await response
 assert.equal(querySignal.aborted,true)
 assert.equal(result.status,409)
 const payload=await result.json()
 assert.equal(payload.code,"guestlist_add_unconfirmed")
 assert.equal(payload.refresh,undefined)
 settle({data:entry,error:null})
 assert.equal(attempts,1)
 assert.equal(calls.length,2)
})
test("the unconfirmed guestlist message is localized in all four supported languages",async()=>{
 const [id,fields]=cases[0]
 for(const [locale,pattern] of [["nl",/Controleer eerst de gastenlijst/],["en",/Check the guest list/],
  ["fr",/Vérifiez la liste des invités/],["de",/Prüfe zuerst die Gästeliste/]]){
  const f=stub({guestReceipt:null})
  const response=await nativeAdminActionResponse(request(id,fields,{headers:{"Accept-Language":locale}}),f.db,id)
  assert.equal(response.status,409)
  assert.match((await response.json()).error,pattern)
 }
})
test("revoked admin, unapproved user and expired authentication never reach a mutating RPC",async()=>{
 const id=cases[0][0]
 for(const params of [{approved:false},{admin:false},{authorized:false}]){
  const f=stub(params)
  const resp=await nativeAdminActionResponse(request(id,cases[0][1]),f.db,id)
  assert.equal(resp.status,params.authorized===false?401:422)
  assert.ok(f.calls.every(([name])=>name==="upt_is_approved"||name==="upt_is_admin"))
 }
 const down=stub({rpcError:{message:"private database error"}})
 const err=await nativeAdminActionResponse(request(id,cases[0][1]),down.db,id)
 assert.equal(err.status,422)
 assert.deepEqual(await err.json(),{error:"De actie kon niet worden uitgevoerd. Probeer opnieuw.",code:"action_failed"})
 assert.ok(!JSON.stringify(await err.headers).includes("private database error"))
})
test("untrusted hint cannot alter the actual source _id or circumvent form + origin bounds",async()=>{
 const id=cases[0][0]
 const examples=[
  [request(id,cases[0][1],{actualId:cases[1][0]}),404],
  [request(id,cases[0][1],{origin:"https://attacker.invalid"}),403],
  [request(id,cases[0][1],{headers:{"Sec-Fetch-Site":"cross-site"}}),403],
  [request(id,cases[0][1],{args:[]}),400],
  [request(id,cases[0][1],{payload:"{not valid json"}),400],
  [request(id,cases[0][1],{args:["not-a-form"]}),400]
 ]
 for(const [request,status]of examples){
  const f=stub()
  const response=await nativeAdminActionResponse(request,f.db,id)
  assert.equal(response.status,status)
  assert.deepEqual(f.calls,[])
 }
})
test("invalid amount, UUID, category, count or notes cannot issue any mutation",async()=>{
 for(const [id,values]of [
  [prefix("sales.ts#configureSaleItem"),{item_id:item,enabled:"on",sale_category:"token",price:"1000000.11"}],
  [prefix("sales.ts#configureSaleItem"),{item_id:item,enabled:"on",sale_category:"fraud",price:"5.00"}],
  [prefix("sales.ts#setOpeningCash"),{event_id:event,workplace_id:workplace,opening_cash:"-2"}],
  [prefix("sales.ts#refundSale"),{sale_id:sale,quantity:"0"}],
  [prefix("sales.ts#refundSale"),{sale_id:sale,quantity:"20000"}],
  [prefix("guestlist.ts#addGuestlistEntry"),{event_id:event,name:"a",entry_type:"guest",spots:"101"}],
  [prefix("guestlist.ts#removeGuestlistEntry"),{entry_id:"a"}],
  [prefix("platform.ts#generateEventReport"),{event_id:"../../bad"}]
 ]){
  const f=stub()
  const response=await nativeAdminActionResponse(request(id,values),f.db,id)
  assert.equal(response.status,422,id)
  assert.equal(f.calls.filter(([n])=>n.startsWith("upt_")&&!["upt_is_admin","upt_is_approved"].includes(n)).length,0,id)
 }
})
test("QA Worker rejects all 12 native actions before auth, parsing or Main upstream when write gate is false",async()=>{
 let forwarded=0
 const env={SUPABASE_URL:qa,SUPABASE_ANON_KEY:"sb_publishable_fixture",UPT_MIGRATION_ALLOW_WRITES:"false",
  MAIN_AUTH:{fetch:async()=>{forwarded++;return Response.json({ok:true})}}}
 for(const [id,fields]of cases){
  const req=request(id,fields)
  req.headers.set("X-UpTillDawn-Action-Hint",id)
  const response=await app.request(req,{},env)
  assert.equal(response.status,503,id)
  assert.deepEqual(await response.json(),{error:"migration_writes_disabled"})
 }
 assert.equal(forwarded,0)
})
test("missing action hint fails closed locally rather than escalating to original Main backend",async()=>{
 const id=cases[0][0]
 let forwarded=0
 const env={SUPABASE_URL:qa,SUPABASE_ANON_KEY:"sb_publishable_fixture",UPT_MIGRATION_ALLOW_WRITES:"true",
  MAIN_AUTH:{fetch:async()=>{forwarded++;throw Error("FORBIDDEN_LEGACY_PROXY")}}}
 const req=request(id,cases[0][1])
 const result=await app.request(req,{},env)
 assert.equal(result.status,404)
 assert.deepEqual(await result.json(),{error:"unknown_action"})
 assert.equal(forwarded,0)
})

test('blank sale amounts are not zero and non-decimal formats do not reach the sales RPC',async()=>{
 for(const [name,fields,key] of [
  ['configureSaleItem',{item_id:item,enabled:'on',sale_category:'merch'},'price'],
  ['setOpeningCash',{event_id:event,workplace_id:workplace},'opening_cash'],
 ]){
  const id=prefix('sales.ts#'+name)
  for(const amount of [undefined,'','   ','0x10','1e3','1.005']){
   const f=stub()
   const response=await nativeAdminActionResponse(request(id,amount===undefined?fields:{...fields,[key]:amount}),f.db,id)
   assert.equal(response.status,422,id)
   assert.ok(f.calls.every(([name])=>name==='upt_is_approved'||name==='upt_is_admin'))
  }
 }
})
test('the native sales facade preserves explicit zero and decimal comma',()=>{
 const id=prefix('sales.ts#setOpeningCash')
 const fields={event_id:event,workplace_id:workplace}
 assert.equal(originalAdminCommand(id,form({...fields,opening_cash:'0'})).args.p_opening_cash_cents,0)
 assert.equal(originalAdminCommand(id,form({...fields,opening_cash:'21,03'})).args.p_opening_cash_cents,2103)
})

test('interrupted planning write aborts the Worker DB request without refresh or replay',async()=>{
 const id=prefix("platform.ts#generatePlanningRecommendations"),f=stub(),controller=new AbortController()
 const rpc=f.db.rpc,transport={retry:null,signal:null}
 let entered,release
 const sent=new Promise(resolve=>{entered=resolve}), late=new Promise(resolve=>{release=resolve})
 f.db.rpc=(name,args)=>{
  if(name!=="upt_generate_planning_recommendations")return rpc(name,args)
  f.calls.push([name,args])
  return {
   retry(enabled){transport.retry=enabled;return this},
   abortSignal(signal){transport.signal=signal;return this},
   then(resolve,reject){entered();return late.then(resolve,reject)},
  }
 }
 const response=nativeAdminActionResponse(request(id,{event_id:event},{signal:controller.signal}),f.db,id)
 await sent
 controller.abort()
 release({data:0,error:null})
 const returned=await response
 assert.equal(returned.status,409)
 assert.equal((await returned.json()).code,"platform_operation_unknown")
 assert.equal(transport.retry,false)
 assert.equal(transport.signal?.aborted,true)
 assert.equal(f.calls.filter(([name])=>name==="upt_generate_planning_recommendations").length,1)
})

test('editing a guest cannot silently replace a blank seat count with one',async()=>{
 const [updateId,valid]=cases.find(([name])=>name.endsWith('#updateGuestlistEntry'))
 const withoutSpots={...valid};delete withoutSpots.spots
 const [createId,newGuest]=cases.find(([name])=>name.endsWith('#addGuestlistEntry'))
 assert.equal(originalAdminCommand(createId,form({...newGuest,spots:''})).args.p_spots,1)
 for(const fields of [withoutSpots,{...valid,spots:''},{...valid,spots:'  '},{...valid,spots:'0'},{...valid,spots:'1.5'}]){
  const f=stub()
  const response=await nativeAdminActionResponse(request(updateId,fields),f.db,updateId)
  assert.equal(response.status,422)
  assert.equal((await response.json()).code,'action_failed')
  assert.deepEqual(f.calls,[["upt_is_approved",undefined],["upt_is_admin",{uid:user}]])
 }
})


for(const [id,fields,rpc,args] of cases.slice(1,3)){
 test(id+' bounds stalled writes, emits localized uncertainty and never refreshes or replays',async t=>{
  const pending=Promise.withResolvers(),entered=Promise.withResolvers()
  const f=stub()
  const prior=f.db.rpc
  f.db.rpc=(name,payload)=>{
   if(name!==rpc)return prior(name,payload)
   f.calls.push([name,payload])
   return {retry(enabled){assert.equal(enabled,false);return this},abortSignal(signal){entered.resolve(signal);return pending.promise}}
  }
  t.mock.timers.enable({apis:['setTimeout']})
  const work=nativeAdminActionResponse(request(id,fields,{headers:{'accept-language':'fr-BE'}}),f.db,id)
  const signal=await entered.promise
  try{
   assert.equal(signal.aborted,false)
   t.mock.timers.tick(8_000)
   const result=await work
   assert.equal(result.status,409)
   assert.deepEqual(await result.json(),{
    error:'La modification n’est pas confirmée. Vérifiez la liste des invités avant de réessayer.',
    code:'guestlist_change_unconfirmed',
   })
   assert.equal(signal.aborted,true)
  }finally{pending.resolve({data:null,error:null})}
  await new Promise(resolve=>setImmediate(resolve))
  assert.deepEqual(f.calls,[["upt_is_approved",undefined],["upt_is_admin",{uid:user}],[rpc,args]])
 })
}

test('leaving an event report or planning form releases the outstanding access read without running the action',async()=>{
 for(const [selected,fields,business] of cases.filter(([name])=>name.includes('platform.ts#'))){
  for(const phase of ['session','approval','admin-check']){
   const f=stub(),controller=new AbortController(),started=Promise.withResolvers(),reply=Promise.withResolvers()
   const operation=phase==='approval'?'upt_is_approved':'upt_is_admin'
   const db={...f.db,
    auth:{getUser:()=>phase==='session'?(started.resolve(undefined),reply.promise):f.db.auth.getUser()},
    rpc(name,args){
     if(name!==operation||phase==='session')return f.db.rpc(name,args)
     f.calls.push([name,args])
     let signal
     return {
      retry(enabled){assert.equal(enabled,false);return this},
      abortSignal(value){signal=value;return this},
      then(resolve,reject){started.resolve(signal);return reply.promise.then(resolve,reject)},
     }
    },
   }
   const pending=nativeAdminActionResponse(request(selected,fields,{signal:controller.signal}),db,selected)
   const observed=await started.promise
   controller.abort()
   try{
    const beforeLate=await Promise.race([pending,new Promise(resolve=>setImmediate(()=>resolve(null)))])
    assert.equal(beforeLate?.status,503,phase)
    assert.equal((await beforeLate.json()).code,'action_unavailable')
    if(phase!=='session')assert.equal(observed?.aborted,true,phase)
   }finally{
    reply.resolve(phase==='session'?{data:{user:{id:user}},error:null}:{data:true,error:null})
    await pending
   }
   assert.deepEqual(f.calls.filter(([name])=>name===business),[])
   if(phase==='session')assert.deepEqual(f.calls,[])
  }
 }
})

test('event report access timeout gives a clear retry without claiming an empty report',async t=>{
 const selected=prefix('platform.ts#generateEventReport')
 const f=stub(),started=Promise.withResolvers(),reply=Promise.withResolvers()
 let checkCount=0
 const db={...f.db,rpc(name,args){
  if(name!=='upt_is_admin')return f.db.rpc(name,args)
  let signal
  checkCount++
  return {
   retry(enabled){assert.equal(enabled,false);return this},
   abortSignal(value){signal=value;return this},
   then(resolve,reject){started.resolve(signal);return reply.promise.then(resolve,reject)},
  }
 }}
 t.mock.timers.enable({apis:['setTimeout']})
 try{
  const result=nativeAdminActionResponse(request(selected,{event_id:event}),db,selected)
  const signal=await started.promise
  t.mock.timers.tick(4500)
  const response=await result
  assert.equal(response.status,503)
  assert.equal((await response.json()).code,'action_unavailable')
  assert.equal(signal.aborted,true)
  reply.resolve({data:true,error:null})
  await new Promise(setImmediate)
  assert.equal(checkCount,1)
  assert.equal(f.calls.some(([name])=>name==='upt_generate_event_report'),false)
 }finally{reply.resolve();t.mock.timers.reset()}
})
