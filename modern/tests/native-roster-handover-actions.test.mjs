import test from "node:test"
import assert from "node:assert/strict"
import {readFileSync} from "node:fs"
import {decode,encode} from "../../lib/migration/wire.ts"
import app from "../src/api/worker.ts"
import {
 nativeRosterActionIds,nativeRosterAdminActionIds,nativeRosterResponsibleActionIds,
 nativeRosterMemberActionIds,nativeRosterActionAllowed,originalRosterCommand,
 nativeRosterActionResponse
} from "../src/api/native-roster-handover-actions.ts"

const origin="https://uptilldawn-modern-main.uptilldawn.workers.dev"
const qa="https://npbjrtiolqperdgljnhi.supabase.co"
const user="aaaabbbb-cccc-4ddd-8eee-000000000001"
const workplace="aaaabbbb-cccc-4ddd-8eee-000000000002"
const event="aaaabbbb-cccc-4ddd-8eee-000000000003"
const shift="aaaabbbb-cccc-4ddd-8eee-000000000004"
const handover="aaaabbbb-cccc-4ddd-8eee-000000000005"
const start="2026-11-25T16:00:00+01:00",end="2026-11-25T20:00:00+01:00"
const id=name=>"lib/actions/uptilldawn.ts#"+name
const cases=[
 ["createShift",{workplace_id:workplace,user_id:user,role_name:" Driver ",start,end,shift_kind:"setup",overlap_allowed:"on"},"upt_create_shift",{p_workplace:workplace,p_user:user,p_role_name:"Driver",p_start:start,p_end:end,p_overlap_allowed:true,p_shift_kind:"setup"},"admin"],
 ["updateShift",{shift_id:shift,role_name:" Coordinator ",start,end,shift_kind:"event"},"upt_update_shift",{p_shift:shift,p_role_name:"Coordinator",p_start:start,p_end:end,p_overlap_allowed:false,p_shift_kind:"event"},"admin"],
 ["updateEventEmergencyInformation",{event_id:event,emergency_number:" 112 ",first_aid_contact:" Crew ",security_contact:" Security ",assembly_point:" Entrance ",procedure:" Evacuate "},"upt_upsert_event_emergency_information",{p_event:event,p_emergency_number:"112",p_first_aid_contact:"Crew",p_security_contact:"Security",p_assembly_point:"Entrance",p_procedure:"Evacuate"},"admin"],
 ["saveShiftHandover",{event_id:event,workplace_id:workplace,incoming_user_id:user,mark_ready:"true",equipment_notes:" Stock checked ",notes:" Everything fine "},"upt_save_shift_handover",{p_event:event,p_workplace:workplace,p_incoming:user,p_equipment_notes:"Stock checked",p_notes:"Everything fine",p_mark_ready:true},"responsible"],
 ["acceptShiftHandover",{handover_id:handover},"upt_accept_shift_handover",{p_handover:handover},"responsible"],
 ["setEventAvailability",{event_id:event,response:"can",setup_available:"yes",breakdown_available:"no",reason:" Available "},"upt_set_event_availability_with_reason",{p_event:event,p_response:"can",p_setup:true,p_breakdown:false,p_reason:"Available"},"member"],
 ["declineShift",{shift_id:shift,reason:" Transport unavailable "},"upt_respond_shift",{p_shift:shift,p_response:"declined",p_reason:"Transport unavailable"},"member"],
]
function fd(data){const out=new FormData();for(const [k,v]of Object.entries(data))out.set(k,v);return out}
function post(key,fields={},options={}){
 const body=new FormData()
 body.set("_id",options.actualId??key)
 body.set("_args",options.raw??JSON.stringify(encode(options.args??[fd(fields)],body)))
 return new Request(origin+"/api/migration/actions",{
  method:"POST",headers:{
   Origin:options.origin??origin,"Sec-Fetch-Site":options.site??"same-origin",
   "X-UpTillDawn-Action-Hint":key,"Accept-Language":options.locale??"nl"
  },body
 })
}
function fixture({signed=true,approved=true,blocked=false,admin=true,role="responsible_lead",effectiveRole=role,error=null,emergencyReceipt={data:null,error},saveReceipt={data:handover,error},acceptReceipt={data:null,error},createReceipt={data:shift,error},updateReceipt={data:null,error},declineReceipt={data:null,error}}={}){
 const calls=[]
 const db={
  auth:{getUser:async()=>({data:{user:signed?{id:user}:null},error:null})},
  rpc:async(name,args)=>{
   calls.push([name,args])
   if(name==="upt_is_approved")return {data:approved,error:null}
   if(name==="upt_is_admin")return {data:admin,error:null}
   if(name==="upt_current_profile")return {data:[{approved,account_blocked:blocked,role}],error:null}
   if(name==="upt_current_effective_role")return {data:effectiveRole,error:null}
   if(name==="upt_upsert_event_emergency_information")return emergencyReceipt
   if(name==="upt_save_shift_handover")return saveReceipt
   if(name==="upt_accept_shift_handover")return acceptReceipt
   if(name==="upt_create_shift")return createReceipt
   if(name==="upt_update_shift")return updateReceipt
   if(name==="upt_respond_shift")return declineReceipt
   return {data:null,error}
  }
 }
 return {db,calls}
}
test("seven action IDs map exactly to original source procedures and preserve fields",()=>{
 assert.equal(nativeRosterAdminActionIds.length,3)
 assert.equal(nativeRosterResponsibleActionIds.length,2)
 assert.equal(nativeRosterMemberActionIds.length,2)
 assert.equal(nativeRosterActionIds.length,7)
 const registry=readFileSync(new URL("../../lib/migration/original-action-registry.ts",import.meta.url),"utf8")
 const original=readFileSync(new URL("../../lib/actions/uptilldawn.ts",import.meta.url),"utf8")
 assert.deepEqual([...nativeRosterActionIds].sort(),cases.map(x=>id(x[0])).sort())
 for(const [name,fields,rpc,args]of cases){
  const key=id(name)
  assert.ok(registry.includes('"'+key+'"'),name)
  assert.ok(original.includes("rpc('"+rpc+"'"),"Original RPC not present "+name)
  assert.equal(nativeRosterActionAllowed(key),true)
  assert.deepEqual(originalRosterCommand(key,fd(fields)),{rpc,args},name)
 }
 for(const unknown of ["","__proto__","lib/actions/auth.ts#signIn","lib/actions/uptilldawn.ts#closeEvent","lib/actions/uptilldawn.ts#createTask"])
  assert.equal(nativeRosterActionAllowed(unknown),false)
})
test("original default values, optional handover targets and emergency contact normalization",()=>{
 assert.deepEqual(originalRosterCommand(id("createShift"),fd({
  workplace_id:workplace,user_id:user,start,end
 })),{rpc:"upt_create_shift",args:{
  p_workplace:workplace,p_user:user,p_role_name:"Personeel",
  p_start:start,p_end:end,p_overlap_allowed:false,p_shift_kind:"event"
 }})
 assert.deepEqual(originalRosterCommand(id("saveShiftHandover"),fd({
  event_id:event,workplace_id:workplace
 })),{rpc:"upt_save_shift_handover",args:{
  p_event:event,p_workplace:workplace,p_incoming:undefined,
  p_equipment_notes:undefined,p_notes:undefined,p_mark_ready:false
 }})
})
test("three admin, two responsible and two approved-member paths enforce separate signed roles",async()=>{
 for(const [name,fields,rpc,args,kind]of cases){
  const key=id(name),f=fixture()
  const response=await nativeRosterActionResponse(post(key,fields),f.db,key)
  assert.equal(response.status,200,name)
  assert.equal(response.headers.get("cache-control"),"private, no-store")
  const result=await response.json()
  assert.equal(result.refresh,true,name)
  assert.deepEqual(decode(result.value,new FormData()),["setEventAvailability","createShift","updateShift"].includes(name)?{saved:true}:undefined,name)
  assert.deepEqual(f.calls,kind==="admin"?[
   ["upt_is_approved",undefined],["upt_is_admin",{uid:user}],[rpc,args]
  ]:kind==="responsible"?[
   ["upt_current_profile",undefined],["upt_current_effective_role",undefined],[rpc,args]
  ]:[
   ["upt_current_profile",undefined],[rpc,args]
  ],name)
  for(const v of [
   {signed:false},{approved:false},
   ...(kind==="admin"?[{admin:false}]:[{blocked:true}]),
   ...(kind==="responsible"?[{role:"staff",effectiveRole:"staff"}]:[])
  ]){
   const g=fixture(v),rejected=await nativeRosterActionResponse(post(key,fields),g.db,key)
   assert.equal(rejected.status,v.signed===false?401:422,name)
   assert.ok(!g.calls.some(x=>x[0]===rpc),"Denied person cannot invoke "+rpc)
  }
 }
})
test("malformed payloads, forged action identifiers, invalid shifts and incomplete handovers fail closed",async()=>{
 const [name,fields]=cases[0],key=id(name)
 for(const [req,status]of [
  [post(key,fields,{origin:"https://attacker.invalid"}),403],
  [post(key,fields,{site:"cross-site"}),403],
  [post(key,fields,{actualId:id("updateShift")}),404],
  [post(key,fields,{args:[]}),400],
  [post(key,fields,{raw:"{"}),400]
 ]){
  const f=fixture(),response=await nativeRosterActionResponse(req,f.db,key)
  assert.equal(response.status,status)
  assert.deepEqual(f.calls,[])
 }
 const invalid=[
  [cases[0],{...cases[0][1],end:start}],
  [cases[0],{...cases[0][1],shift_kind:"illegal"}],
  [cases[1],{...cases[1][1],shift_id:"bad"}],
  [cases[3],{event_id:event,workplace_id:workplace,mark_ready:"true"}],
  [cases[5],{...cases[5][1],setup_available:"maybe"}],
  [cases[6],{...cases[6][1],reason:"  "}]
 ]
 for(const [[name,,rpc],fields]of invalid){
  const key=id(name),f=fixture()
  const response=await nativeRosterActionResponse(post(key,fields),f.db,key)
  assert.equal(response.status,422,name)
  assert.ok(f.calls.every(c=>c[0]!==rpc),"Invalid source args must not reach DB "+name)
 }
})
test("real RPC failures do not leak metadata or claim success",async()=>{
 for(const [name,fields]of cases){
  const key=id(name),f=fixture({error:{code:"P0001",message:"PRIVATE_TOKEN_MUST_NOT_LEAK"}})
  const response=await nativeRosterActionResponse(post(key,fields),f.db,key)
  assert.equal(response.status,422)
  assert.deepEqual(await response.json(),{
   error:"De actie kon niet worden uitgevoerd. Probeer opnieuw.",code:name==="updateEventEmergencyInformation"?"emergency_save_rejected":"action_failed"
  })
 }
})
test("public Main-QA Worker strictly blocks all seven actions before reaching DB/source",async()=>{
 const env={SUPABASE_URL:qa,SUPABASE_ANON_KEY:"sb_publishable_fixture",UPT_MIGRATION_ALLOW_WRITES:"false",
  MAIN_AUTH:{fetch:async()=>{throw Error("MUST_NOT_FORWARD_MAIN")}}}
 for(const [name,fields]of cases){
  const response=await app.request(post(id(name),fields),{},env)
  assert.equal(response.status,503,name)
  assert.deepEqual(await response.json(),{error:"migration_writes_disabled"})
 }
})

