import test from "node:test"
import assert from "node:assert/strict"
import {readFileSync} from "node:fs"
import {encode} from "../../lib/migration/wire.ts"
import app from "../src/api/worker.ts"
import {
 nativeInventoryActionIds,nativeInventoryManagerActionIds,nativeInventoryMemberActionIds,
 nativeInventoryActionAllowed,originalInventoryCommand,nativeInventoryActionResponse
} from "../src/api/native-inventory-checklist-actions.ts"

const origin="https://uptilldawn-modern-main.uptilldawn.workers.dev"
const qa="https://npbjrtiolqperdgljnhi.supabase.co"
const actor="aaaabbbb-cccc-4ddd-8eee-000000000001"
const workplace="aaaabbbb-cccc-4ddd-8eee-000000000002"
const item="aaaabbbb-cccc-4ddd-8eee-000000000003"
const issue="aaaabbbb-cccc-4ddd-8eee-000000000004"
const request="aaaabbbb-cccc-4ddd-8eee-000000000005"
const template="aaaabbbb-cccc-4ddd-8eee-000000000006"
const event="aaaabbbb-cccc-4ddd-8eee-000000000007"
const checklist="aaaabbbb-cccc-4ddd-8eee-000000000008"
const id=n=>"lib/actions/uptilldawn.ts#"+n
const cases=[
 ["createInventoryItem",{workplace_id:workplace,name:" Spare cable ",category:" Electric ",quantity:"3",item_kind:"asset"},"upt_create_inventory_item",{p_workplace:workplace,p_name:"Spare cable",p_category:"Electric",p_quantity:3,p_item_kind:"asset"},true],
 ["updateInventoryAssetDetails",{item_id:item,item_kind:"asset",asset_code:" AB123 ",barcode:" 301 ",serial_number:" S-S "},"upt_set_inventory_asset_details",{p_item:item,p_kind:"asset",p_asset_code:"AB123",p_barcode:"301",p_serial_number:"S-S"},true],
 ["reportWorkplaceInventoryCondition",{item_id:item,phase:"opening",condition:"missing",quantity:"2",notes:" Review "},"upt_report_workplace_inventory_condition",{p_item:item,p_phase:"opening",p_condition:"missing",p_quantity:2,p_notes:"Review"},true],
 ["restockInventoryItem",{item_id:item,quantity:"8",notes:" New stock "},"upt_restock_inventory_item",{p_item:item,p_quantity:8,p_notes:"New stock"},true],
 ["issueInventoryItem",{item_id:item,user_id:actor,quantity:"1",notes:" Borrowed "},"upt_issue_inventory",{p_item:item,p_user:actor,p_quantity:1,p_notes:"Borrowed"},true],
 ["decideInventorySettlement",{request_id:request,decision:"rejected",note:" Not complete "},"upt_decide_inventory_settlement",{p_request:request,p_decision:"rejected",p_note:"Not complete"},true],
 ["restoreInventoryQuantity",{item_id:item,condition:"damaged",quantity:"2",notes:" Fixed "},"upt_restore_inventory_quantity",{p_item:item,p_condition:"damaged",p_quantity:2,p_notes:"Fixed"},true],
 ["applyOperationalChecklistTemplate",{template_id:template,event_id:event,workplace_id:workplace},"upt_apply_operational_checklist_template",{p_template:template,p_event:event,p_workplace:workplace},true],
 ["addOperationalChecklistItem",{checklist_id:checklist,label:" Test sockets ",required:"on",requires_photo:"on"},"upt_add_operational_checklist_item",{p_checklist:checklist,p_label:"Test sockets",p_required:true,p_requires_photo:true},true],
 ["closeOperationalChecklist",{checklist_id:checklist},"upt_close_operational_checklist",{p_checklist:checklist},true],
 ["reopenOperationalChecklist",{checklist_id:checklist},"upt_reopen_operational_checklist",{p_checklist:checklist},true],
 ["settleInventoryIssue",{issue_id:issue,condition:"returned",quantity:"3",notes:" Returned to stock "},"upt_settle_inventory_issue",{p_issue:issue,p_condition:"returned",p_quantity:3,p_notes:"Returned to stock"},false],
 ["requestInventorySettlement",{issue_id:issue,condition:"missing",quantity:"1",notes:" Not found "},"upt_request_inventory_settlement",{p_issue:issue,p_condition:"missing",p_quantity:1,p_notes:"Not found"},false],
 ["cancelInventorySettlement",{request_id:request},"upt_cancel_inventory_settlement",{p_request:request},false],
]
const fd=values=>{const f=new FormData();for(const [name,value]of Object.entries(values))f.set(name,value);return f}
function requestPost(key,fields,options={}){
 const body=new FormData()
 body.set("_id",options.actualId??key)
 body.set("_args",options.payload??JSON.stringify(encode(options.args??[fd(fields)],body)))
 return new Request(origin+"/api/migration/actions",{
  method:"POST",signal:options.signal,headers:{
   Origin:options.origin??origin,"Sec-Fetch-Site":options.site??"same-origin",
   "X-UpTillDawn-Action-Hint":key,"Accept-Language":options.locale??"nl",...(options.headers??{})
  },body
 })
}
function fixture({approved=true,blocked=false,role="admin",effectiveRole=role,user=true,error=null,created=checklist,cancelled=null}={}){
 const calls=[]
 const db={auth:{getUser:async()=>({data:{user:user?{id:actor}:null},error:null})},
  rpc:async(name,args)=>{
   calls.push([name,args])
   if(name==="upt_current_profile")return {data:[{approved,account_blocked:blocked,role}],error:null}
   if(name==="upt_current_effective_role")return {data:effectiveRole,error:null}
   return {data:["upt_apply_operational_checklist_template","upt_add_operational_checklist_item",
    "upt_create_inventory_item","upt_issue_inventory","upt_request_inventory_settlement"].includes(name)?created:name==="upt_cancel_inventory_settlement"?cancelled:null,error}
  }}
 return {db,calls}
}
test("14 exact original action IDs and SQL procedure selectors, no collisions",()=>{
 assert.equal(nativeInventoryManagerActionIds.length,11)
 assert.equal(nativeInventoryMemberActionIds.length,3)
 assert.equal(nativeInventoryActionIds.length,14)
 assert.equal(new Set(nativeInventoryActionIds).size,14)
 const registry=readFileSync(new URL("../../lib/migration/original-action-registry.ts",import.meta.url),"utf8")
 const original=readFileSync(new URL("../../lib/actions/uptilldawn.ts",import.meta.url),"utf8")
 assert.deepEqual([...nativeInventoryActionIds].sort(),cases.map(x=>id(x[0])).sort())
 for(const [name,fields,rpc,args,manager]of cases){
  const key=id(name)
  assert.ok(registry.includes('"'+key+'"'),key)
  assert.ok(original.includes("rpc('"+rpc+"'"),"Original RPC renamed: "+name)
  assert.equal(nativeInventoryActionAllowed(key),true)
  assert.deepEqual(originalInventoryCommand(key,fd(fields)),{rpc,args},name)
  assert.equal(nativeInventoryManagerActionIds.includes(key),manager)
 }
 for(const unknown of ["","__proto__","../private","lib/actions/auth.ts#signIn",
  "lib/actions/uptilldawn.ts#removeOperationalChecklistItem",
  "lib/actions/events.ts#closeEvent"])
  assert.equal(nativeInventoryActionAllowed(unknown),false)
})
test("approved manager is required for 11 manager actions; 3 member actions allow approved staff",async()=>{
 for(const [name,fields,rpc,args,manager]of cases){
  const key=id(name),f=fixture({role:manager?"responsible_lead":"staff"})
  const response=await nativeInventoryActionResponse(requestPost(key,fields),f.db,key)
  assert.equal(response.status,200,name)
  assert.deepEqual(await response.json(),{value:encode((name==="updateInventoryAssetDetails"||name==="decideInventorySettlement")?{saved:true}:undefined,new FormData()),refresh:true})
  assert.deepEqual(f.calls,[
   ["upt_current_profile",undefined],
   ...(manager?[["upt_current_effective_role",undefined]]:[]),
   [rpc,args]
  ],name)
  for(const option of [
   {user:false},{approved:false},
   {blocked:true},
   ...(manager?[{role:"staff"},{role:"promotion"}]:[])
  ]){
   const g=fixture(option)
   const denied=await nativeInventoryActionResponse(requestPost(key,fields),g.db,key)
   assert.equal(denied.status,option.user===false?401:422,name)
   assert.equal(g.calls.some(x=>x[0]===rpc),false,"Unauthorized business RPC "+name)
  }
 }
})
test("approved admin, responsible or effective role must match original current-profile logic",async()=>{
 const [name,fields]=cases[0],key=id(name)
 for(const role of ["admin","responsible_lead"]){
  const f=fixture({role:"staff",effectiveRole:role})
  assert.equal((await nativeInventoryActionResponse(requestPost(key,fields),f.db,key)).status,200)
 }
 const f=fixture({role:"admin",effectiveRole:"staff"})
 assert.equal((await nativeInventoryActionResponse(requestPost(key,fields),f.db,key)).status,422)
 const nullBlocked=fixture({blocked:false,role:"admin"})
 assert.equal((await nativeInventoryActionResponse(requestPost(key,fields),nullBlocked.db,key)).status,200)
})
test("invalid fields, forged actions, origins and JSON fail closed without executing any mutation",async()=>{
 const [name,fields]=cases[0],key=id(name)
 for(const [request,status]of [
  [requestPost(key,fields,{origin:"https://attacker.invalid"}),403],
  [requestPost(key,fields,{site:"cross-site"}),403],
  [requestPost(key,fields,{actualId:id(cases[1][0])}),404],
  [requestPost(key,fields,{args:[]}),400],
  [requestPost(key,fields,{payload:"{"}),400]
 ]){
  const f=fixture()
  const response=await nativeInventoryActionResponse(request,f.db,key)
  assert.equal(response.status,status)
  assert.deepEqual(f.calls,[])
 }
 const invalid=[
  [cases[0],{...cases[0][1],quantity:"0"}],
  [cases[0],{...cases[0][1],item_kind:"weapon"}],
  [cases[1],{...cases[1][1],item_id:"../../etc"}],
  [cases[2],{...cases[2][1],condition:"unclear"}],
  [cases[5],{...cases[5][1],note:"x"}],
  [cases[8],{...cases[8][1],label:""}],
  [cases[12],{...cases[12][1],quantity:"100001"}]
 ]
 for(const [[name],values]of invalid){
  const key=id(name),f=fixture()
  assert.equal((await nativeInventoryActionResponse(requestPost(key,values),f.db,key)).status,422,name)
  assert.equal(f.calls.some(x=>x[0]===cases.find(y=>y[0]===name)[2]),false)
 }
})
test("source RPC errors redact DB metadata and do not counterfeit success",async()=>{
 for(const [name,fields]of cases){
  const key=id(name),f=fixture({error:{message:"PRIVATE token do not show",code:"P0001"}})
  const response=await nativeInventoryActionResponse(requestPost(key,fields),f.db,key)
  assert.equal(response.status,422,name)
  assert.deepEqual(await response.json(),{error:"De actie kon niet worden uitgevoerd. Probeer opnieuw.",code:name==="decideInventorySettlement"?"inventory_decision_rejected":"action_failed"})
 }
})
test("deployed Main-QA Worker blocks all 14 before cookie or backend access",async()=>{
 const env={SUPABASE_URL:qa,SUPABASE_ANON_KEY:"sb_publishable_fixture",
  UPT_MIGRATION_ALLOW_WRITES:"false",
  MAIN_AUTH:{fetch:async()=>{throw Error("NO_LEGACY_SOURCE_FORWARD_ALLOWED")}}}
 for(const [name,fields]of cases){
  const response=await app.request(requestPost(id(name),fields),{},env)
  assert.equal(response.status,503,name)
  assert.deepEqual(await response.json(),{error:"migration_writes_disabled"})
 }
})

