import {nativeWaveTwoActionResponse} from "../src/api/native-platform-actions.ts"
import test from "node:test"
import assert from "node:assert/strict"
import {readFileSync} from "node:fs"
import {decode,encode} from "../../lib/migration/wire.ts"
import app from "../src/api/worker.ts"
import {
 nativeCatalogActionIds,nativeCatalogAdminActionIds,nativeCatalogManagerActionIds,
 nativeCatalogActionAllowed,originalCatalogCommand,nativeCatalogActionResponse
} from "../src/api/native-catalog-event-actions.ts"

const origin="https://uptilldawn-modern-main.uptilldawn.workers.dev"
const event="aaaabbbb-cccc-4ddd-8eee-000000000001"
const workplace="aaaabbbb-cccc-4ddd-8eee-000000000002"
const person="aaaabbbb-cccc-4ddd-8eee-000000000003"
const item="aaaabbbb-cccc-4ddd-8eee-000000000004"
const created="aaaabbbb-cccc-4ddd-8eee-000000000005"
const other="aaaabbbb-cccc-4ddd-8eee-000000000006"
const start="2026-11-30T18:00:00+01:00",end="2026-12-01T05:00:00+01:00"
const cases=[
 ["workplace-catalog.ts#createCatalogWorkplace",{
  name:" Stage manager ",description:" Door and crew ",sort_order:"2",
  minimum_staff:"1",target_staff:"3",maximum_staff:"5"
 },"upt_create_workplace_catalog",{
  p_name:"Stage manager",p_description:"Door and crew",p_sort_order:2,
  p_minimum_staff:1,p_target_staff:3,p_maximum_staff:5
 },"sync-future"],
 ["workplace-catalog.ts#updateCatalogWorkplace",{
  workplace_id:workplace,name:" Lockers ",minimum_staff:"2",target_staff:"3",
  maximum_staff:"5",is_active:"on",sort_order:"4"
 },"upt_update_workplace_catalog",{
  p_workplace:workplace,p_name:"Lockers",p_description:undefined,p_sort_order:4,
  p_minimum_staff:2,p_target_staff:3,p_maximum_staff:5,p_is_active:true
 },"sync-future"],
 ["workplace-catalog.ts#createCatalogItem",{
  workplace_id:workplace,name:" Lanyard ",category:" Equipment ",quantity:"4"
 },"upt_create_workplace_catalog_item",{
  p_workplace:workplace,p_name:"Lanyard",p_category:"Equipment",p_quantity:4
 },"sync-future"],
 ["workplace-catalog.ts#updateCatalogItem",{
  item_id:item,name:" Cable ties ",category:" Consumables ",quantity:"0",is_active:"on"
 },"upt_update_workplace_catalog_item",{
  p_item:item,p_name:"Cable ties",p_category:"Consumables",p_quantity:0,p_is_active:true
 },"sync-future"],
 ["events.ts#captureEventTemplate",{
  event_id:event,template_name:" Winter setup ",section_workplaces:"on",
  section_briefing:"on",section_inventory:"on"
 },"upt_capture_event_template",{
  p_event:event,p_name:"Winter setup",p_sections:["workplaces","briefing","inventory"]
 },undefined],
 ["events.ts#applyEventTemplate",{
  template_id:item,name:" Winter event ",start_at:start,end_at:end,
  venue:" Venue ",address:" Belgium "
 },"upt_apply_event_template_v2",{
  p_template:item,p_name:"Winter event",p_start:start,p_end:end,
  p_venue:"Venue",p_address:"Belgium"
 },"sync-created"],
 ["uptilldawn.ts#duplicateEvent",{
  event_id:event,name:" Event copy ",start_at:start,end_at:end
 },"upt_duplicate_event",{
  p_event:event,p_name:"Event copy",p_start:start,p_end:end
 },undefined],
 ["uptilldawn.ts#archiveEvent",{event_id:event},"upt_archive_event",{p_event:event},undefined],
 ["uptilldawn.ts#deleteEvent",{event_id:event},"upt_archive_event",{p_event:event},undefined],
 ["uptilldawn.ts#createOperationalChecklist",{
  workplace_id:workplace,kind:"opening",title:" Check-in setup ",
  description:" Before doors "
 },"upt_create_operational_checklist",{
  p_event:undefined,p_workplace:workplace,p_kind:"opening",
  p_title:"Check-in setup",p_description:"Before doors"
 },"read-workplace"]
]
const id=name=>"lib/actions/"+name
function fd(fields={}){
 const result=new FormData()
 for(const [key,value]of Object.entries(fields))result.set(key,value)
 return result
}
function post(key,fields={},options={}){
 const body=new FormData()
 body.set("_id",options.actualId??key)
 body.set("_args",options.raw??JSON.stringify(encode(options.args??[fd(fields)],body)))
 return new Request(origin+"/api/migration/actions",{
  method:"POST",
  headers:{Origin:options.origin??origin,"Sec-Fetch-Site":options.site??"same-origin",
   "X-UpTillDawn-Action-Hint":key,"Accept-Language":options.locale??"nl"},
  body,signal:options.signal
 })
}
function fixture({
 signed=true,approved=true,admin=true,blocked=false,role="responsible_lead",
 effectiveRole=role,events=[{id:event},{id:other}],workplaceEvent=event,
 workplaceLookup,businessError=null,createdEvent=created,createdChecklist=created,createdCatalogEntry=created,catalogError=null,futureError=null,syncReceipt={workplaces:1,items:0},archiveReply,catalogUpdateReply
}={}){
 const calls=[]
 const db={
  auth:{getUser:async()=>({data:{user:signed?{id:person}:null},error:null})},
  rpc:async(name,args)=>{
   calls.push([name,args])
   if(name==="upt_is_approved")return {data:approved,error:null}
   if(name==="upt_is_admin")return {data:admin,error:null}
   if(name==="upt_current_profile")return {data:[{approved,account_blocked:blocked,role}],error:null}
   if(name==="upt_current_effective_role")return {data:effectiveRole,error:null}
   if(name==="upt_sync_workplace_catalog_to_event")return {data:catalogError?null:syncReceipt,error:catalogError}
   if(["upt_create_workplace_catalog","upt_create_workplace_catalog_item"].includes(name))return {data:businessError?null:createdCatalogEntry,error:businessError}
   if(["upt_update_workplace_catalog","upt_update_workplace_catalog_item"].includes(name)&&catalogUpdateReply!==undefined)return catalogUpdateReply
   if(name==="upt_create_operational_checklist")return {data:businessError?null:createdChecklist,error:businessError}
   if(["upt_apply_event_template_v2","upt_capture_event_template","upt_duplicate_event"].includes(name))return {data:businessError?null:createdEvent,error:businessError}
   if(name==="upt_archive_event"&&archiveReply!==undefined)return archiveReply
   return {data:null,error:businessError&&name!=="upt_sync_workplace_catalog_to_event"?businessError:null}
  },
  from:table=>{
   calls.push(["from",table])
   if(table==="events")return {
    select:cols=>({
     neq:(column,value)=>({
      gte:async(field,cutoff)=>{
       calls.push(["future-events",{cols,column,value,field,cutoff}])
       return {data:events,error:futureError,count:events?.length??null}
      }
     })
    })
   }
   if(table==="workplaces")return{
    select:cols=>({
     eq:(column,id)=>{
      let signal
      const query={
       retry(enabled){assert.equal(enabled,false);return query},
       abortSignal(value){signal=value;return query},
       async maybeSingle(){
        calls.push(["workplace-lookup",{cols,column,id}])
        return workplaceLookup?await workplaceLookup(signal):{data:workplaceEvent?{id:workplace,event_id:workplaceEvent}:null,error:null}
       }
      }
      return query
     }
    })
   }
   throw Error("Unexpected table "+table)
  }
 }
 return {db,calls}
}
test("ten action IDs exactly correspond to existing original source names and SQL calls",()=>{
 assert.equal(nativeCatalogActionIds.length,10)
 assert.equal(nativeCatalogAdminActionIds.length,9)
 assert.equal(nativeCatalogManagerActionIds.length,1)
 assert.deepEqual([...nativeCatalogActionIds].sort(),cases.map(x=>id(x[0])).sort())
 const registry=readFileSync(new URL("../../lib/migration/original-action-registry.ts",import.meta.url),"utf8")
 for(const [name,fields,rpc,args,postAction]of cases){
  const key=id(name)
  assert.ok(registry.includes('"'+key+'"'),name)
  const file=name.split("#")[0]
  const original=readFileSync(new URL("../../lib/actions/"+file,import.meta.url),"utf8")
  assert.ok(original.includes("rpc('"+rpc+"'"),"Original RPC mismatch "+name)
  assert.equal(nativeCatalogActionAllowed(key),true)
  assert.deepEqual(originalCatalogCommand(key,fd(fields)),{rpc,args,...(postAction?{post:postAction}:{})},name)
 }
 for(const bad of ["","__proto__","../../etc","lib/actions/auth.ts#signIn",
  "lib/actions/workplace-catalog.ts#syncCatalogToEvent",
  "lib/actions/events.ts#archiveEventWithState"])
  assert.equal(nativeCatalogActionAllowed(bad),false)
})
test("catalog CRUD preserves the original sync of all eligible future events",async()=>{
 for(const [name,fields,rpc,args]of cases.filter(c=>c[4]==="sync-future")){
  const key=id(name),f=fixture()
  const r=await nativeCatalogActionResponse(post(key,fields),f.db,key)
  assert.equal(r.status,200,name)
  assert.deepEqual(await r.json(),{value:["undefined"],refresh:true},name)
  const syncs=f.calls.filter(x=>x[0]==="upt_sync_workplace_catalog_to_event")
  assert.deepEqual(syncs,[
   ["upt_sync_workplace_catalog_to_event",{p_event:event}],
   ["upt_sync_workplace_catalog_to_event",{p_event:other}]
  ],name)
  assert.deepEqual(f.calls.slice(0,3),[
   ["upt_is_approved",undefined],["upt_is_admin",{uid:person}],[rpc,args]
  ],name)
  assert.ok(f.calls.some(x=>x[0]==="future-events"&&x[1].column==="status"&&
   x[1].value==="archived"&&x[1].field==="end_at"),name)
 }
})
test("template create applies original v2 procedure and synchronizes only the new event",async()=>{
 const [name,fields,rpc,args]=cases[5],key=id(name),f=fixture()
 const confirmed=await nativeCatalogActionResponse(post(key,fields),f.db,key)
 assert.equal(confirmed.status,200)
 const stored=await confirmed.json()
 assert.deepEqual(decode(stored.value,new FormData()),{saved:true})
 assert.equal(stored.refresh,true)
 assert.deepEqual(f.calls.slice(0,4),[
  ["upt_is_approved",undefined],["upt_is_admin",{uid:person}],
  [rpc,args],["upt_sync_workplace_catalog_to_event",{p_event:created}]
 ])
 assert.equal(f.calls.some(x=>x[0]==="from"),false)
 const failed=fixture({createdEvent:null})
 assert.equal((await nativeCatalogActionResponse(post(key,fields),failed.db,key)).status,409)
 assert.equal(failed.calls.some(x=>x[0]==="upt_sync_workplace_catalog_to_event"),false)
})
test("applying a template never repeats creation when workplace setup loses its response",async t=>{
 t.mock.timers.enable({apis:["setTimeout"]})
 const [name,fields,rpc]=cases[5],key=id(name),f=fixture()
 const was=f.db.rpc
 let signal,release
 f.db.rpc=(action,args)=>{
  const prior=was(action,args)
  if(action!=="upt_sync_workplace_catalog_to_event")return prior
  return {
   retry(enabled){assert.equal(enabled,false);return this},
   abortSignal(attempt){
    signal=attempt
    return new Promise(resolve=>{release=resolve})
   }
  }
 }
 const response=nativeCatalogActionResponse(post(key,{...fields,event_workspace:"administration"}),f.db,key)
 await new Promise(setImmediate)
 assert.ok(signal)
 t.mock.timers.tick(5000)
 assert.deepEqual(await (await response).json(),{
  redirect:"/portals/administration/modules/events?view=management&event="+created+"&workplace_setup=retry"
 })
 assert.equal(signal.aborted,true)
 release({data:{workplaces:2,items:3},error:null})
 await new Promise(setImmediate)
 assert.equal(f.calls.filter(x=>x[0]===rpc).length,1)
 assert.deepEqual(f.calls.filter(x=>x[0]==="upt_sync_workplace_catalog_to_event"),
  [["upt_sync_workplace_catalog_to_event",{p_event:created}]])
})