test('emergency editing never stores an ambiguous contact or truncates it into a number',async()=>{
 const key=id('updateEventEmergencyInformation')
 for(const emergency_number of ['112 of 101','112 / 101','112 101','+32 (0)2 123 45 67','1'.repeat(41)]){
  const f=fixture()
  const response=await nativeRosterActionResponse(post(key,{event_id:event,emergency_number}),f.db,key)
  assert.equal(response.status,422,emergency_number)
  assert.ok(!f.calls.some(([rpc])=>rpc==='upt_upsert_event_emergency_information'))
 }
})

test('Main shift creation and editing expose capacity conflicts, not internal database details',async()=>{
 const message='Maximumbezetting van deze werkplek wordt overschreden.'
 for(const [name,fields,rpc] of cases.filter(([name])=>['createShift','updateShift','declineShift'].includes(name))){
  const key=id(name),f=fixture({error:{code:'P0001',message,details:'Private fixture details'}})
  const result=await nativeRosterActionResponse(post(key,fields),f.db,key)
  assert.equal(result.status,422)
  const body=await result.json()
  assert.deepEqual(body,name==='declineShift'?
   {code:'action_failed',error:'De actie kon niet worden uitgevoerd. Probeer opnieuw.'}:
   {code:'workplace_capacity_exceeded',error:message})
  assert.equal(f.calls.filter(call=>call[0]===rpc).length,1)
 }
})

