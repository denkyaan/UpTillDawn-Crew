import test from "node:test"
import assert from "node:assert/strict"
import {readFileSync} from "node:fs"
import {decode,encode} from "../../lib/migration/wire.ts"
import app from "../src/api/worker.ts"
import {finalCrewActionIds,finalCrewActionAllowed,finalCrewActionResponse} from "../src/api/native-final-crew-actions.ts"
import {finalOperationsActionIds,finalOperationsActionAllowed,finalOperationsActionResponse} from "../src/api/native-final-operations-actions.ts"
import {finalAdminDetailsActionIds,finalAdminDetailsAllowed,finalAdminDetailsResponse} from "../src/api/native-final-admin-details.ts"
import {finalFinanceActionIds,finalFinanceActionAllowed,finalFinanceResponse} from "../src/api/native-final-finance-actions.ts"
import {finalAgreementsActionIds,finalAgreementsAllowed,finalAgreementsResponse} from "../src/api/native-final-agreements-actions.ts"

const origin="https://uptilldawn-modern-main.uptilldawn.workers.dev"
const actorId="aaaabbbb-cccc-4ddd-8eee-000000000001"
const subject="aaaabbbb-cccc-4ddd-8eee-000000000002"
const event="aaaabbbb-cccc-4ddd-8eee-000000000003"
const all=[...finalCrewActionIds,...finalOperationsActionIds,...finalAdminDetailsActionIds,
 ...finalFinanceActionIds,...finalAgreementsActionIds]
const groups=[
 [finalCrewActionIds,finalCrewActionAllowed],[finalOperationsActionIds,finalOperationsActionAllowed],
 [finalAdminDetailsActionIds,finalAdminDetailsAllowed],[finalFinanceActionIds,finalFinanceActionAllowed],
 [finalAgreementsActionIds,finalAgreementsAllowed]
]
function post(id,fields={},opts={}){
 const fd=new FormData()
 for(const [key,value] of Object.entries(fields))
  for(const entry of Array.isArray(value)?value:[value])fd.append(key,entry)
 const body=new FormData()
 body.set("_id",opts.idOverride||id)
 body.set("_args",JSON.stringify(encode(opts.noForm?[]:[fd],body)))
 return new Request(origin+"/api/migration/actions",{
  method:"POST",
  headers:{Origin:opts.origin||origin,"Sec-Fetch-Site":"same-origin",
   "X-UpTillDawn-Action-Hint":id},body,signal:opts.signal
 })
}
function fixture({role="admin",admin=true,assignments=[],accountBlocked=false,roster=null,driverShift=null,driverDetailsWrite,driverDetailsRead,driverCleanup,taskWrite,taskRead,taskCreate,taskRecipients=[],billingRead,briefingWrite,briefingManager,briefingFeature,briefingRecipient,workAttachmentRead,workAttachmentUpload,workAttachmentLink}={}){
 const calls=[]
 const user={id:actorId,role,effective_role:role,approved:true,
  account_blocked:accountBlocked,is_owner:false}
 const query=table=>{
  let changedBriefing,financeLineId,briefingId,attachmentCount,billingSignal,billingRetries,memberUserId,memberRead
  const q={
   select:(fields,options)=>{attachmentCount=table==="work_attachments"&&fields==="id"&&options?.head===true&&options?.count==="exact";return q},eq:(key,value)=>{if(table==="task_assignments")calls.push(["eq",key,value]);if(table==="admin_financial_lines"&&key==="id")financeLineId=value;if(table==="event_members"&&key==="user_id")memberUserId=value;return q},in:()=>q,is:()=>q,not:()=>q,
   lte:()=>q,neq:()=>q,order:()=>q,limit:()=>q,
   update:value=>{calls.push(["update",table,value]);if(["briefings","personal_instructions"].includes(table))changedBriefing=value;return q},
   insert:value=>{calls.push(["insert",table,value]);if(table==="admin_financial_lines")financeLineId=value.id;if(["briefings","personal_instructions"].includes(table))briefingId=value.id;return q},
   delete:()=>{calls.push(["delete",table]);return q},
   single:async()=>{
    if(briefingId&&briefingWrite)return briefingWrite("insert",billingSignal,{id:briefingId})
    return {data:{id:briefingId??subject,event_id:event,workplace_id:null,status:"draft"},error:null}
   },
   retry:value=>{billingRetries=value;return q},abortSignal:signal=>{billingSignal=signal;return q},
   maybeSingle:()=>{
    if(table==="event_members"&&memberUserId){
     memberRead=memberUserId===actorId?briefingManager:briefingRecipient
     if(memberRead)return q
    }
    return (async()=>{
    if(table==="shifts")return {data:driverShift,error:null}
    if(table==="event_members"&&memberUserId)return {data:{user_id:memberUserId},error:null}
    if(changedBriefing)return briefingWrite?briefingWrite("update",billingSignal,{id:subject,...changedBriefing}):{data:{id:subject,...changedBriefing},error:null}
    if(table==="task_assignments"&&taskRead)return taskRead()
    if(table==="tasks"&&driverCleanup)return driverCleanup()
    if(table==="admin_billing_profile"&&billingRead){
     assert.equal(billingRetries,false)
     assert.ok(billingSignal instanceof AbortSignal)
     calls.push(["read",table]);return billingRead(billingSignal)
    }
    if(table==="driver_task_details"){calls.push(["read",table]);return driverDetailsRead?.()??{data:null,error:null}}
    return {data:table==="admin_roster_proposals"&&roster?roster:{id:subject,event_id:event,workplace_id:null,status:"draft"},error:null}
    })()
   },
   then:(resolve,reject)=>Promise.resolve().then(()=>{
    if(memberRead){assert.equal(billingRetries,false);assert.ok(billingSignal instanceof AbortSignal);return memberRead()}
    return attachmentCount?(workAttachmentRead?.(billingSignal)??{count:0,error:null}):table==="work_attachments"&&workAttachmentLink?workAttachmentLink(billingSignal):{data:taskRecipients.length&&["event_members","event_availability"].includes(table)?taskRecipients.map(user_id=>({user_id})):table==="admin_billing_profile"&&billingRead?[{singleton:true}]:[{id:financeLineId??subject}],error:null}
   }).then(resolve,reject)
  }
  return q
 }
 const db={
  auth:{getUser:async()=>({data:{user:{id:actorId}},error:null})},
  rpc(name,args){
   calls.push(["rpc",name,args])
   if(name==="upt_receive_invoice_inventory")return {retry(retry){
    assert.equal(retry,false)
    return {abortSignal:async signal=>{assert.equal(signal.aborted,false);return {data:true,error:null}}}
   }}
   return (async()=>{
   if(name==="upt_current_session_context")return {data:[user],error:null}
   if(name==="upt_feature_allowed"&&briefingFeature)return briefingFeature(args)
   if(name==="upt_is_admin")return {data:admin,error:null}
   if(name==="upt_my_portal_assignments")return {data:assignments,error:null}
   if(name==="upt_assign_task"&&taskWrite)return taskWrite(args)
   if(name==="upt_create_assigned_task"&&taskCreate)return taskCreate()
   if(name==="upt_create_assigned_task"&&driverShift)return {data:subject,error:null}
   if(name==="upt_mark_notification_read")return {data:null,error:null}
   if(name==="upt_set_driver_task_details")return driverDetailsWrite?.(args)??{data:null,error:null}
   if(name==="upt_admin_roster_create")return {data:subject,error:null}
   if(/^upt_admin_roster_(target|apply|plan_new|submit|review)$/.test(name))return {data:null,error:null}
   return {data:true,error:null}
   })()
  },
  from:table=>{calls.push(["from",table]);return query(table)},
  storage:{from:bucket=>({
   upload:async path=>{calls.push(["upload",bucket]);return workAttachmentUpload?.()??{data:{path,fullPath:bucket+"/"+path,id:subject},error:null}},
   remove:async()=>{calls.push(["remove",bucket]);return {error:null}}
  })}
 }
 return {db,calls}
}
test("exactly all 57 remaining actions are registered once and source-exact",()=>{
 assert.deepEqual(groups.map(([ids])=>ids.length),[8,16,11,16,6])
 assert.equal(all.length,57)
 assert.equal(new Set(all).size,57)
 const registry=readFileSync(new URL("../../lib/migration/original-action-registry.ts",import.meta.url),"utf8")
 for(const [group,allowed] of groups)for(const id of group){
  assert.equal(allowed(id),true,id)
  assert.ok(registry.includes('"'+id+'"'),"Registered original action "+id)
  const [source,name]=id.split("#")
  const original=readFileSync(new URL("../../"+source,import.meta.url),"utf8")
  assert.ok(original.includes("function "+name+"("),"Original function missing: "+id)
 }
 assert.equal(all.some(id=>id.includes("fake")||id.includes("template-placeholder")),false)
})
test("all 57 candidate actions are blocked at the public Worker boundary",async()=>{
 const env={SUPABASE_URL:"https://npbjrtiolqperdgljnhi.supabase.co",
  SUPABASE_ANON_KEY:"sb_publishable_fixture",UPT_MIGRATION_ALLOW_WRITES:"false",
  MAIN_AUTH:{fetch:async()=>{throw Error("Should never forward disabled writes")}}}
 for(const id of all){
  const res=await app.request(post(id),{},env)
  assert.equal(res.status,503,id)
  assert.deepEqual(await res.json(),{error:"migration_writes_disabled"},id)
 }
})
test("selected signed source actions preserve authorization and write shape",async()=>{
 const checks=[
  [finalCrewActionResponse,finalCrewActionIds.find(x=>x.endsWith("#updateBriefing")),
   {id:subject,title:"Crew brief",body:"Approved briefing body"}],
  [finalOperationsActionResponse,finalOperationsActionIds.find(x=>x.endsWith("#markAdministrationNotificationRead")),
   {notification_id:subject}],
  [finalAdminDetailsResponse,finalAdminDetailsActionIds.find(x=>x.endsWith("#receive")),
   {line:subject,item:subject,request:subject,quantity:"4"}],
  [finalFinanceResponse,finalFinanceActionIds.find(x=>x.endsWith("#createDraft")),
   {kind:"quote",net_amount:"25.00",tax_amount:"5.25"}],
  [finalAgreementsResponse,finalAgreementsActionIds.find(x=>x.endsWith("#saveTerms")),
   {id:subject,terms_revision:"2026-03-02T11:00:00Z",agreement_payment_terms:"30 days",agreement_cancellation_terms:"Written notice",
    agreement_liability_terms:"Policy",agreement_governing_law:"Belgium"}]
 ]
 for(const [handler,id,form] of checks){
  assert.ok(id)
  const f=fixture()
  const res=await handler(post(id,form),f.db,id)
  assert.equal(res.status,200,id)
  assert.ok(f.calls.some(x=>x[0]==="rpc"&&x[1]==="upt_current_session_context"),id)
 }
})
test("cross-origin and forged IDs reject before touching the backend",async()=>{
 const id=finalFinanceActionIds.find(x=>x.endsWith("#createDraft"))
 for(const opts of [{origin:"https://attacker.invalid"},{idOverride:finalFinanceActionIds[0]}]){
  const f=fixture()
  const response=await finalFinanceResponse(post(id,{},opts),f.db,id)
  assert.equal(response.status,opts.origin?403:404)
  assert.equal(f.calls.length,0)
 }
})
test("non-admin cannot approve roster or financial documents",async()=>{
 const ids=[
  finalOperationsActionIds.find(x=>x.endsWith("#changeStatus")),
  finalFinanceActionIds.find(x=>x.endsWith("#updateFinancialStatus")),
  finalAgreementsActionIds.find(x=>x.endsWith("#approveAgreement"))
 ]
 for(const id of ids){
  const f=fixture({role:"staff",admin:false})
  const response=id.includes("/rosters/")?
   await finalOperationsActionResponse(post(id,{id:subject,action:"approve"}),f.db,id):
   id.includes("finance/page.tsx")?
   await finalFinanceResponse(post(id,{document_id:subject,status:"approved"}),f.db,id):
   await finalAgreementsResponse(post(id,{id:subject,version_id:subject}),f.db,id)
  assert.equal(response.status,422,id)
  assert.equal(f.calls.some(x=>["insert","update","delete","upload"].includes(x[0])),false,id)
 }
})