test("creating checklist content does not confirm a missing or malformed receipt",async()=>{
 for(const [name,fields,rpc] of cases.filter(([key])=>["applyOperationalChecklistTemplate","addOperationalChecklistItem"].includes(key))){
  for(const created of [null,{},false,"00000000-0000-0000-0000-000000000000"]){
   const f=fixture({created})
   const response=await nativeInventoryActionResponse(requestPost(id(name),fields),f.db,id(name))
   assert.equal(response.status,409)
   assert.equal((await response.json()).code,"checklist_creation_unconfirmed")
   assert.equal(f.calls.filter(([label])=>label===rpc).length,1)
  }
 }
})

test("an ambiguous stock movement or return request is not repeated or reported as saved",async()=>{
 const copy={nl:/inventaris/,fr:/inventaire/,en:/inventory/,de:/Bestand/}
 for(const [name,fields,rpc] of [cases[0],cases[4],cases[12]]){
  const key=id(name)
  for(const [locale,pattern] of Object.entries(copy)){
   const f=fixture({created:locale==='de'?'00000000-0000-0000-0000-000000000000':locale==='en'?{id:item}:null})
   const response=await nativeInventoryActionResponse(requestPost(key,fields,{locale}),f.db,key)
   assert.equal(response.status,409)
   assert.equal(response.headers.get('Cache-Control'),'private, no-store')
   const body=await response.json()
   assert.equal(body.code,'inventory_write_unconfirmed')
   assert.match(body.error,pattern)
   assert.equal('refresh' in body,false)
   assert.equal(f.calls.filter(([label])=>label===rpc).length,1)
  }
 }
})

