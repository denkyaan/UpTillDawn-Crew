import test from "node:test"
import assert from "node:assert/strict"
import {readFileSync} from "node:fs"
import {encode} from "../../lib/migration/wire.ts"
import app from "../src/api/worker.ts"
import {nativeWaveNineActionIds,nativeWaveNineAllowed,nativeWaveNineResponse} from "../src/api/native-wave-nine-safe-actions.ts"

const origin="https://uptilldawn-modern-main.uptilldawn.workers.dev"
const user="aaaabbbb-cccc-4ddd-8eee-000000000001"
const target="aaaabbbb-cccc-4ddd-8eee-000000000002"
const event="aaaabbbb-cccc-4ddd-8eee-000000000003"
const workplace="aaaabbbb-cccc-4ddd-8eee-000000000004"
const item="aaaabbbb-cccc-4ddd-8eee-000000000005"
const cases=[
 ["uptilldawn.ts#createInventoryTextEntry",{event_id:event,workplace_id:workplace,title:"Inventaris",content:"6 kisten"}],
 ["uptilldawn.ts#createPriceListTextEntry",{event_id:event,workplace_id:workplace,workplace_name:"Bar",price_list_text:"Water 2 EUR"}],
 ["uptilldawn.ts#completeOperationalChecklistItem",{item_id:item}],
 ["personnel.ts#deletePersonnel",{user_id:target}]
]
function post(name,fields={},opts={}){
 const original="lib/actions/"+name
 const fd=new FormData()
 for(const [key,value] of Object.entries(fields))fd.append(key,value)
 const form=new FormData()
 form.set("_id",opts.actualId??original)
 form.set("_args",JSON.stringify(encode([fd],form)))
 return new Request(origin+"/api/migration/actions",{
  method:"POST",headers:{Origin:opts.origin??origin,"Sec-Fetch-Site":"same-origin",
   "X-UpTillDawn-Action-Hint":original},body:form,signal:opts.signal
 })
}
function fixture({admin=true,role="admin",approved=true,rpcError=null,uploadError=null,checklistRow,workplaceRead,photoUpload,checklistWrite}={}){
 const calls=[]
 const actor={id:user,role,approved,account_blocked:false,is_owner:false,effective_role:role}
 const table=name=>{
  let signal
  const q={
   select:()=>q,eq:()=>q,in:()=>q,retry:()=>q,abortSignal:active=>{signal=active;return q},is:()=>q,
   single:async()=>workplaceRead?workplaceRead(signal):({data:{event_id:event,is_active:true},error:null}),
   maybeSingle:async()=>{
    if(name==="checklist_items"){
     const path=calls.find(entry=>entry[0]==="upload")?.[2]
     return {data:checklistRow?.(path)??null,error:null}
    }
    return {data:{id:target,profile_photo_url:"photo.jpg"},error:null}
   },
   then:(accept,reject)=>Promise.resolve({
    data:name==="work_attachments"?[{storage_path:"work-photo.jpg"}]:[],error:null
   }).then(accept,reject)
  }
  return q
 }
 const db={
  auth:{getUser:async()=>({data:{user:{id:user}},error:null})},
  rpc:(name,args)=>{calls.push(["rpc",name,args])
   if(name==="upt_admin_profiles")return table("profiles")
   if(name==="upt_current_session_context")return {data:[actor],error:null}
   if(name==="upt_is_admin")return {data:admin,error:null}
   if(name==="upt_create_event_document")return {
    retry(enabled){assert.equal(enabled,false);return this},
    abortSignal(signal){assert.equal(signal.aborted,false);return Promise.resolve({data:rpcError?null:item,error:rpcError})}
   }
   if(name==="upt_set_operational_checklist_item")return {
    retry(enabled){assert.equal(enabled,false);return this},
    abortSignal(signal){assert.equal(signal.aborted,false);return checklistWrite?checklistWrite(signal):Promise.resolve({data:null,error:rpcError})}
   }
   return {data:null,error:rpcError}
  },
  from:name=>{calls.push(["from",name]);return table(name)},
  storage:{from:bucket=>({
   upload:async(path,blob,opts)=>{calls.push(["upload",bucket,path,blob.size,opts]);return photoUpload?photoUpload():{data:uploadError?null:{id:item,path,fullPath:bucket+'/'+path},error:uploadError}},
   remove:async(paths)=>{calls.push(["remove",bucket,paths]);return {error:null}}
  })}
 }
 return {db,calls}
}
test("all four ninth-wave source actions are exact, unique and registered",()=>{
 assert.equal(nativeWaveNineActionIds.length,4)
 assert.equal(new Set(nativeWaveNineActionIds).size,4)
 assert.deepEqual(nativeWaveNineActionIds.toSorted(),cases.map(([name])=>"lib/actions/"+name).toSorted())
 const registry=readFileSync(new URL("../../lib/migration/original-action-registry.ts",import.meta.url),"utf8")
 for(const [name] of cases){
  const id="lib/actions/"+name
  assert.equal(nativeWaveNineAllowed(id),true)
  assert.ok(registry.includes('"'+id+'"'))
  const original=readFileSync(new URL("../../lib/actions/"+name.split("#")[0],import.meta.url),"utf8")
  assert.ok(original.includes("function "+name.split("#")[1]+"("))
 }
})
test("signed admin creates original document metadata and matching text blob",async()=>{
 for(const [name,fields] of cases.slice(0,2)){
  const f=fixture()
  const r=await nativeWaveNineResponse(post(name,fields),f.db,"lib/actions/"+name)
  assert.equal(r.status,200,name)
  const upload=f.calls.find(c=>c[0]==="upload")
  const rpc=f.calls.find(c=>c[0]==="rpc"&&c[1]==="upt_create_event_document")
  assert.ok(upload&&rpc)
  assert.equal(upload[1],"work-media")
  assert.equal(upload[3],new TextEncoder().encode(fields.content||fields.price_list_text).byteLength)
  assert.equal(rpc[2].p_storage_path,upload[2])
  assert.equal(rpc[2].p_offline_critical,true)
  assert.equal(rpc[2].p_title,name.includes("PriceList")?"Prijslijst · Bar":"Inventaris")
  assert.ok(f.calls.some(c=>c[1]==="upt_is_admin"))
 }
})
test("checklist permits approved staff, with and without a valid PNG",async()=>{
 const name=cases[2][0],id="lib/actions/"+name
 let f=fixture({admin:false,role:"staff"})
 let r=await nativeWaveNineResponse(post(name,cases[2][1]),f.db,id)
 assert.equal(r.status,200)
 assert.equal(f.calls.find(x=>x[1]==="upt_set_operational_checklist_item")[2].p_photo_path,undefined)
 const png=new File([new Uint8Array([137,80,78,71,13,10,26,10,0,0,0,0])],"check.png",{type:"image/png"})
 f=fixture({admin:false,role:"staff"})
 r=await nativeWaveNineResponse(post(name,{item_id:item,photo:png}),f.db,id)
 assert.equal(r.status,200)
 const upload=f.calls.find(x=>x[0]==="upload")
 assert.ok(upload[2].includes("/checklist/"+item+"/"))
 assert.equal(f.calls.find(x=>x[1]==="upt_set_operational_checklist_item")[2].p_photo_path,upload[2])
})
test("invalid origin, mismatched IDs, denied role and self-deletion never mutate",async()=>{
 const id="lib/actions/uptilldawn.ts#createInventoryTextEntry"
 for(const opts of [{origin:"https://attacker.invalid"},{actualId:"lib/actions/personnel.ts#deletePersonnel"}]){
  const f=fixture()
  const r=await nativeWaveNineResponse(post(cases[0][0],cases[0][1],opts),f.db,id)
  assert.equal(r.status,opts.origin?403:404)
  assert.equal(f.calls.length,0)
 }
 for(const [name,fields] of [...cases.slice(0,2),cases[3]]){
  const f=fixture({admin:false})
  const r=await nativeWaveNineResponse(post(name,fields),f.db,"lib/actions/"+name)
  assert.equal(r.status,422)
  assert.equal(f.calls.some(x=>["upload","remove"].includes(x[0])||x[1]==="upt_admin_set_account"),false)
 }
 const f=fixture()
 const own=await nativeWaveNineResponse(post("personnel.ts#deletePersonnel",{user_id:user}),f.db,
  "lib/actions/personnel.ts#deletePersonnel")
 assert.equal(own.status,422)
 assert.equal(f.calls.some(x=>x[0]==="remove"),false)
})
test("unconfirmed document and checklist writes preserve uploaded media",async()=>{
 for(const [name,fields] of cases.slice(0,2)){
  const f=fixture({rpcError:{code:"TEST_REJECT"}})
  const r=await nativeWaveNineResponse(post(name,fields),f.db,"lib/actions/"+name)
  assert.equal(r.status,409)
  assert.equal((await r.json()).code,"document_unconfirmed")
  assert.equal(f.calls.some(x=>x[0]==="remove"),false)
 }
 const png=new File([new Uint8Array([137,80,78,71,13,10,26,10,0,0])],"ok.png",{type:"image/png"})
 const f=fixture({role:"staff",admin:false,rpcError:{code:"TEST_REJECT"}})
 const r=await nativeWaveNineResponse(post(cases[2][0],{item_id:item,photo:png}),f.db,
  "lib/actions/uptilldawn.ts#completeOperationalChecklistItem")
 assert.equal(r.status,409)
 assert.equal((await r.json()).code,"checklist_completion_unknown")
 assert.equal(f.calls.some(x=>x[0]==="remove"),false)
})
test("checklist recovery binds the signed item, finisher and unique photo before showing success",async()=>{
 const png=new File([new Uint8Array([137,80,78,71,13,10,26,10,0,0,0,0])],"ok.png",{type:"image/png"})
 const correct=path=>({id:item,completed_by:user,completed_at:"2035-02-01T10:00:00Z",photo_path:path})
 const wrong=path=>({...correct(path),completed_by:target})
 for(const [rpcError,checklistRow,status,cleanup] of [
  [{code:"FETCH_ERROR"},correct,200,false],
  [{code:"FETCH_ERROR"},wrong,409,false],
  [{code:"P0001"},correct,422,true],
 ]){
  const f=fixture({role:"staff",admin:false,rpcError,checklistRow})
  const result=await nativeWaveNineResponse(post(cases[2][0],{item_id:item,photo:png}),f.db,
   "lib/actions/uptilldawn.ts#completeOperationalChecklistItem")
  assert.equal(result.status,status)
  assert.equal(f.calls.filter(x=>x[0]==="rpc"&&x[1]==="upt_set_operational_checklist_item").length,1)
  assert.equal(f.calls.some(x=>x[0]==="remove"),cleanup)
 }
})
test("personnel deletion uses the signed profile RPC and never removes media if account deletion fails",async()=>{
 const [name,fields]=cases[3],id="lib/actions/"+name
 for(const rpcError of [null,{code:"PROTECTED_ACCOUNT"}]){
  const f=fixture({rpcError})
  const r=await nativeWaveNineResponse(post(name,fields),f.db,id)
  assert.equal(r.status,rpcError?422:200)
  assert.ok(f.calls.some(x=>x[0]==="rpc"&&x[1]==="upt_admin_profiles"))
  assert.ok(!f.calls.some(x=>x[0]==="from"&&x[1]==="profiles"))
  const removal=f.calls.findIndex(x=>x[0]==="remove")
  const deletion=f.calls.findIndex(x=>x[0]==="rpc"&&x[1]==="upt_admin_set_account")
  assert.ok(deletion>=0)
  if(rpcError)assert.equal(removal,-1)
  else assert.ok(removal>deletion)
 }
})
test("public deployed Worker rejects all four actions before any backend call",async()=>{
 const env={SUPABASE_URL:"https://npbjrtiolqperdgljnhi.supabase.co",
  SUPABASE_ANON_KEY:"sb_publishable_fixture",UPT_MIGRATION_ALLOW_WRITES:"false",
  MAIN_AUTH:{fetch:async()=>{throw Error("UNEXPECTED_FORWARD")}}}
 for(const [name,fields] of cases){
  const res=await app.request(post(name,fields),{},env)
  assert.equal(res.status,503,name)
  assert.deepEqual(await res.json(),{error:"migration_writes_disabled"})
 }
})
test('a typed price list also saves when its valid workplace label uses all 200 units',async()=>{
 const [name,fields]=cases[1]
 const f=fixture()
 const response=await nativeWaveNineResponse(post(name,{...fields,workplace_name:'A'.repeat(187)+'🌙'+'B'.repeat(11)}),f.db,"lib/actions/"+name)
 assert.equal(response.status,200)
 const writes=f.calls.filter(c=>c[0]==="rpc"&&c[1]==="upt_create_event_document")
 assert.equal(writes.length,1)
 const args=writes[0][2]
 assert.ok(args.p_title.startsWith("Prijslijst · "))
 assert.ok(args.p_title.length<=200&&args.p_title.isWellFormed())
 assert.equal(args.p_workplace,workplace)
})

