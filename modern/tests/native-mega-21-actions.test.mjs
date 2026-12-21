import test from "node:test"
import {promotionTaskWriteFeedback} from "../../lib/administration/promotion-task-receipt.ts"
import {assetMaintenanceFields} from '../../lib/administration/asset-maintenance-clock.ts'
import {inventoryBatchRowRequest} from "../../lib/administration/inventory-batch-outcome.ts"
import assert from "node:assert/strict"
import {readFileSync} from "node:fs"
import {decode,encode} from "../../lib/migration/wire.ts"
import app from "../src/api/worker.ts"
import {megaPeopleActionIds,megaPeopleAllowed,megaPeopleResponse} from "../src/api/native-mega-people-actions.ts"
import {megaOperationsActionIds,megaOperationsAllowed,megaOperationsResponse} from "../src/api/native-mega-operations-actions.ts"

const origin="https://uptilldawn-modern-main.uptilldawn.workers.dev"
const user="aaaabbbb-cccc-4ddd-8eee-000000000001"
const target="aaaabbbb-cccc-4ddd-8eee-000000000002"
const event="aaaabbbb-cccc-4ddd-8eee-000000000003"
const workplace="aaaabbbb-cccc-4ddd-8eee-000000000004"
const task="aaaabbbb-cccc-4ddd-8eee-000000000005"
const receiptRequest="aaaabbbb-cccc-4ddd-8eee-000000000006"
const archiveObject=user+"/document/"+task+".pdf"
const time="2026-12-01T16:00:00+01:00"
const people=[
 ["promotion-tasks.ts#createPromotionTask",{
  request:receiptRequest,title:"Social",description:"Share promotion",user_id:target,admin_view:"1"
 },"upt_admin_create_promotion_task"],
 ["promotion-tasks.ts#assignGeneralPromotionTask",{task_id:task,user_id:target},"upt_admin_assign_promotion_task"],
 ["promotion-tasks.ts#editPromotionTask",{task_id:task,title:"Social",description:"Promote",expected_updated_at:time},"upt_admin_update_promotion_task"],
 ["promotion-tasks.ts#removeGeneralPromotionAssignment",{assignment_id:task},"upt_remove_task_assignment"],
 ["admin-inventory-batch.ts#receiveAdminInventoryBatch",{
  request:receiptRequest,document:event,confirm:"yes",rows:JSON.stringify([{line:workplace,item:task,quantity:2}])
 },"upt_admin_receive_inventory_batch"],
 ["portal-roles.ts#changePortalRole",{user_id:target,portal:"events",role:"event_staff",action:"approve"},"upt_admin_set_portal_role"],
 ["personnel-dual-roles.ts#savePersonnelRoleSlot",{user_id:target,role_one:"staff",role_two:"promotion",save_slot:"1",roles_revision:"none"},"upt_admin_set_personnel_roles_if_current"],
 ["personnel.ts#setPersonnelBlock",{user_id:target,blocked:"true",reason:"QA"},"upt_admin_set_personnel_block"],
 ["personnel.ts#setPersonnelRole",{user_id:target,role:"staff"},"upt_admin_set_account"],
 ["uptilldawn.ts#approvePersonnelAccount",{user_id:target,role:"staff"},"upt_admin_set_account"],
 ["uptilldawn.ts#setAccountStatus",{user_id:target,status:"approved",role:"staff"},"upt_admin_set_account"]
]
const operations=[
 ["platform.ts#savePayRate",{user_id:target,hourly_rate:"21.50",employer_multiplier:"1.5",effective_from:"2026-12-01"},"staff_pay_rates"],
 ["platform.ts#createKnowledgeArticle",{title:"Safety",body:"Emergency exit",offline_critical:"on"},"knowledge_articles"],
 ["platform.ts#createQrResource",{resource_type:"workplace",title:"Crew QR",route:"/workplaces"},"upt_create_qr_resource"],
 ["platform.ts#updateAssetMetadata",{item_id:task,asset_code:"TEST",reorder_threshold:"2",unit_cost:"3.5"},"upt_update_inventory_asset_form"],
 ["uptilldawn.ts#removeOperationalChecklistItem",{item_id:task},"upt_remove_operational_checklist_item"],
 ["uptilldawn.ts#reopenOperationalChecklistItem",{item_id:task},"upt_set_operational_checklist_item"],
 ["uptilldawn.ts#archiveEventDocument",{document_id:task},"upt_archive_event_document"],
 ["uptilldawn.ts#removeTaskAssignment",{assignment_id:task},"upt_remove_task_assignment"],
 ["uptilldawn.ts#markAllNotificationsRead",{},"upt_manage_own_notification_inbox"],
 ["uptilldawn.ts#updateEvent",{
  event_id:event,name:"QA event",start_at:time,end_at:"2026-12-02T08:00:00+01:00",
  registration_deadline:time,radius:"100",max_joiners:"12"
 },"events"]
]
const all=[...people,...operations]
const id=name=>"lib/actions/"+name
const stateful=new Set(["receiveAdminInventoryBatch","savePersonnelRoleSlot"])
function request(name,fields={},opts={}){
 const action=id(name),fd=new FormData()
 for(const [key,v]of Object.entries(fields))
  if(Array.isArray(v))for(const item of v)fd.append(key,String(item))
  else fd.set(key,String(v))
 const args=stateful.has(name.split("#")[1])?[{error:null},fd]:[fd]
 const body=new FormData()
 body.set("_id",opts.actualId??action)
 body.set("_args",opts.raw??JSON.stringify(encode(opts.args??args,body)))
 return new Request(origin+"/api/migration/actions",{
  method:"POST",signal:opts.signal,headers:{Origin:opts.origin??origin,
   "Sec-Fetch-Site":opts.site??"same-origin","X-UpTillDawn-Action-Hint":action,...opts.headers},body
 })
}
function fixture({role="admin",effectiveRole=role,approved=true,blocked=false,owner=false,auth=true,error=null,rpcResults={},removalError=null,removalResult,assignment,checklistRow,eventReceipt={id:event},eventError=error,platformInsert,roleSignals,leadScope,knowledgeWorkplace,operationWrite}={}){
 const calls=[]
 const actor={id:user,role,approved,account_blocked:blocked,is_owner:owner,effective_role:effectiveRole}
 function query(table){
  let inserted,projection
  const platform=["staff_pay_rates","knowledge_articles"].includes(table)
  const q={
   select:columns=>{projection=columns;return q},eq:(...args)=>{if(table==="events")calls.push(["event-eq",...args]);if(table==="responsible_assignments")calls.push(["lead-eq",...args]);return q},neq:()=>q,is:()=>q,lte:()=>q,retry:value=>{if(platform)calls.push(["retry",value]);if(table==="events")calls.push(["event-retry",value]);if(table==="responsible_assignments")calls.push(["lead-retry",value]);return q},abortSignal:signal=>{if(platform)calls.push(["signal",signal]);if(table==="events")calls.push(["event-signal",signal]);if(table==="responsible_assignments")calls.push(["lead-signal",signal]);operationWrite?.(table,signal);return q},
   in:()=>q,order:()=>q,limit:()=>q,
   insert:(data)=>{inserted=data;calls.push(["insert",table,data]);return q},
   update:(data)=>{calls.push(["update",table,data]);return q},
   delete:()=>{calls.push(["delete",table]);return q},
   single:async()=>({data:table==="task_assignments"?
    (assignment===undefined?{id:task,tasks:{event_id:event,workplace_id:workplace}}:assignment):null,error}),
   maybeSingle:async()=>table==="responsible_assignments"?{data:leadScope,error}:table==="workplaces"?{data:knowledgeWorkplace,error}:platform?(platformInsert?platformInsert(inserted):{data:{id:inserted?.id},error}):({data:table==="task_assignments"?
    (assignment===undefined?{id:task,tasks:projection==="id,tasks(event_id,workplace_id)"?
     {event_id:event,workplace_id:workplace}:{promotion_only:true,event_id:null}}:assignment):
    table==="checklist_items"?(checklistRow===undefined?{id:task,photo_path:null}:checklistRow):table==="events"?eventReceipt:null,error:table==="events"?eventError:error}),
   then:(ok,no)=>Promise.resolve({
    data:table==="crew_notifications"?[]:null,error
   }).then(ok,no)
  }
  return q
 }
 const db={
  auth:{getUser:async()=>({data:{user:auth?{id:user}:null},error:null})},
  rpc:(name,args)=>{
   calls.push(["rpc",name,args])
   if(name==="upt_admin_set_personnel_roles_if_current"&&roleSignals){
    return {retry(value){
     assert.equal(value,false)
     return {abortSignal(signal){roleSignals.push(signal);return new Promise(()=>{})}}
    }}
   }
   if(name==="upt_admin_set_personnel_block"){
    const reply=Object.hasOwn(rpcResults,name)?rpcResults[name]:{data:null,error}
    return Object.assign(reply instanceof Error?Promise.reject(reply):Promise.resolve(reply),{
     retry(value){assert.equal(value,false);return this},
     abortSignal(signal){assert.ok(signal instanceof AbortSignal);return this},
    })
   }
   if((["upt_admin_pending_profiles","upt_admin_set_account","upt_require_first_profile"].includes(name))&&typeof rpcResults[name]==="function"){
    const run=rpcResults[name]
    return {retry(enabled){assert.equal(enabled,false);return this},abortSignal:run}
   }
   if(name==="upt_create_qr_resource"){
    const reply=Object.hasOwn(rpcResults,name)?rpcResults[name]:{data:"a".repeat(20),error}
    return {retry(enabled){
     assert.equal(enabled,false)
     return {abortSignal(signal){
      assert.ok(signal instanceof AbortSignal)
      return reply instanceof Error?Promise.reject(reply):Promise.resolve(reply)
     }}
    }}
   }
   if(name==="upt_update_inventory_asset_form"){
    const reply=Object.hasOwn(rpcResults,name)?rpcResults[name]:{data:null,error}
    return Object.assign(Promise.resolve(reply),{retry(v){calls.push(["asset-retry",v]);return this},abortSignal(signal){calls.push(["asset-signal",signal]);operationWrite?.(name,signal);return this}})
   }
   if(name==="upt_admin_set_portal_role"){
    const result=Object.hasOwn(rpcResults,name)?rpcResults[name]:{data:receiptRequest,error}
    return Object.assign(result instanceof Error?Promise.reject(result):Promise.resolve(result),{retry(){return this},abortSignal(){return this}})
   }
   return (async()=>{
   if(Object.hasOwn(rpcResults,name)){
    const result=rpcResults[name]
    if(result instanceof Error)return Promise.reject(result)
    return result
   }
   if(name==="upt_current_session_context")return {data:[actor],error:null}
   if(name==="upt_is_admin")return {data:role==="admin"||owner,error:null}
   if(name==="upt_can_manage_administration")return {data:role==="admin"||owner,error:null}
   if(name==="upt_admin_pending_profiles")return {data:[],error}
   if(name==="upt_require_first_profile")return {data:null,error}
   if(name==="upt_archive_event_document")return {data:archiveObject,error}
   if(name==="upt_admin_set_personnel_roles_if_current")return {data:{roleOne:args.p_role_one,roleTwo:args.p_role_two},error}
   if(name==="upt_admin_receive_inventory_batch")return {data:1,error}
   if(name==="upt_manage_own_notification_inbox")return {data:0,error}
   if(name==="upt_admin_create_promotion_task")return {data:args.p_request,error}
   if(name==="upt_admin_assign_promotion_task")return {data:receiptRequest,error}
   if(name==="upt_admin_update_promotion_task")return {data:args.p_task,error}
   return {data:null,error}
   })()
  },
  from:table=>{calls.push(["from",table]);return query(table)},
  storage:{from:bucket=>({remove:async(paths)=>{calls.push(["storage-remove",bucket,paths]);return removalResult??{error:removalError,data:paths.map(name=>({name}))}}})}
 }
 return {db,calls}
}
test("Worker knowledge articles verify the event of the selected workplace before saving",async()=>{
 const name="platform.ts#createKnowledgeArticle"
 for(const [pickedEvent,row,expected] of [
  ["",{id:workplace,event_id:event},event],
  [task,{id:workplace,event_id:event},null],
  [event,undefined,null],
  [event,{id:task,event_id:event},null],
 ]){
  const f=fixture({knowledgeWorkplace:row})
  const response=await megaOperationsResponse(request(name,{event_id:pickedEvent,workplace_id:workplace,title:"Preparation",body:"Print the checklist"}),f.db,id(name))
  assert.equal(response.status,expected?200:422)
  const writes=f.calls.filter(call=>call[0]==="insert"&&call[1]==="knowledge_articles")
  assert.deepEqual(writes.map(([, ,entry])=>[entry.event_id,entry.workplace_id]),expected?[[expected,workplace]]:[])
 }
})