test('native checklist lifecycle localizes uncertain responses without refreshing or replaying',async()=>{
 const copy={nl:'De checkliststatus',fr:'Le statut',en:'Checklist status',de:'Der Status'}
 for(const [name,rpc] of [['closeOperationalChecklist','upt_close_operational_checklist'],
  ['reopenOperationalChecklist','upt_reopen_operational_checklist']])for(const [locale,phrase] of Object.entries(copy)){
  const f=fixture()
  const db={...f.db,rpc:async(method,args)=>{
   if(method!==rpc)return f.db.rpc(method,args)
   f.calls.push([method,args])
   return {data:{success:true},error:null}
  }}
  const res=await nativeInventoryActionResponse(requestPost(id(name),{checklist_id:checklist},{locale}),db,id(name))
  assert.equal(res.status,409)
  assert.match(res.headers.get('cache-control'),/no-store/)
  const body=await res.json()
  assert.equal(body.code,'checklist_lifecycle_unconfirmed')
  assert.ok(body.error.startsWith(phrase),locale)
  assert.equal(body.refresh,undefined)
  assert.deepEqual(f.calls.filter(([method])=>method===rpc),[[rpc,{p_checklist:checklist}]])
 }
})

test('void inventory mutations require confirmation without retrying a movement',async()=>{
 for(const [name,fields,rpc,args,manager] of [cases[1],cases[2],cases[3],cases[5],cases[6],cases[11],cases[13]]){
  const key=id(name)
  for(const [cancelled,error,status] of [[[],null,409],[false,null,409],[item,null,409],[null,{code:'NETWORK_ERROR'},409],[null,{code:'P0001'},422],[null,null,200]]){
   const f=fixture({role:manager?'responsible_lead':'staff',cancelled,error})
   let dispatched=0
   const db={...f.db,rpc(label,values){
    if(label!==rpc)return f.db.rpc(label,values)
    dispatched++
    assert.deepEqual(values,args)
    return {
     retry(enabled){
      assert.equal(enabled,false)
      return {async abortSignal(signal){
       assert.equal(signal.aborted,false)
       return {data:cancelled,error}
      }}
     },
     // Unprotected action adapters can silently confirm a malformed result.
     then(resolve){return Promise.resolve({data:cancelled,error}).then(resolve)}
    }
   }}
   const response=await nativeInventoryActionResponse(requestPost(key,fields,{locale:'en'}),db,key)
   assert.equal(response.status,status,name)
   const payload=await response.json()
   assert.equal(payload.refresh,status===200?true:undefined)
   if(status===409)assert.equal(payload.code,'inventory_write_unconfirmed')
   assert.equal(dispatched,1)
  }
 }
})