test("native invoice draft saves exact line precision and rejects excess precision without mutation",async()=>{
 const values={document_id:subject,line_id:event,description:"Measured amount",quantity:"1.234",unit_price:"0.0123",vat_rate:"21.12"}
 for(const [name,verb] of [["addInvoiceLine","insert"],["updateInvoiceLine","update"]]){
  const id=finalFinanceActionIds.find(x=>x.endsWith("#"+name))
  const f=fixture()
  const res=await finalFinanceResponse(post(id,values),f.db,id)
  assert.equal(res.status,200)
  assert.equal((await res.json()).redirect,"/portals/administration/finance")
  const expected={description:values.description,quantity:1.234,unit_price:0.0123,vat_rate:21.12}
  if(verb==="insert"){
   const written=f.calls.find(x=>x[0]===verb&&x[1]==="admin_financial_lines")?.[2]
   assert.match(written?.id,/^[a-f0-9-]{36}$/i)
   expected.id=written.id
   expected.document_id=subject
  }
  assert.deepEqual(f.calls.filter(x=>x[0]===verb&&x[1]==="admin_financial_lines"),[[verb,"admin_financial_lines",expected]])
  const bad=fixture()
  const denied=await finalFinanceResponse(post(id,{...values,unit_price:"0.01234"}),bad.db,id)
  assert.equal((await denied.json()).redirect,"/portals/administration/finance?error=1")
  assert.equal(bad.calls.some(x=>x[0]===verb),false)
 }
})

test('signed native roster actions refresh their current source view rather than switching portals',async()=>{
 for(const [name,fields,rpc] of [
  ['createProposal',{event,title:'Fixture roster',start:'2035-01-10T12:00',end:'2035-01-10T13:00'},'upt_admin_roster_create'],
  ['shiftAction',{id:subject,shift:event,action:'target'},'upt_admin_roster_target'],
  ['shiftAction',{id:subject,action:'apply'},'upt_admin_roster_apply'],
  ['planNewShift',{id:subject,workplace:event,staff:actorId,role:'Crew'},'upt_admin_roster_plan_new'],
  ['changeStatus',{id:subject,action:'submit'},'upt_admin_roster_submit'],
  ['changeStatus',{id:subject,action:'approve'},'upt_admin_roster_review'],
 ]){
  const id='app/(app)/portals/administration/rosters/page.tsx#'+name
  const f=fixture({roster:{id:subject,status:'submitted',created_by:subject}})
  const result=await finalOperationsActionResponse(post(id,fields),f.db,id)
  assert.equal(result.status,200,name+' '+rpc)
  const response=await result.json()
  assert.equal(response.refresh,true)
  assert.equal(response.redirect,undefined)
  assert.equal(f.calls.filter(x=>x[0]==='rpc'&&x[1]===rpc).length,1)
 }
})

test("Driver bookings persist the Belgian wall clock and reject DST gaps or ambiguous times before writing",async()=>{
 const id=finalCrewActionIds.find(x=>x.endsWith("#createDriverTransportTask"))
 const driverShift={id:subject,event_id:event,workplace_id:subject,user_id:actorId,status:"scheduled",response_status:"accepted",workplaces:{name:"Driver"},events:{}}
 for(const [local,scheduled,notice] of [
  ["2026-07-18T20:30","2026-07-18T18:30:00.000Z","2026-07-18T17:50:00.000Z"],
  ["2026-12-19T20:30","2026-12-19T19:30:00.000Z","2026-12-19T18:50:00.000Z"],
  ["2026-03-29T02:30",null,null],["2026-10-25T02:30",null,null],["2026-02-30T12:00",null,null],
 ]){
  const f=fixture({driverShift})
  const request=post(id,{shift_id:subject,direction:"pickup",passenger_name:"QA Passenger",passenger_phone:"0000",
   address:"Synthetic QA location",scheduled_at:local,manual_travel_minutes:"25",manual_route_km:"12.5"})
  const response=await finalCrewActionResponse(request,f.db,id)
  assert.equal(response.status,scheduled?200:422,local)
  const detail=f.calls.find(x=>x[1]==="upt_set_driver_task_details")?.[2]
  assert.equal(detail?.p_scheduled_at??null,scheduled,local)
  assert.equal(detail?.p_notify_at??null,notice,local)
  assert.equal(f.calls.filter(x=>x[1]==="upt_create_assigned_task").length,scheduled?1:0,local)
 }
})

