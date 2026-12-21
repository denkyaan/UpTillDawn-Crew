import test from "node:test"
import assert from "node:assert/strict"
import {readFileSync} from "node:fs"
import {decode,encode} from "../../lib/migration/wire.ts"
import app from "../src/api/worker.ts"
import {megaCrewEventActionIds,megaCrewEventAllowed,megaCrewEventResponse} from "../src/api/native-mega-crew-event-actions.ts"
import {megaMakerActionIds,megaMakerAllowed,megaMakerResponse,originalGodLogout} from "../src/api/native-mega-maker-actions.ts"

const origin="https://uptilldawn-modern-main.uptilldawn.workers.dev"
const user="aaaabbbb-cccc-4ddd-8eee-000000000001"
const target="aaaabbbb-cccc-4ddd-8eee-000000000002"
const event="aaaabbbb-cccc-4ddd-8eee-000000000003"
const workplace="aaaabbbb-cccc-4ddd-8eee-000000000004"
const start="2026-12-01T16:00:00+01:00",end="2026-12-02T05:00:00+01:00"
const cases=[
 ["events.ts#createEvent",{name:"QA event",start_at:start,end_at:end}],
 ["events.ts#archiveEventWithState",{event_id:event}],
 ["events.ts#restoreEventWithState",{event_id:event}],
 ["uptilldawn.ts#createEvent",{name:"QA event",start_at:start,end_at:end}],
 ["uptilldawn.ts#addWorkplace",{event_id:event,name:"Lockers",
   sort_order:"10",minimum_staff:"1",target_staff:"2",maximum_staff:"4",
   default_shift_start:start,default_shift_end:end}],
 ["uptilldawn.ts#updateWorkplace",{workplace_id:workplace,name:"Bar",
   sort_order:"12",minimum_staff:"1",target_staff:"2",maximum_staff:"5",
   default_shift_start:start,default_shift_end:end,is_active:"on"}],
 ["uptilldawn.ts#addEventMember",{event_id:event,user_id:target}],
 ["uptilldawn.ts#addAvailableEventMembers",{event_id:event,user_id:target}],
 ["uptilldawn.ts#assignAvailableCrewShift",{event_id:event,user_id:target,
   workplace_id:workplace,start,end,role_name:"Driver",shift_kind:"event"}],
 ["uptilldawn.ts#assignResponsible",{workplace_id:workplace,user_id:target}],
 ["uptilldawn.ts#demoteResponsibleToStaff",{workplace_id:workplace,user_id:target}],
 ["auth.ts#enterNormalAppFromMakerSession",{portal:"staff"}],
 ["god-mode.ts#enterGodModeFromMakerSession",{}],
 ["god-mode.ts#godModeLogout",{}],
 ["god-mode.ts#returnToNormalAppFromGodMode",{}],
]
const id=name=>"lib/actions/"+name
function post(name,values={},opts={}){
 const fd=new FormData()
 for(const [key,value]of Object.entries(values))fd.append(key,String(value))
 const action=id(name)
 const args=name==="events.ts#archiveEventWithState"||name==="events.ts#restoreEventWithState"?
  [{error:null},fd]:
  !opts.browserForm&&["god-mode.ts#enterGodModeFromMakerSession","god-mode.ts#godModeLogout","god-mode.ts#returnToNormalAppFromGodMode"].includes(name)?
   []:[fd]
 const body=new FormData()
 body.set("_id",opts.actualId??action)
 body.set("_args",opts.raw??JSON.stringify(encode(args,body)))
 return new Request(origin+"/api/migration/actions",{
  method:"POST",headers:{
   Origin:opts.origin??origin,"Sec-Fetch-Site":opts.site??"same-origin",
   "X-UpTillDawn-Action-Hint":action,
   ...(opts.cookie?{Cookie:opts.cookie}:{}),
   ...(opts.referer?{Referer:opts.referer}:{})
  },body,signal:opts.signal
 })
}
function fixture({owner=false,admin=true,approved=true,blocked=false,verified=true,rpcError=null,setupReceipt={workplaces:0,items:0},workplaceReceipt={id:workplace},lifecycleReply,responsibleReply,eventMemberReply}={}){
 const calls=[]
 const actor={id:user,role:"admin",approved,account_blocked:blocked,is_owner:owner,effective_role:"admin"}
 let deleted=false
 let insertedWorkplace=null
 let writtenMembers=null
 const queries=(name)=>{
  const q={
   select:()=>q,eq:()=>q,neq:()=>q,in:()=>q,order:()=>q,limit:()=>q,
   retry(enabled){assert.equal(enabled,false);return q},abortSignal(signal){assert.ok(signal instanceof AbortSignal);return q},
   insert:payload=>{calls.push(["insert",name,payload]);if(name==="workplaces")insertedWorkplace=payload.id;return q},
   upsert:payload=>{calls.push(["upsert",name,payload]);if(name==="event_members")writtenMembers=Array.isArray(payload)?payload:[payload];return q},
   update:payload=>{calls.push(["update",name,payload]);return q},
   delete:()=>{deleted=true;calls.push(["delete",name]);return q},
   single:async()=>({data:
    name==="events"?{id:event}:
    name==="workplaces"?{event_id:event,is_active:true}:
    name==="profiles"?{id:target,approved:true,role:"staff"}:null,
    error:null}),
   maybeSingle:async()=>({data:
    name==="event_availability"?{response:"can",setup_available:true,breakdown_available:true}:
    name==="event_members"?{user_id:target}:
    name==="responsible_assignments"?{event_id:event,workplace_id:workplace,user_id:target}:name==="workplaces"?(insertedWorkplace?{id:insertedWorkplace}:workplaceReceipt):null,
    error:null}),
   then:(ok,no)=>{
    let data=null
    if(name==="event_availability")data=[{user_id:target}]
    else if(name==="event_members"&&writtenMembers)data=eventMemberReply===undefined?writtenMembers:eventMemberReply
    else if(name==="profiles")data=[{id:target,role:"staff"}]
    else if(name==="shifts")data=deleted?[]:[{workplace_id:workplace,scheduled_start:start,scheduled_end:end}]
    else if(name==="responsible_assignments")data=[]
    return Promise.resolve({data,error:null}).then(ok,no)
   }
  }
  return q
 }
 const db={
  auth:{getUser:async()=>({data:{user:verified?{id:user}:null},error:null})},
  rpc:(name,args)=>{
   if(name==="upt_admin_profiles"){
    calls.push(["rpc",name,args]);return queries("profiles")
   }
   calls.push(["rpc",name,args])
   if(name==="upt_current_session_context")return {data:[actor],error:null}
   if(name==="upt_is_admin")return {data:admin,error:null}
   if(name==="upt_current_is_owner")return {data:owner,error:null}
   if(name==="upt_set_admin_role_mode")return {data:args?.p_role,error:null}
   if(name==="upt_god_login_owner")return {data:"qa-synthetic-owner-token",error:null}
   if(name==="upt_god_logout")return {data:null,error:null}
   if(name==="upt_assign_available_crew_shift")return {data:rpcError?null:workplace,error:rpcError}
   if(name==="upt_sync_workplace_catalog_to_event"){
    if(rpcError instanceof Error)throw rpcError
    return {data:setupReceipt,error:rpcError}
   }
   if(name==="upt_admin_set_responsible_assignment"){
    const q={retry(enabled){calls.push(["responsibility retry",enabled]);return q},
     abortSignal(signal){calls.push(["responsibility signal",signal]);return q},
     then(ok,no){return Promise.resolve(responsibleReply??{data:null,error:rpcError}).then(ok,no)}}
    return q
   }
   if(lifecycleReply!==undefined&&["upt_archive_event","upt_force_archive_event","upt_restore_event"].includes(name))return lifecycleReply
   return {data:null,error:rpcError}
  },
  from:name=>{calls.push(["from",name]);return queries(name)}
 }
 return {db,calls}
}
test("15 new source IDs are distinct and match the original registered handlers",()=>{
 assert.equal(megaCrewEventActionIds.length,11)
 assert.equal(megaMakerActionIds.length,4)
 const all=[...megaCrewEventActionIds,...megaMakerActionIds]
 assert.equal(new Set(all).size,15)
 assert.deepEqual(all.toSorted(),cases.map(x=>id(x[0])).toSorted())
 const registry=readFileSync(new URL("../../lib/migration/original-action-registry.ts",import.meta.url),"utf8")
 for(const name of all)assert.ok(registry.includes('"'+name+'"'),name)
 for(const [name]of cases){
  assert.equal(megaCrewEventAllowed(id(name))||megaMakerAllowed(id(name)),true,name)
  const original=readFileSync(new URL("../../lib/actions/"+name.split("#")[0],import.meta.url),"utf8")
  assert.ok(original.includes("function "+name.split("#")[1]+"("),name)
 }
})
test("original 11 event/crew paths use signed DB role checks and source-specific resource writes",async()=>{
 for(const [name,fields]of cases.slice(0,11)){
  const f=fixture(),action=id(name)
  const r=await megaCrewEventResponse(post(name,fields),f.db,action)
  assert.equal(r.status,200,name)
  assert.ok(f.calls.some(x=>x[0]==="rpc"&&x[1]==="upt_is_admin"),name)
  assert.ok(f.calls.some(x=>["insert","update","upsert","delete"].includes(x[0])||
   x[0]==="rpc"&&["upt_archive_event","upt_restore_event","upt_force_archive_event","upt_assign_available_crew_shift","upt_create_shift","upt_admin_set_account","upt_admin_set_responsible_assignment"].includes(x[1])),name)
 }
})
test("both event creation forms persist the registration deadline and participant limit",async()=>{
 const deadline="2026-12-01T14:00:00+01:00"
 for(const name of ["events.ts#createEvent","uptilldawn.ts#createEvent"]){
  const fields={name:"QA event",start_at:start,end_at:end}
  for(const [extras,expectedDeadline,expectedLimit] of [
   [{registration_deadline:deadline,max_joiners:"20"},deadline,20],
   [{registration_deadline:"",max_joiners:""},start,null],
   [{registration_deadline:"2026-12-01T15:00:00Z",max_joiners:"1"},"2026-12-01T15:00:00Z",1],
  ]){
   const f=fixture()
   const r=await megaCrewEventResponse(post(name,{...fields,...extras}),f.db,id(name))
   assert.equal(r.status,200,name)
   const inserts=f.calls.filter(x=>x[0]==="insert"&&x[1]==="events")
   assert.equal(inserts.length,1,name)
   assert.equal(inserts[0][2].registration_deadline,expectedDeadline,name)
   assert.equal(inserts[0][2].max_joiners,expectedLimit,name)
  }
  for(const extras of [
   {registration_deadline:"2026-12-01T15:01:00Z"},{registration_deadline:"not-a-date"},
   {max_joiners:"0"},{max_joiners:"2.5"},{max_joiners:"10001"},
  ]){
   const f=fixture()
   const r=await megaCrewEventResponse(post(name,{...fields,...extras}),f.db,id(name))
   const legacy=name.startsWith("uptilldawn")
   assert.equal(r.status,legacy?422:200,name)
   if(!legacy){
    const body=await r.json()
    assert.equal(body.refresh,false)
    const expected=extras.registration_deadline==="2026-12-01T15:01:00Z"?"event_edit_deadline":"event_edit_invalid"
    assert.deepEqual(decode(body.value,new FormData()),{code:expected})
   }
   assert.equal(f.calls.some(x=>x[0]==="insert"),false,name)
  }
 }
})
test("event creation times out before a write if its optional Facebook metadata is stuck",async t=>{
 t.mock.timers.enable({apis:["setTimeout"]})
 const eventUrl="https://www.facebook.com/events/123/"
 let pending
 let upstream
 const fixtureHtml=()=>new Response('<meta property="og:title" content="Imported fixture event">',{
  headers:{"Content-Type":"text/html"}
 })
 const provider=t.mock.method(globalThis,"fetch",async (address,init)=>{
  assert.equal(address,eventUrl)
  upstream=init.signal
  if(pending)return fixtureHtml()
  return new Promise(resolve=>{pending=resolve})
 })
 const name="events.ts#createEvent"
 const f=fixture()
 const fields={name:"Manual draft",start_at:start,end_at:end,facebook_event_url:eventUrl}
 const response=megaCrewEventResponse(post(name,fields),f.db,id(name))
 await new Promise(setImmediate)
 assert.ok(upstream)
 t.mock.timers.tick(8000)
 const body=await (await response).json()
 assert.equal(body.refresh,false)
 assert.deepEqual(decode(body.value,new FormData()),{code:"event_create_import_unavailable"})
 assert.ok(upstream.aborted)
 pending(fixtureHtml())
 await new Promise(setImmediate)
 assert.equal(f.calls.some(x=>x[0]==="insert"),false)
 const repeat=await megaCrewEventResponse(post(name,fields),f.db,id(name))
 assert.deepEqual(decode((await repeat.json()).value,new FormData()),{saved:true})
 assert.equal(provider.mock.callCount(),2)
 const inserts=f.calls.filter(x=>x[0]==="insert"&&x[1]==="events")
 assert.equal(inserts.length,1)
 assert.equal(inserts[0][2].name,"Imported fixture event")
})