test("capture, apply and copy require new stored identifiers; unconfirmed results never trigger replay or follow-up",async()=>{
 const copy={nl:/evenementenoverzicht/,en:/event list/,fr:/liste des événements/,de:/Veranstaltungsliste/}
 for(const [name,fields,rpc] of cases.slice(4,7)){
  const key=id(name)
  for(const [locale,expected] of Object.entries(copy)){
   const f=fixture({createdEvent:name.endsWith('duplicateEvent')?event:null})
   const response=await nativeCatalogActionResponse(post(key,fields,{locale}),f.db,key)
   assert.equal(response.status,409)
   assert.equal(response.headers.get('Cache-Control'),'private, no-store')
   const body=await response.json()
   assert.equal(body.code,'event_configuration_unconfirmed')
   assert.match(body.error,expected)
   assert.equal(f.calls.filter(call=>call[0]===rpc).length,1)
   assert.equal(f.calls.some(call=>call[0]==='upt_sync_workplace_catalog_to_event'),false)
   assert.equal('refresh' in body,false)
  }
  const f=fixture()
  assert.equal((await nativeCatalogActionResponse(post(key,fields),f.db,key)).status,200)
  assert.equal(f.calls.filter(call=>call[0]===rpc).length,1)
 }
})
test("template saves once and opens the same portal's recovery when the catalog step fails",async()=>{
 const [name,fields,rpc]=cases[5],key=id(name)
 for(const options of [{catalogError:{message:"sync rejected"}},{syncReceipt:null},{syncReceipt:{workplaces:1,items:-1}}]){
 const f=fixture(options)
 const response=await nativeCatalogActionResponse(post(key,{...fields,event_workspace:"administration"}),f.db,key)
 assert.equal(response.status,200)
 assert.deepEqual(await response.json(),{redirect:"/portals/administration/modules/events?view=management&event="+created+"&workplace_setup=retry"})
 assert.equal(f.calls.filter(x=>x[0]===rpc).length,1)
 assert.deepEqual(f.calls.filter(x=>x[0]==="upt_sync_workplace_catalog_to_event"),
  [["upt_sync_workplace_catalog_to_event",{p_event:created}]])
 }
})
test("checklist derives event id only from the signed workplace lookup and original responsible role",async()=>{
 const [name,fields,rpc,args]=cases[9],key=id(name)
 const f=fixture({admin:false,role:"responsible_lead"})
 const r=await nativeCatalogActionResponse(post(key,{...fields,event_id:other}),f.db,key)
 assert.equal(r.status,200)
 assert.deepEqual(f.calls.slice(0,5),[
  ["upt_current_profile",undefined],["upt_current_effective_role",undefined],
  ["from","workplaces"],
  ["workplace-lookup",{cols:"id,event_id",column:"id",id:workplace}],
  [rpc,{...args,p_event:event}]
 ])
 const denied=fixture({admin:false,role:"staff",effectiveRole:"staff"})
 assert.equal((await nativeCatalogActionResponse(post(key,fields),denied.db,key)).status,422)
 assert.equal(denied.calls.some(x=>x[0]===rpc),false)
 const noWorkplace=fixture({workplaceEvent:null})
 assert.equal((await nativeCatalogActionResponse(post(key,fields),noWorkplace.db,key)).status,422)
 assert.equal(noWorkplace.calls.some(x=>x[0]===rpc),false)
})
test('an interrupted Main checklist workplace lookup never writes or sends a late success',async()=>{
 const started=Promise.withResolvers(),reply=Promise.withResolvers()
 const parent=new AbortController()
 const f=fixture({workplaceLookup:signal=>{started.resolve(signal);return reply.promise}})
 const [name,fields,rpc]=cases[9],key=id(name)
 const pending=nativeCatalogActionResponse(post(key,fields,{locale:'fr',signal:parent.signal}),f.db,key)
 const signal=await started.promise
 try{
  assert.ok(signal instanceof AbortSignal)
  parent.abort()
  const response=await pending
  assert.equal(response.status,503)
  assert.equal(response.headers.get('Cache-Control'),'private, no-store')
  const body=await response.json()
  assert.equal(body.code,'checklist_workplace_unavailable')
  assert.match(body.error,/Rien n’a été enregistré/)
  assert.equal(signal.aborted,true)
 }finally{reply.resolve({data:{id:workplace,event_id:event},error:null});await pending}
 assert.equal(f.calls.some(x=>x[0]===rpc),false)
})
test('malformed Main checklist workplace receipts get localized retry without creating a checklist',async()=>{
 const labels={nl:/niets opgeslagen/,fr:/Rien n’a été enregistré/,en:/Nothing was saved/,de:/nichts gespeichert/}
 const [name,fields,rpc]=cases[9],key=id(name)
 for(const [locale,pattern] of Object.entries(labels)){
  for(const data of [{id:other,event_id:event},{id:workplace,event_id:'not confirmed'}]){
   const f=fixture({workplaceLookup:async()=>({data,error:null})})
   const response=await nativeCatalogActionResponse(post(key,fields,{locale}),f.db,key)
   assert.equal(response.status,503)
   const body=await response.json()
   assert.equal(body.code,'checklist_workplace_unavailable')
   assert.match(body.error,pattern)
   assert.equal(f.calls.some(x=>x[0]===rpc),false)
  }
 }
})
test('disconnecting after one Main checklist write cancels transport without replay or refresh',async()=>{
 const f=fixture(),parent=new AbortController()
 const started=Promise.withResolvers(),reply=Promise.withResolvers()
 const [name,fields,rpc]=cases[9],key=id(name)
 const prior=f.db.rpc
 f.db.rpc=(action,args)=>{
  const ordinary=prior(action,args)
  if(action!==rpc)return ordinary
  return {
   retry(enabled){assert.equal(enabled,false);return this},
   abortSignal(signal){started.resolve(signal);return reply.promise},
  }
 }
 const pending=nativeCatalogActionResponse(post(key,fields,{signal:parent.signal}),f.db,key)
 const signal=await started.promise
 try{
  parent.abort()
  const response=await pending
  assert.equal(response.status,409)
  const body=await response.json()
  assert.equal(body.code,'checklist_creation_unconfirmed')
  assert.equal('refresh' in body,false)
  assert.equal(signal.aborted,true)
 }finally{reply.resolve({data:created,error:null});await pending}
 assert.equal(f.calls.filter(x=>x[0]===rpc).length,1)
})
test("unauthenticated, unapproved, blocked, and non-admin callers cannot invoke business RPCs",async()=>{
 for(const [name,fields,rpc]of cases){
  const key=id(name)
  for(const options of [
   {signed:false},{approved:false},
   ...(name.includes("createOperationalChecklist")?
    [{blocked:true},{role:"staff",effectiveRole:"staff"}]:[{admin:false}])
  ]){
   const f=fixture(options)
   const r=await nativeCatalogActionResponse(post(key,fields),f.db,key)
   assert.equal(r.status,options.signed===false?401:422,name)
   assert.equal(f.calls.some(x=>x[0]===rpc),false,"Unauthorized RPC "+name)
  }
 }
})
test("malformed data, invalid capacity, forged action, and cross-site requests fail closed",async()=>{
 const [name,fields]=cases[0],key=id(name)
 for(const [request,status]of [
  [post(key,fields,{origin:"https://evil.invalid"}),403],
  [post(key,fields,{site:"cross-site"}),403],
  [post(key,fields,{actualId:id(cases[1][0])}),404],
  [post(key,fields,{args:[]}),400],
  [post(key,fields,{raw:"{"}),400]
 ]){
  const f=fixture()
  const r=await nativeCatalogActionResponse(request,f.db,key)
  assert.equal(r.status,status)
  assert.deepEqual(f.calls,[])
 }
 const invalid=[
  [cases[0],{...fields,target_staff:"0",minimum_staff:"3"}],
  [cases[0],{...fields,maximum_staff:"1"}],
  [cases[2],{...cases[2][1],quantity:"-2"}],
  [cases[4],{...cases[4][1],section_workplaces:"",section_briefing:"",section_inventory:""}],
  [cases[5],{...cases[5][1],end_at:start}],
  [cases[6],{...cases[6][1],event_id:"not-a-uuid"}],
  [cases[9],{...cases[9][1],kind:"remove"}]
 ]
 for(const [[name],fields]of invalid){
  const key=id(name),f=fixture()
  const r=await nativeCatalogActionResponse(post(key,fields),f.db,key)
  const formError=name==='events.ts#captureEventTemplate'?'event_template_sections':name==='events.ts#applyEventTemplate'?'event_template_dates':name==='uptilldawn.ts#duplicateEvent'?'event_edit_invalid':null
  assert.equal(r.status,formError?200:422,name)
  if(formError){
   const body=await r.json()
   assert.equal(body.refresh,false)
   assert.deepEqual(decode(body.value,new FormData()),{code:formError})
  }
  assert.equal(f.calls.some(x=>x[0]===cases.find(y=>y[0]===name)[2]),false)
 }
})
test("DB error responses redact SQL messages and never claim successful writes",async()=>{
 for(const [name,fields]of cases){
  const key=id(name),f=fixture({businessError:{message:"SECRET_SQL_INTERNAL",code:"P0001"}})
  const r=await nativeCatalogActionResponse(post(key,fields),f.db,key)
  if(name==="events.ts#captureEventTemplate"||name==="events.ts#applyEventTemplate"||name==="uptilldawn.ts#duplicateEvent"){
   assert.equal(r.status,200,name)
   const result=await r.json()
   assert.equal(result.refresh,false)
   assert.deepEqual(decode(result.value,new FormData()),{code:name==="uptilldawn.ts#duplicateEvent"?"event_create_rejected":"event_template_rejected"})
   assert.doesNotMatch(JSON.stringify(result),/SECRET/)
   continue
  }
  assert.equal(r.status,422,name)
  assert.deepEqual(await r.json(),{
   error:"De actie kon niet worden uitgevoerd. Probeer opnieuw.",code:"action_failed"
  })
 }
})
test("public Main-QA write flag blocks all ten before any original source forwarding",async()=>{
 const env={SUPABASE_URL:"https://npbjrtiolqperdgljnhi.supabase.co",
  SUPABASE_ANON_KEY:"sb_publishable_fixture",
  UPT_MIGRATION_ALLOW_WRITES:"false",
  MAIN_AUTH:{fetch:async()=>{throw Error("UNEXPECTED_MAIN_FORWARD")}}}
 for(const [name,fields]of cases){
  const r=await app.request(post(id(name),fields),{},env)
  assert.equal(r.status,503,name)
  assert.deepEqual(await r.json(),{error:"migration_writes_disabled"})
 }
})