test("Driver booking validates the optional artist reference before creating a task",async()=>{
 const id=finalCrewActionIds.find(x=>x.endsWith("#createDriverTransportTask"))
 const f=fixture({driverShift:{id:subject,event_id:event,workplace_id:subject,user_id:actorId,status:"scheduled",response_status:"accepted",workplaces:{name:"Driver"},events:{}}})
 const request=post(id,{shift_id:subject,direction:"pickup",passenger_name:"QA Passenger",passenger_phone:"0000",
  address:"Synthetic QA location",scheduled_at:"2026-07-18T20:30",manual_travel_minutes:"25",
  manual_route_km:"12.5",guestlist_entry_id:"outdated-selection"})
 assert.equal((await finalCrewActionResponse(request,f.db,id)).status,422)
 assert.equal(f.calls.some(x=>x[1]==="upt_create_assigned_task"||x[0]==="delete"),false)
})

test("Online Driver trip saves verified distance and rejects incomplete or impossible estimates before creating a task",async(t)=>{
 const id=finalCrewActionIds.find(x=>x.endsWith("#createDriverTransportTask"))
 const fields={shift_id:subject,direction:"dropoff",passenger_name:"QA Passenger",passenger_phone:"0000",
  address:"Synthetic destination",scheduled_at:"2026-07-18T20:30",use_online_route:"on",guestlist_entry_id:subject}
 for(const [label,source,payload,status] of [
  ["address fallback",{address:"Synthetic venue"},{time:1481,distance:12456},200],
  ["event coordinates",{latitude:50.88,longitude:4.71},{time:1481,distance:12456},200],
  ["stored decimals",{latitude:"50.88",longitude:"4.71"},{time:1481,distance:12456},200],
  ["invalid stored coordinates with address",{latitude:"",longitude:4.71,address:"Synthetic venue"},{time:1481,distance:12456},200],
  ["same location",{latitude:50.88,longitude:4.71},{time:0,distance:0},200],
  ["missing distance",{latitude:50.88,longitude:4.71},{time:1481},422],
  ["negative distance",{latitude:50.88,longitude:4.71},{time:1481,distance:-10},422],
  ["out-of-bounds duration",{latitude:50.88,longitude:4.71},{time:86401,distance:12000},422],
  ["out-of-bounds distance",{latitude:50.88,longitude:4.71},{time:1481,distance:2000001},422],
  ["unavailable provider",{latitude:50.88,longitude:4.71},null,422],
  ["redirected provider",{latitude:50.88,longitude:4.71},"redirect",422],
  ["oversized provider",{latitude:50.88,longitude:4.71},"oversized",422],
 ]){
  await t.test(label,async(t)=>{
   const queries=[]
   t.mock.method(globalThis,"fetch",async(input,options)=>{
    assert.equal(options.redirect,"manual")
    const url=new URL(input)
    assert.equal(url.origin,"https://api.geoapify.com")
    assert.equal(url.searchParams.get("apiKey"),"fixture-only")
    queries.push(url)
    if(url.pathname.endsWith("/geocode/search"))return Response.json({results:[url.searchParams.get("text")==="Synthetic venue"?{lat:50.88,lon:4.71}:{lat:50.91,lon:4.78}]})
    assert.equal(url.pathname,"/v1/routing")
    assert.equal(url.searchParams.get("waypoints"),"50.88,4.71|50.91,4.78")
    if(!payload)return new Response(null,{status:503})
    if(payload==="redirect")return new Response(null,{status:302,headers:{location:"https://fixture.invalid/moved"}})
    if(payload==="oversized")return Response.json({features:[{properties:{time:1481,distance:12456}}],padding:"x".repeat(1024*1024)})
    return Response.json({features:[{properties:payload}]})
   })
   const f=fixture({driverShift:{id:subject,event_id:event,workplace_id:subject,user_id:actorId,status:"scheduled",response_status:"accepted",workplaces:{name:"Driver"},events:source}})
   const response=await finalCrewActionResponse(post(id,fields),f.db,id,async()=>"fixture-only")
   assert.equal(response.status,200)
   const body=await response.json()
   if(status!==200){
    assert.deepEqual(body.value,encode({code:"driver_route_unavailable"},new FormData()))
    assert.equal(body.refresh,false)
   }
   assert.equal(queries.length,source.address?3:2)
   assert.equal(f.calls.filter(x=>x[1]==="upt_create_assigned_task").length,status===200?1:0)
   assert.equal(f.calls.some(x=>x[0]==="delete"),false)
   const detail=f.calls.find(x=>x[1]==="upt_set_driver_task_details")?.[2]
   if(status!==200){assert.equal(detail,undefined);return}
   assert.equal(detail.p_estimated_drive_minutes,label==="same location"?1:25)
   assert.equal(detail.p_expected_km,label==="same location"?0:12.46)
   assert.equal(detail.p_notify_at,label==="same location"?"2026-07-18T18:14:00.000Z":"2026-07-18T17:50:00.000Z")
   assert.equal(detail.p_guestlist_entry,subject)
  })
 }
})

test("Online Driver trip rejects impossible coordinates without sending a route request or creating a task",async t=>{
 const id=finalCrewActionIds.find(x=>x.endsWith("#createDriverTransportTask"))
 const fields={shift_id:subject,direction:"pickup",passenger_name:"QA Passenger",passenger_phone:"0000",
  address:"Synthetic destination",scheduled_at:"2026-07-18T20:30",use_online_route:"on"}
 for(const [eventPoint,destination,expectedGeocodes] of [
  [{latitude:91,longitude:4.71},{lat:50.91,lon:4.78},0],
  [{latitude:50.88,longitude:4.71},{lat:50.91,lon:-181},1],
  [{latitude:50.88,longitude:4.71},{lat:"50.91",lon:4.78},1],
 ]){
  await t.test(JSON.stringify([eventPoint,destination]),async t=>{
   const queries=[];let keyReads=0
   t.mock.method(globalThis,"fetch",async input=>{
    queries.push(new URL(input).pathname)
    return Response.json({results:[destination]})
   })
   const f=fixture({driverShift:{id:subject,event_id:event,workplace_id:subject,user_id:actorId,status:"scheduled",response_status:"accepted",workplaces:{name:"Driver"},events:eventPoint}})
   const response=await finalCrewActionResponse(post(id,fields),f.db,id,async()=>{keyReads++;return "fixture-only"})
   assert.equal(response.status,200)
   assert.deepEqual((await response.json()).value,encode({code:"driver_route_unavailable"},new FormData()))
   assert.deepEqual(queries,Array(expectedGeocodes).fill("/v1/geocode/search"))
   assert.equal(keyReads,expectedGeocodes)
   assert.equal(f.calls.some(x=>x[1]==="upt_create_assigned_task"),false)
  })
 }
})