test('a disconnected stock correction aborts its write and never publishes a late success',async()=>{
 const [name,fields,rpc]=cases[6], key=id(name), controller=new AbortController(), f=fixture()
 let dispatches=0, release, writeSignal
 const db={...f.db,rpc(label,args){
  if(label!==rpc)return f.db.rpc(label,args)
  dispatches++
  return {retry:enabled=>({abortSignal:signal=>{
   assert.equal(enabled,false)
   writeSignal=signal
   const late=new Promise(resolve=>{release=resolve})
   queueMicrotask(()=>controller.abort())
   return late
  }})}
 }}
 const response=await nativeInventoryActionResponse(requestPost(key,fields,{signal:controller.signal}),db,key)
 assert.equal(response.status,409)
 assert.equal(writeSignal.aborted,true)
 assert.equal(dispatches,1)
 release({data:null,error:null})
 assert.equal((await response.json()).refresh,undefined)
})

test('creating a checklist item or applying a template aborts without accepting an unconfirmed save',async()=>{
 for(const [name,fields,rpc] of cases.filter(([key])=>['applyOperationalChecklistTemplate','addOperationalChecklistItem'].includes(key))){
  const target=id(name),f=fixture(),controller=new AbortController()
  const started=Promise.withResolvers(),pendingWrite=Promise.withResolvers()
  let calls=0,mode='missing-error',transportSignal
  const db={...f.db,rpc(label,values){
   if(label!==rpc)return f.db.rpc(label,values)
   calls++
   const q={retry(enabled){assert.equal(enabled,false);return q},abortSignal(signal){transportSignal=signal;return q},
    then(resolve,reject){
     if(mode==='missing-error')return Promise.resolve({data:checklist}).then(resolve,reject)
     started.resolve(transportSignal)
     return pendingWrite.promise.then(resolve,reject)
    }}
   return q
  }}
  const unconfirmed=await nativeInventoryActionResponse(requestPost(target,fields),db,target)
  assert.equal(unconfirmed.status,409)
  assert.equal((await unconfirmed.json()).code,'checklist_creation_unconfirmed')
  assert.equal(calls,1)
  mode='delayed'
  const response=nativeInventoryActionResponse(requestPost(target,fields,{signal:controller.signal}),db,target)
  const signal=await started.promise
  assert.ok(signal instanceof AbortSignal)
  controller.abort()
  const cancelled=await response
  assert.equal(cancelled.status,409)
  assert.equal((await cancelled.json()).code,'checklist_creation_unconfirmed')
  assert.equal(signal.aborted,true)
  pendingWrite.resolve({data:checklist,error:null})
  assert.equal(calls,2,'each attempted operation dispatches once')
 }
})