test("Worker knowledge input validation returns a correctable error without touching articles",async()=>{
 const name="platform.ts#createKnowledgeArticle"
 for(const fields of [{title:"  "},{body:"  "},{event_id:"wrong"},{workplace_id:"wrong"}]){
  const f=fixture()
  const response=await megaOperationsResponse(request(name,{title:"Preparation",body:"Print the checklist",...fields}),f.db,id(name))
  assert.equal(response.status,422)
  assert.equal((await response.json()).code,"platform_operation_rejected")
  assert.equal(f.calls.some(call=>call[0]==="from"&&["workplaces","knowledge_articles"].includes(call[1])),false)
 }
})

test("Worker knowledge publishing requires one unambiguous draft and keeps the requested offline state",async()=>{
 const name="platform.ts#createKnowledgeArticle",action=id(name)
 const article={event_id:event,workplace_id:workplace,title:"Preparation",body:"Print the opening checklist",category:"Access"}
 const make=(replace={})=>{
  const data=new FormData()
  for(const [key,value] of Object.entries({...article,...replace})){
   if(Array.isArray(value))for(const item of value)data.append(key,item)
   else data.append(key,value)
  }
  return request(name,{}, {args:[data]})
 }
 const attachedCategory=new File(["Access"],"category.txt",{type:"text/plain"})
 for(const [problem,fields] of [
  ["new and stale title",{title:["Old draft","Preparation"]}],
  ["new and stale body",{body:["Old notes","Print the opening checklist"]}],
  ["two classifications",{category:["Access","Safety"]}],
  ["attachment is not a classification",{category:attachedCategory}],
  ["classification cannot be silently shortened",{category:"x".repeat(121)}],
  ["conflicting offline states",{offline_critical:["on","off"]}],
  ["unexpected offline state",{offline_critical:"off"}],
 ]){
  const f=fixture({knowledgeWorkplace:{id:workplace,event_id:event}})
  const response=await megaOperationsResponse(make(fields),f.db,action)
  assert.equal(response.status,422,problem)
  assert.equal((await response.json()).code,"platform_operation_rejected",problem)
  assert.equal(f.calls.some(([kind,table])=>kind==="from"&&["workplaces","knowledge_articles"].includes(table)),false,problem)
 }
 for(const [offline,fields] of [
  [false,{category:" "}],
  [true,{category:"x".repeat(120),offline_critical:"on"}],
 ]){
  const f=fixture({knowledgeWorkplace:{id:workplace,event_id:event}})
  const response=await megaOperationsResponse(make(fields),f.db,action)
  assert.equal(response.status,200)
  assert.equal((await response.json()).refresh,true)
  const rows=f.calls.filter(([kind,table])=>kind==="insert"&&table==="knowledge_articles")
  assert.equal(rows.length,1)
  assert.deepEqual(rows[0][2],{...article,id:rows[0][2].id,category:fields.category.trim()||null,
   offline_critical:offline,is_published:true,created_by:user})
 }
})

test("one cohesive migration bundle registers exactly 21 original source IDs without overlap",()=>{
 assert.equal(megaPeopleActionIds.length,11)
 assert.equal(megaOperationsActionIds.length,10)
 assert.equal(new Set([...megaPeopleActionIds,...megaOperationsActionIds]).size,21)
 const registry=readFileSync(new URL("../../lib/migration/original-action-registry.ts",import.meta.url),"utf8")
 assert.deepEqual([...megaPeopleActionIds,...megaOperationsActionIds].toSorted(),all.map(v=>id(v[0])).toSorted())
 for(const [name]of all){
  const action=id(name)
  assert.ok(registry.includes('"'+action+'"'),name)
  assert.equal(megaPeopleAllowed(action)||megaOperationsAllowed(action),true,name)
  const source=readFileSync(new URL("../../lib/actions/"+name.split("#")[0],import.meta.url),"utf8")
  assert.ok(source.includes("function "+name.split("#")[1]+"("),name)
 }
 for(const fake of ["","__proto__","lib/actions/auth.ts#signIn","lib/actions/uptilldawn.ts#removeTask"])
  assert.equal(megaPeopleAllowed(fake)||megaOperationsAllowed(fake),false)
})
test("all 21 signed actions run their original command/write family with a mock admin session",async()=>{
 for(const [name,fields,operation]of all){
  const f=fixture()
  const selected=id(name)
  const handler=megaPeopleAllowed(selected)?megaPeopleResponse:megaOperationsResponse
  const response=await handler(request(name,fields),f.db,selected)
  assert.equal(response.status,200,name)
  const result=await response.json()
  assert.ok(result.redirect||result.refresh,name)
  if(operation==="crew_notifications"){
   assert.ok(f.calls.some(x=>x[0]==="from"&&x[1]===operation),name)
  }else if(["staff_pay_rates","knowledge_articles","inventory_items","events"].includes(operation)){
   assert.ok(f.calls.some(x=>["insert","update"].includes(x[0])&&x[1]===operation),name)
  }else{
   assert.ok(f.calls.some(x=>x[0]==="rpc"&&x[1]===operation),name)
  }
  assert.ok(f.calls.some(x=>x[0]==="rpc"&&x[1]==="upt_current_session_context"),name)
 }
})
test("signed identity, blocked account and ordinary staff are denied on admin workflows",async()=>{
 for(const [name,fields] of [...people,...operations.filter(x=>![
  "reopenOperationalChecklistItem","markAllNotificationsRead"
 ].some(alias=>x[0].endsWith("#"+alias)))]){
  const action=id(name),handler=megaPeopleAllowed(action)?megaPeopleResponse:megaOperationsResponse
  for(const options of [{auth:false},{approved:false},{blocked:true},{role:"staff"}]){
   const f=fixture(options)
   const response=await handler(request(name,fields),f.db,action)
   assert.equal(response.status,options.auth===false?401:422,name+" "+JSON.stringify(options))
   assert.equal(f.calls.some(x=>["insert","update"].includes(x[0])||x[0]==="rpc"&&
    x[1].startsWith("upt_admin_")||x[1]==="upt_remove_task_assignment"),false,"Denied mutation "+name)
  }
 }
})
test("malformed args, forged IDs and cross-site posts never reach signed database",async()=>{
 const [name,fields]=people[0],action=id(name)
 for(const [r,status]of [
  [request(name,fields,{origin:"https://evil.invalid"}),403],
  [request(name,fields,{site:"cross-site"}),403],
  [request(name,fields,{actualId:id(people[1][0])}),404],
  [request(name,fields,{args:[]}),400],
  [request(name,fields,{raw:"{"}),400]
 ]){
  const f=fixture()
  const response=await megaPeopleResponse(r,f.db,action)
  assert.equal(response.status,status)
  assert.deepEqual(f.calls,[])
 }
})
test("worker-wide public disabled write gate rejects all 21 without legacy forwarding",async()=>{
 const env={SUPABASE_URL:"https://npbjrtiolqperdgljnhi.supabase.co",
  SUPABASE_ANON_KEY:"sb_publishable_fixture",UPT_MIGRATION_ALLOW_WRITES:"false",
  MAIN_AUTH:{fetch:async()=>{throw Error("MAIN_FORWARD_FORBIDDEN")}}}
 for(const [name,fields]of all){
  const result=await app.request(request(name,fields),{},env)
  assert.equal(result.status,503,name)
  assert.deepEqual(await result.json(),{error:"migration_writes_disabled"})
 }
})

test("asset form uses only the audited RPC with exact arguments",async()=>{
 const f=fixture()
 const name="platform.ts#updateAssetMetadata"
 const response=await megaOperationsResponse(request(name,{item_id:task,asset_code:"TEST",reorder_threshold:"2",unit_cost:"3.5",asset_notes:"note"}),f.db,id(name))
 assert.equal(response.status,200)
 const call=f.calls.find(x=>x[0]==="rpc"&&x[1]==="upt_update_inventory_asset_form")
 assert.ok(call)
 assert.equal(call[2].p_item,task)
 assert.equal(call[2].p_reorder_threshold,2)
 assert.equal(call[2].p_unit_cost_cents,350)
 assert.equal(call[2].p_notes,"note")
 assert.equal(f.calls.some(x=>x[0]==="update"&&x[1]==="inventory_items"),false)
})


test("asset form never writes when a submitted metadata value is ambiguous",async()=>{
 const name="platform.ts#updateAssetMetadata",action=id(name)
 const base={item_id:task,asset_code:"QA",maintenance_due_at:"2026-10-25T02:30",maintenance_occurrence:"later"}
 for(const invalid of [
  {asset_code:new File(["name"],"asset.txt")},{asset_notes:["First","Second"]},
  {maintenance_occurrence:["later","earlier"]},{reorder_threshold:"0x10"},
  {reorder_threshold:"1.0"},{reorder_threshold:"1e2"},{unit_cost:["3,50","5"]},
 ]){
  const form=new FormData()
  for(const [field,value] of Object.entries({...base,...invalid})){
   if(Array.isArray(value))for(const item of value)form.append(field,item)
   else form.set(field,value)
  }
  const f=fixture()
  const response=await megaOperationsResponse(request(name,{}, {args:[form]}),f.db,action)
  assert.equal(response.status,422)
  assert.equal((await response.json()).code,"platform_operation_rejected")
  assert.equal(f.calls.some(x=>x[1]==="upt_update_inventory_asset_form"),false)
 }
})

test("stored maintenance times preserve the Belgian calendar day and repeated autumn occurrence",()=>{
 assert.deepEqual(assetMaintenanceFields(null),{value:"",occurrence:""})
 assert.deepEqual(assetMaintenanceFields("invalid"),{value:"",occurrence:""})
 assert.deepEqual(assetMaintenanceFields("2026-12-19T23:30:00Z"),{value:"2026-12-20T00:30",occurrence:""})
 assert.deepEqual(assetMaintenanceFields("2026-07-19T22:30:00Z"),{value:"2026-07-20T00:30",occurrence:""})
 assert.deepEqual(assetMaintenanceFields("2026-10-25T00:30:00Z"),{value:"2026-10-25T02:30",occurrence:"earlier"})
 assert.deepEqual(assetMaintenanceFields("2026-10-25T01:30:00Z"),{value:"2026-10-25T02:30",occurrence:"later"})
 assert.deepEqual(assetMaintenanceFields("1999-12-29T23:30:00Z"),{value:"1999-12-30T00:30",occurrence:""})
})