test("catalog remains saved but incomplete sync provides a warning; explicit retry never repeats the catalog write",async()=>{
 const [name,fields,rpc]=cases[0]
 const key=id(name),retry=id("workplace-catalog.ts#syncCatalogToEvent")
 for(const options of [{futureError:{message:"fixture list unavailable"}},{catalogError:{message:"fixture event unavailable"}},{syncReceipt:null},{syncReceipt:{workplaces:0,items:-1}}]){
  const f=fixture(options),response=await nativeCatalogActionResponse(post(key,fields),f.db,key)
  assert.equal(response.status,200)
  assert.match(response.headers.get("set-cookie"),/^upt-save-success=catalog_sync_incomplete;/)
  assert.equal(f.calls.filter(call=>call[0]===rpc).length,1)
  assert.deepEqual(await response.json(),{value:["undefined"],refresh:true})
 }
 const f=fixture(),response=await nativeWaveTwoActionResponse(post(retry,{catalog_sync_scope:"future"}),f.db,retry)
 assert.equal(response.status,200)
 assert.match(response.headers.get("set-cookie"),/^upt-save-success=catalog_synced;/)
 assert.deepEqual(f.calls.filter(([name])=>name.startsWith("upt_")).map(([name])=>name),
  ["upt_is_approved","upt_is_admin","upt_sync_workplace_catalog_to_event","upt_sync_workplace_catalog_to_event"])
 const denied=fixture({admin:false})
 assert.equal((await nativeWaveTwoActionResponse(post(retry,{catalog_sync_scope:"future"}),denied.db,retry)).status,422)
 assert.deepEqual(denied.calls.map(([name])=>name),["upt_is_approved","upt_is_admin"])
})