test("cancelled inventory profile or manager-role checks release the request without writing or replay",async()=>{
 const [name,fields]=cases[0],key=id(name)
 for(const read of ["upt_current_profile","upt_current_effective_role"]){
  const f=fixture(),realRpc=f.db.rpc,controller=new AbortController()
  let signal,release,started
  const received=new Promise(resolve=>{started=resolve})
  f.db.rpc=(operation,args)=>{
   if(operation!==read)return realRpc(operation,args)
   f.calls.push([operation,args])
   const stalled=new Promise(resolve=>{release=resolve})
   const query={then:stalled.then.bind(stalled),abortSignal(next){signal=next;return query}}
   started()
   return query
  }
  const action=nativeInventoryActionResponse(requestPost(key,fields,{signal:controller.signal}),f.db,key)
  await received
  controller.abort()
  const res=await Promise.race([action,new Promise(resolve=>setTimeout(()=>resolve(null),250))])
  release({data:read==="upt_current_profile"?[{approved:true,account_blocked:false,role:"admin"}]:"admin",error:null})
  await action
  assert.equal(res?.status,503,read+" should release promptly")
  assert.equal(signal?.aborted,true)
  assert.deepEqual(f.calls.map(x=>x[0]),read==="upt_current_profile"?["upt_current_profile"]:["upt_current_profile","upt_current_effective_role"])
 }
})

test('Inventory manager sees an unavailable state when the effective role read has no authoritative result',async()=>{
 for(const evidence of [
  {data:null,error:null},{data:'',error:null},{data:'  ',error:null},{data:['admin'],error:null},{data:'admin',error:{code:'timeout'}},
 ]){
  for(const name of ['restockInventoryItem','closeOperationalChecklist']){
   const [,fields,rpc]=cases.find(entry=>entry[0]===name),key=id(name)
   const f=fixture(),original=f.db.rpc
   f.db.rpc=(name,args)=>{
    if(name!=='upt_current_effective_role')return original(name,args)
    f.calls.push([name,args])
    return Promise.resolve(evidence)
   }
   const response=await nativeInventoryActionResponse(requestPost(key,fields),f.db,key)
   assert.equal(response.status,503)
   assert.equal((await response.json()).code,'access_unavailable')
   assert.equal(f.calls.some(([name])=>name===rpc),false)
  }
 }
})

test('Inventory actions differentiate blocked profiles from temporarily unreadable approval',async()=>{
 for(const evidence of [
  {data:null,error:{code:'timeout'}},
  {data:null,error:null},
  {data:[{approved:true,account_blocked:false},{approved:false,account_blocked:true}],error:null},
  {data:[{approved:'true',account_blocked:false}],error:null},
  {data:[{approved:true}],error:null},
 ]){
  for(const name of ['restockInventoryItem','requestInventorySettlement']){
   const [,fields,rpc]=cases.find(entry=>entry[0]===name),key=id(name)
   const f=fixture(),original=f.db.rpc
   f.db.rpc=(name,args)=>{
    if(name!=='upt_current_profile')return original(name,args)
    f.calls.push([name,args])
    return Promise.resolve(evidence)
   }
   const response=await nativeInventoryActionResponse(requestPost(key,fields),f.db,key)
   assert.equal(response.status,503)
   assert.equal((await response.json()).code,'access_unavailable')
   assert.equal(f.calls.some(([name])=>name===rpc),false)
  }
 }
})

test("Worker inventory rejects ambiguous controls and non-integer quantity notation before writing",async()=>{
 const operations=[
  ["createInventoryItem","category"],["updateInventoryAssetDetails","asset_code"],
  ["reportWorkplaceInventoryCondition","condition"],["restockInventoryItem","quantity"],
  ["issueInventoryItem","user_id"],["settleInventoryIssue","notes"],
  ["requestInventorySettlement","condition"],["cancelInventorySettlement","request_id"],
  ["decideInventorySettlement","note"],["restoreInventoryQuantity","item_id"],
 ]
 for(const [name,field] of operations){
  const [,fields,rpc]=cases.find(entry=>entry[0]===name),key=id(name)
  for(const kind of ["file","duplicate"]){
   const data=fd(fields)
   if(kind==="file")data.set(field,new File(["Label"],"label.txt"))
   else{data.set(field,data.get(field)??"First");data.append(field,"Second")}
   const f=fixture()
   assert.equal((await nativeInventoryActionResponse(requestPost(key,{}, {args:[data]}),f.db,key)).status,422,name+" "+kind)
   assert.equal(f.calls.some(([called])=>called===rpc),false)
  }
 }
 const key=id("restockInventoryItem")
 for(const quantity of ["1e4","0x10","1.0","+1","0","100001",""]){
  const f=fixture()
  assert.equal((await nativeInventoryActionResponse(requestPost(key,{item_id:item,quantity}),f.db,key)).status,422,quantity)
  assert.equal(f.calls.some(([called])=>called==="upt_restock_inventory_item"),false)
 }
})