test("leaving either event form cancels metadata and prevents a late event write",async t=>{
 const eventUrl="https://www.facebook.com/events/123/"
 let finish,upstream
 t.mock.method(globalThis,"fetch",async (address,init)=>{
  assert.equal(address,eventUrl)
  upstream=init.signal
  return new Promise(resolve=>{finish=resolve})
 })
 for(const [name,status] of [["events.ts#createEvent",200],["uptilldawn.ts#createEvent",422]]){
  const f=fixture()
  const controller=new AbortController()
  const pending=megaCrewEventResponse(post(name,{name:"Manual draft",start_at:start,end_at:end,facebook_event_url:eventUrl},{
   signal:controller.signal
  }),f.db,id(name))
  await new Promise(setImmediate)
  assert.ok(upstream)
  controller.abort()
  assert.equal((await pending).status,status)
  assert.ok(upstream.aborted)
  finish(new Response('<meta property="og:title" content="Late fixture event">'))
  await new Promise(setImmediate)
  assert.equal(f.calls.some(x=>x[0]==="insert"),false,name)
 }
})

test("event creation preserves exactly one save and focuses recovery on transport or catalog rejection",async()=>{
 const name="events.ts#createEvent",action=id(name),fields={name:"QA event",start_at:start,end_at:end}
 for(const [rpcError,workspace,path,setupReceipt] of [
  [{message:"write rejected"},"crew","/events?event="],
  [new Error("connection interrupted"),"administration","/portals/administration/modules/events?view=management&event="],
  [{message:"write rejected"},"https://external.invalid","/events?event="],
  [null,"administration","/portals/administration/modules/events?view=management&event=",null],
  [null,"crew","/events?event=",{workplaces:1,items:-1}],
 ]){
  const f=fixture({rpcError,setupReceipt})
  const response=await megaCrewEventResponse(post(name,{...fields,event_workspace:workspace}),f.db,action)
  assert.equal(response.status,200)
  assert.deepEqual(await response.json(),{redirect:path+event+"&workplace_setup=retry"})
  assert.equal(f.calls.filter(x=>x[0]==="insert"&&x[1]==="events").length,1)
  assert.deepEqual(f.calls.filter(x=>x[1]==="upt_sync_workplace_catalog_to_event"),
   [["rpc","upt_sync_workplace_catalog_to_event",{p_event:event}]])
 }
 const ok=fixture()
 const result=await megaCrewEventResponse(post(name,fields),ok.db,action)
 const resultBody=await result.json()
 assert.equal(resultBody.refresh,true)
 assert.deepEqual(decode(resultBody.value,new FormData()),{saved:true})
})
test("a saved event moves to in-portal workplace recovery if automatic setup stalls",async t=>{
 t.mock.timers.enable({apis:["setTimeout"]})
 const name="events.ts#createEvent"
 const f=fixture()
 const rpc=f.db.rpc
 let signal,finish
 f.db.rpc=(action,args)=>{
  const prior=rpc(action,args)
  if(action!=="upt_sync_workplace_catalog_to_event")return prior
  return {
   retry(enabled){assert.equal(enabled,false);return this},
   abortSignal(attempt){
    signal=attempt
    return new Promise(resolve=>{finish=resolve})
   }
  }
 }
 const sent=megaCrewEventResponse(post(name,{
  name:"Saved fixture",start_at:start,end_at:end,event_workspace:"administration"
 }),f.db,id(name))
 await new Promise(setImmediate)
 assert.ok(signal)
 t.mock.timers.tick(5000)
 const after=await sent
 assert.equal(after.status,200)
 assert.deepEqual(await after.json(),{
  redirect:"/portals/administration/modules/events?view=management&event="+event+"&workplace_setup=retry"
 })
 assert.equal(signal.aborted,true)
 finish({data:{workplaces:2,items:3},error:null})
 await new Promise(setImmediate)
 assert.equal(f.calls.filter(x=>x[0]==="insert"&&x[1]==="events").length,1)
 assert.equal(f.calls.filter(x=>x[1]==="upt_sync_workplace_catalog_to_event").length,1)
})