test("asset maintenance uses Belgian wall time and never guesses a repeated autumn hour",async()=>{
 const name="platform.ts#updateAssetMetadata"
 for(const [value,occurrence,expected] of [
  ["2026-12-20T00:30","","2026-12-19T23:30:00.000Z"],
  ["2026-07-20T00:30","","2026-07-19T22:30:00.000Z"],
  ["2026-10-25T02:30","earlier","2026-10-25T00:30:00.000Z"],
  ["2026-10-25T02:30","later","2026-10-25T01:30:00.000Z"],
  ["","",undefined],
 ]){
  const f=fixture()
  const response=await megaOperationsResponse(request(name,{item_id:task,maintenance_due_at:value,maintenance_occurrence:occurrence}),f.db,id(name))
  assert.equal(response.status,200)
  assert.equal(f.calls.find(x=>x[1]==="upt_update_inventory_asset_form")[2].p_maintenance_due_at,expected)
 }
 for(const [value,occurrence] of [["2026-03-29T02:30",""],["2026-10-25T02:30",""],["2026-10-25T02:30","third"]]){
  const f=fixture()
  const response=await megaOperationsResponse(request(name,{item_id:task,maintenance_due_at:value,maintenance_occurrence:occurrence}),f.db,id(name))
  assert.notEqual(response.status,200)
  assert.equal(f.calls.some(x=>x[1]==="upt_update_inventory_asset_form"),false)
 }
})

test("real empty browser form reads exactly once; dismissal requires valid confirmation",async()=>{
 const name="uptilldawn.ts#markAllNotificationsRead",action=id(name)
 for(const [fields,expectedArgs] of [[{}, {p_action:"read_all"}],
  [{notification_action:"dismiss_all",confirm:"yes"},{p_action:"dismiss_all"}],
  [{notification_action:"dismiss_one",notification_id:target,confirm:"yes"},{p_action:"dismiss_one",p_notification:target}]]){
  const f=fixture({role:"staff"})
  assert.equal((await megaOperationsResponse(request(name,fields),f.db,action)).status,200)
  assert.deepEqual(f.calls.filter(x=>x[1]==="upt_manage_own_notification_inbox"),[["rpc","upt_manage_own_notification_inbox",expectedArgs]])
  assert.equal(f.calls.some(x=>x[0]==="from"),false)
 }
 for(const fields of [{notification_action:"dismiss_all"},{notification_action:"dismiss_all",confirm:"yes",user_id:target}]){
  const f=fixture({role:"staff"})
  assert.equal((await megaOperationsResponse(request(name,fields),f.db,action)).status,422)
  assert.equal(f.calls.some(x=>x[1]==="upt_manage_own_notification_inbox"),false)
 }
})

test("personnel writes preserve the Administration destination without broadening the actor scope",async()=>{
 for(const [name,fields,rpc] of people.filter(([name])=>name.endsWith("#approvePersonnelAccount")||name.endsWith("#savePersonnelRoleSlot"))){
  const authorized=fixture()
  const finish=await megaPeopleResponse(request(name,{...fields,personnel_origin:"administration"}),authorized.db,id(name))
  assert.equal(finish.status,200)
  const {redirect:destination}=await finish.json()
  const u=new URL(destination,origin)
  assert.equal(u.pathname,"/portals/administration/personnel")
  assert.equal(u.searchParams.get("view"),"approvals")
  assert.equal(authorized.calls.filter(x=>x[0]==="rpc"&&x[1]===rpc).length,1)
  for(const scope of [{role:"staff"},{role:"admin",effectiveRole:"staff"}]){
   const denied=fixture(scope)
   const result=await megaPeopleResponse(request(name,{...fields,personnel_origin:"administration"}),denied.db,id(name))
   assert.equal(result.status,422)
   assert.equal(denied.calls.filter(x=>x[0]==="rpc"&&x[1]===rpc).length,0)
  }
  const fallback=fixture()
  const result=await megaPeopleResponse(request(name,{...fields,personnel_origin:"https://fixture.invalid/outside"}),fallback.db,id(name))
  assert.equal(result.status,200)
  assert.equal(new URL((await result.json()).redirect,origin).pathname,"/personnel")
 }
})

async function peopleResult(name,fields,options){
 const {db,calls}=fixture(options)
 const response=await megaPeopleResponse(request(name,fields),db,id(name))
 assert.equal(response.headers.get("cache-control"),"private, no-store")
 return {status:response.status,body:await response.json(),calls:calls.slice(1)}
}
test("stale role forms stop before refreshing or sending another write",async()=>{
 const [name,fields,rpc]=people.find(([name])=>name.endsWith("#savePersonnelRoleSlot"))
 const version="2026-12-13T08:17:22.198726+00:00"
 for(const personnel_origin of ["admin","administration"]){
  const failed=await peopleResult(name,{...fields,roles_revision:version,personnel_origin},{
   rpcResults:{[rpc]:{error:{code:"40001"},data:null}},
  })
  assert.equal(failed.status,200)
  assert.deepEqual(decode(failed.body.value,new FormData()),{error:null,reload:true})
  assert.equal(failed.body.refresh,false)
  assert.deepEqual(failed.calls.filter(x=>x[1]===rpc),[["rpc",rpc,{
   p_user:target,p_role_one:"staff",p_role_two:"promotion",p_confirm_head:false,p_save_slot:1,p_expected_updated_at:version,
  }]])
  for(const old of ["","invalid",undefined]){
   const f={...fields,personnel_origin}
   if(old===undefined)delete f.roles_revision
   else f.roles_revision=old
   const response=await peopleResult(name,f)
   assert.deepEqual(decode(response.body.value,new FormData()),{error:null,reload:true})
   assert.equal(response.body.refresh,false)
   assert.equal(response.calls.some(x=>x[1]===rpc),false)
  }
 }
})

const success=data=>({data,error:null})
const failed=(code)=>({data:null,error:{code,message:"internal fixture details"}})

test("promotion creation deduplicates selected staff and returns to the filtered Admin view",async()=>{
 const [name,fields,rpc]=people[0]
 const {body,calls}=await peopleResult(name,{
  ...fields,title:"  Social  ",user_id:[target,target,workplace],
  return_q:"  a & b  ",return_scope:"general",return_page:"2"
 })
 assert.deepEqual(calls,[["rpc",rpc,{
  p_request:receiptRequest,p_title:"Social",p_description:"Share promotion",p_users:[target,workplace]
 }]])
 assert.deepEqual(body,{redirect:"/admin/management/promotion-tasks?q=a+%26+b&scope=general&page=2&saved=1"})
})

test("promotion saves require exact receipts instead of returning false success",async()=>{
 for(const [index,confirmed,wrong] of [[0,receiptRequest,event],[1,receiptRequest,"wrong id"],[2,task,event]]){
  const [name,fields,rpc]=people[index]
  for(const [result,feedback] of [
   [success(null),"action_error=unconfirmed"],[success(wrong),"action_error=unconfirmed"],
   ...[{data:confirmed},{data:confirmed,error:false},{data:confirmed,error:0},{data:confirmed,error:""}].map(value=>[value,"action_error=unconfirmed"]),
   [Error("fixture transport unavailable"),"action_error=unconfirmed"],
   ...["","08006","PGRST003"].map(code=>[{data:null,error:{code,message:"Fictitious transport failure"}},"action_error=unconfirmed"]),
   [success(confirmed),"saved=1"],
  ]){
   const {body,calls}=await peopleResult(name,{...fields,admin_view:"1",return_q:"Draft",return_scope:"general"},{rpcResults:{[rpc]:result}})
   assert.deepEqual(body,{redirect:"/admin/management/promotion-tasks?q=Draft&scope=general&"+feedback})
   assert.equal(calls.filter(x=>x[1]===rpc).length,1)
  }
 }
})

test("stalled promotion writes release their request without replay or late success",async t=>{
 t.mock.timers.enable({apis:["setTimeout"]})
 const started=Promise.withResolvers(),receipt=Promise.withResolvers()
 let attempts=0
 const result=promotionTaskWriteFeedback(()=>{
  attempts++
  return {retry(retry){
   assert.equal(retry,false)
   return {abortSignal(signal){started.resolve(signal);return receipt.promise}}
  }}
 },task)
 const signal=await started.promise
 t.mock.timers.tick(8000)
 assert.equal(await result,"unconfirmed")
 assert.equal(signal.aborted,true)
 receipt.resolve(success(task))
 assert.equal(attempts,1)
 assert.equal(await promotionTaskWriteFeedback(async()=>success(task.toUpperCase()),task),undefined)
})

test("promotion edit distinguishes stale edits, save errors and invalid versions without losing filters",async()=>{
 const [name,fields,rpc]=people[2]
 const browsing={return_q:"Artist",return_scope:"event",return_page:"999999"}
 for(const [code,feedback] of [["40001","conflict"],["P0001","save"]]){
  const {body,calls}=await peopleResult(name,{...fields,...browsing},{rpcResults:{[rpc]:failed(code)}})
  assert.deepEqual(body,{redirect:"/portals/administration/promotion-tasks?q=Artist&scope=event&page=99999&action_error="+feedback})
  assert.deepEqual(calls,[["rpc",rpc,{p_task:task,p_title:"Social",p_description:"Promote",p_expected_updated_at:time}]])
 }
 for(const values of [{expected_updated_at:""},{expected_updated_at:"not a date"},{title:"   "}]){
  const {body,calls}=await peopleResult(name,{...fields,...values,return_scope:"",return_page:"first"})
  assert.deepEqual(body,{redirect:"/portals/administration/promotion-tasks?action_error=invalid"})
  assert.deepEqual(calls,[])
 }
})

test("promotion deletion retains event-bound and non-promotion assignments",async()=>{
 const [name,fields,rpc]=people[3]
 for(const assignment of [null,{id:task,tasks:null},{id:task,tasks:{promotion_only:false,event_id:null}},{id:task,tasks:{promotion_only:true,event_id:event}},{id:target,tasks:{promotion_only:true,event_id:null}}]){
  const {body,calls}=await peopleResult(name,fields,{assignment})
  assert.deepEqual(body,{redirect:"/portals/administration/promotion-tasks?action_error=invalid"})
  assert.deepEqual(calls,[["from","task_assignments"]])
 }
 const {body,calls}=await peopleResult(name,fields,{rpcResults:{[rpc]:failed("P0001")}})
 assert.deepEqual(body,{redirect:"/portals/administration/promotion-tasks?action_error=save"})
 assert.deepEqual(calls,[["from","task_assignments"],["rpc",rpc,{p_assignment:task}]])
})

test("personnel account approval opens the next pending profile in the same workspace",async()=>{
 const [name,fields,rpc]=people[9]
 const {body,calls}=await peopleResult(name,{...fields,personnel_origin:"administration"},{
  rpcResults:{upt_admin_pending_profiles:success([{id:target},null,{id:5},{id:workplace},{id:event}])}
 })
 assert.deepEqual(body,{redirect:"/portals/administration/personnel?view=approvals&feedback=approved&user="+workplace+"&focus=approval"})
 assert.deepEqual(calls,[
  ["rpc","upt_is_admin",{uid:user}],["rpc",rpc,{p_user:target,p_approved:true,p_role:"staff"}],
  ["rpc","upt_require_first_profile",{p_user:target}],["rpc","upt_admin_pending_profiles",undefined]
 ])
})

test("personnel account approval does not report success when the profile gate fails",async()=>{
 const [name,fields,rpc]=people[9]
 for(const [step,expected] of [[rpc,["upt_is_admin",rpc]],["upt_require_first_profile",["upt_is_admin",rpc,"upt_require_first_profile"]]]){
  const {status,body,calls}=await peopleResult(name,fields,{rpcResults:{[step]:failed("P0001")}})
  assert.equal(status,200)
  assert.deepEqual(body,{redirect:"/personnel?feedback="+(step===rpc?"approval_unconfirmed":"profile_gate_unconfirmed")})
  assert.deepEqual(calls.map(x=>x[1]),expected)
 }
})