test("a missing checklist creation receipt does not report success or replay",async()=>{
 const name=id("uptilldawn.ts#createOperationalChecklist")
 const f=fixture({createdChecklist:null})
 const response=await nativeCatalogActionResponse(post(name,{workplace_id:workplace,kind:"opening",title:"Fixture checklist"}),f.db,name)
 assert.equal(response.status,409)
 assert.equal((await response.json()).code,"checklist_creation_unconfirmed")
 assert.equal(f.calls.filter(([label])=>label==="upt_create_operational_checklist").length,1)
})

for(const [name,fields,rpc] of cases.filter(([, ,rpc])=>rpc.startsWith("upt_create_workplace_catalog"))){
 const key=id(name)
 for(const [data,locale,expected] of [
  [null,"nl",/standaardinventaris/],[{},"fr",/inventaire standard/],
  ["not-saved","en",/standard inventory/],["00000000-0000-0000-0000-000000000000","de",/Standardinventar/],
 ])test(name+" refuses an unconfirmed "+locale+" creation before event synchronization",async()=>{
  const {db,calls}=fixture({createdCatalogEntry:data})
  const result=await nativeCatalogActionResponse(post(key,fields,{locale}),db,key)
  assert.equal(result.status,409)
  assert.equal(result.headers.get("cache-control"),"private, no-store")
  const body=await result.json()
  assert.equal(body.code,"workplace_catalog_creation_unconfirmed")
  assert.match(body.error,expected)
  assert.deepEqual(calls.map(([operation])=>operation),["upt_is_approved","upt_is_admin",rpc])
 })
}