test("closing the Worker text form stops the signed workplace check without a late upload",async()=>{
 for(const [name,fields] of cases.slice(0,2)){
  const controller=new AbortController()
  let release,observed
  const started=new Promise(resolve=>{observed=resolve})
  const f=fixture({workplaceRead:signal=>new Promise(resolve=>{release=resolve;observed(signal)})})
  const pending=nativeWaveNineResponse(post(name,fields,{signal:controller.signal}),f.db,"lib/actions/"+name)
  const signal=await started
  assert.equal(signal.aborted,false)
  controller.abort()
  const response=await pending
  assert.equal(response.status,422)
  assert.equal(signal.aborted,true)
  release({data:{event_id:event,is_active:true},error:null})
  await Promise.resolve()
  assert.equal(f.calls.some(c=>c[0]==="upload"||c[1]==="upt_create_event_document"),false)
 }
})
test("a Worker price list requires an exactly active signed workplace",async()=>{
 for(const data of [{event_id:event,is_active:"true"},{event_id:target,is_active:true},{event_id:event,is_active:false},null]){
  const [name,fields]=cases[1]
  const f=fixture({workplaceRead:()=>({data,error:null})})
  const response=await nativeWaveNineResponse(post(name,fields),f.db,"lib/actions/"+name)
  assert.equal(response.status,422)
  assert.equal(f.calls.some(c=>c[0]==="upload"||c[1]==="upt_create_event_document"),false)
 }
})