test("dual-role editing keeps explicit removal, confirmation and known recovery messages distinct",async()=>{
 const [name,fields,rpc]=people[6]
 for(const [code,message] of [
  ["23514","Draag eerst de Hoofdadminrechten over."],
  ["42501","Alleen de Hoofdadmin kan deze wijziging uitvoeren."],
  ["23505","Deze leidinggevende functie is al toegewezen."],
  ["22023","Deze rolcombinatie is niet toegestaan of vereist extra bevestiging."],
  ["P0001","Rolwijziging niet uitgevoerd."]
 ]){
  const {body,calls}=await peopleResult(name,{...fields,role_one:"head",role_two:"none",save_slot:"2",confirm_head:"yes"},{
   rpcResults:{[rpc]:failed(code)}
  })
  assert.equal(body.refresh,true)
  assert.deepEqual(decode(body.value,new FormData()),{error:message})
  assert.deepEqual(calls,[["rpc",rpc,{p_user:target,p_role_one:"head",p_role_two:null,p_confirm_head:true,p_save_slot:2,p_expected_updated_at:null}]])
 }
 for(const [one,two] of [
  ["staff","staff"],["staff","responsible_lead"],["responsible_lead","staff"],
  ["head","left_hand"],["administration","head"],["right_hand","administration"]
 ]){
  const {body,calls}=await peopleResult(name,{...fields,role_one:one,role_two:two})
  assert.deepEqual(decode(body.value,new FormData()),{error:"Ongeldige rolkeuze. Controleer de velden."})
  assert.deepEqual(calls,[])
 }
})

test("administrative account status preserves pending, default role and error feedback without duplicate writes",async()=>{
 const [name,fields,rpc]=people[10]
 const pending=await peopleResult(name,{...fields,status:"pending",role:""})
 assert.deepEqual(pending.body,{redirect:"/personnel?feedback=role_saved"})
 assert.deepEqual(pending.calls,[["rpc","upt_is_admin",{uid:user}],["rpc",rpc,{p_user:target,p_approved:false,p_role:"staff"}]])
 const denied=await peopleResult(name,{...fields,status:"pending"},{rpcResults:{upt_is_admin:success(false)}})
 assert.deepEqual(denied.body,{redirect:"/personnel?feedback=role_error"})
 assert.deepEqual(denied.calls,[["rpc","upt_is_admin",{uid:user}]])
 const unavailable=await peopleResult(name,fields,{rpcResults:{[rpc]:failed("P0001")}})
 assert.deepEqual(unavailable.body,{redirect:"/personnel?feedback=role_error"})
 assert.equal(unavailable.calls.filter(x=>x[1]===rpc).length,1)
})

test("interrupted account status receives no saved receipt and does not repeat the write",async()=>{
 const [name,fields,rpc]=people[10]
 const stop=new AbortController(),started=Promise.withResolvers(),release=Promise.withResolvers()
 const {db,calls}=fixture({rpcResults:{[rpc]:signal=>{started.resolve(signal);return release.promise}}})
 const response=megaPeopleResponse(request(name,fields,{signal:stop.signal}),db,id(name))
 try{
  const signal=await started.promise
  assert.ok(signal instanceof AbortSignal)
  stop.abort()
  assert.deepEqual(await (await response).json(),{redirect:"/personnel?feedback=role_error"})
  assert.equal(signal.aborted,true)
 }finally{
  release.resolve(success(null))
  await response
 }
 assert.equal(calls.filter(action=>action[1]===rpc).length,1)
})

test("inventory receipt responses distinguish rejected, denied and ambiguous outcomes without retrying",async()=>{
 const [name,fields,rpc]=people[4]
 for(const [reply,code,called] of [
  [[ "upt_can_manage_administration",success(false) ],"denied",false],
  [[ rpc,failed("22023") ],"rejected",true],
  [[ rpc,success(0) ],"unknown",true],
  [[ rpc,new Error("lost reply") ],"unknown",true]
 ]){
  const {body,calls}=await peopleResult(name,fields,{rpcResults:{[reply[0]]:reply[1]}})
  assert.equal(body.refresh,false)
  assert.deepEqual(decode(body.value,new FormData()),{ok:false,count:0,code})
  assert.equal(calls.filter(x=>x[1]===rpc).length,Number(called))
 }
 const {body,calls}=await peopleResult(name,{...fields,confirm:""})
 assert.deepEqual(decode(body.value,new FormData()),{ok:false,count:0,code:"invalid"})
 assert.deepEqual(calls,[["rpc","upt_can_manage_administration",undefined]])
})


test("Main event edit confirms only the selected row, scopes the update and does not retry",async()=>{
 const [name,fields]=operations.find(([n])=>n.endsWith("#updateEvent"))
 const action=id(name)
 for(const [eventReceipt,status] of [[null,409],[{id:task},409],[{id:event},200]]){
  const f=fixture({eventReceipt})
  const response=await megaOperationsResponse(request(name,{...fields,latitude:"0",longitude:"4.5"}),f.db,action)
  assert.equal(response.status,status)
  const writes=f.calls.filter(x=>x[0]==="update"&&x[1]==="events")
  assert.equal(writes.length,1)
  assert.deepEqual([writes[0][2].latitude,writes[0][2].longitude],[0,4.5])
  assert.deepEqual(f.calls.filter(x=>x[0]==="event-eq"),[["event-eq","id",event]])
  assert.deepEqual(f.calls.filter(x=>x[0]==="event-retry"),[["event-retry",false]])
  assert.equal(f.calls.filter(x=>x[0]==="event-signal"&&x[1] instanceof AbortSignal).length,1)
  const envelope=await response.json()
  assert.equal(envelope.refresh===true,status===200)
  if(status===200)assert.deepEqual(decode(envelope.value,new FormData()),{saved:true})
  else assert.equal(envelope.code,"event_configuration_unconfirmed")
 }
})

test("Main event edit rejects unusable dates and map data without writing",async()=>{
 const [name,fields]=operations.find(([n])=>n.endsWith("#updateEvent"))
 for(const [changes,code] of [
  [{end_at:fields.start_at},"event_edit_dates"],
  [{registration_deadline:fields.end_at},"event_edit_deadline"],
  [{latitude:"0"},"event_edit_invalid"],
  [{max_joiners:"2.5"},"event_edit_invalid"],
  [{radius:""},"event_edit_invalid"],
 ]){
  const f=fixture()
  const response=await megaOperationsResponse(request(name,{...fields,...changes}),f.db,id(name))
  const result=await response.json()
  assert.equal(result.refresh,false)
  assert.deepEqual(decode(result.value,new FormData()),{code})
  assert.equal(f.calls.some(x=>x[0]==="update"),false)
 }
})

test("Main event edit reports a definite database rejection without refresh or database diagnostics",async()=>{
 const [name,fields]=operations.find(([n])=>n.endsWith("#updateEvent"))
 const f=fixture({eventError:{code:"23514",message:"PRIVATE database diagnostic"}})
 const response=await megaOperationsResponse(request(name,fields),f.db,id(name))
 const result=await response.json()
 assert.equal(result.refresh,false)
 assert.deepEqual(decode(result.value,new FormData()),{code:"event_edit_rejected"})
 assert.doesNotMatch(JSON.stringify(result),/PRIVATE/)
 assert.equal(f.calls.filter(x=>x[0]==="update").length,1)
})

test("Main event edit normalizes optional values without converting absent coordinates to zero",async()=>{
 const [name,fields]=operations.find(([n])=>n.endsWith("#updateEvent"))
 const f=fixture()
 const result=await megaOperationsResponse(request(name,{...fields,name:" Edited event ",venue:" Venue ",address:" Address ",registration_deadline:"",max_joiners:""}),f.db,id(name))
 assert.equal(result.status,200)
 assert.deepEqual(f.calls.find(x=>x[0]==="update")[2],{
  name:"Edited event",venue:"Venue",address:"Address",latitude:null,longitude:null,
  start_at:fields.start_at,end_at:fields.end_at,start_date:fields.start_at,end_date:fields.end_at,
  registration_deadline:fields.start_at,max_joiners:null,checkin_radius_m:100
 })
})

test("event document archive without a confirmation never reports success or tries storage removal",async()=>{
 const requested={document_id:task}
 for(const [data,error] of [[null,null],[undefined,null],["",null],[{path:"unused fixture"},null],[archiveObject,undefined],[archiveObject,false],[archiveObject.replace(user,"00000000-0000-0000-0000-000000000000"),null]]){
  const f=fixture({rpcResults:{upt_archive_event_document:{data,error}}})
  const response=await megaOperationsResponse(request("uptilldawn.ts#archiveEventDocument",requested),f.db,id("uptilldawn.ts#archiveEventDocument"))
  assert.equal(response.status,409)
  assert.deepEqual(f.calls.filter(call=>call[0]==="rpc"&&call[1]==="upt_archive_event_document"),
   [["rpc","upt_archive_event_document",{p_document:task}]])
  assert.ok(!f.calls.some(call=>call[0]==="storage-remove"))
 }
})


test("confirmed event archive cleans the exact returned object once and describes cleanup failure separately",async()=>{
 const requested={document_id:task}
 for(const [error,removalResult,confirmed] of [
  [null,undefined,true],[{message:"private fixture"},undefined,false],
  [null,{},false],[null,{error:null},false],
  [null,{error:null,data:[{name:"other object"}]},false]
 ]){
  const f=fixture({removalError:error,removalResult})
  const response=await megaOperationsResponse(request("uptilldawn.ts#archiveEventDocument",requested),f.db,id("uptilldawn.ts#archiveEventDocument"))
  assert.equal(response.status,confirmed?200:409)
  assert.deepEqual(f.calls.filter(call=>call[0]==="storage-remove"),[["storage-remove","work-media",[archiveObject]]])
  assert.equal(f.calls.filter(call=>call[1]==="upt_archive_event_document").length,1)
  if(!confirmed){
   const value=await response.json()
   assert.equal(value.code,"document_cleanup_unconfirmed")
   assert.doesNotMatch(value.error,/private fixture/)
  }
 }
})

test("operational task removal distinguishes a malformed RPC receipt from confirmed completion",async()=>{
 const requested={assignment_id:task}
 for(const [result,status] of [[{data:null,error:null},200],[{data:undefined,error:null},409],[{data:{},error:null},409]]){
  const f=fixture({rpcResults:{upt_remove_task_assignment:result},
   assignment:{id:task,tasks:{event_id:event,workplace_id:workplace}}})
  const response=await megaOperationsResponse(request("uptilldawn.ts#removeTaskAssignment",requested),f.db,id("uptilldawn.ts#removeTaskAssignment"))
  assert.equal(response.status,status)
  assert.deepEqual(f.calls.filter(call=>call[0]==="rpc"&&call[1]==="upt_remove_task_assignment"),
   [["rpc","upt_remove_task_assignment",{p_assignment:task}]])
 }
})

test("responsible task removal requires its exact event, workplace, actor and signed task permission",async()=>{
 const name="uptilldawn.ts#removeTaskAssignment"
 for(const [leadScope,feature,status] of [
  [{workplace_id:workplace},true,200],
  [{workplace_id:workplace},false,422],
  [{workplace_id:task},true,422],
 ]){
  const f=fixture({role:"responsible_lead",leadScope,rpcResults:{upt_feature_allowed:{data:feature,error:null}}})
  const result=await megaOperationsResponse(request(name,{assignment_id:task}),f.db,id(name))
  assert.equal(result.status,status)
  assert.deepEqual(f.calls.filter(call=>call[0]==="lead-eq"),
   [["lead-eq","event_id",event],["lead-eq","workplace_id",workplace],["lead-eq","user_id",user]])
  assert.deepEqual(f.calls.filter(call=>call[0]==="lead-retry"),[["lead-retry",false]])
  assert.ok(f.calls.find(call=>call[0]==="lead-signal")?.[1] instanceof AbortSignal)
  assert.deepEqual(f.calls.filter(call=>call[1]==="upt_feature_allowed"),leadScope.workplace_id===workplace?
   [["rpc","upt_feature_allowed",{p_feature:"tasks",p_event:event,p_workplace:workplace}]]:[])
  assert.deepEqual(f.calls.filter(call=>call[1]==="upt_remove_task_assignment"),status===200?
   [["rpc","upt_remove_task_assignment",{p_assignment:task}]]:[])
 }
})