test("template and item controls reject repeated values and non-checkbox selections before writing",async()=>{
 for(const [name,edit] of [
  ["applyOperationalChecklistTemplate",f=>f.append("template_id",template)],
  ["applyOperationalChecklistTemplate",f=>f.set("event_id",new File(["event"],"event.txt"))],
  ["addOperationalChecklistItem",f=>f.append("label","another label")],
  ["addOperationalChecklistItem",f=>f.append("required","off")],
  ["addOperationalChecklistItem",f=>f.set("requires_photo","yes")],
 ]){
  const [,fields,rpc,args]=cases.find(x=>x[0]===name),key=id(name)
  const bad=fd(fields);edit(bad)
  const f=fixture()
  const rejected=await nativeInventoryActionResponse(requestPost(key,fields,{args:[bad]}),f.db,key)
  assert.equal(rejected.status,422,name)
  assert.ok(!f.calls.some(([method])=>method===rpc))
  const corrected=await nativeInventoryActionResponse(requestPost(key,fields),f.db,key)
  assert.equal(corrected.status,200,name)
  assert.deepEqual(f.calls.filter(([method])=>method===rpc),[[rpc,args]])
 }
})

test('unset stock kind defaults to consumable and settlement approval does not invent an optional note',async()=>{
 const f=fixture()
 const stock=id('createInventoryItem')
 const create=await nativeInventoryActionResponse(requestPost(stock,{
  workplace_id:workplace,name:'  Cup sleeves  ',quantity:'12',
 }),f.db,stock)
 assert.equal(create.status,200)
 assert.equal((await create.json()).refresh,true)
 assert.deepEqual(f.calls.at(-1),['upt_create_inventory_item',{
  p_workplace:workplace,p_name:'Cup sleeves',p_category:undefined,p_quantity:12,p_item_kind:'consumable',
 }])
 const decision=id('decideInventorySettlement')
 for(const fields of [{request_id:request,decision:'rejected'},{request_id:request,decision:'rejected',note:'  no  '}]){
  const reject=await nativeInventoryActionResponse(requestPost(decision,fields),f.db,decision)
  assert.equal(reject.status,422)
  assert.equal((await reject.json()).code,'inventory_decision_note')
 }
 assert.equal(f.calls.some(([name])=>name==='upt_decide_inventory_settlement'),false)
 const approved=await nativeInventoryActionResponse(requestPost(decision,{
  request_id:request,decision:'approved',note:'   ',
 }),f.db,decision)
 assert.equal(approved.status,200)
 assert.equal((await approved.json()).refresh,true)
 assert.deepEqual(f.calls.filter(([name])=>name==='upt_decide_inventory_settlement'),[
  ['upt_decide_inventory_settlement',{p_request:request,p_decision:'approved'}],
 ])
})

test('incomplete stock forms return an actionable response without performing the previous action',async()=>{
 const inventory=id('restockInventoryItem'),f=fixture()
 const headers={Origin:origin,'Sec-Fetch-Site':'same-origin'}
 const build=(body,contentType)=>new Request(origin+'/api/migration/actions',{method:'POST',
  headers:{...headers,...(contentType?{'Content-Type':contentType}:{})},body})
 const lost=new FormData()
 lost.set('_id',inventory)
 for(const [req,status,code] of [
  [build(),415,'invalid_content_type'],
  [build('interrupted body','multipart/form-data; boundary=fixture'),413,'invalid_form'],
  [requestPost(inventory,{item_id:item,quantity:'2',notes:'x'.repeat(65_536)}),413,'invalid_form'],
  [build(lost),413,'invalid_arguments'],
 ]){
  const response=await nativeInventoryActionResponse(req,f.db,inventory)
  assert.equal(response.status,status)
  assert.equal((await response.json()).code,code)
 }
 assert.deepEqual(f.calls,[])
})