test("Driver detail confirmation never removes a potentially saved trip",async t=>{
 const id=finalCrewActionIds.find(x=>x.endsWith("#createDriverTransportTask"))
 const fields={shift_id:subject,direction:"pickup",passenger_name:"QA Passenger",passenger_phone:"0000",address:"Synthetic venue",
  scheduled_at:"2026-07-18T20:30",manual_travel_minutes:"25",manual_route_km:"12.5",guestlist_entry_id:subject}
 const driverShift={id:subject,event_id:event,workplace_id:subject,user_id:actorId,status:"scheduled",response_status:"accepted",workplaces:{name:"Driver"},events:{}}
 for(const [label,status,shouldDelete] of [
  ["gateway lost confirmation",200,false],["transport rejected",200,false],["different details",409,false],
  ["lookup unavailable",409,false],["definitive validation rejection",422,true],
  ["empty removal receipt",409,true],["mismatched removal receipt",409,true],["transport lost during removal",409,true],
 ]){
  await t.test(label,async()=>{
   let detail
   const f=fixture({driverShift,
    driverDetailsWrite:args=>{
     if(shouldDelete)return {data:null,error:{code:"P0001"}}
     detail={task_id:args.p_task,direction:args.p_direction,guestlist_entry_id:args.p_guestlist_entry,
      scheduled_at:args.p_scheduled_at.replace(".000Z","+00:00"),notify_at:args.p_notify_at.replace(".000Z","+00:00"),
      estimated_drive_minutes:args.p_estimated_drive_minutes,expected_km:String(args.p_expected_km)}
     if(label==="transport rejected")throw Error("Fixture transport exception")
     return {data:null,error:{code:"",message:"Gateway unavailable"}}
    },
    driverCleanup:()=>{
     if(label==="transport lost during removal")throw Error("Removal interrupted")
     return {data:label==="empty removal receipt"?null:{id:label==="mismatched removal receipt"?event:subject},error:null}
    },
    driverDetailsRead:()=>{
     if(label==="lookup unavailable")throw Error("Fixture reading failed")
     return {data:label==="different details"?{...detail,estimated_drive_minutes:27}:detail,error:null}
    },
   })
   const result=await finalCrewActionResponse(post(id,fields),f.db,id)
   assert.equal(f.calls.filter(x=>x[1]==="upt_set_driver_task_details").length,1)
   assert.equal(f.calls.some(x=>x[0]==="delete"),shouldDelete)
   assert.equal(f.calls.filter(x=>x[0]==="read"&&x[1]==="driver_task_details").length,shouldDelete?0:1)
   assert.equal(result.status,status)
   if(status===200)assert.equal((await result.json()).refresh,true)
   if(status===409)assert.equal((await result.json()).code,"driver_trip_unconfirmed")
  })
 }
})

test('general and personal briefing saves share the form limit and never silently truncate',async()=>{
 for(const [name,table] of [['createBriefing','briefings'],['createPersonalInstruction','personal_instructions'],
  ['updateBriefing','briefings'],['updatePersonalInstruction','personal_instructions']]){
  const id=finalCrewActionIds.find(x=>x.endsWith('#'+name))
  const fields={id:subject,event_id:event,user_id:actorId,title:'Long instruction fixture'}
  const body='a'.repeat(20_000)
  const valid=fixture()
  const accepted=await finalCrewActionResponse(post(id,{...fields,body}),valid.db,id)
  assert.equal(accepted.status,200,name)
  assert.deepEqual(valid.calls.filter(x=>['insert','update'].includes(x[0])).map(x=>[x[1],x[2].body]),[[table,body]],name)
  const invalid=fixture()
  const rejected=await finalCrewActionResponse(post(id,{...fields,body:body+'b'}),invalid.db,id)
  assert.equal(rejected.status,422,name)
  assert.equal(invalid.calls.some(x=>['insert','update','delete','upload'].includes(x[0])),false,name)
 }
})

test('briefing shares six slots between document and any photos; overage writes nothing',async()=>{
 const id=finalCrewActionIds.find(x=>x.endsWith('#createBriefing'))
 const png=Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jRysAAAAASUVORK5CYII=','base64')
 const photos=Array.from({length:6},(_,n)=>new File([png],'p'+n+'.png',{type:'image/png'}))
 const fields={event_id:event,title:'Attachment limit fixture',body:'Exact counts',briefing_document:new File(['Fixture'],'file.txt',{type:'text/plain'})}
 const accepted=fixture()
 assert.equal((await finalCrewActionResponse(post(id,{...fields,photos:photos.slice(0,5)}),accepted.db,id)).status,200)
 assert.equal(accepted.calls.filter(x=>x[0]==='upload').length,6)
 const inserts=accepted.calls.filter(x=>x[0]==='insert'&&x[1]==='work_attachments')
 assert.equal(inserts.length,6)
 assert.equal(inserts.filter(x=>x[2].mime_type==='text/plain').length,1)
 const rejected=fixture()
 assert.equal((await finalCrewActionResponse(post(id,{...fields,photos}),rejected.db,id)).status,422)
 assert.equal(rejected.calls.some(x=>['insert','update','delete','upload'].includes(x[0])),false)
})

test("Main task creation verifies additional recipient receipts and localizes an unconfirmed save",async()=>{
 const id=finalCrewActionIds.find(x=>x.endsWith("#createTask"))
 const first=actorId,second=event
 const fields={event_id:event,title:"Fixture task",user_id:[first,second,second]}
 const row={id:event,task_id:subject,user_id:second}
 for(const [locale,expected] of [
  ["nl","Controleer Taken"],["fr","Vérifiez les tâches"],["en","Check Tasks"],["de","Prüfe die Aufgaben"],
 ]){
  for(const matched of [true,false]){
   const f=fixture({
    taskRecipients:[first,second],
    taskCreate:()=>({data:subject,error:null}),
    taskWrite:()=>({error:{code:"FETCH_ERROR"}}),
    taskRead:()=>({data:matched?row:{...row,user_id:first},error:null}),
   })
   const request=post(id,fields)
   request.headers.set("accept-language",locale)
   const result=await finalCrewActionResponse(request,f.db,id)
   const writes=f.calls.filter(([,name])=>name==="upt_assign_task")
   assert.deepEqual(writes,[["rpc","upt_assign_task",{p_task:subject,p_user:second}]])
   assert.deepEqual(f.calls.filter(([kind])=>kind==="eq"),[["eq","task_id",subject],["eq","user_id",second]])
   assert.ok(!f.calls.some(([kind])=>kind==="delete"))
   assert.equal(result.status,matched?200:409)
   if(!matched){
    const body=await result.json()
    assert.equal(body.code,"task_save_unconfirmed")
    assert.ok(body.error.includes(expected),locale)
    assert.equal(result.headers.get("cache-control"),"private, no-store")
   }
  }
 }
})

test("Driver trip does not plan or save against an unrelated or incomplete shift response",async()=>{
 const id=finalCrewActionIds.find(x=>x.endsWith("#createDriverTransportTask"))
 const known={id:subject,event_id:event,workplace_id:subject,user_id:actorId,status:"scheduled",response_status:"accepted",workplaces:{name:"Driver"},events:{}}
 for(const driverShift of [{...known,id:event},{...known,event_id:"pending"},{...known,workplace_id:null},{...known,user_id:""}]){
  const f=fixture({driverShift})
  const request=post(id,{shift_id:subject,direction:"pickup",passenger_name:"QA Passenger",passenger_phone:"0000",
   address:"Synthetic QA location",scheduled_at:"2026-07-18T20:30",manual_travel_minutes:"25",manual_route_km:"12.5"})
  assert.equal((await finalCrewActionResponse(request,f.db,id)).status,422)
  assert.ok(!f.calls.some(row=>row[1]==="upt_create_assigned_task"||row[1]==="upt_set_driver_task_details"))
 }
})

test("interrupted driver task creation is unconfirmed and never replayed",async t=>{
 const id=finalCrewActionIds.find(x=>x.endsWith("#createDriverTransportTask"))
 const fields={shift_id:subject,direction:"pickup",passenger_name:"QA Passenger",passenger_phone:"0000",address:"Synthetic venue",
  scheduled_at:"2026-07-18T20:30",manual_travel_minutes:"25",manual_route_km:"12.5"}
 const driverShift={id:subject,event_id:event,workplace_id:subject,user_id:actorId,status:"scheduled",response_status:"accepted",workplaces:{name:"Driver"},events:{}}
 for(const [label,taskCreate,status] of [
  ["transport lost",()=>{throw Error("Fixture transport exception")},409],
  ["service unavailable",()=>({data:null,error:{code:"FETCH_ERROR"}}),409],
  ["no ID",()=>({data:null,error:null}),409],
  ["wrong ID shape",()=>({data:{id:subject},error:null}),409],
  ["definite validation rejection",()=>({data:null,error:{code:"22023"}}),422],
 ]){
  await t.test(label,async()=>{
   const f=fixture({driverShift,taskCreate})
   const result=await finalCrewActionResponse(post(id,fields),f.db,id)
   assert.equal(result.status,status)
   if(status===409)assert.equal((await result.json()).code,"driver_trip_unconfirmed")
   assert.equal(f.calls.filter(x=>x[1]==="upt_create_assigned_task").length,1)
   assert.equal(f.calls.some(x=>x[1]==="upt_set_driver_task_details"||x[0]==="delete"),false)
  })
 }
})