test("an uncertain checklist write never removes its evidence photo",async()=>{
 const photo=user+"/checklist/"+task+"/"+target+".jpg"
 for(const [operation,rpc] of [["removeOperationalChecklistItem","upt_remove_operational_checklist_item"],
   ["reopenOperationalChecklistItem","upt_set_operational_checklist_item"]]){
  const action="uptilldawn.ts#"+operation
  const f=fixture({checklistRow:{id:task,photo_path:photo},rpcResults:{[rpc]:{data:{unexpected:true},error:null}}})
  const response=await megaOperationsResponse(request(action,{item_id:task}),f.db,id(action))
  assert.equal(response.status,409)
  assert.equal(f.calls.filter(call=>call[0]==="rpc"&&call[1]===rpc).length,1)
  assert.equal(f.calls.filter(call=>call[0]==="storage-remove").length,0)
 }
})

test("pay rates require explicit cent-accurate input and do not write invalid amounts",async()=>{
 const [name,fields]=operations[0]
 for(const [amount,cents] of [[undefined,null],["",null],[" ",null],["4.005",null],["-2",null],["100000,01",null],["0",0],["21,50",2150],["100000",10000000]]){
  const f=fixture(),form={...fields}
  if(amount===undefined)delete form.hourly_rate
  else form.hourly_rate=amount
  const result=await megaOperationsResponse(request(name,form),f.db,id(name))
  const writes=f.calls.filter(x=>x[0]==="insert")
  assert.equal(result.status,cents===null?422:200,amount)
  assert.equal(writes.length,cents===null?0:1,amount)
  if(cents!==null)assert.equal(writes[0][2].hourly_rate_cents,cents)
 }
})
test("platform inserts recognize only their own receipt and never replay an uncertain write",async()=>{
 for(const [name,fields] of operations.slice(0,2)){
  for(const [receipt,status] of [
   [row=>({data:{id:row.id},error:null}),200],
   [()=>({data:null,error:null}),409],
   [()=>({data:{id:event},error:null}),409],
   [row=>({data:{id:row.id}}),409],
   [()=>({data:null,error:{code:"23503"}}),422],
   [()=>{throw new Error("disconnected")},409],
  ]){
   const f=fixture({platformInsert:receipt})
   const res=await megaOperationsResponse(request(name,fields),f.db,id(name))
   assert.equal(res.status,status,name)
   assert.equal(f.calls.filter(x=>x[0]==="insert").length,1)
   assert.deepEqual(f.calls.filter(x=>x[0]==="retry"),[["retry",false]])
   assert.ok(f.calls.find(x=>x[0]==="signal")?.[1] instanceof AbortSignal)
   if(status!==200){
    const body=await res.json()
    assert.equal(body.code,status===409?"platform_operation_unknown":"platform_operation_rejected")
    assert.equal(body.refresh,undefined)
   }
  }
 }
})

test("asset metadata requires a void receipt, recognizes cents and never replays",async()=>{
 const [name,fields]=operations.find(x=>x[0].endsWith("#updateAssetMetadata"))
 const rpc="upt_update_inventory_asset_form"
 for(const [data,error,status] of [[null,null,200],[{},null,409],[null,{code:"P0001"},422],[null,{code:"offline"},409]]){
  const f=fixture({rpcResults:{[rpc]:{data,error}}})
  const response=await megaOperationsResponse(request(name,{...fields,unit_cost:"21,05"}),f.db,id(name))
  assert.equal(response.status,status)
  const writes=f.calls.filter(c=>c[0]==="rpc"&&c[1]===rpc)
  assert.equal(writes.length,1)
  assert.equal(writes[0][2].p_unit_cost_cents,2105)
  assert.deepEqual(f.calls.filter(c=>c[0]==="asset-retry"),[["asset-retry",false]])
  assert.ok(f.calls.find(c=>c[0]==="asset-signal")?.[1] instanceof AbortSignal)
  const result=await response.json()
  assert.equal(result.value?decode(result.value,new FormData())?.saved:undefined,status===200?true:undefined)
 }
 const f=fixture()
 const response=await megaOperationsResponse(request(name,{...fields,unit_cost:"21,005"}),f.db,id(name))
 assert.equal(response.status,422)
 assert.equal(f.calls.some(c=>c[0]==="rpc"&&c[1]===rpc),false)
})

test("personnel approval ignores unavailable or malformed optional next-profile navigation",async()=>{
 const [name,fields,rpc]=people[9]
 for(const pending of [
  new Error("queue unavailable"),{data:[{id:event}],error:{code:"timeout"}},
  success([{id:"not-a-profile-id"},{id:target}]),{data:[{id:event}]}
 ]){
  const {body,calls}=await peopleResult(name,{...fields,personnel_origin:"administration"},{
   rpcResults:{upt_admin_pending_profiles:pending}
  })
  assert.deepEqual(body,{redirect:"/portals/administration/personnel?view=approvals&feedback=approved"})
  assert.equal(calls.filter(([,id])=>id===rpc).length,1)
 }
})

test("personnel account mutations require acknowledgement before proceeding",async()=>{
 const [name,fields,rpc]=people[9]
 for(const [step,last] of [[rpc,rpc],["upt_require_first_profile","upt_require_first_profile"]]){
  const {status,body,calls}=await peopleResult(name,fields,{rpcResults:{[step]:{data:null}}})
  assert.equal(status,200)
  assert.deepEqual(body,{redirect:"/personnel?feedback="+(step===rpc?"approval_unconfirmed":"profile_gate_unconfirmed")})
  assert.equal(calls.at(-1)[1],last)
 }
 const [statusName,statusFields]=people[10]
 const {body}=await peopleResult(statusName,statusFields,{rpcResults:{[rpc]:{data:null}}})
 assert.deepEqual(body,{redirect:"/personnel?feedback=role_error"})
})

test('native portal role uses the signed assignment receipt and does not refresh on an interrupted result',async()=>{
 const action='portal-roles.ts#changePortalRole'
 const fields={user_id:target,portal:'events',role:'event_staff',action:'approve'}
 for(const [reply,status,refresh,value] of [
  [{data:receiptRequest,error:null},200,true,undefined],
  [{data:null,error:null},200,false,false],
  [{data:'invalid',error:null},200,false,false],
  [new Error('synthetic connection lost'),200,false,false],
  [{data:null,error:{code:'22023'}},422,undefined,undefined],
 ]){
  const {db,calls}=fixture({rpcResults:{upt_admin_set_portal_role:reply}})
  const res=await megaPeopleResponse(request(action,fields),db,id(action))
  assert.equal(res.status,status)
  assert.match(res.headers.get('cache-control'),/no-store/)
  const body=await res.json()
  if(status===200){assert.equal(body.refresh,refresh);assert.equal(decode(body.value,new FormData()),value)}
  assert.deepEqual(calls.filter(x=>x[1]==='upt_admin_set_portal_role'),[
   ['rpc','upt_admin_set_portal_role',{p_user_id:target,p_portal:'events',p_role:'event_staff',p_action:'approve'}],
  ])
 }
})

test('native QR workplace confirmation rejects malformed reads without minting a code',async()=>{
 const action='platform.ts#createQrResource'
 const fields={event_id:event,workplace_id:workplace,resource_type:'workplace',title:'Crew QR',route:'/workplaces'}
 for(const [reply,status,code] of [
  [null,422,'qr_registration_read'],
  [{data:{id:target,event_id:event},error:null},422,'qr_registration_read'],
  [{data:null,error:null},422,'qr_registration_rejected'],
  [{data:{id:workplace,event_id:target},error:null},422,'qr_registration_rejected'],
 ]){
  const base=fixture()
  const db={...base.db,from(table){
   if(table!=='workplaces')return base.db.from(table)
   const query={
    select(value){assert.equal(value,'id,event_id');return query},
    eq(key,value){assert.deepEqual([key,value],['id',workplace]);return query},
    retry(value){assert.equal(value,false);return query},
    abortSignal(signal){assert.equal(signal.aborted,false);return query},
    async maybeSingle(){return reply},
   }
   return query
  }}
  const req=request(action,fields)
  req.headers.set('accept-language','de-DE')
  const res=await megaOperationsResponse(req,db,id(action))
  assert.equal(res.status,status)
  assert.equal(res.headers.get('cache-control'),'private, no-store')
  const payload=await res.json()
  assert.equal(payload.code,code)
  assert.match(payload.error,status===409?/QR-Liste/:/Arbeitsplatz/)
  assert.equal(payload.refresh,undefined)
  assert.ok(base.calls.every(call=>call[1]!=='upt_create_qr_resource'))
 }
})

test('native QR action aborts the signed write once and returns the localized unconfirmed receipt',async()=>{
 const action='platform.ts#createQrResource', base=fixture()
 const end=new AbortController()
 let start
 const started=new Promise(resolve=>{start=resolve})
 let complete,writeCount=0
 const db={...base.db,rpc(name,args){
  if(name!=='upt_create_qr_resource')return base.db.rpc(name,args)
  writeCount++
  assert.equal(args.p_title,'Crew QR')
  return {retry(enabled){
   assert.equal(enabled,false)
   return {abortSignal(signal){
    return new Promise(resolve=>{complete=resolve;start(signal)})
   }}
  }}
 }}
 const initial=request(action,{resource_type:'workplace',title:'Crew QR',route:'/workplaces'})
 initial.headers.set('accept-language','fr-BE')
 const pending=megaOperationsResponse(new Request(initial,{signal:end.signal}),db,id(action))
 const signal=await started
 assert.equal(signal.aborted,false)
 end.abort()
 const response=await pending
 assert.equal(signal.aborted,true)
 assert.equal(response.status,409)
 const payload=await response.json()
 assert.equal(payload.code,'qr_registration_unknown')
 assert.match(payload.error,/liste des codes QR/)
 assert.equal(payload.refresh,undefined)
 complete({data:'b'.repeat(20),error:null})
 await new Promise(resolve=>setImmediate(resolve))
 assert.equal(writeCount,1)
})

test('general promotion removal needs the exact void receipt and keeps the selected portal',async()=>{
 const [name,fields,rpc]=people[3]
 for(const [result,feedback] of [
  [{data:true,error:null},'action_error=unconfirmed'],
  [{data:null,error:{message:'fixture connection interrupted'}},'action_error=unconfirmed'],
  [new Error('fixture connection interrupted'),'action_error=unconfirmed'],
  [{data:null,error:null},'saved=1'],
 ]){
  const {body,calls}=await peopleResult(name,{...fields,admin_view:'1',return_q:'Artist',return_scope:'general',return_page:'2'},{rpcResults:{[rpc]:result}})
  assert.deepEqual(body,{redirect:'/admin/management/promotion-tasks?q=Artist&scope=general&page=2&'+feedback})
  assert.deepEqual(calls,[["from","task_assignments"],["rpc",rpc,{p_assignment:task}]])
 }
})