test("responsible assignment and demotion use exactly one atomic signed RPC and fail closed",async()=>{
 for(const [name,assign] of [["uptilldawn.ts#assignResponsible",true],["uptilldawn.ts#demoteResponsibleToStaff",false]]){
  const fields={workplace_id:workplace,user_id:target},action=id(name)
  for(const options of [{},{admin:false},{rpcError:{code:"P0001",message:"rejected"}},{rpcError:{code:"FETCH_ERROR",message:"private fixture details"}}]){
   const f=fixture(options)
   const r=await megaCrewEventResponse(post(name,fields),f.db,action)
   assert.equal(r.status,options.rpcError?.code==="FETCH_ERROR"?409:options.admin===false||options.rpcError?422:200,name)
   if(r.status===409){
    const body=await r.json()
    assert.equal(body.code,"responsible_assignment_unknown")
    assert.doesNotMatch(body.error,/private fixture details/)
   }
   assert.deepEqual(f.calls.filter(x=>x[0]==="rpc"&&x[1]==="upt_admin_set_responsible_assignment"),
    options.admin===false?[]:[["rpc","upt_admin_set_responsible_assignment",{p_workplace:workplace,p_user:target,p_assign:assign}]],name)
   assert.equal(f.calls.some(x=>["from","insert","update","upsert","delete"].includes(x[0])||
    x[0]==="rpc"&&x[1]==="upt_admin_set_account"),false,name)
  }
 }
})
test("leaving the workplace during an unresolved change cancels transport without replay",async()=>{
 for(const name of ["uptilldawn.ts#assignResponsible","uptilldawn.ts#demoteResponsibleToStaff"]){
  const parent=new AbortController()
  let complete
  const f=fixture({responsibleReply:new Promise(resolve=>{complete=resolve})})
  const request=post(name,{workplace_id:workplace,user_id:target},{signal:parent.signal})
  const sent=megaCrewEventResponse(request,f.db,id(name))
  await new Promise(setImmediate)
  assert.deepEqual(f.calls.filter(x=>x[0]==="responsibility retry"),[["responsibility retry",false]])
  const signal=f.calls.find(x=>x[0]==="responsibility signal")?.[1]
  assert.ok(signal instanceof AbortSignal)
  assert.equal(signal.aborted,false)
  parent.abort()
  const response=await sent
  assert.equal(response.status,409)
  assert.equal((await response.json()).code,"responsible_assignment_unknown")
  assert.equal(signal.aborted,true)
  complete({data:null,error:null})
  await new Promise(setImmediate)
  assert.equal(f.calls.filter(x=>x[1]==="upt_admin_set_responsible_assignment").length,1)
 }
})
test("Maker portal mode, God Mode cookie, return path and signed logout preserve ownership",async()=>{
 const f=fixture({owner:true})
 for(const [name,fields]of cases.slice(11)){
  const r=await megaMakerResponse(post(name,fields,{
   cookie:"uptilldawn-god-session=qa-synthetic-owner-token"
  }),f.db,id(name))
  assert.equal(r.status,200,name)
  assert.ok((await r.json()).redirect,name)
  if(name.endsWith("enterGodModeFromMakerSession"))
   assert.ok(r.headers.get("set-cookie")?.includes("HttpOnly"),name)
 }
 for(const [name,fields]of cases.slice(11).filter(x=>!x[0].endsWith("godModeLogout"))){
  const denied=fixture({owner:false})
  const r=await megaMakerResponse(post(name,fields),denied.db,id(name))
  assert.equal((await r.json()).redirect,"/unauthorized",name)
  assert.ok(!denied.calls.some(x=>x[0]==="rpc"&&x[1]==="upt_god_login_owner"))
 }
 const loggedOut=await originalGodLogout(post("god-mode.ts#godModeLogout"),null)
 assert.equal((await loggedOut.json()).redirect,"/login/admin")
 assert.ok(loggedOut.headers.get("set-cookie")?.includes("Max-Age=0"))
})
test("signed role, origin and exact action ID are never inferred from browser input",async()=>{
 for(const [name,fields] of cases.slice(0,11)){
  const denied=fixture({admin:false})
  const r=await megaCrewEventResponse(post(name,fields),denied.db,id(name))
  assert.equal(r.status,422,name)
  assert.equal(denied.calls.some(x=>["insert","update","upsert","delete"].includes(x[0])),false,name)
 }
 const name="uptilldawn.ts#addEventMember",base=id(name)
 for(const [opts,status]of [
  [{origin:"https://attacker.invalid"},403],
  [{site:"cross-site"},403],
  [{actualId:id("uptilldawn.ts#updateWorkplace")},404],
  [{raw:"{"},400]
 ]){
  const f=fixture()
  const r=await megaCrewEventResponse(post(name,cases[6][1],opts),f.db,base)
  assert.equal(r.status,status)
  assert.equal(f.calls.length,0)
 }
})
test("public deployed Worker rejects all fifteen new actions before forwarding to legacy Main",async()=>{
 const env={SUPABASE_URL:"https://npbjrtiolqperdgljnhi.supabase.co",
  SUPABASE_ANON_KEY:"sb_publishable_fixture",UPT_MIGRATION_ALLOW_WRITES:"false",
  MAIN_AUTH:{fetch:async()=>{throw Error("DO_NOT_FORWARD_MAIN")}}}
 for(const [name,fd]of cases){
  const r=await app.request(post(name,fd),{},env)
  assert.equal(r.status,503,name)
  assert.deepEqual(await r.json(),{error:"migration_writes_disabled"})
 }
})