test('operational checklist setup saves each combination of optional, required and photo evidence independently',async()=>{
 const apply=id('applyOperationalChecklistTemplate')
 const add=id('addOperationalChecklistItem')
 const f=fixture({role:'responsible_lead'})
 const templateResponse=await nativeInventoryActionResponse(requestPost(apply,{
  template_id:template,event_id:event,workplace_id:workplace,
 }),f.db,apply)
 assert.equal(templateResponse.status,200)
 assert.equal((await templateResponse.json()).refresh,true)
 const rows=[
  ['  Optionele spullen klaarleggen  ',false,false],
  [' Stopcontacten controleren ',true,false],
  [' Foto na de opbouw ',false,true],
  ['x'.repeat(300),true,true],
 ]
 for(const [label,required,photo] of rows){
  const res=await nativeInventoryActionResponse(requestPost(add,{
   checklist_id:checklist,label,...(required?{required:'on'}:{}),...(photo?{requires_photo:'on'}:{}),
  }),f.db,add)
  assert.equal(res.status,200,label)
  assert.equal((await res.json()).refresh,true)
 }
 assert.deepEqual(f.calls.filter(([name])=>name.includes('checklist')),[
  ['upt_apply_operational_checklist_template',{p_template:template,p_event:event,p_workplace:workplace}],
  ...rows.map(([label,required,photo])=>['upt_add_operational_checklist_item',{
   p_checklist:checklist,p_label:label.trim(),p_required:required,p_requires_photo:photo,
  }]),
 ])
})

test('incomplete or overlong checklist setup is never written and can be corrected explicitly',async()=>{
 const add=id('addOperationalChecklistItem'),apply=id('applyOperationalChecklistTemplate')
 const f=fixture()
 for(const [action,values] of [
  [add,{checklist_id:checklist,label:'   '}],
  [add,{checklist_id:checklist,label:'x'.repeat(301)}],
  [add,{label:'Klaarzetten'}],
  [apply,{template_id:template,event_id:event}],
  [apply,{template_id:template,workplace_id:workplace}],
  [apply,{event_id:event,workplace_id:workplace}],
 ]){
  const response=await nativeInventoryActionResponse(requestPost(action,values),f.db,action)
  assert.equal(response.status,422)
  assert.equal((await response.json()).code,'action_failed')
 }
 assert.deepEqual(f.calls.filter(([name])=>name.includes('checklist')),[])
 const ok=await nativeInventoryActionResponse(requestPost(add,{checklist_id:checklist,label:'Klaarzetten'}),f.db,add)
 assert.equal(ok.status,200)
 assert.deepEqual(f.calls.filter(([name])=>name.includes('checklist')),[
  ['upt_add_operational_checklist_item',{p_checklist:checklist,p_label:'Klaarzetten',p_required:false,p_requires_photo:false}],
 ])
})

test('unavailable checklist transitions report only the requested change as uncertain and permit a fresh submit',async()=>{
 for(const [name,rpc] of [['closeOperationalChecklist','upt_close_operational_checklist'],
  ['reopenOperationalChecklist','upt_reopen_operational_checklist']]){
  const f=fixture()
  let disconnected=true
  const db={...f.db,rpc:async(method,args)=>{
   if(method!==rpc)return f.db.rpc(method,args)
   f.calls.push([method,args])
   if(disconnected)throw new TypeError('Fixture connection lost')
   return {data:null,error:null}
  }}
  const action=id(name)
  const submit=()=>nativeInventoryActionResponse(requestPost(action,{checklist_id:checklist},{locale:'en'}),db,action)
  const lost=await submit()
  assert.equal(lost.status,409)
  assert.equal((await lost.json()).code,'checklist_lifecycle_unconfirmed')
  assert.equal(f.calls.filter(([method])=>method===rpc).length,1)
  disconnected=false
  const corrected=await submit()
  assert.equal(corrected.status,200)
  assert.equal((await corrected.json()).refresh,true)
  assert.deepEqual(f.calls.filter(([method])=>method.includes('operational_checklist')),[
   [rpc,{p_checklist:checklist}],[rpc,{p_checklist:checklist}],
  ])
 }
})

test('Worker distinguishes opening and closing stock reports from requests to return borrowed equipment',async()=>{
 for(const phase of ['opening','closing']){
  for(const condition of ['damaged','missing']){
   for(const [quantity,notes] of [[' 1 ','   '],['100000','  Fictieve controle  ']]){
    const fields={item_id:item,phase,condition,quantity,notes}
    const command={p_item:item,p_phase:phase,p_condition:condition,p_quantity:Number(quantity),p_notes:notes.trim()||undefined}
    const rpc='upt_report_workplace_inventory_condition',key=id('reportWorkplaceInventoryCondition')
    const result=fixture({role:'responsible_lead'})
    const response=await nativeInventoryActionResponse(requestPost(key,fields),result.db,key)
    assert.equal(response.status,200)
    assert.equal((await response.json()).refresh,true)
    assert.deepEqual(result.calls.filter(([name])=>name===rpc),[[rpc,command]])
    assert.ok(!result.calls.some(([name])=>name==='upt_request_inventory_settlement'))
   }
  }
 }
 for(const condition of ['returned','damaged','missing']){
  for(const quantity of ['1','100000']){
   const fields={issue_id:issue,condition,quantity,notes:'  Fictional item inspection  '}
   const wire={p_issue:issue,p_condition:condition,p_quantity:Number(quantity),p_notes:'Fictional item inspection'}
   for(const [name,rpc,isRequest] of [
    ['settleInventoryIssue','upt_settle_inventory_issue',false],
    ['requestInventorySettlement','upt_request_inventory_settlement',true],
   ]){
    const f=fixture({role:'staff',created:request})
    const key=id(name)
    const result=await nativeInventoryActionResponse(requestPost(key,fields),f.db,key)
    assert.equal(result.status,200)
    assert.equal((await result.json()).refresh,true)
    assert.deepEqual(f.calls.filter(([method])=>method===rpc),[[rpc,wire]])
    assert.ok(!f.calls.some(([method])=>method===(isRequest?'upt_settle_inventory_issue':'upt_request_inventory_settlement')))
   }
  }
 }
})