const billingRevision="2030-06-01T12:34:56.123456+00:00"
const billingEnterprise="01234567"+String(97-1234567%97).padStart(2,"0")
const billingProfile={singleton:true,updated_at:billingRevision,name:"Testvereniging",
 street_address:"Voorbeeld 42",postal_code:"1000",city:"Brussel",country_code:"BE",
 enterprise_number:billingEnterprise,vat_number:"BE"+billingEnterprise,peppol_endpoint:"0208:"+billingEnterprise}
for(const [action,result,operation] of [
 ["save",null,"insert"],["save",billingProfile,"update"],["approve",billingProfile,"update"],
]){
 test("native billing "+action+" writes only after a confirmed organisation revision",async()=>{
  const selected="components/administration/billing-profile.tsx#"+action
  const f=fixture({billingRead:()=>({data:result,error:null})})
  const response=await finalAdminDetailsResponse(post(selected,{name:"Testvereniging",version:result?billingRevision:""}),f.db,selected)
  assert.equal(response.status,200)
  const writes=f.calls.filter(x=>x[0]==="insert"||x[0]==="update")
  assert.equal(writes.length,1)
  assert.deepEqual(writes[0].slice(0,2),[operation,"admin_billing_profile"])
  if(action==="approve")assert.equal(writes[0][2].approved_by,actorId)
  if(operation==="insert")assert.equal(writes[0][2].singleton,true)
 })
}
for(const action of ["save","approve"]){
 test("native billing "+action+" aborts a stalled revision read without a late write",async t=>{
  const selected="components/administration/billing-profile.tsx#"+action
  const started=Promise.withResolvers(),release=Promise.withResolvers()
  const f=fixture({billingRead:signal=>{started.resolve(signal);return release.promise}})
  t.mock.timers.enable({apis:["setTimeout"]})
  try{
   const pending=finalAdminDetailsResponse(post(selected,{name:"Testvereniging",version:billingRevision}),f.db,selected)
   const transport=await started.promise
   t.mock.timers.tick(6000)
   const response=await pending
   assert.equal(response.status,409)
   assert.equal(response.headers.get("location"),null)
   assert.equal((await response.json()).code,"platform_operation_unknown")
   assert.equal(transport.aborted,true)
   release.resolve({data:billingProfile,error:null})
   await new Promise(resolve=>setImmediate(resolve))
   assert.equal(f.calls.filter(x=>x[0]==="read"&&x[1]==="admin_billing_profile").length,1)
   assert.equal(f.calls.some(x=>x[0]==="insert"||x[0]==="update"),false)
  }finally{release.resolve();t.mock.timers.reset()}
 })
}

test('Driver shift lookup cannot dispatch a booking after the user interrupts the read',async()=>{
 const id=finalCrewActionIds.find(x=>x.endsWith('#createDriverTransportTask'))
 const controller=new AbortController(),started=Promise.withResolvers(),release=Promise.withResolvers(),f=fixture()
 const manual={shift_id:subject,direction:'pickup',passenger_name:'QA Passenger',passenger_phone:'0000',
  address:'Synthetic venue',scheduled_at:'2026-07-18T20:30',manual_travel_minutes:'25',manual_route_km:'12.5'}
 const row={id:subject,event_id:event,workplace_id:subject,user_id:actorId,status:'scheduled',response_status:'accepted',workplaces:{name:'Driver'},events:{}}
 let observed
 const db={...f.db,from(table){
  if(table!=='shifts')return f.db.from(table)
  const q={select:()=>q,eq:()=>q,maybeSingle:()=>q,retry(value){assert.equal(value,false);return q},
   abortSignal(signal){observed=signal;return q},
   then(resolve,reject){started.resolve();return release.promise.then(resolve,reject)}}
  return q
 }}
 const pending=finalCrewActionResponse(post(id,manual,{signal:controller.signal}),db,id)
 await started.promise
 assert.ok(observed instanceof AbortSignal)
 controller.abort()
 assert.equal((await pending).status,503)
 assert.equal(observed.aborted,true)
 release.resolve({data:row,error:null})
 assert.ok(!f.calls.some(row=>row[1]==='upt_create_assigned_task'||row[1]==='upt_set_driver_task_details'))
})

test('Driver online route aborts a pending address response without booking or requesting the following leg',async t=>{
 const id=finalCrewActionIds.find(x=>x.endsWith('#createDriverTransportTask'))
 const controller=new AbortController(),started=Promise.withResolvers()
 const driverShift={id:subject,event_id:event,workplace_id:subject,user_id:actorId,status:'scheduled',response_status:'accepted',workplaces:{name:'Driver'},
  events:{address:'Synthetic event',latitude:50.8,longitude:4.4}}
 const f=fixture({driverShift})
 let outbound=0,cancelled=false
 t.mock.method(globalThis,'fetch',(raw,options)=>{
  outbound++
  assert.match(String(raw),/^https:\/\/api\.geoapify\.com\/v1\/geocode\/search[?]/)
  assert.ok(options.signal instanceof AbortSignal)
  return Promise.resolve(new Response(new ReadableStream({
   pull(){started.resolve();return new Promise(()=>{})},cancel(){cancelled=true},
  },{highWaterMark:0})))
 })
 const req=post(id,{shift_id:subject,direction:'pickup',passenger_name:'QA Passenger',passenger_phone:'0000',
  address:'Synthetic venue',scheduled_at:'2026-07-18T20:30',use_online_route:'on'},{signal:controller.signal})
 const pending=finalCrewActionResponse(req,f.db,id,'fixture-only')
 await started.promise
 controller.abort()
 const result=await pending
 assert.equal(result.status,200)
 const resultBody=await result.json()
 assert.equal(resultBody.refresh,false)
 assert.deepEqual(decode(resultBody.value,new FormData()),{code:'driver_route_unavailable'})
 assert.equal(cancelled,true)
 assert.equal(outbound,1)
 assert.ok(!f.calls.some(row=>row[1]==='upt_create_assigned_task'||row[1]==='upt_set_driver_task_details'))
})

test('Administration keeps an unconfirmed single notification read available for a same-portal check',async()=>{
 const id=finalOperationsActionIds.find(x=>x.endsWith('#markAdministrationNotificationRead'))
 for(const receipt of [{data:true,error:null},{data:null},{data:null,error:{code:'PGRST000'}}]){
  const f=fixture()
  const original=f.db.rpc.bind(f.db)
  let calls=0
  f.db.rpc=(name,args)=>{
   if(name!=='upt_mark_notification_read')return original(name,args)
   calls++
   assert.deepEqual(args,{p_notification:subject})
   const response=Promise.resolve(receipt)
   return Object.assign(response,{retry(enabled){assert.equal(enabled,false);return this},abortSignal(signal){assert.ok(!signal.aborted);return this}})
  }
  const response=await finalOperationsActionResponse(post(id,{notification_id:subject}),f.db,id)
  assert.equal(response.status,409)
  assert.equal(response.headers.get('cache-control'),'private, no-store')
  assert.equal((await response.json()).code,'crew_confirmation_unconfirmed')
  assert.equal(calls,1)
 }
})

test('interrupted Administration notification writes abort without replay or public diagnostics',async()=>{
 const id=finalOperationsActionIds.find(x=>x.endsWith('#markAdministrationNotificationRead'))
 const controller=new AbortController(),started=Promise.withResolvers(),reply=Promise.withResolvers()
 const f=fixture()
 const original=f.db.rpc.bind(f.db)
 let calls=0
 f.db.rpc=(name,args)=>{
  if(name!=='upt_mark_notification_read')return original(name,args)
  calls++
  assert.deepEqual(args,{p_notification:subject})
  return {retry(enabled){assert.equal(enabled,false);return this},abortSignal(signal){started.resolve(signal);return reply.promise}}
 }
 const request=post(id,{notification_id:subject},{signal:controller.signal})
 request.headers.set('Cookie','uptilldawn-language=de')
 const pending=finalOperationsActionResponse(request,f.db,id)
 const signal=await started.promise
 controller.abort()
 const response=await pending
 assert.equal(response.status,409)
 assert.equal(signal.aborted,true)
 assert.match((await response.json()).error,/nicht bestätigt/i)
 reply.resolve({data:null,error:null})
 assert.equal(calls,1)
})