test("Maker normal mode preserves all five authorized portals",async()=>{
 const name="auth.ts#enterNormalAppFromMakerSession",action=id(name)
 for(const [portal,role,path,workspace] of [
  ["admin","admin","/admin","admin"],["staff","staff","/","events"],
  ["responsible","responsible_lead","/","events"],["administration","admin","/portals/administration","administration"],
  ["promotion","staff","/portals/promotion","promotion"],
 ]){
  const f=fixture({owner:true})
  const response=await megaMakerResponse(post(name,{portal}),f.db,action)
  assert.equal(response.status,200)
  assert.equal((await response.json()).redirect,path)
  assert.ok(decodeURIComponent(response.headers.get("set-cookie")).includes(user+":"+workspace))
  assert.ok(f.calls.some(([kind,rpc,args])=>kind==="rpc"&&rpc==="upt_set_admin_role_mode"&&args.p_role===role))
 }
 const denied=fixture({owner:false})
 const res=await megaMakerResponse(post(name,{portal:"administration"}),denied.db,action)
 assert.equal((await res.json()).redirect,"/unauthorized")
 assert.equal(denied.calls.some(([,rpc])=>rpc==="upt_set_admin_role_mode"),false)
})


test("the God Mode chooser button accepts the exact empty browser form",async()=>{
 const name="god-mode.ts#enterGodModeFromMakerSession", action=id(name)
 const f=fixture({owner:true})
 const out=await megaMakerResponse(post(name,{}, {browserForm:true}),f.db,action)
 assert.equal(out.status,200)
 assert.equal((await out.json()).redirect,"/god-mode")
 const nonempty=fixture({owner:true})
 assert.equal((await megaMakerResponse(post(name,{bogus:"field"},{browserForm:true}),nonempty.db,action)).status,400)
 assert.deepEqual(nonempty.calls,[])
})


test("God Mode logout accepts the browser-form shape even if the session expired",async()=>{
 const name="god-mode.ts#godModeLogout"
 const result=await originalGodLogout(post(name,{}, {browserForm:true}),null)
 assert.equal(result.status,200)
 assert.equal((await result.json()).redirect,"/login/admin")
 const cleared=result.headers.getSetCookie()
 assert.equal(cleared.filter(value=>value.includes("Max-Age=0")).length,2)
 const rejected=await originalGodLogout(post(name,{bogus:"field"},{browserForm:true}),null)
 assert.equal(rejected.status,403)
 assert.equal(rejected.headers.getSetCookie().length,0)
})

test("invalid shift role is rejected before any membership or shift write",async()=>{
 const name="uptilldawn.ts#assignAvailableCrewShift"
 const f=fixture()
 const result=await megaCrewEventResponse(post(name,{event_id:event,user_id:target,
  workplace_id:workplace,start,end,role_name:" ",shift_kind:"event"}),f.db,id(name))
 assert.equal(result.status,422)
 assert.equal(f.calls.some(([kind,rpc])=>kind==="insert"||rpc==="upt_assign_available_crew_shift"),false)
})

test("workplace creation computes the next order within the selected event",async()=>{
 const name="uptilldawn.ts#addWorkplace"
 for(const [prior,expected] of [[null,0],[{sort_order:40},50],[{sort_order:9997},10000]]){
  const f=fixture(), original=f.db.from, reads=[]
  f.db.from=table=>{
   const q=original(table)
   if(table!=="workplaces")return q
   const read={
    eq:(...args)=>{reads.push(["eq",...args]);return read},
    order:(...args)=>{reads.push(["order",...args]);return read},
    limit:(...args)=>{reads.push(["limit",...args]);return read},
    retry:enabled=>{assert.equal(enabled,false);return read},
    abortSignal:signal=>{assert.ok(signal instanceof AbortSignal);return read},
    maybeSingle:async()=>({data:prior,error:null}),
   }
   return {...q,select:columns=>{
    if(columns==='id')return q
    reads.push(["select",columns]);return read
   }}
  }
  const r=await megaCrewEventResponse(post(name,{event_id:event,name:"Inkom",default_shift_start:start,default_shift_end:end}),f.db,id(name))
  assert.equal(r.status,200)
  assert.deepEqual(reads,[["select","sort_order"],["eq","event_id",event],["order","sort_order",{ascending:false}],["limit",1]])
  const inserts=f.calls.filter(x=>x[0]==="insert")
  assert.equal(inserts.length,1)
  assert.deepEqual([inserts[0][1],inserts[0][2].event_id,inserts[0][2].sort_order],["workplaces",event,expected])
 }
})