test('inventory recovery prefers the current UI language and does not create another movement during an uncertain response',async()=>{
 const expected={
  fr:/Vérifiez l’inventaire/,
  de:/Prüfe den Bestand/,
  en:/Check the inventory/,
  nl:/Controleer de inventaris/,
 }
 const key=id('requestInventorySettlement'),rpc='upt_request_inventory_settlement'
 const fields={issue_id:issue,condition:'returned',quantity:'1'}
 for(const [cookie,header,locale] of [
  ['preferences=day; uptilldawn-language=fr','en','fr'],
  ['uptilldawn-language=de','nl','de'],
  ['uptilldawn-language=unknown','en','en'],
  ['','sv','nl'],
 ]){
  const f=fixture({role:'staff',created:null})
  const response=await nativeInventoryActionResponse(requestPost(key,fields,{locale:header,headers:cookie?{Cookie:cookie}:{}}),f.db,key)
  assert.equal(response.status,409)
  assert.equal(response.headers.get('cache-control'),'private, no-store')
  const body=await response.json()
  assert.equal(body.code,'inventory_write_unconfirmed')
  assert.match(body.error,expected[locale])
  assert.equal(body.refresh,undefined)
  assert.deepEqual(f.calls.filter(([name])=>name===rpc),[[rpc,{p_issue:issue,p_condition:'returned',p_quantity:1,p_notes:undefined}]])
 }
})

for(const [name,fields,rpc,args] of [
 ["createInventoryItem",
  {workplace_id:workplace,name:" Transport case ",quantity:"1",item_kind:"asset"},
  "upt_create_inventory_item",{p_workplace:workplace,p_name:"Transport case",p_category:undefined,p_quantity:1,p_item_kind:"asset"}],
 ["issueInventoryItem",
  {item_id:item,user_id:actor,quantity:"100000",notes:" Handover stock "},
  "upt_issue_inventory",{p_item:item,p_user:actor,p_quantity:100000,p_notes:"Handover stock"}],
 ["requestInventorySettlement",
  {issue_id:issue,condition:"returned",quantity:"1",notes:" "},
  "upt_request_inventory_settlement",{p_issue:issue,p_condition:"returned",p_quantity:1,p_notes:undefined}],
]){
 test('Worker '+name+' distinguishes definite rejection from an unconfirmed new movement',async()=>{
  for(const [ack,status,code] of [
   [{data:checklist,error:null},200,null],
   [{data:'00000000-0000-0000-0000-000000000000',error:null},409,'inventory_write_unconfirmed'],
   [{data:checklist},409,'inventory_write_unconfirmed'],
   [{data:{id:checklist},error:null},409,'inventory_write_unconfirmed'],
   [{data:null,error:{code:'23514'}},422,'action_failed'],
   [{data:null,error:{code:'503'}},409,'inventory_write_unconfirmed'],
  ]){
   const f=fixture({role:name==="requestInventorySettlement"?"staff":"responsible_lead"}),key=id(name)
   const calls=[]
   const db={...f.db,rpc(called,values){
    if(called!==rpc)return f.db.rpc(called,values)
    calls.push(values)
    return {
     retry(enabled){assert.equal(enabled,false);return this},
     abortSignal(signal){assert.ok(signal instanceof AbortSignal);return Promise.resolve(ack)},
    }
   }}
   const response=await nativeInventoryActionResponse(requestPost(key,fields,{locale:'fr'}),db,key)
   assert.equal(response.status,status)
   const result=await response.json()
   assert.equal(result.code,code??undefined)
   assert.equal(result.refresh,status===200?true:undefined)
   if(status===409)assert.match(result.error,/Vérifiez l’inventaire/)
   assert.deepEqual(calls,[args])
  }
 })
}