test("both older archive aliases refuse an unexpected or unconfirmed database acknowledgement",async()=>{
 for(const [name,fields,rpc] of cases.slice(7,9)){
  const key=id(name)
  for(const reply of [{data:null},{error:null},{data:undefined,error:null},{data:{id:event},error:null}]){
   const f=fixture({archiveReply:reply})
   const response=await nativeCatalogActionResponse(post(key,fields,{locale:"en"}),f.db,key)
   assert.equal(response.status,409)
   const body=await response.json()
   assert.equal(body.code,"event_configuration_unconfirmed")
   assert.match(body.error,/Check the event list/)
   assert.equal(body.refresh,undefined)
   assert.equal(f.calls.filter(([name])=>name===rpc).length,1)
  }
 }
})

test('catalog updates start no event synchronization until the exact RPC receipt is verified',async()=>{
 for(const [name,fields,rpc] of [cases[1],cases[3]]){
  for(const [receipt,status] of [
   [{data:null,error:null},200],[{data:[],error:null},409],[{data:false,error:null},409],
   [{data:null},409],[{data:null,error:{code:'PGRST000'}},409],[{data:null,error:{code:'P0001'}},422]
  ]){
   const f=fixture({catalogUpdateReply:receipt}), key=id(name)
   const response=await nativeCatalogActionResponse(post(key,fields),f.db,key)
   assert.equal(response.status,status,name)
   assert.equal(f.calls.filter(([action])=>action===rpc).length,1)
   assert.equal(f.calls.some(([action])=>action==="from"),status===200)
   assert.equal(f.calls.filter(([action])=>action==="upt_sync_workplace_catalog_to_event").length,status===200?2:0)
  }
 }
})