test('Driver manual scheduling validates each route input and confirms an exact corrected drop-off',async t=>{
 t.mock.method(globalThis,'fetch',()=>{throw Error('Network forbidden in this manual planning fixture')})
 const id=finalCrewActionIds.find(x=>x.endsWith('#createDriverTransportTask'))
 const driverShift={id:subject,event_id:event,workplace_id:subject,user_id:actorId,status:'scheduled',response_status:'accepted',
  workplaces:{name:'Driver'},events:{}}
 const fields={shift_id:subject,direction:'dropoff',passenger_name:'Fixture Passenger',passenger_phone:'0000',
  address:'Fixture venue',scheduled_at:'2026-07-18T20:30',manual_travel_minutes:'1',manual_route_km:'0.01'}
 const travelKeys=['manual_travel_minutes','manual_route_km']
 for(const [minutes,km,shift] of [
  [undefined,'0.01',driverShift],['1',undefined,driverShift],
  ['0','0.01',driverShift],['1','0',driverShift],['1','2,5',driverShift],
  ['1441','0.01',driverShift],['1','2000.01',driverShift],
  ['1','0.01',{...driverShift,status:'cancelled'}],
  ['1','0.01',{...driverShift,workplaces:{name:'Bar'}}],
  ['1','0.01',{...driverShift,events:null}],
 ]){
  const submitted={...fields}
  for(const [key,value] of travelKeys.map((key,i)=>[key,[minutes,km][i]])){
   if(value===undefined)delete submitted[key]
   else submitted[key]=value
  }
  const f=fixture({driverShift:shift})
  const response=await finalCrewActionResponse(post(id,submitted),f.db,id)
  assert.equal(response.status,422,JSON.stringify([minutes,km,shift.status,shift.workplaces.name]))
  assert.ok(!f.calls.some(([kind,name])=>kind==='rpc'&&['upt_create_assigned_task','upt_set_driver_task_details'].includes(name)))
 }
 const f=fixture({driverShift})
 const response=await finalCrewActionResponse(post(id,fields),f.db,id)
 assert.equal(response.status,200)
 assert.equal((await response.json()).refresh,true)
 const create=f.calls.find(([,name])=>name==='upt_create_assigned_task')?.[2]
 const details=f.calls.find(([,name])=>name==='upt_set_driver_task_details')?.[2]
 assert.equal(create.p_title,'Afzetten · Fixture Passenger')
 assert.equal(details.p_direction,'dropoff')
 assert.equal(details.p_expected_km,0.01)
 assert.equal(details.p_estimated_drive_minutes,1)
 assert.equal(details.p_notify_at,'2026-07-18T18:14:00.000Z')
 assert.equal(details.p_guestlist_entry,null)
 assert.equal(globalThis.fetch.mock.callCount(),0)
})

test('task drafting waits for actual crew availability or a corrected selection',async()=>{
 const id=finalCrewActionIds.find(x=>x.endsWith('#createTask'))
 const fields={event_id:event,title:'Stage opening',body:'Prepare venue'}
 for(const kind of ['no-selection','members-unavailable','availability-unavailable','member-not-listed','not-available','confirmed']){
  const f=fixture({taskCreate:()=>({data:subject,error:null})})
  const db={...f.db,from(table){
   if(!['event_members','event_availability'].includes(table))return f.db.from(table)
   const unlisted=kind==='member-not-listed'&&table==='event_members'||kind==='not-available'&&table==='event_availability'
   const error=kind==='members-unavailable'&&table==='event_members'||kind==='availability-unavailable'&&table==='event_availability'
   const body={data:error?null:unlisted?[]:[{user_id:actorId}],error:error?{message:'Fixture connection unavailable'}:null}
   const q={select:()=>q,eq:()=>q,in:()=>q,then:(resolve,reject)=>Promise.resolve(body).then(resolve,reject)}
   return q
  }}
  const response=await finalCrewActionResponse(post(id,kind==='no-selection'?fields:{...fields,user_id:actorId}),db,id)
  const confirmed=kind==='confirmed'
  assert.equal(response.status,confirmed?200:kind.endsWith('-unavailable')?503:422,kind)
  assert.equal(f.calls.filter(([,name])=>name==='upt_create_assigned_task').length,confirmed?1:0)
  if(confirmed)assert.deepEqual(decode((await response.json()).value,new FormData()),{saved:true})
 }
})

test('Worker roster requires a saved proposal identifier and a separately confirmed void transition',async()=>{
 const source='app/(app)/portals/administration/rosters/page.tsx#'
 for(const [name,fields,rpc,correct] of [
  ['createProposal',{event,title:' Fixture night roster ',start:'2035-01-10T23:00',end:'2035-01-11T00:15'},
   'upt_admin_roster_create',subject],
  ['shiftAction',{id:subject,shift:event,action:'target'},'upt_admin_roster_target',null],
  ['planNewShift',{id:subject,workplace:event,staff:actorId,role:' Crew ',overlap:'on'},
   'upt_admin_roster_plan_new',null],
 ]){
  const cases=[
   [{data:correct,error:null},200],
   [{data:correct===null?true:null,error:null},409],
   [{data:correct===null?subject:'not confirmed',error:null},409],
   [{data:correct,error:{code:'23514'}},422],
   [new Error('Synthetic roster response interrupted'),409],
  ]
  for(const [reply,status] of cases){
   const f=fixture(),base=f.db.rpc,transport=[]
   f.db.rpc=(resource,args)=>{
    const original=base(resource,args)
    if(resource!==rpc)return original
    const q={retry(flag){assert.equal(flag,false);transport.push('no-retry');return q},
     abortSignal(signal){assert.ok(signal instanceof AbortSignal);transport.push('signal');return q},
     then(resolve,reject){
      return original.then(()=>{if(reply instanceof Error)throw reply;return reply}).then(resolve,reject)
     }}
    return q
   }
   const response=await finalOperationsActionResponse(post(source+name,fields),f.db,source+name)
   assert.equal(response.status,status,name)
   const result=await response.json()
   assert.equal(result.refresh===true,status===200)
   if(status===409)assert.equal(result.code,'roster_action_unconfirmed')
   assert.deepEqual(transport,['no-retry','signal'])
   const writes=f.calls.filter(([,resource])=>resource===rpc)
   assert.equal(writes.length,1)
   if(name==='createProposal')assert.deepEqual(writes[0][2],{p_event:event,p_title:'Fixture night roster',
    p_details:'',p_start:'2035-01-10T22:00:00.000Z',p_end:'2035-01-10T23:15:00.000Z'})
   if(name==='planNewShift')assert.deepEqual(writes[0][2],{p_id:subject,p_workplace:event,p_user:actorId,
    p_role_name:'Crew',p_shift_kind:'event',p_overlap_allowed:true})
  }
 }
})

test('Worker roster review reports outage separately from missing or no-longer-submitted proposals',async()=>{
 const id='app/(app)/portals/administration/rosters/page.tsx#changeStatus'
 const proposal={id:subject,status:'submitted',created_by:event}
 for(const [reply,status,code] of [
  [new Error('Fixture proposal read interrupted'),503,'roster_review_unavailable'],
  [{data:proposal,error:{message:'Offline'}},503,'roster_review_unavailable'],
  [{data:null,error:null},422,'action_failed'],
  [{data:{...proposal,status:'approved'},error:null},422,'action_failed'],
  [{data:proposal,error:null},200,null],
 ]){
  const f=fixture(),base=f.db.from
  f.db.from=table=>{
   const query=base(table)
   if(table==='admin_roster_proposals')query.maybeSingle=async()=>{if(reply instanceof Error)throw reply;return reply}
   return query
  }
  const response=await finalOperationsActionResponse(post(id,{id:subject,action:'reject',note:'  Missing late shift  '}),f.db,id)
  assert.equal(response.status,status)
  const result=await response.json()
  if(code)assert.equal(result.code,code)
  else assert.equal(result.refresh,true)
  const writes=f.calls.filter(([,resource])=>resource==='upt_admin_roster_review')
  assert.deepEqual(writes,status===200?[['rpc','upt_admin_roster_review',{
   p_id:subject,p_approve:false,p_note:'Missing late shift',
  }]]:[])
 }
})