test("workplace creation never inserts if the event sequence cannot be verified",async()=>{
 const name="uptilldawn.ts#addWorkplace", f=fixture(), original=f.db.from
 f.db.from=table=>{
  const q=original(table)
  if(table==="workplaces")q.maybeSingle=async()=>({data:null,error:{message:"PRIVATE internal diagnostic"}})
  return q
 }
 const r=await megaCrewEventResponse(post(name,{event_id:event,name:"Inkom",default_shift_start:start,default_shift_end:end}),f.db,id(name))
 assert.equal(r.status,200)
 const body=await r.json()
 assert.equal(body.refresh,false)
 assert.deepEqual(decode(body.value,new FormData()),{code:'workplace_edit_rejected'})
 assert.ok(f.calls.some(x=>x[0]==="from"&&x[1]==="workplaces"))
 assert.equal(f.calls.some(x=>x[0]==="insert"),false)
})

test("Main workplace creation requires the exact new receipt before refreshing",async()=>{
 const [name,fields]=cases.find(([n])=>n.endsWith("#addWorkplace"))
 for(const [receipt,status,refresh] of [[null,409,false],[{id:workplace},409,false],['exact',200,true],['duplicate',200,false]]){
  const f=fixture(), original=f.db.from
  f.db.from=table=>{
   const q=original(table)
   if(table==="workplaces"){
    let row
    const insert=q.insert
    q.insert=values=>{row=values;return insert(values)}
    q.select=cols=>{assert.equal(cols,'id');return q}
    q.maybeSingle=async()=>({data:receipt==='exact'?{id:row.id}:receipt==='duplicate'?null:receipt,
     error:receipt==='duplicate'?{code:'23505',message:'PRIVATE diagnostic'}:null})
   }
   return q
  }
  const r=await megaCrewEventResponse(post(name,fields),f.db,id(name))
  assert.equal(r.status,status)
  const body=await r.json()
  assert.equal(body.refresh===true,refresh)
  assert.equal(f.calls.filter(x=>x[0]==="insert"&&x[1]==="workplaces").length,1)
  assert.doesNotMatch(JSON.stringify(body),/PRIVATE/)
 }
})

test("Main workplace edit does not count the preliminary existence read as update evidence",async()=>{
 const [name,fields]=cases.find(([n])=>n.endsWith("#updateWorkplace"))
 const action=id(name)
 for(const [workplaceReceipt,status] of [[null,409],[{id:target},409],[{id:workplace},200]]){
  const f=fixture({workplaceReceipt})
  const response=await megaCrewEventResponse(post(name,fields),f.db,action)
  assert.equal(response.status,status)
  assert.equal(f.calls.filter(x=>x[0]==="update"&&x[1]==="workplaces").length,1)
  assert.equal((await response.json()).refresh===true,status===200)
 }
})

test('Main event planner gives the capacity reason when assigning available crew fails',async()=>{
 const [name,fields]=cases.find(([name])=>name.endsWith('#assignAvailableCrewShift')),key=id(name)
 const message='Maximumbezetting van deze werkplek wordt overschreden.'
 for(const [rpcError,code,error] of [
  [{code:'P0001',message,details:'Private fixture details'},'workplace_capacity_exceeded',message],
  [{code:'P0001',message:'Private fixture message'},'action_failed','De actie kon niet worden uitgevoerd. Probeer opnieuw.'],
 ]){
  const f=fixture({rpcError})
  const result=await megaCrewEventResponse(post(name,fields),f.db,key)
  assert.equal(result.status,422)
  assert.deepEqual(await result.json(),{code,error})
  assert.equal(f.calls.filter(x=>x[0]==='rpc'&&x[1]==='upt_assign_available_crew_shift').length,1)
 }
})

test("event detail keeps its current workspace and error instead of refreshing after a missing lifecycle confirmation",async()=>{
 for(const [action,input,rpc] of [
  ["events.ts#archiveEventWithState",{event_id:event},"upt_archive_event"],
  ["events.ts#archiveEventWithState",{event_id:event,force:"on",reason:"QA reason"},"upt_force_archive_event"],
  ["events.ts#restoreEventWithState",{event_id:event},"upt_restore_event"],
 ])for(const lifecycleReply of [{data:null},{data:undefined,error:null}]){
  const f=fixture({lifecycleReply})
  const outcome=await megaCrewEventResponse(post(action,input,{cookie:"uptilldawn-language=de"}),f.db,id(action))
  assert.equal(outcome.status,200)
  const body=await outcome.json()
  assert.equal(body.refresh,false)
  const state=decode(body.value,new FormData())
  assert.match(state.error,/Veranstaltungsliste/)
  assert.equal(state.unconfirmed,true)
  assert.equal(f.calls.filter(item=>item[1]===rpc).length,1)
 }
})

test("assignment requires an actual new shift receipt rather than an empty success reply",async()=>{
 const [name,fields]=cases.find(([n])=>n.endsWith('#assignAvailableCrewShift')),key=id(name)
 for(const [reply,status] of [
  [{data:null,error:null},409],[{data:"00000000-0000-0000-0000-000000000000",error:null},409],
  [{data:workplace},409],[{data:null,error:{code:"FETCH_ERROR",message:"private body"}},409],
  [{data:workplace,error:null},200],
 ]){
  const f=fixture(),rpc=f.db.rpc, calls=[]
  f.db.rpc=(name,args)=>name!=="upt_assign_available_crew_shift"?rpc(name,args):{
   retry(flag){assert.equal(flag,false);return this},
   abortSignal(signal){assert.ok(signal instanceof AbortSignal);calls.push(args);return Promise.resolve(reply)},
  }
  const r=await megaCrewEventResponse(post(name,fields,{cookie:"uptilldawn-language=fr"}),f.db,key)
  assert.equal(r.status,status)
  const body=await r.json()
  if(status===409)assert.deepEqual(body,{code:"shift_plan_unconfirmed",error:"Modification non confirmée. Vérifiez le planning avant de réessayer."})
  else assert.equal(body.refresh,true)
  assert.deepEqual(calls,[{p_event:event,p_workplace:workplace,p_user:target,p_role_name:"Driver",p_start:start,p_end:end,p_overlap_allowed:false,p_shift_kind:"event"}])
 }
})