test('a stalled catalog access check returns a retry without starting a write or later reads',async t=>{
 const stages=[
  ['auth','nl',/niets opgeslagen/],['upt_is_approved','fr',/Rien n’a été enregistré/],
  ['upt_is_admin','en',/Nothing was saved/],['upt_current_profile','de',/nichts gespeichert/],
  ['upt_current_effective_role','nl',/niets opgeslagen/],
 ]
 const timer=globalThis.setTimeout
 t.mock.method(globalThis,'setTimeout',(fn,ms,...args)=>timer(fn,ms===3500?30:ms,...args))
 for(const [stage,locale,copy] of stages){
  const [name,fields,rpc]=cases[stage.includes('profile')||stage.includes('effective_role')?9:0]
  const key=id(name),f=fixture(),entered=Promise.withResolvers(),reply=Promise.withResolvers()
  let signal,calls=0
  const getUser=f.db.auth.getUser,ordinaryRpc=f.db.rpc
  if(stage==='auth'){
   f.db.auth.getUser=()=>{calls++;entered.resolve();return reply.promise}
  }else{
   f.db.rpc=(action,args)=>{
    const ordinary=ordinaryRpc(action,args)
    if(action!==stage)return ordinary
    calls++;return {
     retry(enabled){assert.equal(enabled,false);return this},
     abortSignal(value){signal=value;return this},
     then(resolve,reject){entered.resolve();return reply.promise.then(resolve,reject)},
    }
   }
  }
  const pending=nativeCatalogActionResponse(post(key,fields,{locale}),f.db,key)
  await entered.promise
  let safety
  const response=await Promise.race([pending,new Promise(resolve=>{safety=timer(()=>resolve(null),300)})])
  clearTimeout(safety)
  const before=f.calls.slice()
  reply.resolve(await(stage==='auth'?getUser():ordinaryRpc(stage,stage==='upt_is_admin'?{uid:person}:undefined)))
  await pending
  assert.ok(response,stage+' did not release a waiting event action')
  assert.equal(response.status,503,stage)
  const body=await response.json()
  assert.equal(body.code,'catalog_access_unavailable')
  assert.match(body.error,copy)
  assert.equal(response.headers.get('Cache-Control'),'private, no-store')
  assert.equal(calls,1,stage)
  if(stage!=='auth')assert.equal(signal?.aborted,true,stage)
  assert.equal(f.calls.some(x=>x[0]===rpc||x[0]==='workplace-lookup'&&rpc==='upt_create_operational_checklist'),false,stage)
  assert.ok(before.every(x=>x[0]!==rpc))
 }
})

test('leaving the catalog before an access check completes cancels any follow-up even if access is later confirmed',async()=>{
 const [name,fields,rpc]=cases[0],key=id(name),f=fixture()
 const controller=new AbortController(),entered=Promise.withResolvers(),reply=Promise.withResolvers()
 let checkSignal
 const prior=f.db.rpc
 f.db.rpc=(name,args)=>{
  const ordinary=prior(name,args)
  if(name!=='upt_is_approved')return ordinary
  return {
   retry(enabled){assert.equal(enabled,false);return this},
   abortSignal(signal){checkSignal=signal;return this},
   then(resolve,reject){entered.resolve();return reply.promise.then(resolve,reject)},
  }
 }
 const pending=nativeCatalogActionResponse(post(key,fields,{signal:controller.signal}),f.db,key)
 try{
  await entered.promise
  controller.abort()
  const response=await pending
  assert.equal(response.status,503)
  assert.equal(checkSignal.aborted,true)
 }finally{
  reply.resolve({data:true,error:null})
  await pending
 }
 await new Promise(resolve=>setImmediate(resolve))
 assert.deepEqual(f.calls,[['upt_is_approved',undefined]])
 assert.equal(f.calls.some(([name])=>name===rpc),false)
})

test("checklist form errors are definite and never look up the workplace or create a record",async()=>{
 const [name,fields,rpc,args]=cases[9],key=id(name)
 const f=fixture()
 for(const edit of [
  input=>input.append("workplace_id",workplace),
  input=>input.append("title","other title"),
  input=>input.set("kind","typo"),
  input=>input.set("description",new File(["description"],"note.txt")),
 ]){
  const malformed=fd(fields);edit(malformed)
  const response=await nativeCatalogActionResponse(post(key,fields,{args:[malformed]}),f.db,key)
  assert.equal(response.status,422)
 }
 assert.ok(!f.calls.some(([method])=>method==="from"||method===rpc))
 const corrected=await nativeCatalogActionResponse(post(key,fields),f.db,key)
 assert.equal(corrected.status,200)
 assert.deepEqual(f.calls.filter(([method])=>method===rpc),[[rpc,{...args,p_event:event}]])
})

test('workplace catalogue defaults blank staffing, but keeps an explicit zero maximum distinct',async()=>{
 const type=id('workplace-catalog.ts#createCatalogWorkplace')
 for(const [fields,expected,success] of [
  [{name:'Backstage sign-in'},{p_minimum_staff:0,p_target_staff:0,p_maximum_staff:undefined},true],
  [{name:'Inactive kiosk',minimum_staff:'0',target_staff:'0',maximum_staff:' 0 '},
   {p_minimum_staff:0,p_target_staff:0,p_maximum_staff:0},true],
  [{name:'Open desk',minimum_staff:'2',target_staff:'4',maximum_staff:'   '},
   {p_minimum_staff:2,p_target_staff:4,p_maximum_staff:undefined},true],
  [{name:'Unavailable kiosk',target_staff:'1',maximum_staff:'0'},null,false],
  [{name:'Invalid staffing scale',minimum_staff:'10001'},null,false],
  [{name:'Unfilled target',minimum_staff:'2'},null,false],
 ]){
  const f=fixture({events:[{id:event}]})
  const response=await nativeCatalogActionResponse(post(type,fields),f.db,type)
  assert.equal(response.status,success?200:422,fields.name)
  const writes=f.calls.filter(([name])=>name==='upt_create_workplace_catalog')
  if(!success){
   assert.deepEqual(writes,[])
   assert.ok(f.calls.every(([name])=>name!=='upt_sync_workplace_catalog_to_event'))
   continue
  }
  assert.equal(writes.length,1)
  assert.deepEqual(writes[0][1],{p_name:fields.name,p_description:undefined,p_sort_order:0,...expected})
  assert.deepEqual(f.calls.filter(([name])=>name==='upt_sync_workplace_catalog_to_event'),[
   ['upt_sync_workplace_catalog_to_event',{p_event:event}],
  ])
 }
})