test('Driver estimates use the exact confirmed event coordinates or a separate event address lookup',async t=>{
 const id=finalCrewActionIds.find(x=>x.endsWith('#createDriverTransportTask'))
 const fields={shift_id:subject,direction:'pickup',passenger_name:'Fixture Passenger',passenger_phone:'0000',
  address:'Fictieve halte',scheduled_at:'2026-07-18T20:30',use_online_route:'on',guestlist_entry_id:subject}
 let trace=[]
 t.mock.method(globalThis,'fetch',async(raw,options)=>{
  const url=new URL(raw)
  assert.equal(url.origin,'https://api.geoapify.com')
  assert.equal(options.cache,'no-store')
  assert.equal(options.redirect,'manual')
  const query=url.searchParams
  if(url.pathname==='/v1/geocode/search'){
   const address=query.get('text')
   trace.push(address)
   assert.ok(['Fictieve zaal','Fictieve halte'].includes(address))
   return Response.json({results:[address==='Fictieve zaal'?{lat:50.8,lon:4.4}:{lat:50.9,lon:4.6}]})
  }
  assert.equal(url.pathname,'/v1/routing')
  trace.push(query.get('waypoints'))
  assert.equal(query.get('mode'),'drive')
  return Response.json({features:[{properties:{time:61,distance:1267}}]})
 })
 for(const [events,expected] of [
  [{latitude:'50.8',longitude:'4.4'},['Fictieve halte','50.8,4.4|50.9,4.6']],
  [{address:' Fictieve zaal ',latitude:null,longitude:null},['Fictieve zaal','Fictieve halte','50.8,4.4|50.9,4.6']],
 ]){
  trace=[]
  const f=fixture({driverShift:{id:subject,event_id:event,workplace_id:subject,user_id:actorId,status:'scheduled',response_status:'accepted',workplaces:{name:'Driver'},events}})
  const response=await finalCrewActionResponse(post(id,fields),f.db,id,async()=>'local-test-only')
  assert.equal(response.status,200)
  assert.equal((await response.json()).refresh,true)
  assert.deepEqual(trace,expected)
  const details=f.calls.filter(([,name])=>name==='upt_set_driver_task_details')
  assert.equal(details.length,1)
  assert.equal(details[0][2].p_estimated_drive_minutes,2)
  assert.equal(details[0][2].p_expected_km,1.27)
  assert.equal(details[0][2].p_notify_at,'2026-07-18T18:13:00.000Z')
  assert.equal(details[0][2].p_guestlist_entry,subject)
 }
})

test('incomplete online estimates do not silently book a Driver trip and allow an explicit manual correction',async t=>{
 const id=finalCrewActionIds.find(x=>x.endsWith('#createDriverTransportTask'))
 const fields={shift_id:subject,direction:'pickup',passenger_name:'Fixture Passenger',passenger_phone:'0000',
  address:'Fictieve halte',scheduled_at:'2026-07-18T20:30',use_online_route:'on'}
 const base={id:subject,event_id:event,workplace_id:subject,user_id:actorId,status:'scheduled',response_status:'accepted',workplaces:{name:'Driver'}}
 const point={latitude:50.8,longitude:4.4}
 let reply,seen
 t.mock.method(globalThis,'fetch',async(raw)=>{
  const url=new URL(raw)
  assert.equal(url.origin,'https://api.geoapify.com')
  seen.push(url.pathname)
  if(url.pathname.endsWith('/routing'))return Response.json({features:[{properties:reply}]})
  assert.equal(url.pathname,'/v1/geocode/search')
  if(reply==='offline')throw new Error('Fixture connection unavailable')
  return Response.json({results:[reply==='missing-point'?{lat:50.9}:{lat:50.9,lon:4.6}]})
 })
 for(const [events,key,value,expectedCalls] of [
  [{},'local-test-only',null,[]],
  [point,'',null,[]],
  [point,'local-test-only','offline',['/v1/geocode/search']],
  [point,'local-test-only','missing-point',['/v1/geocode/search']],
  [point,'local-test-only',{time:61},['/v1/geocode/search','/v1/routing']],
 ]){
  seen=[];reply=value
  const f=fixture({driverShift:{...base,events}})
  const response=await finalCrewActionResponse(post(id,fields),f.db,id,key)
  assert.equal(response.status,200)
  const body=await response.json()
  assert.equal(body.refresh,false)
  assert.deepEqual(decode(body.value,new FormData()),{code:'driver_route_unavailable'})
  assert.deepEqual(seen,expectedCalls)
  assert.ok(!f.calls.some(([,name])=>['upt_create_assigned_task','upt_set_driver_task_details'].includes(name)))
 }
 seen=[]
 const f=fixture({driverShift:{...base,events:{}}})
 const {use_online_route:omitted,...manual}=fields
 assert.equal(omitted,'on')
 const response=await finalCrewActionResponse(post(id,{...manual,manual_travel_minutes:'22',manual_route_km:'8.10'}),f.db,id)
 assert.equal(response.status,200)
 assert.equal((await response.json()).refresh,true)
 assert.deepEqual(seen,[])
 assert.equal(f.calls.filter(([,name])=>name==='upt_create_assigned_task').length,1)
 assert.equal(f.calls.find(([,name])=>name==='upt_set_driver_task_details')?.[2].p_expected_km,8.1)
})

test('leaving a briefing or personal instruction cancels the submitted parent write without refreshing or starting attachments',async()=>{
 for(const [name,table,stage,addPhoto] of [
  ['createBriefing','briefings','insert',true],
  ['updateBriefing','briefings','update',false],
  ['updatePersonalInstruction','personal_instructions','update',false],
 ]){
  const key='lib/actions/uptilldawn.ts#'+name
  const started=Promise.withResolvers(),pending=Promise.withResolvers(),controller=new AbortController()
  let expected
  const f=fixture({briefingWrite(operation,signal,receipt){
   assert.equal(operation,stage)
   expected=receipt
   started.resolve(signal)
   return pending.promise
  }})
  const fields={id:subject,event_id:event,title:'Fixture instructions',body:'Load in through the main gate.',
   ...(addPhoto?{briefing_document:new File(['Fixture map directions'],'route.txt',{type:'text/plain'})}:{})}
  const action=finalCrewActionResponse(post(key,fields,{signal:controller.signal}),f.db,key)
  const signal=await Promise.race([started.promise,action.then(()=>null)])
  assert.ok(signal instanceof AbortSignal)
  controller.abort()
  pending.resolve({data:expected,error:null})
  const result=await action
  assert.equal(result.status,409,name)
  assert.equal((await result.json()).code,'work_attachment_unconfirmed')
  assert.equal(signal.aborted,true)
  await new Promise(setImmediate)
  assert.deepEqual(f.calls.filter(call=>['insert','update','delete','upload'].includes(call[0])).map(call=>call.slice(0,2)),[[stage,table]])
  assert.ok(!f.calls.some(call=>call.includes('work_attachments')))
 }
})

test('leaving during an attachment read, upload or link never advances a Worker briefing edit',async()=>{
 const key='lib/actions/uptilldawn.ts#updateBriefing'
 for(const phase of ['capacity','upload','link']){
  const reached=Promise.withResolvers(),pending=Promise.withResolvers(),controller=new AbortController()
  const delay=signal=>{reached.resolve(signal);return pending.promise}
  const f=fixture({workAttachmentRead:phase==='capacity'?delay:undefined,
   workAttachmentUpload:phase==='upload'?delay:undefined,workAttachmentLink:phase==='link'?delay:undefined})
  const action=finalCrewActionResponse(post(key,{id:subject,title:'Fixture briefing update',
   body:'Use the marked entrance.',briefing_document:new File(['Fixture room instructions'],'staff.txt',{type:'text/plain'})},
  {signal:controller.signal}),f.db,key)
  const {signal,early}=await Promise.race([reached.promise.then(signal=>({signal})),action.then(early=>({early}))])
  assert.equal(early,undefined,'attachment stage should start: '+phase)
  controller.abort()
  const resultPromise=phase==='capacity'
   ?Promise.resolve().then(()=>pending.resolve({count:0,error:null}))
   :Promise.resolve().then(()=>pending.resolve({error:null}))
  const result=await action
  await resultPromise
  assert.equal(result.status,409,phase)
  assert.equal((await result.json()).code,'work_attachment_unconfirmed')
  if(phase!=='upload')assert.equal(signal?.aborted,true,phase)
  await new Promise(setImmediate)
  assert.equal(f.calls.filter(call=>call[0]==='upload').length,phase==='capacity'?0:1,phase)
  assert.equal(f.calls.filter(call=>call[0]==='insert'&&call[1]==='work_attachments').length,phase==='link'?1:0,phase)
  assert.ok(!f.calls.some(call=>['update','delete','remove'].includes(call[0])),phase)
 }
})