test("closing the Worker checklist leaves a late photo or completion untouched",async()=>{
 const png=new File([new Uint8Array([137,80,78,71,13,10,26,10,0,0,0,0])],"check.png",{type:"image/png"})
 for(const step of ["photo","write"]){
  const c=new AbortController()
  let release,begin
  const started=new Promise(resolve=>{begin=resolve})
  const stall=signal=>new Promise(resolve=>{release=resolve;begin(signal)})
  const f=fixture(step==="photo"?{photoUpload:stall}:{checklistWrite:stall})
  const [name,fields]=cases[2]
  const pending=nativeWaveNineResponse(post(name,{...fields,photo:png},{signal:c.signal}),f.db,"lib/actions/"+name)
  const signal=await started
  c.abort()
  const response=await pending
  assert.equal(response.status,409)
  assert.equal((await response.json()).code,"checklist_completion_unknown")
  if(step==="write")assert.equal(signal.aborted,true)
  release(step==="photo"?{error:null}:{data:null,error:{code:"P0001"}})
  await new Promise(resolve=>setImmediate(resolve))
  assert.equal(f.calls.filter(x=>x[1]==="upt_set_operational_checklist_item").length,step==="photo"?0:1)
  assert.equal(f.calls.some(x=>x[0]==="remove"||x[1]==="checklist_items"),false)
 }
})