test("Main create and edit shift reject uncertain receipts in each locale without a second write",async()=>{
 const labels=[]
 for(const locale of ['nl','fr','en','de']){
  for(const [name,fields,rpc] of cases.filter(([name])=>['createShift','updateShift'].includes(name))){
   const key=id(name),invalid=name==='createShift'?[null,undefined,'00000000-0000-0000-0000-000000000000',{id:shift}]:[false,undefined,{id:shift}]
   for(const data of invalid){
    const fixtureKey=name==='createShift'?'createReceipt':'updateReceipt'
    const f=fixture({[fixtureKey]:{data,error:null}})
    const response=await nativeRosterActionResponse(post(key,fields,{locale}),f.db,key)
    assert.equal(response.status,409)
    const result=await response.json()
    assert.equal(result.code,'shift_plan_unconfirmed')
    assert.equal(result.refresh,undefined)
    assert.ok(result.error.length>10)
    if(name==='createShift'&&data===null)labels.push(result.error)
    assert.equal(f.calls.filter(call=>call[0]===rpc).length,1)
   }
  }
 }
 assert.equal(new Set(labels).size,4)
})

test("Main declining a shift reports an uncertain receipt in all languages and does not reload or repeat",async()=>{
 const [,fields,rpc]=cases.find(([name])=>name==='declineShift')
 const labels=[]
 for(const locale of ['nl','fr','en','de']){
  for(const data of [undefined,false,[],{id:shift}]){
   const f=fixture({declineReceipt:{data,error:null}})
   const response=await nativeRosterActionResponse(post(id('declineShift'),fields,{locale}),f.db,id('declineShift'))
   assert.equal(response.status,409)
   const result=await response.json()
   assert.equal(result.code,'shift_plan_unconfirmed')
   assert.equal(result.refresh,undefined)
   if(data===undefined)labels.push(result.error)
   assert.equal(f.calls.filter(call=>call[0]===rpc).length,1)
  }
 }
 assert.equal(new Set(labels).size,4)
})