test("Maker authorization outage is retryable without changing workspace or attempting a write",async()=>{
 const name="auth.ts#enterNormalAppFromMakerSession",action=id(name)
 for(const outcome of [{data:null,error:{message:"unavailable"}},{data:"true",error:null},new Error("unavailable")]){
  const f=fixture({owner:true}),rpc=f.db.rpc
  f.db.rpc=(fn,args)=>{
   if(fn!=="upt_current_is_owner")return rpc(fn,args)
   if(outcome instanceof Error)throw outcome
   return outcome
  }
  const response=await megaMakerResponse(post(name,{portal:"administration"}),f.db,action)
  assert.equal(response.status,200)
  assert.deepEqual(await response.json(),{redirect:"/maker-mode?portal=administration&error=role-mode"})
  assert.equal(response.headers.has("Set-Cookie"),false)
  assert.equal(f.calls.some(([,fn])=>fn==="upt_set_admin_role_mode"),false)
 }
})

test("Maker authorization aborts a held signed owner read; late permission cannot open a mode",async t=>{
 t.mock.timers.enable({apis:["setTimeout"]})
 const name="god-mode.ts#enterGodModeFromMakerSession",action=id(name)
 const f=fixture({owner:true}),rpc=f.db.rpc
 let release,signal
 const retries=[]
 f.db.rpc=(fn,args)=>{
  if(fn!=="upt_current_is_owner")return rpc(fn,args)
  const q={
   retry(enabled){retries.push(enabled);return q},
   abortSignal(value){signal=value;return q},
   then(resolve,reject){return new Promise(done=>{release=done}).then(resolve,reject)}
  }
  return q
 }
 const pending=megaMakerResponse(post(name,{}, {referer:origin+"/maker-mode?portal=promotion"}),f.db,action)
 await new Promise(setImmediate)
 assert.ok(signal instanceof AbortSignal)
 t.mock.timers.tick(6500)
 const response=await pending
 assert.deepEqual(await response.json(),{redirect:"/maker-mode?portal=promotion&error=god-mode"})
 assert.equal(response.headers.has("Set-Cookie"),false)
 assert.deepEqual(retries,[false])
 assert.equal(signal.aborted,true)
 release({data:true,error:null})
 await new Promise(setImmediate)
 assert.equal(f.calls.some(([,fn])=>fn==="upt_god_login_owner"),false)
})

test("Maker action still denies a confirmed negative owner read even with an owner context",async()=>{
 const name="god-mode.ts#enterGodModeFromMakerSession",action=id(name)
 const f=fixture({owner:true}),rpc=f.db.rpc
 f.db.rpc=(fn,args)=>fn==="upt_current_is_owner"?{data:false,error:null}:rpc(fn,args)
 const response=await megaMakerResponse(post(name),f.db,action)
 assert.deepEqual(await response.json(),{redirect:"/unauthorized"})
 assert.equal(response.headers.has("Set-Cookie"),false)
 assert.equal(f.calls.some(([,fn])=>fn==="upt_god_login_owner"),false)
})

test("Maker retry remains local when the form referrer does not identify a valid chooser",async()=>{
 const name="god-mode.ts#enterGodModeFromMakerSession",action=id(name)
 for(const referer of [origin+"/maker-mode?portal=unknown","https://other.invalid/maker-mode?portal=staff",origin+"/not-maker?portal=staff"]){
  const f=fixture({owner:true}),rpc=f.db.rpc
  f.db.rpc=(fn,args)=>fn==="upt_current_is_owner"?{data:null,error:{message:"unavailable"}}:rpc(fn,args)
  const response=await megaMakerResponse(post(name,{}, {referer}),f.db,action)
  assert.deepEqual(await response.json(),{redirect:"/maker-mode?portal=admin&error=god-mode"})
  assert.equal(response.headers.has("Set-Cookie"),false)
  assert.equal(f.calls.some(([,fn])=>fn==="upt_god_login_owner"),false)
 }
})

test("Maker mode transitions stop waiting on a missing write receipt without replay or cookies",async t=>{
 t.mock.timers.enable({apis:["setTimeout"]})
 for(const [name,fn,portal,path] of [
  ["auth.ts#enterNormalAppFromMakerSession","upt_set_admin_role_mode","administration","/maker-mode?portal=administration&error=role-mode"],
  ["god-mode.ts#enterGodModeFromMakerSession","upt_god_login_owner","promotion","/maker-mode?portal=promotion&error=god-mode"],
  ["god-mode.ts#returnToNormalAppFromGodMode","upt_set_admin_role_mode","admin","/maker-mode?portal=admin&error=role-mode"],
 ]){
  const f=fixture({owner:true}),rpc=f.db.rpc
  let release,signal,callCount=0
  f.db.rpc=(name,args)=>{
   if(name!==fn)return rpc(name,args)
   callCount++
   const q={retry(enabled){assert.equal(enabled,false);return q},abortSignal(value){signal=value;return q},
    then(resolve,reject){return new Promise(done=>{release=done}).then(resolve,reject)}}
   return q
  }
  const fields=name.startsWith("auth.ts")?{portal}:{}
  const pending=megaMakerResponse(post(name,fields,{referer:origin+"/maker-mode?portal="+portal,cookie:"uptilldawn-god-session=fixture"}),f.db,id(name))
  await new Promise(setImmediate)
  assert.ok(signal instanceof AbortSignal)
  t.mock.timers.tick(4500)
  const response=await pending
  assert.deepEqual(await response.json(),{redirect:path})
  assert.equal(response.headers.has("Set-Cookie"),false)
  assert.equal(signal.aborted,true)
  release({data:fn==="upt_god_login_owner"?"unused-fixture-token":"admin",error:null})
  await new Promise(setImmediate)
  assert.equal(callCount,1)
  assert.equal(f.calls.some(([,operation])=>operation==="upt_god_logout"),false)
 }
})