test('incomplete catalogue submissions fail before any access read or synchronization',async()=>{
 const type=id('workplace-catalog.ts#createCatalogWorkplace')
 const headers={Origin:origin,'Sec-Fetch-Site':'same-origin'}
 const build=(body,contentType)=>new Request(origin+'/api/migration/actions',{method:'POST',
  headers:{...headers,...(contentType?{'Content-Type':contentType}:{})},body})
 const lost=new FormData()
 lost.set('_id',type)
 for(const [req,status,code] of [
  [build(),415,'invalid_content_type'],
  [build('interrupted body','multipart/form-data; boundary=fixture'),413,'invalid_form'],
  [post(type,{name:'Fixture',description:'x'.repeat(65_536)}),413,'invalid_form'],
  [build(lost),413,'invalid_arguments'],
 ]){
  const f=fixture()
  const response=await nativeCatalogActionResponse(req,f.db,type)
  assert.equal(response.status,status)
  assert.equal((await response.json()).code,code)
  assert.deepEqual(f.calls,[])
 }
})

test('a confirmed checklist uses a single ordinary workplace lookup even without optional transport extensions',async()=>{
 const type=id('uptilldawn.ts#createOperationalChecklist')
 const f=fixture()
 const transport=[]
 const db={...f.db,from(table){
  assert.equal(table,'workplaces')
  return {select(columns){
   assert.equal(columns,'id,event_id')
   return {eq(key,value){
    assert.deepEqual([key,value],['id',workplace]);return {maybeSingle:async()=>{
     transport.push('read');return {data:{id:workplace,event_id:event},error:null}
    }}
   }}
  }}
 }}
 const response=await nativeCatalogActionResponse(post(type,{
  workplace_id:workplace,kind:'closing',title:'  Return keys  ',
 }),db,type)
 assert.equal(response.status,200)
 assert.equal((await response.json()).refresh,true)
 assert.deepEqual(transport,['read'])
 assert.deepEqual(f.calls.filter(([name])=>name==='upt_create_operational_checklist'),[
  ['upt_create_operational_checklist',{p_event:event,p_workplace:workplace,p_kind:'closing',
   p_title:'Return keys',p_description:''}],
 ])
})

test('event templates preserve section selection and reject ordinary invalid identity or timezone input before applying',async()=>{
 const capture=id('events.ts#captureEventTemplate'),apply=id('events.ts#applyEventTemplate')
 for(const [action,form,code] of [
  [capture,{event_id:event,template_name:'  ',section_tasks:'on'},'event_template_invalid'],
  [capture,{event_id:'Not selected',template_name:'Fixture starter',section_tasks:'on'},'event_template_invalid'],
  [capture,{event_id:event,template_name:'Fixture starter',section_tasks:'off'},'event_template_sections'],
  [apply,{template_id:'not selected',name:'Fixture event',start_at:start,end_at:end},'event_template_invalid'],
  [apply,{template_id:item,name:'Fixture event',start_at:'2026-11-30T18:00',end_at:end},'event_template_dates'],
  [apply,{template_id:item,name:'Fixture event',start_at:start,end_at:'2026-12-01T05:00'},'event_template_dates'],
 ]){
  const f=fixture()
  const response=await nativeCatalogActionResponse(post(action,form),f.db,action)
  assert.equal(response.status,200)
  const result=await response.json()
  assert.equal(result.refresh,false)
  assert.deepEqual(decode(result.value,new FormData()),{code})
  assert.ok(f.calls.every(([name])=>!['upt_capture_event_template','upt_apply_event_template_v2','upt_sync_workplace_catalog_to_event'].includes(name)))
 }
 const f=fixture()
 const captured=await nativeCatalogActionResponse(post(capture,{event_id:event,template_name:'  Fixture starter  ',
  section_inventory:'on',section_tasks:'on',section_briefing:'off',section_checklists:'on',
 }),f.db,capture)
 assert.equal(captured.status,200)
 assert.equal((await captured.json()).refresh,true)
 assert.deepEqual(f.calls.filter(([name])=>name==='upt_capture_event_template'),
  [['upt_capture_event_template',{p_event:event,p_name:'Fixture starter',p_sections:['tasks','checklists','inventory']}]])
 const g=fixture()
 const applied=await nativeCatalogActionResponse(post(apply,{template_id:item,name:'Fixture copied event',start_at:start,end_at:end,
  venue:'  ',address:' ',
 }),g.db,apply)
 assert.equal(applied.status,200)
 assert.equal((await applied.json()).refresh,true)
 assert.deepEqual(g.calls.filter(([name])=>['upt_apply_event_template_v2','upt_sync_workplace_catalog_to_event'].includes(name)),
  [['upt_apply_event_template_v2',{p_template:item,p_name:'Fixture copied event',p_start:start,p_end:end,p_venue:undefined,p_address:undefined}],
   ['upt_sync_workplace_catalog_to_event',{p_event:created}]])
})

test('catalogue corrections never save the first conflicting capacity or stringify an attached note',async()=>{
 for(const [name,fields,rpc,args] of cases.filter(([name])=>name.startsWith('workplace-catalog.ts#'))){
  const key=id(name)
  for(const field of Object.keys(fields)){
   for(const malformed of ['duplicate','file']){
    const form=fd(fields)
    if(malformed==='duplicate')form.append(field,'another selection')
    else form.set(field,new File(['fixture office notes'],'notes.txt'))
    const f=fixture({events:[{id:event}]})
    const response=await nativeCatalogActionResponse(post(key,{}, {args:[form]}),f.db,key)
    assert.equal(response.status,422,name+' '+field+' '+malformed)
    assert.ok(!f.calls.some(([called])=>called===rpc||called==='upt_sync_workplace_catalog_to_event'))
   }
  }
  const f=fixture({events:[{id:event}]})
  const response=await nativeCatalogActionResponse(post(key,fields),f.db,key)
  assert.equal(response.status,200,name)
  assert.deepEqual(f.calls.filter(([called])=>called===rpc),[[rpc,args]])
  assert.deepEqual(f.calls.filter(([called])=>called==='upt_sync_workplace_catalog_to_event'),[
   ['upt_sync_workplace_catalog_to_event',{p_event:event}],
  ])
 }
})