test("Main emergency save reports an unknown result in all languages without replay",async()=>{
 const key=id("updateEventEmergencyInformation")
 for(const [locale,text] of [["nl",/noodinformatie/],["fr",/informations d’urgence/],["en",/emergency information/],["de",/Notfallinformationen/]]){
  for(const emergencyReceipt of [{error:null},{data:undefined,error:null}]){
   const f=fixture({emergencyReceipt})
   const result=await nativeRosterActionResponse(post(key,{event_id:event,emergency_number:"112"},{locale}),f.db,key)
   assert.equal(result.status,409)
   assert.equal(result.headers.get("cache-control"),"private, no-store")
   const body=await result.json()
   assert.equal(body.code,"emergency_save_unconfirmed")
   assert.match(body.error,text)
   assert.equal(f.calls.filter(([rpc])=>rpc==="upt_upsert_event_emergency_information").length,1)
  }
 }
})

test('Main reports a definite emergency-save rejection without refreshing or replaying',async()=>{
 const key=id('updateEventEmergencyInformation')
 const f=fixture({emergencyReceipt:{data:null,error:{code:'P0001',message:'fixture detail'}}})
 const result=await nativeRosterActionResponse(post(key,{event_id:event,emergency_number:'112'}),f.db,key)
 assert.equal(result.status,422)
 const body=await result.json()
 assert.equal(body.code,'emergency_save_rejected')
 assert.equal(body.refresh,undefined)
 assert.doesNotMatch(body.error,/fixture detail/)
 assert.equal(f.calls.filter(([rpc])=>rpc==='upt_upsert_event_emergency_information').length,1)
})

test("handover save and accept never refresh after a partial or malformed acknowledgement",async()=>{
 const replies=[
  ["saveReceipt",cases[3],{data:null,error:null}],
  ["saveReceipt",cases[3],{data:handover}],
  ["saveReceipt",cases[3],{data:"not-a-handover",error:null}],
  ["acceptReceipt",cases[4],{data:null}],
  ["acceptReceipt",cases[4],{data:handover,error:null}],
  ["acceptReceipt",cases[4],{data:null,error:{code:"504",message:"fixture internal details"}}],
 ]
 const messages={nl:"Wijziging niet bevestigd",fr:"Modification non confirmée",en:"Change not confirmed",de:"Änderung nicht bestätigt"}
 for(const locale of Object.keys(messages)){
  for(const [option,[name,fields,rpc],reply] of replies){
   const key=id(name),f=fixture({[option]:reply})
   const response=await nativeRosterActionResponse(post(key,fields,{locale}),f.db,key)
   assert.equal(response.status,409)
   assert.equal(response.headers.get("cache-control"),"private, no-store")
   const outcome=await response.json()
   assert.equal(outcome.code,"handover_write_unconfirmed")
   assert.ok(outcome.error.startsWith(messages[locale]))
   assert.equal(outcome.refresh,undefined)
   assert.equal(f.calls.filter(call=>call[0]===rpc).length,1)
  }
 }
})

test('roster rejects incomplete signed reads without writing or confusing a temporary read with denied access',async()=>{
 const [,fields]=cases.find(row=>row[0]==='saveShiftHandover')
 const selected=id('saveShiftHandover')
 const alternatives=[
  ['upt_current_profile',{data:null,error:{message:'unavailable'}}],
  ['upt_current_profile',{data:[{approved:true,role:'responsible_lead'},{approved:true,role:'staff'}],error:null}],
  ['upt_current_effective_role',{data:null,error:null}],
  ['upt_current_effective_role',{data:{name:'responsible_lead'},error:null}],
  ['upt_current_effective_role',{data:null,error:{message:'unavailable'}}],
 ]
 for(const [stage,reply] of alternatives){
  const f=fixture(),rpc=f.db.rpc
  f.db.rpc=(name,args)=>name===stage?Promise.resolve(reply):rpc(name,args)
  const response=await nativeRosterActionResponse(post(selected,fields),f.db,selected)
  assert.equal(response.status,503,stage)
  assert.equal((await response.json()).code,'action_unavailable')
  assert.ok(!f.calls.some(([name])=>name==='upt_save_shift_handover'))
 }
 const f=fixture()
 f.db.auth.getUser=async()=>({data:{user:null},error:{status:503}})
 assert.equal((await nativeRosterActionResponse(post(selected,fields),f.db,selected)).status,503)
 assert.deepEqual(f.calls,[])
})