test("God Mode can clear local access when the remote logout acknowledgement stalls",async t=>{
 t.mock.timers.enable({apis:["setTimeout"]})
 const name="god-mode.ts#godModeLogout",f=fixture({owner:true})
 const rpc=f.db.rpc
 let release,signal,calls=0
 f.db.rpc=(name,args)=>{
  if(name!=="upt_god_logout")return rpc(name,args)
  calls++
  const q={retry(enabled){assert.equal(enabled,false);return q},abortSignal(value){signal=value;return q},
   then(resolve,reject){return new Promise(done=>{release=done}).then(resolve,reject)}}
  return q
 }
 const result=originalGodLogout(post(name,{}, {cookie:"uptilldawn-god-session=fixture"}),f.db)
 await new Promise(setImmediate)
 assert.ok(signal instanceof AbortSignal)
 t.mock.timers.tick(4500)
 const response=await result
 assert.deepEqual(await response.json(),{redirect:"/login/admin"})
 const cookies=response.headers.getSetCookie()
 assert.equal(cookies.length,2)
 assert.ok(cookies.every(value=>value.includes("Max-Age=0")))
 assert.equal(signal.aborted,true)
 release({data:null,error:null})
 await new Promise(setImmediate)
 assert.equal(calls,1)
})

test("returning from God Mode does not wait forever for cleanup after a confirmed Admin transition",async t=>{
 t.mock.timers.enable({apis:["setTimeout"]})
 const name="god-mode.ts#returnToNormalAppFromGodMode",f=fixture({owner:true}),rpc=f.db.rpc
 let release,signal
 f.db.rpc=(name,args)=>{
  if(name!=="upt_god_logout")return rpc(name,args)
  f.calls.push(["rpc",name,args])
  const q={retry(enabled){assert.equal(enabled,false);return q},abortSignal(value){signal=value;return q},
   then(resolve,reject){return new Promise(done=>{release=done}).then(resolve,reject)}}
  return q
 }
 const result=megaMakerResponse(post(name,{}, {cookie:"uptilldawn-god-session=fixture"}),f.db,id(name))
 await new Promise(setImmediate)
 assert.ok(signal instanceof AbortSignal)
 t.mock.timers.tick(4500)
 const response=await result
 assert.deepEqual(await response.json(),{redirect:"/admin"})
 const cookies=response.headers.getSetCookie()
 assert.equal(cookies.length,2)
 assert.ok(cookies.some(value=>value.startsWith("uptilldawn-god-session=;")&&value.includes("Max-Age=0")))
 assert.ok(cookies.some(value=>value.startsWith("uptilldawn-last-workspace=")&&!value.includes("Max-Age=0")))
 assert.equal(signal.aborted,true)
 release({data:null,error:null})
 await new Promise(setImmediate)
 assert.equal(f.calls.filter(([,operation])=>operation==="upt_set_admin_role_mode").length,1)
 assert.equal(f.calls.filter(([,operation])=>operation==="upt_god_logout").length,1)
})

for(const [name,fields] of [cases[0],cases[4],cases[8]]) {
 for(const stage of ['session','role'])test(`Worker ${name} ends an abandoned ${stage} check without starting the event action`,async()=>{
  const state=fixture(),original=state.db.rpc
  const controller=new AbortController(),started=Promise.withResolvers(),reply=Promise.withResolvers()
  const lookup=stage==='session'?'upt_current_session_context':'upt_is_admin'
  let active,attempts=0
  state.db.rpc=(resource,args)=>{
   const answer=original(resource,args)
   if(resource!==lookup)return answer
   attempts++
   const q={
    retry(enabled){assert.equal(enabled,false);return q},
    abortSignal(signal){active=signal;return q},
    then(resolve,reject){started.resolve();return reply.promise.then(()=>answer).then(resolve,reject)},
   }
   return q
  }
  const pending=megaCrewEventResponse(post(name,fields,{signal:controller.signal}),state.db,id(name))
  await started.promise
  controller.abort()
  const outcome=await Promise.race([pending,new Promise(resolve=>setImmediate(()=>resolve(null)))])
  reply.resolve()
  await pending
  assert.ok(active?.aborted)
  assert.equal(outcome?.status,503)
  assert.equal(attempts,1)
  assert.deepEqual(state.calls.filter(([kind,resource])=>['insert','update','upsert'].includes(kind)||resource==='upt_assign_available_crew_shift'),[])
 })
}

for(const action of ['addEventMember','addAvailableEventMembers'])test(action+' never reports an unconfirmed event membership as added',async()=>{
 const name='uptilldawn.ts#'+action
 const row={event_id:event,user_id:target,event_role:'employee'}
 for(const delivered of [null,[],[{...row,event_id:workplace}],[{...row,event_role:'admin'}],[row,row],[row]]){
  const f=fixture({eventMemberReply:delivered})
  const response=await megaCrewEventResponse(post(name,{event_id:event,user_id:target}),f.db,id(name))
  const payload=await response.json()
  assert.equal(f.calls.filter(entry=>entry[0]==='upsert'&&entry[1]==='event_members').length,1)
  if(delivered?.length===1&&delivered[0]===row){
   assert.equal(response.status,200)
  }else{
   assert.equal(response.status,409)
   assert.equal(payload.code,'platform_operation_unknown')
   assert.equal(response.headers.get('cache-control'),'private, no-store')
  }
 }
})

for(const action of ['addEventMember','addAvailableEventMembers'])test(action+' cancels an abandoned availability read before writing',async()=>{
 const name='uptilldawn.ts#'+action,f=fixture(),original=f.db.from
 const controller=new AbortController(),started=Promise.withResolvers(),reply=Promise.withResolvers()
 let active,attempts=0
 f.db.from=(resource)=>{
  if(resource!=='event_availability')return original(resource)
  const q={
   select(){return q},eq(){return q},maybeSingle(){return q},in(){return q},
   retry(enabled){assert.equal(enabled,false);return q},
   abortSignal(signal){active=signal;return q},
   then(resolve,reject){attempts++;started.resolve();return reply.promise.then(resolve,reject)},
  }
  return q
 }
 const pending=megaCrewEventResponse(post(name,{event_id:event,user_id:target},{signal:controller.signal}),f.db,id(name))
 await started.promise
 controller.abort()
 const outcome=await Promise.race([pending,new Promise(resolve=>setImmediate(()=>resolve(null)))])
 reply.resolve({data:action==='addEventMember'?{response:'can'}:[{user_id:target}],error:null})
 await pending
 assert.ok(active?.aborted)
 assert.equal(outcome?.status,503)
 assert.equal(attempts,1)
 assert.equal(f.calls.some(([kind,resource])=>kind==='upsert'&&resource==='event_members'),false)
})