test('template capture, apply and event copy do not start a copy for ambiguous selection or calendar controls',async()=>{
 for(const [name,fields,rpc,args] of cases.filter(([name])=>['captureEventTemplate','applyEventTemplate','duplicateEvent'].some(op=>name.endsWith('#'+op)))){
  const key=id(name),controls=Object.keys(fields)
  if(name.endsWith('#captureEventTemplate'))controls.push('section_checklists')
  for(const field of controls)for(const mode of ['file','duplicate']){
   const form=fd(fields)
   if(mode==='file')form.set(field,new File(['local notes'],'notes.txt'))
   else{
    if(!form.has(field))form.set(field,'on')
    form.append(field,'other selection')
   }
   const f=fixture()
   const result=await nativeCatalogActionResponse(post(key,{}, {args:[form]}),f.db,key)
   assert.equal(result.status,200,name+' '+field+' '+mode)
   const payload=await result.json()
   assert.equal(payload.refresh,false)
   const decoded=decode(payload.value,new FormData())
   assert.ok(['event_template_invalid','event_template_dates','event_template_sections','event_edit_invalid','event_edit_dates'].includes(decoded.code))
   assert.deepEqual(f.calls.filter(([name])=>name===rpc||name==='upt_sync_workplace_catalog_to_event'),[])
  }
  const f=fixture()
  const accepted=await nativeCatalogActionResponse(post(key,fields),f.db,key)
  assert.equal(accepted.status,200)
  assert.equal((await accepted.json()).refresh,true)
  assert.deepEqual(f.calls.filter(([name])=>name===rpc),[[rpc,args]])
  assert.equal(f.calls.filter(([name])=>name==='upt_sync_workplace_catalog_to_event').length,name.endsWith('#applyEventTemplate')?1:0)
 }
})

test('transient catalog access failures offer a localized retry and do not apply the draft before rechecking',async()=>{
 const variants=[
  ['nl',/niets opgeslagen/],['fr',/Rien n’a été enregistré/],
  ['en',/Nothing was saved/],['de',/nichts gespeichert/],
 ]
 for(const [stage,index] of [
  ['upt_is_approved',0],['upt_is_admin',0],['upt_current_profile',9],['upt_current_effective_role',9],
 ])for(const [locale,copy] of variants){
  const [name,fields,rpc]=cases[index],key=id(name),f=fixture()
  const original=f.db.rpc
  let available=false
  f.db.rpc=async(action,args)=>{
   const receipt=await original(action,args)
   if(action!==stage||available)return receipt
   return {...receipt,error:{code:'PGRST000',message:'Fixture temporary read outage'}}
  }
  const denied=await nativeCatalogActionResponse(post(key,fields,{locale}),f.db,key)
  assert.equal(denied.status,503,stage)
  const detail=await denied.json()
  assert.equal(detail.code,'catalog_access_unavailable')
  assert.match(detail.error,copy)
  assert.equal(f.calls.filter(([action])=>action===stage).length,1)
  assert.ok(!f.calls.some(([action])=>action===rpc||action==='workplace-lookup'))
  available=true
  const corrected=await nativeCatalogActionResponse(post(key,fields,{locale}),f.db,key)
  assert.equal(corrected.status,200,stage)
  assert.equal(f.calls.filter(([action])=>action===rpc).length,1)
 }
})

test('event copies and templates preserve PostgreSQL microseconds and reject ambiguous event ordering before saving',async()=>{
 const later='2026-12-01T04:30:00.123456+01:00'
 const next='2026-12-01T03:30:00.123457Z'
 const equivalent='2026-12-01T03:30:00.123456Z'
 const earlier='2026-12-01T03:30:00.123455Z'
 for(const [operation,fields,rpc] of [
  ['events.ts#applyEventTemplate',{template_id:item,name:'Fixture event'},'upt_apply_event_template_v2'],
  ['uptilldawn.ts#duplicateEvent',{event_id:event,name:'Fixture event'},'upt_duplicate_event'],
 ]){
  const key=id(operation)
  const success=fixture()
  const response=await nativeCatalogActionResponse(post(key,{...fields,start_at:later,end_at:next}),success.db,key)
  assert.equal(response.status,200,operation)
  assert.deepEqual(decode((await response.json()).value,new FormData()),{saved:true},operation)
  const [write]=success.calls.filter(([name])=>name===rpc)
  assert.equal(write[1].p_start,later)
  assert.equal(write[1].p_end,next)
  assert.equal(success.calls.filter(([name])=>name==='upt_sync_workplace_catalog_to_event').length,rpc==='upt_apply_event_template_v2'?1:0)
  for(const end_at of [equivalent,earlier,'2026-12-01T03:30:00.12345649Z']){
   const rejected=fixture()
   const r=await nativeCatalogActionResponse(post(key,{...fields,start_at:later,end_at}),rejected.db,key)
   const result=await r.json()
   assert.equal(r.status,200,operation)
   assert.equal(result.refresh,false,operation)
   assert.deepEqual(decode(result.value,new FormData()),{code:rpc==='upt_apply_event_template_v2'?'event_template_dates':'event_edit_dates'},operation)
   assert.equal(rejected.calls.some(([name])=>name===rpc||name==='upt_sync_workplace_catalog_to_event'),false,operation)
  }
 }
})