test("typed workplace documents retain accented filenames, with a clear fallback for symbols only",async()=>{
 for(const [caseIndex,key,value,expected] of [
  [0,"title","Re\u0301serve boissons","Réserve-boissons.txt"],
  [0,"title","🌙","inventaris.txt"],
  [1,"workplace_name","Straße Süd","Straße-Süd-prijzen.txt"],
  [1,"workplace_name","---","prijslijst-prijzen.txt"],
  [1,"workplace_name","x".repeat(59)+"𐐀"+"d","x".repeat(59)+"-prijzen.txt"],
 ]){
  const f=fixture(),[action,fields]=cases[caseIndex]
  const result=await nativeWaveNineResponse(post(action,{...fields,[key]:value}),f.db,"lib/actions/"+action)
  assert.equal(result.status,200)
  const metadata=f.calls.find(([,name])=>name==="upt_create_event_document")?.[2]
  assert.equal(metadata.p_file_name,expected)
  const storage=f.calls.filter(([op])=>op==="upload")
  assert.equal(storage.length,1)
  assert.equal(metadata.p_storage_path,storage[0][2])
 }
})

test('checklist completion accepts one photo, never silently substitutes a second file, and can correct its selection',async()=>{
 const action=cases[2][0], id='lib/actions/'+action
 const photo=new File([Uint8Array.of(137,80,78,71,13,10,26,10,0,0,0,0)],'fixture.png',{type:'image/png'})
 const text=new File(['Fictieve notitie'],'note.txt',{type:'text/plain'})
 const empty=new File([],'empty.png',{type:'image/png'})
 for(const [fields,status,expectedCode] of [
  [{photo,attachment:text},422,'action_failed'],
  [{photo:text},422,'checklist_completion_rejected'],
  [{photo:'',attachment:text},422,'action_failed'],
  [{photo:empty},200,null],
  [{photo},200,null],
 ]){
  const f=fixture({role:'staff'})
  const result=await nativeWaveNineResponse(post(action,{item_id:item,...fields}),f.db,id)
  assert.equal(result.status,status,JSON.stringify(Object.keys(fields)))
  const parsed=await result.json()
  const changed=f.calls.filter(c=>c[0]==='upload'||c[1]==='upt_set_operational_checklist_item')
  if(expectedCode){
   assert.equal(parsed.code,expectedCode)
   assert.deepEqual(changed,[])
  }else if(fields.photo===empty){
   assert.equal(parsed.refresh,true)
   assert.deepEqual(changed,[['rpc','upt_set_operational_checklist_item',{p_item:item,p_complete:true}]])
  }else{
   assert.equal(parsed.refresh,true)
   assert.deepEqual(changed.map(row=>row[0]),['upload','rpc'])
   assert.equal(changed[1][2].p_photo_path,changed[0][2])
  }
 }
})