for(const scenario of ["confirmed","confirmed-empty","interrupted"]){
 test("Main inventory receipt proof stays read-only and distinguishes "+scenario,async t=>{
  const [name,fields,rpc]=people[4]
  const {db,calls}=fixture()
  const signals=[],tables=[]
  const cancel=new AbortController()
  let release
  t.mock.method(globalThis,"fetch",()=>{throw Error("Network forbidden in this fixture")})
  db.from=table=>{
   tables.push(table)
   assert.ok(["admin_financial_lines","admin_inventory_receipts"].includes(table))
   const areLines=table==="admin_financial_lines",rowRequest=inventoryBatchRowRequest(receiptRequest,workplace,task)
   const result={data:areLines?[{id:workplace,document_id:event}]:scenario==="confirmed-empty"?[]:[
    {request_id:rowRequest,line_id:workplace,item_id:task,quantity:2,received_by:user}
   ],error:null}
   const q={select:()=>q,
    eq:(column,value)=>{assert.deepEqual([column,value],areLines?["document_id",event]:["received_by",user]);return q},
    in:(column,value)=>{assert.deepEqual([column,value],areLines?["id",[workplace]]:["request_id",[rowRequest]]);return q},
    retry:enabled=>{assert.equal(enabled,false);return q},
    abortSignal:signal=>{signals.push(signal);return q},
    then:(success,failure)=>{
     if(areLines&&scenario==="interrupted")return new Promise(resolve=>{
      release=()=>resolve(result);queueMicrotask(()=>cancel.abort())
     }).then(success,failure)
     return Promise.resolve(result).then(success,failure)
    },
   }
   return q
  }
  const action=new Request(request(name,{...fields,intent:"check"}),{signal:cancel.signal})
  const response=await megaPeopleResponse(action,db,id(name))
  release?.()
  assert.equal(response.status,200)
  assert.equal(response.headers.get("cache-control"),"private, no-store")
  const body=await response.json()
  assert.equal(body.refresh,false)
  assert.deepEqual(decode(body.value,new FormData()),scenario==="confirmed"?{ok:true,count:1,code:null}:
   {ok:false,count:0,code:scenario==="confirmed-empty"?"not_found":"unknown"})
  assert.deepEqual(tables,["admin_financial_lines","admin_inventory_receipts"])
  assert.equal(signals.length,2)
  assert.ok(signals.every(s=>s===signals[0]&&s.aborted===(scenario==="interrupted")))
  assert.equal(calls.filter(x=>x[1]===rpc).length,0)
 })
}


test("signed role-save disconnect yields an unconfirmed receipt and never repeats the write",async()=>{
 const [name,fields,rpc]=people.find(([name])=>name.endsWith("#savePersonnelRoleSlot"))
 const ctrl=new AbortController(),roleSignals=[]
 const req=new Request(request(name,{...fields,personnel_origin:"administration"}),{signal:ctrl.signal})
 const {db,calls}=fixture({roleSignals})
 const pending=megaPeopleResponse(req,db,id(name))
 for(let i=0;i<30&&!roleSignals.length;i++)await new Promise(resolve=>setImmediate(resolve))
 assert.equal(roleSignals.length,1)
 ctrl.abort()
 const result=await pending
 assert.equal(result.status,200)
 assert.equal(result.headers.get("cache-control"),"private, no-store")
 const body=await result.json()
 assert.deepEqual(decode(body.value,new FormData()),{error:null,reload:true,unconfirmed:true})
 assert.equal(body.refresh,false)
 assert.equal(body.redirect,undefined)
 assert.equal(roleSignals[0].aborted,true)
 assert.equal(calls.filter(x=>x[0]==="rpc"&&x[1]===rpc).length,1)
})

test("personnel block honors only explicit UI choices and exactly confirmed receipts",async()=>{
 const mutation="upt_admin_set_personnel_block", name="personnel.ts#setPersonnelBlock"
 for(const fields of [{user_id:target},{user_id:target,blocked:"unknown"},{user_id:target,blocked:["true","false"]}]){
  const synthetic=fixture()
  const response=await megaPeopleResponse(request(name,fields),synthetic.db,id(name))
  assert.equal(response.status,422)
  assert.ok(!synthetic.calls.some(call=>call[1]===mutation))
 }
 for(const receipt of [{data:[],error:null},{error:null},Error("lost confirmation")]){
  const synthetic=fixture({rpcResults:{[mutation]:receipt}})
  const response=await megaPeopleResponse(request(name,{user_id:target,blocked:"true"}),synthetic.db,id(name))
  assert.equal(response.status,409)
  assert.equal((await response.json()).code,"crew_confirmation_unconfirmed")
  assert.equal(synthetic.calls.filter(call=>call[1]===mutation).length,1)
 }
 const confirmed=fixture()
 const response=await megaPeopleResponse(request(name,{user_id:target,blocked:"false"}),confirmed.db,id(name))
 assert.equal(response.status,200)
 assert.equal(confirmed.calls.find(call=>call[1]===mutation)[2].p_blocked,false)
})

test("Worker confirms personnel approval in its portal when the optional queue never answers",async t=>{
 const [name,fields,rpc]=people[9]
 const started=Promise.withResolvers(),release=Promise.withResolvers()
 const f=fixture({rpcResults:{upt_admin_pending_profiles:signal=>{
  assert.ok(signal instanceof AbortSignal);started.resolve(signal);return release.promise
 }}})
 t.mock.timers.enable({apis:["setTimeout"]})
 try{
  const pending=megaPeopleResponse(request(name,{...fields,personnel_origin:"administration"}),f.db,id(name))
  const signal=await started.promise
  t.mock.timers.tick(3000)
  const response=await pending
  assert.equal(response.status,200)
  assert.deepEqual(await response.json(),{redirect:"/portals/administration/personnel?view=approvals&feedback=approved"})
  assert.equal(signal.aborted,true)
  release.resolve(success([{id:workplace}]))
  await new Promise(resolve=>setImmediate(resolve))
  assert.deepEqual(f.calls.map(x=>x[1]),["upt_current_session_context","upt_is_admin",rpc,"upt_require_first_profile","upt_admin_pending_profiles"])
 }finally{release.resolve();t.mock.timers.reset()}
})

test('the legacy role action requires an exact void confirmation before updating the view',async()=>{
 const mutation='upt_admin_set_account',name='personnel.ts#setPersonnelRole'
 const fields={user_id:target,role:'staff'}
 for(const receipt of [{data:[],error:null},{error:null},Error('lost confirmation'),{data:null,error:null}]){
  const synthetic=fixture({rpcResults:{[mutation]:receipt}})
  const result=await megaPeopleResponse(request(name,fields),synthetic.db,id(name))
  const out=await result.json()
  const confirmed=receipt.data===null
  assert.equal(result.status,confirmed?200:409)
  assert.equal(out.refresh===true,confirmed)
  if(!confirmed)assert.equal(out.code,'crew_confirmation_unconfirmed')
  assert.deepEqual(synthetic.calls.filter(call=>call[1]===mutation),[
   ['rpc',mutation,{p_user:target,p_approved:true,p_role:'staff'}],
  ])
 }
})


test('an interrupted legacy role save is reported once, without retry or refreshing the portal',{timeout:1500},async()=>{
 const name='personnel.ts#setPersonnelRole',mutation='upt_admin_set_account'
 const started=Promise.withResolvers(),release=Promise.withResolvers()
 const f=fixture({rpcResults:{[mutation]:signal=>{started.resolve(signal);return release.promise}}})
 const ctrl=new AbortController()
 const req=new Request(request(name,{user_id:target,role:'staff'}),{signal:ctrl.signal})
 const pending=megaPeopleResponse(req,f.db,id(name))
 try{
  const signal=await started.promise
  ctrl.abort()
  const result=await pending
  assert.equal(signal.aborted,true)
  assert.equal(result.status,409)
  assert.equal(result.headers.get('cache-control'),'private, no-store')
  const body=await result.json()
  assert.equal(body.code,'crew_confirmation_unconfirmed')
  assert.equal(body.refresh,undefined)
  release.resolve({data:null,error:null})
  await new Promise(resolve=>setImmediate(resolve))
  assert.equal(f.calls.filter(call=>call[1]===mutation).length,1)
 }finally{release.resolve({data:null,error:null})}
})

test("Main stock receipt stops on loss of its confirmation without posting the batch twice",async t=>{
 t.mock.timers.enable({apis:["setTimeout"]})
 const [name,fields,rpc]=people[4]
 const f=fixture(),original=f.db.rpc
 let release,signal
 f.db.rpc=(operation,args)=>{
  if(operation!==rpc)return original(operation,args)
  f.calls.push(["rpc",operation,args])
  const q={retry(enabled){assert.equal(enabled,false);return q},abortSignal(active){signal=active;return q},
   then(resolve,reject){return new Promise(done=>{release=done}).then(resolve,reject)}}
  return q
 }
 const result=megaPeopleResponse(request(name,fields),f.db,id(name))
 await new Promise(setImmediate)
 assert.ok(signal instanceof AbortSignal)
 t.mock.timers.tick(6000)
 const body=await (await result).json()
 assert.deepEqual(decode(body.value,new FormData()),{ok:false,count:0,code:"unknown"})
 assert.equal(body.refresh,false)
 assert.equal(signal.aborted,true)
 release({data:1,error:null})
 await new Promise(setImmediate)
 assert.equal(f.calls.filter(([,operation])=>operation===rpc).length,1)
})

test("personnel approval bounds both writes without replay and retains the exact portal",async t=>{
 const [name,fields,account]=people.find(([candidate])=>candidate.endsWith("#approvePersonnelAccount"))
 const gate="upt_require_first_profile"
 for(const [personnel_origin,path] of [["admin","/personnel"],["administration","/portals/administration/personnel"]]){
  for(const [op,code,writes] of [[account,"approval_unconfirmed",[account]],[gate,"profile_gate_unconfirmed",[account,gate]]]){
   const started=Promise.withResolvers(),release=Promise.withResolvers()
   const f=fixture({rpcResults:{[op]:signal=>{started.resolve(signal);return release.promise}}})
   t.mock.timers.enable({apis:["setTimeout"]})
   try{
    const response=megaPeopleResponse(request(name,{...fields,personnel_origin}),f.db,id(name))
    const signal=await Promise.race([started.promise,response.then(()=>null)])
    assert.ok(signal instanceof AbortSignal)
    t.mock.timers.tick(8000)
    const result=await response
    assert.equal(result.headers.get("cache-control"),"private, no-store")
    const destination=new URL((await result.json()).redirect,origin)
    assert.equal(destination.pathname,path)
    assert.equal(destination.searchParams.get("feedback"),code)
    assert.equal(signal.aborted,true)
    release.resolve(success(null))
    await new Promise(resolve=>setImmediate(resolve))
    assert.deepEqual(f.calls.filter(x=>[account,gate,"upt_admin_pending_profiles"].includes(x[1])).map(x=>x[1]),writes)
   }finally{release.resolve(success(null));t.mock.timers.reset()}
  }
 }
})

for(const [name,fields,target] of [operations[0],operations[1],operations[3],operations[9]]){
 test(`Worker ${name} never confirms a write when the caller disconnects during it`,async()=>{
  const controller=new AbortController()
  let observed
  const fixtureState=fixture({operationWrite:(resource,signal)=>{
   if(resource!==target)return
   observed=signal
   controller.abort()
  }})
  const response=await megaOperationsResponse(request(name,fields,{signal:controller.signal}),fixtureState.db,id(name))
  assert.equal(response.status,409)
  assert.ok(observed?.aborted)
  const writes=fixtureState.calls.filter(([kind,resource])=>["insert","update","rpc"].includes(kind)&&resource===target)
  assert.equal(writes.length,1)
  assert.ok(!(await response.json()).value)
 })
}

test("Worker operations never start an asset write after the admin check is abandoned",async()=>{
 const [name,fields,target]=operations[3]
 const controller=new AbortController()
 const state=fixture()
 const prior=state.db.rpc
 let accessSignal
 state.db.rpc=(resource,args)=>resource==="upt_is_admin"?{
  retry(enabled){assert.equal(enabled,false);return this},
  abortSignal(signal){accessSignal=signal;controller.abort();return Promise.resolve({data:true,error:null})}
 }:prior(resource,args)
 const response=await megaOperationsResponse(request(name,fields,{signal:controller.signal}),state.db,id(name))
 assert.notEqual(response.status,200)
 assert.ok(accessSignal?.aborted)
 assert.equal(state.calls.some(([kind,resource])=>kind==="rpc"&&resource===target),false)
})