for(const [action,stage] of [
 ['setEventAvailability','session'],
 ['setEventAvailability','upt_current_profile'],
 ['saveShiftHandover','upt_current_effective_role'],
 ['updateEventEmergencyInformation','upt_is_admin'],
])test('roster does not send a change after the '+stage+' check passes its deadline',async t=>{
 const [,fields,command]=cases.find(row=>row[0]===action)
 const selected=id(action),f=fixture(),rpc=f.db.rpc
 const entered=Promise.withResolvers(),reply=Promise.withResolvers()
 let cancelled
 if(stage==='session'){
  f.db.auth.getUser=()=>{entered.resolve();return reply.promise}
 }else{
  f.db.rpc=(name,args)=>name!==stage?rpc(name,args):Object.assign(reply.promise,{
   retry(value){assert.equal(value,false);return this},
   abortSignal(signal){cancelled=signal;entered.resolve();return this},
  })
 }
 t.mock.timers.enable({apis:['setTimeout']})
 const result=nativeRosterActionResponse(post(selected,fields),f.db,selected)
 try{
  await entered.promise
  t.mock.timers.tick(4500)
  const response=await result
  assert.equal(response.status,503)
  assert.equal((await response.json()).code,'action_unavailable')
  if(cancelled)assert.equal(cancelled.aborted,true)
 }finally{
  const data=stage==='session'?{user:{id:user}}:stage==='upt_current_profile'?
   [{approved:true,role:'responsible_lead',account_blocked:false}]:stage==='upt_is_admin'?true:'responsible_lead'
  reply.resolve({data,error:null})
  await new Promise(resolve=>setImmediate(resolve))
 }
 assert.ok(!f.calls.some(([name])=>name===command))
})

test('Main availability never refreshes or repeats an ambiguous save',async()=>{
 const [,fields]=cases.find(row=>row[0]==='setEventAvailability')
 const selected=id('setEventAvailability')
 for(const receipt of [{data:false,error:null},{data:undefined,error:null},{data:null,error:{code:'PGRST000'}}]){
  const f=fixture(),rpc=f.db.rpc,attempts=[]
  f.db.rpc=(name,args)=>{
   if(name!=='upt_set_event_availability_with_reason')return rpc(name,args)
   attempts.push(args)
   return Promise.resolve(receipt)
  }
  const response=await nativeRosterActionResponse(post(selected,fields),f.db,selected)
  assert.equal(response.status,200)
  const envelope=await response.json()
  assert.equal(envelope.refresh,false)
  assert.deepEqual(decode(envelope.value,new FormData()),{code:'availability_unconfirmed'})
  assert.equal(attempts.length,1)
 }
})

test('Main availability times out one stalled write and cannot treat a late receipt as success',async t=>{
 const [,fields]=cases.find(row=>row[0]==='setEventAvailability')
 const selected=id('setEventAvailability'),f=fixture(),rpc=f.db.rpc
 const entered=Promise.withResolvers(),reply=Promise.withResolvers()
 let cancelled,attempts=0
 f.db.rpc=(name,args)=>{
  if(name!=='upt_set_event_availability_with_reason')return rpc(name,args)
  attempts++
  return Object.assign(reply.promise,{
   retry(value){assert.equal(value,false);return this},
   abortSignal(signal){cancelled=signal;entered.resolve();return this},
  })
 }
 t.mock.timers.enable({apis:['setTimeout']})
 const pending=nativeRosterActionResponse(post(selected,fields),f.db,selected)
 await entered.promise
 t.mock.timers.tick(7500)
 const response=await pending
 const outcome=await response.json()
 assert.deepEqual(decode(outcome.value,new FormData()),{code:'availability_unconfirmed'})
 assert.equal(outcome.refresh,false)
 assert.equal(cancelled.aborted,true)
 reply.resolve({data:null,error:null})
 await new Promise(resolve=>setImmediate(resolve))
 assert.equal(attempts,1)
})

test('Main does not retry or report success for a stalled shift decline with a late receipt',async t=>{
 const [,fields,rpcName]=cases.find(([name])=>name==='declineShift')
 const selected=id('declineShift'),f=fixture(),rpc=f.db.rpc
 const entered=Promise.withResolvers(),reply=Promise.withResolvers()
 let cancelled,attempts=0
 f.db.rpc=(name,args)=>{
  if(name!==rpcName)return rpc(name,args)
  attempts++
  return Object.assign(reply.promise,{
   retry(value){assert.equal(value,false);return this},
   abortSignal(signal){cancelled=signal;entered.resolve();return this},
  })
 }
 t.mock.timers.enable({apis:['setTimeout']})
 const pending=nativeRosterActionResponse(post(selected,fields),f.db,selected)
 await entered.promise
 t.mock.timers.tick(8000)
 const response=await pending
 assert.equal(response.status,409)
 assert.equal((await response.json()).code,'shift_plan_unconfirmed')
 assert.equal(cancelled.aborted,true)
 reply.resolve({data:null,error:null})
 await new Promise(setImmediate)
 assert.equal(attempts,1)
})