test('checklist photo storage outages never mark an item complete and allow a fresh corrected submission',async()=>{
 const action=cases[2][0], id='lib/actions/'+action
 const photo=new File([Uint8Array.of(137,80,78,71,13,10,26,10,0,0,0,0)],'fixture.png',{type:'image/png'})
 for(const [photoUpload,status,code] of [
  [()=>({error:{message:'Upload rejected'}}),422,'checklist_completion_rejected'],
  [()=>{throw new TypeError('Fixture upload disconnected')},409,'checklist_completion_unknown'],
 ]){
  const f=fixture({role:'staff',photoUpload})
  const result=await nativeWaveNineResponse(post(action,{item_id:item,photo}),f.db,id)
  assert.equal(result.status,status)
  assert.equal((await result.json()).code,code)
  assert.equal(f.calls.filter(c=>c[0]==='upload').length,1)
  assert.equal(f.calls.some(c=>c[1]==='upt_set_operational_checklist_item'||c[0]==='remove'),false)
 }
 const f=fixture({role:'staff'})
 const result=await nativeWaveNineResponse(post(action,{item_id:item,photo}),f.db,id)
 assert.equal(result.status,200)
 assert.equal(f.calls.filter(c=>c[1]==='upt_set_operational_checklist_item').length,1)
})

test('Worker typed documents retain a full file and save a Unicode-safe 2000-character preview',async()=>{
 const preview="x".repeat(1999)+"🚚"
 const contents=preview+" café à 12 €"
 for(const [name,fields] of cases.slice(0,2)){
  const key=name.includes("PriceList")?"price_list_text":"content"
  const f=fixture()
  const response=await nativeWaveNineResponse(post(name,{...fields,[key]:contents}),f.db,"lib/actions/"+name)
  assert.equal(response.status,200,name)
  const upload=f.calls.find(call=>call[0]==="upload")
  const write=f.calls.find(call=>call[0]==="rpc"&&call[1]==="upt_create_event_document")
  assert.equal(write[2].p_description,preview)
  assert.equal(write[2].p_file_size_bytes,Buffer.byteLength(contents))
  assert.equal(upload[3],Buffer.byteLength(contents))
 }
})