test('Worker bulk inventory requires one explicit action and unique invoice lines before any write',async()=>{
 const [name,fields,rpc]=people[4]
 const ordinary=JSON.parse(fields.rows)[0]
 const alias='abcdef12-0000-4000-8000-000000000001'
 for(const extra of [
  {confirm:['yes','']},{intent:['check','submit']},{intent:'unknown'},{document:[event,workplace]},
  {request:''},{request:'unknown'},{document:''},{rows:''},{rows:' '.repeat(16001)},
  {rows:'{'},{rows:'{}'},{rows:'[]'},{rows:JSON.stringify(Array(51).fill(ordinary))},
  ...[null,1,[ordinary],{...ordinary,item:4},{...ordinary,line:4},{...ordinary,item:'unknown'},
   {...ordinary,line:'unknown'},{...ordinary,quantity:'2'},{...ordinary,quantity:0},{...ordinary,quantity:100001}]
   .map(row=>({rows:JSON.stringify([row])})),
  {rows:JSON.stringify([{...ordinary,line:alias},{...ordinary,line:alias.toUpperCase()}])},
 ]){
  const {body,calls}=await peopleResult(name,{...fields,...extra})
  assert.deepEqual(decode(body.value,new FormData()),{ok:false,count:0,code:'invalid'},JSON.stringify(extra).slice(0,100))
  assert.equal(body.refresh,false)
  assert.equal(calls.filter(x=>x[1]===rpc).length,0)
 }
 const fixed=await peopleResult(name,fields)
 assert.deepEqual(decode(fixed.body.value,new FormData()),{ok:true,count:1,code:null})
 assert.equal(fixed.calls.filter(x=>x[1]===rpc).length,1)
})

test("Worker wage configuration rejects exponent, repeated controls and impossible dates before saving",async()=>{
 const [name,fields]=operations[0]
 for(const [changes,expected] of [
  [{employer_multiplier:"0x2"},null],[{employer_multiplier:"2e0"},null],
  [{employer_multiplier:"5.0001"},null],[{employer_multiplier:"1.01234"},null],
  [{employer_multiplier:["1.50","2.50"]},null],[{effective_from:"2026-02-29"},null],
  [{notes:["note A","note B"]},null],[{employer_multiplier:" "},10000],
  [{employer_multiplier:"1,0123"},10123],[{employer_multiplier:"5.0000"},50000],
 ]){
  const f=fixture()
  const res=await megaOperationsResponse(request(name,{...fields,...changes}),f.db,id(name))
  const writes=f.calls.filter(x=>x[0]==="insert")
  assert.equal(res.status,expected===null?422:200)
  assert.equal(writes.length,expected===null?0:1)
  if(expected!==null)assert.equal(writes[0][2].employer_cost_multiplier_bps,expected)
 }
})

test('stock receipt readback refuses an incomplete delivery and later confirms the whole selected delivery',async()=>{
 const [name,fields,rpc]=people[4]
 const rowRequest=inventoryBatchRowRequest(receiptRequest,workplace,task)
 const exactLine={id:workplace,document_id:event}
 const exactReceipt={request_id:rowRequest,line_id:workplace,item_id:task,quantity:2,received_by:user}
 for(const [lines,receipts,code] of [
  [[exactLine,exactLine],[exactReceipt],'unknown'],
  [[exactLine],[exactReceipt,exactReceipt],'unknown'],
  [[exactLine],[{...exactReceipt,quantity:1}],'unknown'],
  [[exactLine],[{...exactReceipt,item_id:workplace}],'unknown'],
  [[exactLine],[{...exactReceipt,line_id:event}],'unknown'],
  [[exactLine],[null],'unknown'],
  [[],[exactReceipt],'unknown'],
  [[exactLine],null,'unknown'],
  [[exactLine],[exactReceipt],null],
 ]){
  const {db,calls}=fixture()
  const reads=[]
  db.from=table=>{
   reads.push(table)
   const result={data:table==='admin_financial_lines'?lines:receipts,error:null}
   const q={select:()=>q,eq:()=>q,in:()=>q,then:(resolve,reject)=>Promise.resolve(result).then(resolve,reject)}
   return q
  }
  const response=await megaPeopleResponse(request(name,{...fields,intent:'check'}),db,id(name))
  assert.equal(response.status,200)
  const result=await response.json()
  assert.equal(result.refresh,false)
  assert.deepEqual(decode(result.value,new FormData()),{ok:code===null,count:code===null?1:0,code})
  assert.deepEqual(reads,['admin_financial_lines','admin_inventory_receipts'])
  assert.ok(calls.every(call=>call[1]!==rpc),'checking quantities cannot record a movement')
 }
})

test('multi-line incoming stock remains provisional without a full receipt and only one post is sent',async()=>{
 const [name,fields,rpc]=people[4]
 const rows=[{line:workplace,item:task,quantity:2},{line:target,item:task,quantity:7}]
 for(const [reply,code,refresh] of [
  [{data:1,error:null},'unknown',false],
  [{data:3,error:null},'unknown',false],
  [{data:'2',error:null},'unknown',false],
  [{data:null,error:{code:'40001'}},'rejected',false],
  [{data:null,error:{code:'PGRST000'}},'unknown',false],
  [new Error('Synthetic interrupted delivery post'),'unknown',false],
  [{data:2,error:null},null,true],
 ]){
  const f=fixture({rpcResults:{[rpc]:reply}})
  const response=await megaPeopleResponse(request(name,{...fields,rows:JSON.stringify(rows)}),f.db,id(name))
  assert.equal(response.status,200)
  const result=await response.json()
  assert.equal(result.refresh,refresh)
  assert.deepEqual(decode(result.value,new FormData()),{ok:refresh,count:refresh?2:0,code})
  assert.deepEqual(f.calls.filter(call=>call[1]===rpc),[
   ['rpc',rpc,{p_request:receiptRequest,p_document:event,p_rows:rows}],
  ])
 }
})

test('inventory read-only batch checks distinguish zero posted rows, partial delivery, and complete receipts in any source order',async()=>{
 const [name,fields,rpc]=people[4]
 const rows=[{line:workplace,item:task,quantity:2},{line:target,item:task,quantity:7}]
 const lineRows=rows.map(({line})=>({id:line,document_id:event})).reverse()
 const matching=rows.map(({line,item,quantity})=>({request_id:inventoryBatchRowRequest(receiptRequest,line,item),
  line_id:line,item_id:item,quantity,received_by:user})).reverse()
 for(const [lineResult,receiptResult,code] of [
  [{data:lineRows,error:null},{data:[],error:null},'not_found'],
  [{data:lineRows,error:null},{data:matching.slice(0,1),error:null},'unknown'],
  [{data:lineRows,error:null},{data:[...matching.slice(0,1),{...matching[1],received_by:target}],error:null},'unknown'],
  [{data:[...lineRows.slice(0,1),{...lineRows[1],document_id:task}],error:null},{data:matching,error:null},'unknown'],
  [{data:lineRows,error:{message:'Offline'}},{data:matching,error:null},'unknown'],
  [{data:lineRows,error:null},{data:matching,error:{message:'Offline'}},'unknown'],
  [{data:lineRows,error:null},{data:matching,error:null},null],
 ]){
  const f=fixture(),proofs=[]
  f.db.from=table=>{
   const lines=table==='admin_financial_lines'
   const q={select:()=>q,eq:(key,value)=>{assert.deepEqual([key,value],lines?['document_id',event]:['received_by',user]);return q},
    in(key,value){assert.deepEqual([key,value],lines?['id',rows.map(r=>r.line)]:
     ['request_id',rows.map(r=>inventoryBatchRowRequest(receiptRequest,r.line,r.item))]);return q},
    retry(flag){assert.equal(flag,false);return q},
    abortSignal(signal){assert.ok(signal instanceof AbortSignal);return q},
    then(resolve,reject){proofs.push(table);return Promise.resolve(lines?lineResult:receiptResult).then(resolve,reject)}
   }
   return q
  }
  const response=await megaPeopleResponse(request(name,{...fields,intent:'check',rows:JSON.stringify(rows)}),f.db,id(name))
  assert.equal(response.status,200)
  const result=await response.json()
  assert.equal(result.refresh,false)
  assert.deepEqual(decode(result.value,new FormData()),{ok:code===null,count:code===null?2:0,code})
  assert.deepEqual(proofs,['admin_financial_lines','admin_inventory_receipts'])
  assert.ok(f.calls.every(call=>call[1]!==rpc))
 }
})

test('inventory only posts explicitly confirmed desk selections up to 50 positive line quantities',async()=>{
 const [name,fields,rpc]=people[4]
 const rows=Array.from({length:50},(_,i)=>({line:'71000000-0000-4000-8000-'+String(i+1).padStart(12,'0'),
  item:task,quantity:i===49?100000:i+1}))
 for(const patch of [
  {rows:'[]'},{rows:JSON.stringify([...rows,{...rows[0],line:workplace}])},
  {rows:JSON.stringify([rows[0],rows[0]])},{rows:JSON.stringify([{...rows[0],quantity:0}])},
  {rows:JSON.stringify([{...rows[0],quantity:1.5}])},{rows:JSON.stringify([{...rows[0],quantity:100001}])},
  {confirm:''},{confirm:['yes','no']},{rows:'not ready'},
 ]){
  const f=fixture()
  const response=await megaPeopleResponse(request(name,{...fields,...patch}),f.db,id(name))
  assert.equal(response.status,200)
  const result=await response.json()
  assert.equal(result.refresh,false)
  assert.deepEqual(decode(result.value,new FormData()),{ok:false,count:0,code:'invalid'})
  assert.ok(f.calls.every(call=>call[1]!==rpc))
 }
 const f=fixture({rpcResults:{[rpc]:{data:50,error:null}}})
 const response=await megaPeopleResponse(request(name,{...fields,rows:JSON.stringify(rows)}),f.db,id(name))
 assert.equal(response.status,200)
 const result=await response.json()
 assert.equal(result.refresh,true)
 assert.deepEqual(decode(result.value,new FormData()),{ok:true,count:50,code:null})
 assert.deepEqual(f.calls.filter(call=>call[1]===rpc),[['rpc',rpc,{p_request:receiptRequest,p_document:event,p_rows:rows}]])
})

test('asset stock edits preserve zero reorder or cost and keep maintenance notes independent of quantities',async()=>{
 const [name]=operations.find(x=>x[0].endsWith('#updateAssetMetadata'))
 const rpc='upt_update_inventory_asset_form'
 for(const [input,expected] of [
  [{asset_code:' ',reorder_threshold:' ',unit_cost:' ',maintenance_due_at:''},
   {p_asset_code:undefined,p_barcode:undefined,p_serial_number:undefined,p_location_label:undefined,
    p_maintenance_due_at:undefined,p_reorder_threshold:0,p_unit_cost_cents:undefined,p_notes:undefined}],
  [{asset_code:'  CAB-42  ',barcode:' 00123 ',serial_number:' 0007 ',location_label:' Magazijn 2 ',
    reorder_threshold:'100000',unit_cost:'0,00',asset_notes:'  Inspecteer voor opbouw.  '},
   {p_asset_code:'CAB-42',p_barcode:'00123',p_serial_number:'0007',p_location_label:'Magazijn 2',
    p_maintenance_due_at:undefined,p_reorder_threshold:100000,p_unit_cost_cents:0,p_notes:'Inspecteer voor opbouw.'}],
 ]){
  const f=fixture()
  const response=await megaOperationsResponse(request(name,{item_id:task,...input}),f.db,id(name))
  assert.equal(response.status,200)
  assert.equal((await response.json()).refresh,true)
  assert.deepEqual(f.calls.filter(([kind,resource])=>kind==='rpc'&&resource===rpc),
   [['rpc',rpc,{p_item:task,...expected}]])
 }
 for(const fields of [{reorder_threshold:'100001'},{reorder_threshold:'1.0'},
  {reorder_threshold:['0','1']},{asset_notes:['First','Second']},{unit_cost:'0,001'}]){
  const f=fixture()
  const response=await megaOperationsResponse(request(name,{item_id:task,...fields}),f.db,id(name))
  assert.equal(response.status,422)
  assert.ok(f.calls.every(([,resource])=>resource!==rpc))
 }
})