test('workplace maintenance validates staffing and overnight schedule before reading the plan',async()=>{
 for(const [name,fields] of cases.filter(([name])=>name.endsWith('#addWorkplace')||name.endsWith('#updateWorkplace'))){
  for(const [patch,code] of [
   [{default_shift_start:'',default_shift_end:end},'workplace_edit_invalid'],
   [{default_shift_start:end,default_shift_end:start},'workplace_edit_dates'],
   [{minimum_staff:'3',target_staff:'2'},'workplace_edit_capacity'],
   [{target_staff:'1',maximum_staff:'0'},'workplace_edit_capacity'],
  ]){
   const f=fixture()
   const response=await megaCrewEventResponse(post(name,{...fields,...patch}),f.db,id(name))
   assert.equal(response.status,200)
   const result=await response.json()
   assert.equal(result.refresh,false)
   assert.deepEqual(decode(result.value,new FormData()),{code})
   assert.ok(f.calls.every(([,table])=>table!=='workplaces'),'invalid fields must not load or update the plan')
  }
 }
 const [name,fields]=cases.find(([name])=>name.endsWith('#updateWorkplace'))
 const f=fixture(),normal=f.db.from,filter=[]
 f.db.from=table=>{
  const q=normal(table)
  if(table==='workplaces')q.eq=(...pair)=>{filter.push(pair);return q}
  return q
 }
 const response=await megaCrewEventResponse(post(name,{...fields,name:' Inactive fixture station ',
  minimum_staff:'0',target_staff:'0',maximum_staff:'0',sort_order:'0',is_active:'',
  default_shift_start:'2026-10-25T02:30:00+02:00',default_shift_end:'2026-10-25T02:30:00+01:00',
 }),f.db,id(name))
 assert.equal(response.status,200)
 assert.equal((await response.json()).refresh,true)
 assert.deepEqual(filter,[['id',workplace],['id',workplace],['event_id',event]])
 assert.deepEqual(f.calls.filter(([verb])=>verb==='update'),[['update','workplaces',{
  name:'Inactive fixture station',description:null,sort_order:0,minimum_staff:0,target_staff:0,maximum_staff:0,
  is_active:false,default_shift_start:'2026-10-25T02:30:00+02:00',default_shift_end:'2026-10-25T02:30:00+01:00',
 }]])
})

test('temporary workplace lookup and update refusal are distinct from an unknown completed update',async()=>{
 const [name,fields]=cases.find(([name])=>name.endsWith('#updateWorkplace'))
 for(const [lookup,write,count,unknown] of [
  [{data:null,error:null},null,0,false],
  [{data:{event_id:'pending'},error:null},null,0,false],
  [new Error('Synthetic read failure'),null,0,false],
  [{data:{event_id:event},error:null},{data:null,error:{code:'23514'}},1,false],
  [{data:{event_id:event},error:null},{data:{id:target},error:null},1,true],
 ]){
  const f=fixture(),base=f.db.from
  f.db.from=table=>{
   const q=base(table)
   if(table==='workplaces'){
    q.single=async()=>{if(lookup instanceof Error)throw lookup;return lookup}
    q.maybeSingle=async()=>write
   }
   return q
  }
  const response=await megaCrewEventResponse(post(name,fields),f.db,id(name))
  assert.equal(response.status,unknown?409:200)
  const result=await response.json()
  if(unknown)assert.equal(result.code,'platform_operation_unknown')
  else assert.deepEqual(decode(result.value,new FormData()),{code:'workplace_edit_rejected'})
  assert.notEqual(result.refresh,true)
  assert.equal(f.calls.filter(([op,table])=>op==='update'&&table==='workplaces').length,count)
 }
})

for(const [locale,conflictCopy,rejectedCopy,unknownCopy] of [
 ['nl','al verantwoordelijk','niet worden aangepast','niet bevestigd'],
 ['en','already responsible','could not be changed','is unconfirmed'],
 ['fr','déjà responsable','pas pu être modifié','pas confirmée'],
 ['de','bereits für einen anderen','nicht geändert werden','nicht bestätigt'],
]){
 test(`Worker workplace change distinguishes an occupied shift, rejection and missing confirmation in ${locale}`,async()=>{
  for(const [suffix,assign] of [['assignResponsible',true],['demoteResponsibleToStaff',false]]){
   const name='uptilldawn.ts#'+suffix
   const params={workplace_id:workplace,user_id:target}
   const transportCases=[
    ...(assign?[[{data:null,error:{code:'P0001',message:'Deze persoon is al verantwoordelijk op een andere werkplek'}},
     422,'responsible_assignment_conflict',conflictCopy]]:[]),
    [{data:null,error:{code:'22023',message:'fixture unavailable shift'}},422,'responsible_assignment_rejected',rejectedCopy],
    [{data:null},409,'responsible_assignment_unknown',unknownCopy],
    [{data:{acknowledged:true},error:null},409,'responsible_assignment_unknown',unknownCopy],
    [{data:null,error:null},200,null,null],
   ]
   for(const [responsibleReply,status,code,copy] of transportCases){
    const f=fixture({responsibleReply})
    const response=await megaCrewEventResponse(post(name,params,{cookie:'uptilldawn-language='+locale}),f.db,id(name))
    assert.equal(response.status,status)
    const result=await response.json()
    assert.equal(result.refresh,status===200?true:undefined)
    assert.equal(result.code,code??undefined)
    if(copy){
     assert.ok(result.error.includes(copy))
     assert.doesNotMatch(result.error,/fixture unavailable shift/)
    }
    assert.deepEqual(f.calls.filter(([,operation])=>operation==='upt_admin_set_responsible_assignment'),[
     ['rpc','upt_admin_set_responsible_assignment',{p_workplace:workplace,p_user:target,p_assign:assign}],
    ])
    assert.deepEqual(f.calls.filter(([operation])=>operation==='responsibility retry'),[['responsibility retry',false]])
   }
  }
 })
}

test("an event cannot accept registrations after its start, including a sub-millisecond difference",async()=>{
 const fields={name:"Fixture event",start_at:"2026-12-01T16:00:00.123456+01:00",end_at:end}
 for(const name of ["events.ts#createEvent","uptilldawn.ts#createEvent"]){
  const key=id(name)
  for(const [deadline,allowed] of [
   ["2026-12-01T15:00:00.123455Z",true],
   ["2026-12-01T15:00:00.123456Z",true],
   ["2026-12-01T15:00:00.123457Z",false],
  ]){
   const f=fixture()
   const r=await megaCrewEventResponse(post(name,{...fields,registration_deadline:deadline}),f.db,key)
   const writes=f.calls.filter(x=>x[0]==="insert"&&x[1]==="events")
   if(allowed){
    assert.equal(r.status,200,name)
    assert.equal(writes.length,1,name)
    assert.equal(writes[0][2].registration_deadline,deadline,name)
   }else{
    assert.equal(r.status,name.startsWith("uptilldawn")?422:200,name)
    assert.equal(writes.length,0,name)
    if(name.startsWith("events")){
     const body=await r.json()
     assert.equal(body.refresh,false)
     assert.deepEqual(decode(body.value,new FormData()),{code:"event_edit_deadline"})
    }
   }
  }
 }
})