test('Main does not send incomplete or ambiguous handover form values to the database',async()=>{
 const [name,fields]=cases[3],key=id(name)
 for(const [field,value,duplicate] of [
  ['notes',new File(['fixture'],'notes.txt'),false],
  ['equipment_notes',new File(['fixture'],'inventory.txt'),false],
  ['mark_ready','maybe',false],
  ['incoming_user_id',user,true],
  ['notes','conflicting handover',true],
  ['event_id',event,true],
  ['workplace_id',workplace,true],
 ]){
  const f=fixture(),payload=fd(fields)
  if(duplicate)payload.append(field,value)
  else payload.set(field,value)
  const response=await nativeRosterActionResponse(post(key,{},{args:[payload]}),f.db,key)
  assert.equal(response.status,422,field)
  assert.ok(!f.calls.some(([rpc])=>rpc==='upt_save_shift_handover'),field)
 }
 const acceptKey=id('acceptShiftHandover'),f=fixture(),payload=fd({handover_id:handover})
 payload.append('handover_id',handover)
 const response=await nativeRosterActionResponse(post(acceptKey,{},{args:[payload]}),f.db,acceptKey)
 assert.equal(response.status,422)
 assert.ok(!f.calls.some(([rpc])=>rpc==='upt_accept_shift_handover'))
})

test('ambiguous emergency forms cannot overwrite confirmed contacts; corrected forms save once',async()=>{
 const key=id('updateEventEmergencyInformation')
 for(const [field,extra] of [
  ['event_id',workplace],['emergency_number','101'],['first_aid_contact','Other contact'],
  ['security_contact',new File(['other'],'contact.txt')],['assembly_point','Other gate'],['procedure','Other steps'],
 ]){
  const f=fixture()
  const form=fd({event_id:event,emergency_number:'112',first_aid_contact:'Crew',security_contact:'Security',assembly_point:'Gate',procedure:'Instructions'})
  const corrected=form.get(field)
  form.append(field,extra)
  let response=await nativeRosterActionResponse(post(key,{}, {args:[form]}),f.db,key)
  assert.equal(response.status,422,field)
  assert.equal(f.calls.filter(([rpc])=>rpc==='upt_upsert_event_emergency_information').length,0,field)
  form.set(field,corrected)
  response=await nativeRosterActionResponse(post(key,{}, {args:[form]}),f.db,key)
  assert.equal(response.status,200,field)
  assert.equal(f.calls.filter(([rpc])=>rpc==='upt_upsert_event_emergency_information').length,1,field)
 }
})

test('roster edits preserve the two occurrences of 02:30 when Brussels leaves daylight saving',async()=>{
 const key=id('updateShift')
 const start='2026-10-25T02:30:00+02:00',end='2026-10-25T02:30:00+01:00'
 const f=fixture()
 const result=await nativeRosterActionResponse(post(key,{shift_id:shift,start,end,overlap_allowed:'on'}),f.db,key)
 assert.equal(result.status,200)
 assert.equal((await result.json()).refresh,true)
 assert.deepEqual(f.calls.at(-1),['upt_update_shift',{
  p_shift:shift,p_role_name:'Personeel',p_start:start,p_end:end,p_overlap_allowed:true,p_shift_kind:'event',
 }])
 const g=fixture()
 const reverse=await nativeRosterActionResponse(post(key,{shift_id:shift,start:end,end:start}),g.db,key)
 assert.equal(reverse.status,422)
 assert.equal(g.calls.some(([name])=>name==='upt_update_shift'),false)
})

test('crewmember can offer breakdown only and decline without sending stale form data',async()=>{
 const availableKey=id('setEventAvailability')
 const f=fixture()
 const result=await nativeRosterActionResponse(post(availableKey,{
  event_id:event,response:'can',setup_available:'no',breakdown_available:'yes',reason:'   ',
 }),f.db,availableKey)
 assert.equal(result.status,200)
 assert.equal((await result.json()).refresh,true)
 assert.deepEqual(f.calls.at(-1),['upt_set_event_availability_with_reason',{
  p_event:event,p_response:'can',p_setup:false,p_breakdown:true,p_reason:undefined,
 }])
 const declineKey=id('declineShift')
 for(const reason of [undefined,'  ']){
  const g=fixture()
  const fields={shift_id:shift,...(reason===undefined?{}:{reason})}
  const bad=await nativeRosterActionResponse(post(declineKey,fields),g.db,declineKey)
  assert.equal(bad.status,422)
  assert.equal(g.calls.some(([name])=>name==='upt_respond_shift'),false)
  const fixed=await nativeRosterActionResponse(post(declineKey,{...fields,reason:'  Travel unavailable  '}),g.db,declineKey)
  assert.equal(fixed.status,200)
  assert.deepEqual(g.calls.filter(([name])=>name==='upt_respond_shift'),[
   ['upt_respond_shift',{p_shift:shift,p_response:'declined',p_reason:'Travel unavailable'}],
  ])
 }
})