test('native QR creation uses the signed workplace and stable resource once for each ordinary setup option',async()=>{
 const action='platform.ts#createQrResource'
 const variants=[
  ['inventory','/inventory?view=stock',null,null,null,'Voorraad'],
  ['workplace','/workplaces',event,workplace,null,'Werkplek'],
  ['document','/documents',null,workplace,target,'Beknopte briefing'],
  ['checklist','/operations?tab=checklists',event,null,target,'Checklist'],
  ['task','/tasks',event,null,target,'Taken '.padEnd(200,'x')],
  ['knowledge','/knowledge',null,null,target,'Kennisartikel'],
 ]
 for(const [type,route,selectedEvent,selectedWorkplace,resource,title] of variants){
  const base=fixture()
  const reads=[]
  const db={...base.db,from(table){
   if(table!=='workplaces')return base.db.from(table)
   const query={
    select(value){assert.equal(value,'id,event_id');return query},
    eq(key,value){assert.deepEqual([key,value],['id',workplace]);return query},
    retry(value){assert.equal(value,false);return query},
    abortSignal(signal){assert.equal(signal.aborted,false);return query},
    async maybeSingle(){reads.push(table);return {data:{id:workplace,event_id:event},error:null}},
   }
   return query
  }}
  const picked={resource_type:type,route,title:' '+title+' '}
  if(selectedEvent)picked.event_id=selectedEvent.toUpperCase()
  if(selectedWorkplace)picked.workplace_id=selectedWorkplace.toUpperCase()
  if(resource)picked.resource_id=resource.toUpperCase()
  const res=await megaOperationsResponse(request(action,picked),db,id(action))
  assert.equal(res.status,200,type)
  assert.equal((await res.json()).refresh,true)
  assert.equal(res.headers.get('location'),null)
  assert.deepEqual(reads,selectedWorkplace?['workplaces']:[])
  assert.deepEqual(base.calls.filter(([,name])=>name==='upt_create_qr_resource'),[
   ['rpc','upt_create_qr_resource',{
    p_event:selectedWorkplace?event:selectedEvent,p_workplace:selectedWorkplace,p_resource_type:type,
    p_resource_id:resource,p_title:title,p_route:route,
   }],
  ])
 }
})

test('native QR setup distinguishes a rejected save from an incomplete result in four configured languages',async()=>{
 const action='platform.ts#createQrResource'
 const fields={resource_type:'document',resource_id:target,route:'/documents',title:'Klaar voor afdruk'}
 for(const [lang,recheck,correction] of [
  ['nl','QR-lijst','werkplek'],['fr','liste des codes QR','poste'],
  ['en','QR list','workplace'],['de','QR-Liste','Arbeitsplatz'],
 ]){
  for(const [result,status,code,copy] of [
   [{data:null,error:{code:'23503'}},422,'qr_registration_rejected',correction],
   [{data:'short',error:null},409,'qr_registration_unknown',recheck],
   [null,409,'qr_registration_unknown',recheck],
  ]){
   const base=fixture({rpcResults:{upt_create_qr_resource:result}})
   const req=request(action,fields)
   req.headers.set('cookie','uptilldawn-language='+lang)
   const res=await megaOperationsResponse(req,base.db,id(action))
   assert.equal(res.status,status,lang)
   assert.equal(res.headers.get('location'),null)
   const body=await res.json()
   assert.equal(body.code,code)
   assert.ok(body.error.includes(copy),body.error)
   assert.equal(body.refresh,undefined)
   assert.equal(base.calls.filter(([,name])=>name==='upt_create_qr_resource').length,1)
  }
 }
})

const approvalQueueCases=[
 ["singleton",{id:workplace},workplace],
 ["confirmed empty",null,undefined],
 ["already processed",{id:target.toUpperCase()},undefined],
 ["first distinct after stale entries",[{id:target.toUpperCase()},false,{},[],{id:workplace.toUpperCase()},{id:event}],workplace.toUpperCase()],
 ["unfinished queue result",[{id:"fixture pending"},{id:target}],undefined],
]
for(const [queueCase,data,next] of approvalQueueCases){
 for(const [workspace,path,view] of [["admin","/personnel",null],["administration","/portals/administration/personnel","approvals"]]){
  for(const [role,expectedRole] of [[undefined,"staff"],["responsible_lead","responsible_lead"]]){
   test(`Worker approval ${workspace} uses ${expectedRole} and preserves confirmed result with ${queueCase}`,async()=>{
    const [name,fields,rpc]=people[9]
    const reads=[]
    const {status,body,calls}=await peopleResult(name,{
     user_id:fields.user_id,personnel_origin:workspace,...(role?{role}:{})
    },{
     rpcResults:{upt_admin_pending_profiles:signal=>{
      assert.ok(signal instanceof AbortSignal)
      assert.equal(signal.aborted,false)
      reads.push(signal)
      return Promise.resolve(success(data))
     }}
    })
    assert.equal(status,200)
    const result=new URL(body.redirect,origin)
    assert.equal(result.pathname,path)
    assert.deepEqual(Object.fromEntries(result.searchParams),{
     ...(view?{view}:{}),feedback:"approved",...(next?{user:next,focus:"approval"}:{})
    })
    assert.equal(reads.length,1)
    assert.deepEqual(calls,[
     ["rpc","upt_is_admin",{uid:user}],["rpc",rpc,{p_user:target,p_approved:true,p_role:expectedRole}],
     ["rpc","upt_require_first_profile",{p_user:target}],["rpc","upt_admin_pending_profiles",undefined]
    ])
   })
  }
 }
}

for(const [scopeLabel,eventField,workplaceField] of [
 ["reusable across events",null,null],
 ["event bulletin",event,null],
 ["workplace briefing",event,workplace],
]){
 test(`Worker knowledge publishing confirms only the new article: ${scopeLabel}`,async()=>{
  const name="platform.ts#createKnowledgeArticle"
  const outcomes=[
   [row=>({data:{id:row.id},error:null}),200,null],
   [()=>({data:null,error:null}),409,"platform_operation_unknown"],
   [()=>({data:{id:task},error:null}),409,"platform_operation_unknown"],
   [row=>({data:{id:row.id}}),409,"platform_operation_unknown"],
   [()=>({data:null,error:{code:"23514"}}),422,"platform_operation_rejected"],
  ]
  for(const [platformInsert,status,code] of outcomes){
   const f=fixture({platformInsert,knowledgeWorkplace:{id:workplace,event_id:event}})
   const params={
    title:"  Staff entrance  ",body:"  Show your crew badge at the desk.  ",
    ...(eventField?{event_id:eventField,category:"  Access  "}:{}),
    ...(workplaceField?{workplace_id:workplaceField,offline_critical:"on"}:{})
   }
   const response=await megaOperationsResponse(request(name,params),f.db,id(name))
   assert.equal(response.status,status)
   const result=await response.json()
   assert.equal(result.refresh,status===200?true:undefined)
   assert.equal(result.code,code??undefined)
   const rows=f.calls.filter(([kind,table])=>kind==="insert"&&table==="knowledge_articles")
   assert.equal(rows.length,1)
   const row=rows[0][2]
   assert.match(row.id,/^[0-9a-f-]{36}$/)
   assert.deepEqual(row,{
    id:row.id,event_id:eventField,workplace_id:workplaceField,category:eventField?"Access":null,
    title:"Staff entrance",body:"Show your crew badge at the desk.",offline_critical:Boolean(workplaceField),
    is_published:true,created_by:user,
   })
   assert.equal(f.calls.filter(([kind,table])=>kind==="from"&&table==="workplaces").length,workplaceField?1:0)
   assert.deepEqual(f.calls.filter(([kind])=>kind==="retry"),[["retry",false]])
  }
 })
}

for(const [operation,rpc,payload] of [
 ["removeOperationalChecklistItem","upt_remove_operational_checklist_item",{p_item:task}],
 ["reopenOperationalChecklistItem","upt_set_operational_checklist_item",{p_item:task,p_complete:false}],
]){
 test('Worker '+operation+' separates database acknowledgement from optional photo cleanup',async()=>{
  const action="uptilldawn.ts#"+operation
  const path=user+"/checklist/"+task+"/"+target+".avif"
  const wrong=user+"/checklist/"+event+"/"+target+".jpg"
  for(const [checklistRow,receipt,removalResult,status,code,write,cleanup] of [
   [{id:task,photo_path:null},success(null),undefined,200,null,true,false],
   [{id:task,photo_path:path},success(null),undefined,200,null,true,true],
   [{id:task,photo_path:path},success(null),success([]),409,"checklist_item_cleanup_unconfirmed",true,true],
   [{id:task,photo_path:path},success(null),success([{name:wrong}]),409,"checklist_item_cleanup_unconfirmed",true,true],
   [{id:task,photo_path:path},success(null),failed("fixture_offline"),409,"checklist_item_cleanup_unconfirmed",true,true],
   [{id:task,photo_path:wrong},success(null),undefined,409,"checklist_item_cleanup_unconfirmed",true,false],
   [{id:task,photo_path:path},failed("23514"),undefined,422,"action_failed",true,false],
   [{id:task,photo_path:path},{data:null},undefined,409,"checklist_item_write_unconfirmed",true,false],
   [{id:target,photo_path:path},success(null),undefined,503,"checklist_item_read_unconfirmed",false,false],
   [null,success(null),undefined,503,"checklist_item_read_unconfirmed",false,false],
  ]){
   const f=fixture({checklistRow,removalResult,rpcResults:{[rpc]:receipt}})
   const response=await megaOperationsResponse(request(action,{item_id:task},{headers:{Cookie:"uptilldawn-language=en"}}),f.db,id(action))
   assert.equal(response.status,status)
   const result=await response.json()
   assert.equal(result.code,code??undefined)
   assert.equal(result.refresh,status===200?true:undefined)
   if(code==="checklist_item_cleanup_unconfirmed")assert.match(result.error,/Do not repeat the change/)
   assert.deepEqual(f.calls.filter(([,name])=>name===rpc),write?[["rpc",rpc,payload]]:[])
   assert.deepEqual(f.calls.filter(([name])=>name==="storage-remove"),cleanup?[["storage-remove","work-media",[path]]]:[])
   if(cleanup)assert.ok(f.calls.findIndex(([,name])=>name===rpc)<f.calls.findIndex(([name])=>name==="storage-remove"))
  }
 })
}

test('leaving a general promotion edit keeps the originating workspace and never confirms a late write',async()=>{
 for(const [name,fields,rpc] of people.slice(0,3)){
  const parent=new AbortController()
  const started=Promise.withResolvers(),reply=Promise.withResolvers()
  const f=fixture()
  const writes=[]
  const db={...f.db,rpc(operation,args){
   if(operation!==rpc)return f.db.rpc(operation,args)
   writes.push(args)
   return {
    retry(enabled){assert.equal(enabled,false);return this},
    abortSignal(signal){started.resolve(signal);return reply.promise},
   }
  }}
  const pending=megaPeopleResponse(request(name,{...fields,return_q:"Fixture assignment"},{signal:parent.signal}),db,id(name))
  const signal=await started.promise
  parent.abort()
  reply.resolve(success(rpc==="upt_admin_create_promotion_task"?receiptRequest:task))
  const response=await pending
  assert.equal(response.status,200)
  const result=new URL((await response.json()).redirect,origin)
  assert.equal(result.pathname,fields.admin_view==="1"?"/admin/management/promotion-tasks":"/portals/administration/promotion-tasks")
  assert.equal(result.searchParams.get("q"),"Fixture assignment")
  assert.equal(result.searchParams.get("action_error"),"unconfirmed")
  assert.equal(result.searchParams.has("saved"),false)
  assert.equal(signal.aborted,true)
  assert.equal(writes.length,1)
 }
})