for(const pause of ["create","details","verification"])test("leaving a manual Driver booking during "+pause+" never acknowledges or continues a late save",async()=>{
 const selected=finalCrewActionIds.find(id=>id.endsWith("#createDriverTransportTask"))
 const known={id:subject,event_id:event,workplace_id:subject,user_id:actorId,status:"scheduled",response_status:"accepted",workplaces:{name:"Driver"},events:{}}
 const fields={shift_id:subject,direction:"dropoff",passenger_name:"Fixture passenger",passenger_phone:"0000",
  address:"Fixture address",scheduled_at:"2026-07-18T20:30",manual_travel_minutes:"25",manual_route_km:"12.5"}
 const parent=new AbortController(),started=Promise.withResolvers(),reply=Promise.withResolvers()
 const f=fixture({driverShift:known,driverDetailsWrite:()=>({data:null,error:{code:"503"}})})
 const traces=[]
 const db={...f.db,
  rpc(name,args){
   const stops=name==="upt_create_assigned_task"&&pause==="create"||name==="upt_set_driver_task_details"&&pause==="details"
   if(!stops)return f.db.rpc(name,args)
   traces.push(name)
   let signal
   return {
    retry(enabled){assert.equal(enabled,false);return this},
    abortSignal(value){signal=value;return this},
    then(resolve,reject){started.resolve(signal);return reply.promise.then(resolve,reject)},
   }
  },
  from(table){
   if(table!=="driver_task_details"||pause!=="verification")return f.db.from(table)
   traces.push(table)
   const q={select:()=>q,eq:()=>q,retry(enabled){assert.equal(enabled,false);return q},
    abortSignal(signal){started.resolve(signal);return q},maybeSingle:()=>reply.promise}
   return q
  },
 }
 const pending=finalCrewActionResponse(post(selected,fields,{signal:parent.signal}),db,selected)
 const signal=await started.promise
 parent.abort()
 reply.resolve(pause==="details"?{data:null,error:null}:pause==="create"?{data:subject,error:null}:{
  data:{task_id:subject,direction:"dropoff",guestlist_entry_id:null,scheduled_at:"2026-07-18T18:30:00.000Z",
   notify_at:"2026-07-18T17:50:00.000Z",estimated_drive_minutes:25,expected_km:12.5},error:null,
 })
 const response=await pending
 assert.equal(response.status,409)
 assert.equal((await response.json()).code,"driver_trip_unconfirmed")
 assert.equal(signal?.aborted,true)
 assert.equal(traces.length,1)
 assert.equal(f.calls.some(([kind])=>kind==="delete"||kind==="read"),false)
 if(pause==="create")assert.equal(f.calls.some(([,name])=>name==="upt_set_driver_task_details"),false)
})

test('office roster editing distinguishes a temporarily unreadable assignment list from a confirmed empty list',async()=>{
 const selected='app/(app)/portals/administration/rosters/page.tsx#shiftAction'
 const active={portal:'administration',role:'administrative_staff',approved:true,revoked_at:null}
 const expired={...active,revoked_at:'2026-12-19T10:00:00Z'}
 for(const [role,adminReceipt,assignments,status] of [
  ['staff',null,{data:[active]},503],
  ['staff',null,{data:[active,null],error:null},503],
  ['staff',null,{data:[{...active,approved:null}],error:null},503],
  ['staff',null,{data:[active],error:{code:'503'}},503],
  ['staff',null,{data:[],error:null},422],
  ['staff',null,{data:[expired],error:null},422],
  ['staff',null,{data:[active],error:null},200],
  ['admin',{data:true},null,503],
  ['admin',{data:'yes',error:null},null,503],
  ['admin',{data:false,error:null},{data:[active],error:null},200],
  ['admin',{data:true,error:null},null,200],
 ]){
  const f=fixture({role}),prior=f.db.rpc,checked=[]
  const db={...f.db,rpc(name,args){
   if(name==='upt_is_admin'||name==='upt_my_portal_assignments'){
    checked.push(name)
    return Promise.resolve(name==='upt_is_admin'?adminReceipt:assignments)
   }
   return prior(name,args)
  }}
  const response=await finalOperationsActionResponse(post(selected,{id:subject,shift:event,action:'target'}),db,selected)
  assert.equal(response.status,status,JSON.stringify([role,adminReceipt,assignments]))
  assert.equal((await response.json()).refresh,status===200?true:undefined)
  assert.deepEqual(checked,role==='staff'?['upt_my_portal_assignments']:adminReceipt?.data===false?
   ['upt_is_admin','upt_my_portal_assignments']:['upt_is_admin'])
  assert.deepEqual(f.calls.filter(([,name])=>name==='upt_admin_roster_target'),
   status===200?[['rpc','upt_admin_roster_target',{p_id:subject,p_shift:event}]]:[])
 }
})

test('Worker briefing and personal instruction keep interrupted source reads retryable and write only the confirmed scope',async()=>{
 const manager={data:{event_id:event},error:null}
 const available={data:true,error:null}
 const recipient={data:{user_id:subject},error:null}
 const outage={data:null,error:{code:'57014'}}
 for(const name of ['createBriefing','createPersonalInstruction']){
  const id=finalCrewActionIds.find(key=>key.endsWith('#'+name))
  const personal=name==='createPersonalInstruction'
  const fields={event_id:event,title:'Fixture crew handover',body:'Wait at the designated meeting point.',
   ...(personal?{user_id:subject}:{})}
  for(const [source,reply,status] of [
   ['manager',outage,503],['manager',new Error('fixture response disconnected'),503],
   ['manager',{data:null,error:null},422],['manager',{data:{event_id:subject},error:null},503],
   ['feature',outage,503],['feature',new Error('fixture response disconnected'),503],
   ['feature',{data:false,error:null},422],['feature',{data:null,error:null},503],
   ...(personal?[
    ['recipient',outage,503],['recipient',new Error('fixture response disconnected'),503],
    ['recipient',{data:null,error:null},422],
   ]:[]),
   ['none',null,200],
  ]){
   const read=(kind,ready)=>()=>{
    const result=source===kind?reply:ready
    if(result instanceof Error)throw result
    return result
   }
   const f=fixture({role:'responsible_lead',admin:false,briefingManager:read('manager',manager),
    briefingFeature:read('feature',available),briefingRecipient:read('recipient',recipient)})
   const response=await finalCrewActionResponse(post(id,fields),f.db,id)
   const result=await response.json()
   assert.equal(response.status,status,JSON.stringify({name,source,reply,result}))
   if(status!==200){
    assert.equal(result.refresh,undefined)
    assert.equal(f.calls.some(call=>['insert','update','delete','upload'].includes(call[0])),false)
   }else{
    assert.equal(result.refresh,true)
    const [[,table,values]]=f.calls.filter(call=>call[0]==='insert')
    assert.equal(table,personal?'personal_instructions':'briefings')
    assert.deepEqual(values,{
     id:values.id,event_id:event,workplace_id:null,title:fields.title,body:fields.body,created_by:actorId,
     ...(personal?{user_id:subject}:{})
    })
   }
   const grants=f.calls.filter(call=>call[0]==='rpc'&&call[1]==='upt_feature_allowed')
   assert.deepEqual(grants,source==='manager'?[]:[['rpc','upt_feature_allowed',{
    p_feature:'briefings',p_event:event,p_workplace:undefined,
   }]])
  }
 }
})