test('roster does not report a late handover save after leaving the form; a confirmed acceptance refreshes',async()=>{
 const [,fields,rpc]=cases.find(([name])=>name==='saveShiftHandover')
 const key=id('saveShiftHandover')
 const f=fixture()
 const request=post(key,fields)
 const controller=new AbortController()
 const started=Promise.withResolvers(),reply=Promise.withResolvers()
 const normal=f.db.rpc
 f.db.rpc=(name,args)=>{
  const checked=normal(name,args)
  if(name!==rpc)return checked
  started.resolve()
  return reply.promise
 }
 const result=nativeRosterActionResponse(new Request(request,{signal:controller.signal}),f.db,key)
 await started.promise
 controller.abort()
 const response=await result
 assert.equal(response.status,409)
 assert.equal((await response.json()).code,'handover_write_unconfirmed')
 reply.resolve({data:handover,error:null})
 assert.equal(f.calls.filter(([name])=>name===rpc).length,1)
 const accept=id('acceptShiftHandover'),fresh=fixture()
 const accepted=await nativeRosterActionResponse(post(accept,{handover_id:handover}),fresh.db,accept)
 assert.equal(accepted.status,200)
 assert.equal((await accepted.json()).refresh,true)
 assert.deepEqual(fresh.calls.at(-1),['upt_accept_shift_handover',{p_handover:handover}])
})

test('roster rejects a broken or oversized form before opening any business operation',async()=>{
 const key=id('saveShiftHandover')
 const headers={Origin:origin,'Sec-Fetch-Site':'same-origin'}
 const request=(body,contentType)=>new Request(origin+'/api/migration/actions',{
  method:'POST',headers:{...headers,...(contentType?{'Content-Type':contentType}:{})},body,
 })
 const noArgs=new FormData()
 noArgs.set('_id',key)
 for(const [req,status,code] of [
  [request(),415,'invalid_content_type'],
  [request('not a complete upload','multipart/form-data; boundary=fixture'),413,'invalid_form'],
  [post(key,{event_id:event,equipment_notes:'a'.repeat(65_536)}),413,'invalid_form'],
  [request(noArgs),413,'invalid_arguments'],
 ]){
  const f=fixture()
  const response=await nativeRosterActionResponse(req,f.db,key)
  assert.equal(response.status,status)
  assert.equal((await response.json()).code,code)
  assert.deepEqual(f.calls,[])
 }
})

test('Worker roster never writes an ambiguous shift or availability selection after a duplicate form control',async()=>{
 for(const [name,fields,rpc,changes] of [
  ['createShift',cases[0][1],'upt_create_shift',[
   ['workplace_id',shift],['user_id',handover],['start',end],['end',start],
   ['role_name','Coordinator'],['shift_kind','breakdown'],['overlap_allowed','off'],
  ]],
  ['updateShift',cases[1][1],'upt_update_shift',[
   ['shift_id',handover],['start',end],['end',start],['role_name','Bar'],['shift_kind','setup'],['overlap_allowed','off'],
  ]],
  ['setEventAvailability',cases[5][1],'upt_set_event_availability_with_reason',[
   ['event_id',shift],['response','cannot'],['setup_available','no'],
   ['breakdown_available','yes'],['reason','Unavailable'],
  ]],
  ['declineShift',cases[6][1],'upt_respond_shift',[
   ['shift_id',handover],['reason','Other duty'],
  ]],
 ]){
  const key=id(name)
  for(const [field,alternate] of changes){
   const f=fixture(),ambiguous=fd(fields)
   if(!ambiguous.has(field))ambiguous.set(field,field==='overlap_allowed'?'on':String(fields[field]))
   ambiguous.append(field,alternate)
   const result=await nativeRosterActionResponse(post(key,{},{args:[ambiguous]}),f.db,key)
   assert.equal(result.status,422,name+': '+field)
   assert.equal((await result.json()).refresh,undefined)
   assert.ok(!f.calls.some(([operation])=>operation===rpc),name+': '+field)
  }
  const f=fixture()
  const corrected=await nativeRosterActionResponse(post(key,fields),f.db,key)
  assert.equal(corrected.status,200,name)
  assert.equal((await corrected.json()).refresh,true)
  const expected=cases.find(([candidate])=>candidate===name)[3]
  assert.deepEqual(f.calls.filter(([operation])=>operation===rpc),[[rpc,expected]])
 }
})

test('Worker roster rejects a mistaken attachment where text or a checkbox was expected',async()=>{
 for(const [name,fields,rpc,field] of [
  ['createShift',cases[0][1],'upt_create_shift','overlap_allowed'],
  ['updateShift',cases[1][1],'upt_update_shift','overlap_allowed'],
  ['setEventAvailability',cases[5][1],'upt_set_event_availability_with_reason','reason'],
  ['declineShift',cases[6][1],'upt_respond_shift','reason'],
 ]){
  const f=fixture(), key=id(name),bad=fd(fields)
  bad.set(field,new File(['Fictional contacts list'],'contacts.txt',{type:'text/plain'}))
  const result=await nativeRosterActionResponse(post(key,{},{args:[bad]}),f.db,key)
  assert.equal(result.status,422,name)
  assert.ok(!f.calls.some(([operation])=>operation===rpc),name)
 }
})

for(const [name,fields,rpc,args,receiptKey] of [
 ["saveShiftHandover",
  {event_id:event,workplace_id:workplace,mark_ready:'false',equipment_notes:'  ',notes:' Bring the handover folder '},
  "upt_save_shift_handover",
  {p_event:event,p_workplace:workplace,p_incoming:undefined,p_mark_ready:false,p_equipment_notes:undefined,p_notes:'Bring the handover folder'},
  "saveReceipt"],
 ["saveShiftHandover",
  {event_id:event,workplace_id:workplace,incoming_user_id:user,mark_ready:'true',equipment_notes:'x'.repeat(2000),notes:'y'.repeat(4000)},
  "upt_save_shift_handover",
  {p_event:event,p_workplace:workplace,p_incoming:user,p_mark_ready:true,p_equipment_notes:'x'.repeat(2000),p_notes:'y'.repeat(4000)},
  "saveReceipt"],
 ["acceptShiftHandover",{handover_id:handover},"upt_accept_shift_handover",{p_handover:handover},"acceptReceipt"],
]){
 test(`Worker ${name} waits for a verified acknowledgement (${fields.mark_ready??'accept'})`,async()=>{
  for(const [receipt,expected] of [
   [{data:receiptKey==="saveReceipt"?handover:null,error:null},200],
   [{data:'00000000-0000-0000-0000-000000000000',error:null},409],
   [{error:null},409],
   [{data:null,error:{code:'23514',message:'fixture internal details'}},422],
   [{data:null,error:{code:'503',message:'fixture internal details'}},409],
  ]){
   const f=fixture({[receiptKey]:receipt})
   const action=id(name)
   const response=await nativeRosterActionResponse(post(action,fields,{locale:'fr'}),f.db,action)
   assert.equal(response.status,expected)
   const body=await response.json()
   assert.equal(body.refresh,expected===200?true:undefined)
   assert.deepEqual(f.calls.filter(([operation])=>operation===rpc),[[rpc,args]])
   if(expected===409){
    assert.equal(body.code,'handover_write_unconfirmed')
    assert.match(body.error,/non confirmée/)
   }
   assert.doesNotMatch(JSON.stringify(body),/fixture internal details/)
  }
 })
}

test('Worker never submits a short decline reason or truncates either roster response',async()=>{
 for(const [name,fields] of [
  ['declineShift',{shift_id:shift,reason:' No '}],
  ['declineShift',{shift_id:shift,reason:'🚲🚲'}],
  ['declineShift',{shift_id:shift,reason:'x'.repeat(499)+'🚲 then no return transport'}],
  ['setEventAvailability',{event_id:event,response:'cannot',setup_available:'no',breakdown_available:'no',reason:'x'.repeat(999)+'🚲 then no return transport'}],
 ]){
  const key=id(name),f=fixture()
  const response=await nativeRosterActionResponse(post(key,fields),f.db,key)
  assert.equal(response.status,422,name)
  assert.deepEqual(f.calls.map(([rpc])=>rpc),['upt_current_profile'])
  assert.equal((await response.json()).refresh,undefined)
 }
})

test('Worker keeps supplementary characters at the PostgreSQL roster reason limits',async()=>{
 const reason='x'.repeat(499)+'🚲'
 const availability='x'.repeat(999)+'🚲'
 for(const [name,fields,rpc,expected] of [
  ['declineShift',{shift_id:shift,reason:' '+reason+' '},'upt_respond_shift',reason],
  ['setEventAvailability',{event_id:event,response:'cannot',setup_available:'no',breakdown_available:'no',reason:availability},'upt_set_event_availability_with_reason',availability],
  ['declineShift',{shift_id:shift,reason:' Bus '},'upt_respond_shift','Bus'],
 ]){
  const key=id(name),f=fixture()
  const response=await nativeRosterActionResponse(post(key,fields),f.db,key)
  assert.equal(response.status,200,name)
  assert.equal((await response.json()).refresh,true)
  assert.equal(f.calls.at(-1)[0],rpc)
  assert.equal(f.calls.at(-1)[1].p_reason,expected)
  assert.equal(f.calls.filter(([call])=>call===rpc).length,1)
 }
})
