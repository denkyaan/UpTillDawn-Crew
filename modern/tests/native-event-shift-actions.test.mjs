import test from "node:test"
import assert from "node:assert/strict"
import {readFileSync} from "node:fs"
import {encode} from "../../lib/migration/wire.ts"
import app from "../src/api/worker.ts"
import {
 nativeWaveThreeActionIds,nativeEventAdminActionIds,nativeShiftMemberActionIds,
 nativeWaveThreeAllowed,originalWaveThreeCommand,nativeWaveThreeActionResponse
} from "../src/api/native-event-shift-actions.ts"

const origin="https://uptilldawn-modern-main.uptilldawn.workers.dev"
const qa="https://npbjrtiolqperdgljnhi.supabase.co"
const user="aaaabbbb-cccc-4ddd-8eee-000000000001"
const event="aaaabbbb-cccc-4ddd-8eee-000000000002"
const shift="aaaabbbb-cccc-4ddd-8eee-000000000003"
const request="aaaabbbb-cccc-4ddd-8eee-000000000004"
const other="aaaabbbb-cccc-4ddd-8eee-000000000005"
const id=name=>"lib/actions/"+name
const cases=[
 ["events.ts#closeEvent",{event_id:event,force:"on",reason:" Operational close "},"upt_close_event",{p_event:event,p_force:true,p_reason:"Operational close"},true],
 ["events.ts#archiveEvent",{event_id:event},"upt_archive_event",{p_event:event},true],
 ["events.ts#restoreEvent",{event_id:event,reason:" QA restore "},"upt_restore_event",{p_event:event,p_reason:"QA restore"},true],
 ["uptilldawn.ts#decideShiftChange",{request_id:request,decision:"rejected",reason:" Already covered "},"upt_decide_shift_change",{p_request:request,p_decision:"rejected",p_reason:"Already covered"},true],
 ["uptilldawn.ts#cancelShift",{shift_id:shift,reason:" Work cancelled "},"upt_cancel_shift",{p_shift:shift,p_reason:"Work cancelled"},true],
 ["uptilldawn.ts#reassignShift",{shift_id:shift,user_id:other,reason:" Shift coverage "},"upt_reassign_shift",{p_shift:shift,p_user:other,p_reason:"Shift coverage"},true],
 ["uptilldawn.ts#confirmShift",{shift_id:shift},"upt_confirm_shift",{p_shift:shift},false],
 ["uptilldawn.ts#requestShiftReplacement",{shift_id:shift,replacement_user_id:other,reason:" Replacement needed "},"upt_request_shift_change",{p_type:"replacement",p_shift:shift,p_replacement:other,p_reason:"Replacement needed"},false],
 ["uptilldawn.ts#requestShiftSwap",{shift_id:shift,replacement_user_id:other,target_shift_id:event,reason:" Swap shift times "},"upt_request_shift_change",{p_type:"swap",p_shift:shift,p_replacement:other,p_target_shift:event,p_reason:"Swap shift times"},false],
 ["uptilldawn.ts#claimOpenShift",{shift_id:shift,reason:" Can cover this "},"upt_request_shift_change",{p_type:"claim-open-shift",p_shift:shift,p_reason:"Can cover this"},false],
 ["uptilldawn.ts#respondShiftChange",{request_id:request,response:"accepted"},"upt_respond_shift_change",{p_request:request,p_response:"accepted"},false],
 ["uptilldawn.ts#cancelShiftChange",{request_id:request},"upt_cancel_shift_change",{p_request:request},false],
]
function form(values={}){
 const fd=new FormData()
 for(const [name,value] of Object.entries(values))fd.set(name,value)
 return fd
}
function post(key,fields={},opt={}){
 const fd=new FormData()
 fd.set("_id",opt.actualId??key)
 fd.set("_args",opt.raw??JSON.stringify(encode(opt.args??[form(fields)],fd)))
 return new Request(origin+"/api/migration/actions",{
  method:"POST",signal:opt.signal,headers:{
   Origin:opt.origin??origin,"Sec-Fetch-Site":opt.site??"same-origin",
   "X-UpTillDawn-Action-Hint":key,"Accept-Language":opt.locale??"nl"
  },body:fd
 })
}
function fixture({hasUser=true,approved=true,blocked=false,admin=true,error=null,lifecycleReply,decisionReply,decisionWriteReply,shiftReply={data:request,error}}={}){
 const calls=[]
 let decision=null
 const db={
  auth:{getUser:async()=>({data:{user:hasUser?{id:user}:null},error:null})},
  rpc(name,args){
   calls.push([name,args])
   if(name==="upt_shift_change_requests")return {
    select(fields){assert.equal(fields,"id,status,replacement_response,replacement_user_id,requester_id,decision_reason");return this},
    eq(column,value){assert.deepEqual([column,value],["id",request]);return this},
    retry(flag){assert.equal(flag,false);return this},
    abortSignal(signal){assert.ok(signal instanceof AbortSignal);return Promise.resolve(decisionReply??{data:decision?[decision]:[],error:null})},
   }
   if(["upt_respond_shift_change","upt_decide_shift_change","upt_cancel_shift_change"].includes(name))
    decision={id:args.p_request,requester_id:user,replacement_user_id:user,
     status:args.p_decision??(args.p_response==="accepted"?"pending":args.p_response==="declined"?"rejected":"cancelled"),
     replacement_response:args.p_response??"accepted",decision_reason:args.p_reason??null}
   return (async()=>{
   if(name==="upt_is_approved")return {data:approved,error:null}
   if(name==="upt_is_admin")return {data:admin,error:null}
   if(name==="upt_current_profile")return {data:[{approved,account_blocked:blocked}],error:null}
   if(name.endsWith("_event")&&lifecycleReply!==undefined)return lifecycleReply
   if(name==="upt_request_shift_change"){
    if(shiftReply instanceof Error)throw shiftReply
    return shiftReply
   }
   if(["upt_respond_shift_change","upt_decide_shift_change","upt_cancel_shift_change"].includes(name)
     &&decisionWriteReply!==undefined)return decisionWriteReply
   return {data:null,error}
   })()
  }
 }
 return {db,calls}
}
test("third wave exactly matches 12 original Main action source IDs, with no overlap",()=>{
 assert.equal(nativeWaveThreeActionIds.length,12)
 assert.equal(nativeEventAdminActionIds.length,6)
 assert.equal(nativeShiftMemberActionIds.length,6)
 const source=readFileSync(new URL("../../lib/migration/original-action-registry.ts",import.meta.url),"utf8")
 assert.deepEqual([...nativeWaveThreeActionIds].sort(),cases.map(x=>id(x[0])).sort())
 for(const [name,fields,rpc,args]of cases){
  assert.ok(source.includes('"'+id(name)+'"'))
  assert.equal(nativeWaveThreeAllowed(id(name)),true)
  assert.deepEqual(originalWaveThreeCommand(id(name),form(fields)),{rpc,args})
  const file=name.slice(0,name.indexOf("#"))
  const original=readFileSync(new URL("../../lib/actions/"+file,import.meta.url),"utf8")
  assert.ok(original.includes("rpc('"+rpc+"'"),"Original RPC drift "+name)
 }
 for(const otherId of ["","../secret","lib/actions/auth.ts#signIn",
   "lib/actions/events.ts#archiveEventWithState","__proto__",
   "lib/actions/platform.ts#restorePlatformConfiguration"])
  assert.equal(nativeWaveThreeAllowed(otherId),false)
})
test("force archive chooses the original dedicated audited procedure; optional fields preserve omission",()=>{
 assert.deepEqual(originalWaveThreeCommand(id("events.ts#archiveEvent"),form({
  event_id:event,force:"on",reason:" Operational override "
 })),{rpc:"upt_force_archive_event",args:{p_event:event,p_reason:"Operational override"}})
 assert.deepEqual(originalWaveThreeCommand(id("events.ts#closeEvent"),form({event_id:event})),{
  rpc:"upt_close_event",args:{p_event:event,p_force:false,p_reason:undefined}
 })
 assert.deepEqual(originalWaveThreeCommand(id("uptilldawn.ts#decideShiftChange"),form({
  request_id:request,decision:"approved"
 })),{rpc:"upt_decide_shift_change",args:{p_request:request,p_decision:"approved"}})
 assert.deepEqual(originalWaveThreeCommand(id("uptilldawn.ts#cancelShift"),form({shift_id:shift})),{
  rpc:"upt_cancel_shift",args:{p_shift:shift}
 })
})
test("6 admin paths and 6 shift self-service paths validate different ORIGINAL signed authorization",async()=>{
 for(const [name,fields,rpc,args,isAdmin]of cases){
  const key=id(name),f=fixture()
  const response=await nativeWaveThreeActionResponse(post(key,fields),f.db,key)
  assert.equal(response.status,200,name)
  assert.equal(response.headers.get("cache-control"),"private, no-store")
  assert.deepEqual(await response.json(),{value:["undefined"],refresh:true},name)
  const expected=isAdmin?[
   ["upt_is_approved",undefined],["upt_is_admin",{uid:user}],[rpc,args]
  ]:[["upt_current_profile",undefined],[rpc,args]]
  if(["upt_respond_shift_change","upt_decide_shift_change","upt_cancel_shift_change"].includes(rpc))
   expected.push(["upt_shift_change_requests",undefined])
  assert.deepEqual(f.calls,expected,name)
  for(const options of [
   {hasUser:false},{approved:false},...(isAdmin?[{admin:false}]:[{blocked:true}])
  ]){
   const denied=fixture(options)
   const rejected=await nativeWaveThreeActionResponse(post(key,fields),denied.db,key)
   assert.equal(rejected.status,options.hasUser===false?401:422,name)
   assert.equal(denied.calls.some(x=>x[0]===rpc),false,"Business RPC must not execute "+name)
  }
 }
})
test("malformed, unapproved, forged-origin and spoofed signed action IDs fail closed",async()=>{
 const key=id(cases[0][0]),fields=cases[0][1]
 for(const [req,status]of [
  [post(key,fields,{origin:"https://attacker.invalid"}),403],
  [post(key,fields,{site:"cross-site"}),403],
  [post(key,fields,{actualId:id(cases[1][0])}),404],
  [post(key,fields,{args:[]}),400],
  [post(key,fields,{raw:"{"}),400]
 ]){
  const f=fixture()
  const response=await nativeWaveThreeActionResponse(req,f.db,key)
  assert.equal(response.status,status)
  assert.deepEqual(f.calls,[])
 }
 const invalid=[
  [cases[0],{event_id:"../../../private"}],
  [cases[3],{request_id:request,decision:"rejected",reason:"No"}],
  [cases[5],{shift_id:shift,user_id:other,reason:"x"}],
  [cases[7],{shift_id:shift,replacement_user_id:"bad",reason:"replacement"}],
  [cases[8],{shift_id:shift,replacement_user_id:other,target_shift_id:"invalid",reason:"swap"}],
  [cases[10],{request_id:request,response:"override"}]
 ]
 for(const [[name],fields]of invalid){
  const key=id(name),f=fixture()
  const rejected=await nativeWaveThreeActionResponse(post(key,fields),f.db,key)
  assert.equal(rejected.status,422,name)
  assert.ok(f.calls.every(x=>["upt_is_admin","upt_is_approved","upt_current_profile"].includes(x[0])),name)
 }
})
test("all database errors are redacted; no success response or system secrets leak",async()=>{
 for(const [name,fields] of cases){
  const key=id(name),f=fixture({error:{code:"P0001",message:"PRIVATE TOKEN: forbidden"}})
  const response=await nativeWaveThreeActionResponse(post(key,fields),f.db,key)
  assert.equal(response.status,422,name)
  assert.deepEqual(await response.json(),{
   error:"De actie kon niet worden uitgevoerd. Probeer opnieuw.",code:"action_failed"
  })
 }
})
test("public QA Worker rejects all 12 original actions BEFORE any source forward or write",async()=>{
 const env={SUPABASE_URL:qa,SUPABASE_ANON_KEY:"sb_publishable_fixture",
  UPT_MIGRATION_ALLOW_WRITES:"false",MAIN_AUTH:{fetch:async()=>{throw Error("UNEXPECTED LEGACY MAIN FORWARD")}}}
 for(const [name,fields]of cases){
  const response=await app.request(post(id(name),fields),{},env)
  assert.equal(response.status,503,name)
  assert.deepEqual(await response.json(),{error:"migration_writes_disabled"})
 }
})

test('Main roster explains the exact database capacity conflict without exposing diagnostic text',async()=>{
 for(const method of ['#reassignShift','#confirmShift','#decideShiftChange']){
  const [name,fields,rpc]=cases.find(([n])=>n.endsWith(method))
  const key=id(name)
  for(const [code,message,expected] of [
   ['P0001','Maximumbezetting wordt door de ruil overschreden.','workplace_capacity_exceeded'],
   ['P0001','Maximumbezetting van deze werkplek wordt overschreden.','workplace_capacity_exceeded'],
   ['P0001','Maximumbezetting met interne diagnose','action_failed'],
   ['PGRST000','Maximumbezetting van deze werkplek wordt overschreden.','action_failed'],
  ]){
   const uncertain=code==="PGRST000"
   const f=fixture({error:{code,message,details:'Private fixture details'},
    decisionReply:uncertain?{data:[],error:null}:undefined})
   const result=await nativeWaveThreeActionResponse(post(key,fields),f.db,key)
   assert.equal(result.status,uncertain?409:422)
   assert.equal(result.headers.get('cache-control'),'private, no-store')
   const body=await result.json()
   if(uncertain)assert.equal(body.code,method==="#decideShiftChange"?"shift_request_unconfirmed":"shift_plan_unconfirmed")
   else assert.deepEqual(body,expected==='workplace_capacity_exceeded'?
    {code:expected,error:'Maximumbezetting van deze werkplek wordt overschreden.'}:
    {code:expected,error:'De actie kon niet worden uitgevoerd. Probeer opnieuw.'})
   assert.equal(f.calls.filter(call=>call[0]===rpc).length,1)
  }
 }
})

test("missing lifecycle acknowledgement returns localized uncertainty rather than refreshing",async()=>{
 const messages={nl:"De opslag kon niet worden bevestigd",fr:"L’enregistrement n’est pas confirmé",en:"Saving was not confirmed",de:"Das Speichern ist nicht bestätigt"}
 for(const [name,fields,rpc] of cases.slice(0,3)){
  for(const locale of Object.keys(messages))for(const lifecycleReply of [{data:null},{data:undefined,error:null}]){
   const key=id(name),f=fixture({lifecycleReply})
   const response=await nativeWaveThreeActionResponse(post(key,fields,{locale}),f.db,key)
   assert.equal(response.status,409)
   assert.equal(response.headers.get('cache-control'),'private, no-store')
   const outcome=await response.json()
   assert.equal(outcome.code,"event_configuration_unconfirmed")
   assert.ok(outcome.error.startsWith(messages[locale]))
   assert.equal(outcome.refresh,undefined)
   assert.equal(f.calls.filter(([key])=>key===rpc).length,1)
  }
 }
})

for(const [locale,copy] of [
 ["nl","Aanvraag niet bevestigd."],["fr","Demande non confirmée."],
 ["en","Request not confirmed."],["de","Anfrage nicht bestätigt."],
])test("new shift requests disclose unknown outcomes in "+locale+" without replay",async()=>{
 for(const choice of cases.filter(([, ,rpc])=>rpc==="upt_request_shift_change")){
  const [name,fields,rpc]=choice,key=id(name)
  for(const shiftReply of [{data:null,error:null},{data:"unconfirmed",error:null},{data:request}]){
   const f=fixture({shiftReply})
   const response=await nativeWaveThreeActionResponse(post(key,fields,{locale}),f.db,key)
   assert.equal(response.status,409)
   assert.match((await response.json()).error,new RegExp(copy.replace(/\.$/,"")))
   assert.equal(f.calls.filter(([n])=>n===rpc).length,1)
  }
  const denied=fixture({shiftReply:{data:null,error:{code:"P0001"}}})
  const response=await nativeWaveThreeActionResponse(post(key,fields,{locale}),denied.db,key)
  assert.equal(response.status,422)
  assert.equal(denied.calls.filter(([n])=>n===rpc).length,1)
 }
})

test("a void decision does not report success for a stale or unconfirmed shift request",async()=>{
 for(const [name,fields,rpc] of cases.filter(row=>["upt_respond_shift_change","upt_decide_shift_change","upt_cancel_shift_change"].includes(row[2]))){
  for(const rows of [[],[{id:other,status:"pending",replacement_response:"accepted",replacement_user_id:user}],[{
   id:request,status:"rejected",replacement_response:"pending",decision_reason:"Planning gewijzigd; aanvraag vervallen.",requester_id:user,
  }]]){
   const key=id(name),f=fixture({decisionReply:{data:rows,error:null}})
   const response=await nativeWaveThreeActionResponse(post(key,fields,{locale:"en"}),f.db,key)
   assert.equal(response.status,409,name)
   const result=await response.json()
   assert.equal(result.code,"shift_request_unconfirmed")
   assert.equal(result.refresh,undefined)
   assert.equal(f.calls.filter(call=>call[0]===rpc).length,1)
  }
 }
})

test("a delayed shift confirmation, cancellation or reassignment expires without retrying",async t=>{
 t.mock.timers.enable({apis:["setTimeout"]})
 for(const [name,fields,rpc,wanted] of cases.filter(row=>["upt_confirm_shift","upt_cancel_shift","upt_reassign_shift"].includes(row[2]))){
  const key=id(name),f=fixture(),original=f.db.rpc, calls=[]
  let active,finish
  f.db.rpc=(name,args)=>name!==rpc?original(name,args):{
   retry(flag){assert.equal(flag,false);return this},
   abortSignal(signal){active=signal;calls.push(args);return new Promise(resolve=>{finish=resolve})},
  }
  const result=nativeWaveThreeActionResponse(post(key,fields,{locale:"en"}),f.db,key)
  await new Promise(setImmediate)
  assert.ok(active)
  t.mock.timers.tick(8_000)
  const response=await result
  assert.equal(active.aborted,true)
  assert.equal(response.status,409)
  assert.equal(response.headers.get("cache-control"),"private, no-store")
  assert.deepEqual(await response.json(),{code:"shift_plan_unconfirmed",error:"Change not confirmed. Check the schedule before trying again."})
  finish({data:null,error:null})
  await new Promise(setImmediate)
  assert.deepEqual(calls,[wanted])
 }
})

for(const [stage,indices] of [
 ["upt_is_approved",[0,1,2]],["upt_is_admin",[3,4,5]],["upt_current_profile",[6,7,8,9,10,11]],
]){
 for(const i of indices){
  const [name,fields,rpc]=cases[i]
  test(`Shift and event action ${name} ends a dropped access check without writing`,async()=>{
   const state=fixture(),original=state.db.rpc
   const controller=new AbortController(),started=Promise.withResolvers(),reply=Promise.withResolvers()
   let active,attempts=0
   state.db.rpc=(resource,args)=>{
    const answer=original(resource,args)
    if(resource!==stage)return answer
    attempts++
    const q={retry(enabled){assert.equal(enabled,false);return q},
     abortSignal(signal){active=signal;return q},
     then(resolve,reject){started.resolve();return reply.promise.then(()=>answer).then(resolve,reject)},
    }
    return q
   }
   const pending=nativeWaveThreeActionResponse(post(id(name),fields,{signal:controller.signal}),state.db,id(name))
   await started.promise
   controller.abort()
   const outcome=await Promise.race([pending,new Promise(resolve=>setImmediate(()=>resolve(null)))])
   reply.resolve()
   await pending
   assert.equal(outcome?.status,503)
   assert.ok(active?.aborted)
   assert.equal(attempts,1)
   assert.equal(state.calls.some(([resource])=>resource===rpc),false)
  })
 }
}

test('shift replacement shows actual accepted or declined state even after a lost write response',async()=>{
 const key=id('uptilldawn.ts#respondShiftChange')
 const mutation='upt_respond_shift_change'
 for(const [response,status,receipt] of [
  ['declined',200,{status:'rejected',replacement_response:'declined'}],
  ['accepted',200,{status:'approved',replacement_response:'accepted'}],
  ['accepted',200,{status:'pending',replacement_response:'accepted'}],
  ['declined',409,{status:'pending',replacement_response:'declined'}],
  ['accepted',409,{status:'approved',replacement_response:'declined'}],
 ]){
  const f=fixture({decisionReply:{data:[{id:request,replacement_user_id:user,...receipt}],error:null}})
  const original=f.db.rpc
  f.db.rpc=(name,args)=>{
   const answer=original(name,args)
   if(name!==mutation)return answer
   return Promise.resolve(answer).then(()=>{throw Error('Synthetic connection lost after reply')})
  }
  const action=await nativeWaveThreeActionResponse(post(key,{request_id:request,response},{locale:'en'}),f.db,key)
  assert.equal(action.status,status,JSON.stringify([response,receipt]))
  const result=await action.json()
  if(status===200)assert.equal(result.refresh,true)
  else assert.deepEqual(result,{code:'shift_request_unconfirmed',error:'Request not confirmed. Check your shift requests before trying again.'})
  assert.deepEqual(f.calls.filter(([name])=>[mutation,'upt_shift_change_requests'].includes(name)),[
   [mutation,{p_request:request,p_response:response}],['upt_shift_change_requests',undefined],
  ])
 }
})

test('reassignment decisions preserve the reason and require the exact filtered confirmation',async()=>{
 const key=id('uptilldawn.ts#decideShiftChange'),rpc='upt_decide_shift_change'
 for(const outcome of ['confirmed','anything-else','minimal-client','not-readable','temporary-read-error']){
  const reason='No second workplace cover'
  const f=fixture({decisionReply:{data:[{id:request,status:'rejected',
   decision_reason:outcome==='anything-else'?'Earlier reason':reason}],error:null}})
  const base=f.db.rpc
  if(!['confirmed','anything-else'].includes(outcome))f.db.rpc=(name,args)=>{
   const original=base(name,args)
   if(name!=='upt_shift_change_requests')return original
   if(outcome==='not-readable')return Promise.resolve({data:null,error:null})
   const q={eq:(column,value)=>{
    assert.deepEqual([column,value],['id',request])
    return Promise.resolve(outcome==='temporary-read-error'?{data:null,error:{message:'Offline'}}:
     {data:[{id:request,status:'rejected',decision_reason:reason}],error:null})
   }}
   return q
  }
  const action=await nativeWaveThreeActionResponse(post(key,{request_id:request,decision:'rejected',reason:'  '+reason+'  '}),f.db,key)
  const success=outcome==='confirmed'||outcome==='minimal-client'
  assert.equal(action.status,success?200:409,outcome)
  const result=await action.json()
  if(success)assert.equal(result.refresh,true)
  else assert.equal(result.code,'shift_request_unconfirmed')
  assert.deepEqual(f.calls.filter(([name])=>[rpc,'upt_shift_change_requests'].includes(name)),[
   [rpc,{p_request:request,p_decision:'rejected',p_reason:reason}],['upt_shift_change_requests',undefined],
  ])
 }
})

test('restore trims optional notes and incomplete shift forms never read or write a stale request',async()=>{
 const restore=id('events.ts#restoreEvent')
 for(const [reason,expected] of [[undefined,undefined],['  Awaiting venue confirmation  ','Awaiting venue confirmation']]){
  const f=fixture()
  const response=await nativeWaveThreeActionResponse(post(restore,{event_id:event,...(reason===undefined?{}:{reason})}),f.db,restore)
  assert.equal(response.status,200)
  assert.equal((await response.json()).refresh,true)
  assert.deepEqual(f.calls.at(-1),['upt_restore_event',{p_event:event,p_reason:expected}])
 }
 const key=id('uptilldawn.ts#respondShiftChange')
 const headers={Origin:origin,'Sec-Fetch-Site':'same-origin'}
 const build=(body,contentType)=>new Request(origin+'/api/migration/actions',{method:'POST',
  headers:{...headers,...(contentType?{'Content-Type':contentType}:{})},body})
 const lost=new FormData()
 lost.set('_id',key)
 for(const [req,status,code] of [
  [build(),415,'invalid_content_type'],
  [build('interrupted body','multipart/form-data; boundary=fixture'),413,'invalid_form'],
  [post(key,{request_id:request,response:'x'.repeat(65_536)}),413,'invalid_form'],
  [build(lost),413,'invalid_arguments'],
 ]){
  const f=fixture()
  const response=await nativeWaveThreeActionResponse(req,f.db,key)
  assert.equal(response.status,status)
  assert.equal((await response.json()).code,code)
  assert.deepEqual(f.calls,[])
 }
})

test('shift confirmation reports a definitive roster rejection before consulting the request list',async()=>{
 for(const [name,fields,rpc] of cases.filter(row=>['upt_respond_shift_change','upt_decide_shift_change','upt_cancel_shift_change'].includes(row[2]))){
  for(const error of [{code:'P0001'},{code:'23514',message:'Fixture no longer available'}]){
   const f=fixture({decisionWriteReply:{data:null,error}})
   const key=id(name)
   const result=await nativeWaveThreeActionResponse(post(key,fields),f.db,key)
   assert.equal(result.status,422)
   const body=await result.json()
   assert.equal(body.code,'action_failed')
   assert.equal(body.refresh,undefined)
   assert.equal(f.calls.filter(call=>call[0]===rpc).length,1)
   assert.ok(!f.calls.some(call=>call[0]==='upt_shift_change_requests'))
  }
 }
})

test('interrupted replacement, swap and open-shift submissions stay unconfirmed in the interface language',async()=>{
 const copy={nl:/niet bevestigd/,fr:/non confirmée/,en:/not confirmed/,de:/nicht bestätigt/}
 for(const [name,fields,rpc,command] of cases.filter(row=>row[2]==='upt_request_shift_change')){
  for(const [locale,expected] of Object.entries(copy)){
   const f=fixture({shiftReply:new Error('Synthetic roster connection interrupted')})
   const key=id(name)
   const result=await nativeWaveThreeActionResponse(post(key,fields,{locale}),f.db,key)
   assert.equal(result.status,409)
   assert.equal(result.headers.get('Cache-Control'),'private, no-store')
   const body=await result.json()
   assert.equal(body.code,'shift_request_unconfirmed')
   assert.match(body.error,expected)
   assert.equal(body.refresh,undefined)
   assert.deepEqual(f.calls.filter(call=>call[0]===rpc),[[rpc,command]])
  }
 }
})

test('ambiguous event and roster submissions do not execute the first duplicate selection',async()=>{
 for(const [name,fields,rpc] of cases){
  for(const field of Object.keys(fields))for(const malformed of ["duplicate","file"]){
   const selected=id(name),f=fixture(),payload=form(fields)
   if(malformed==="duplicate")payload.append(field,field==="decision"?"approved":field==="response"?"declined":"second visible selection")
   else payload.set(field,new File(["staff notes"],"notes.txt",{type:"text/plain"}))
   const rejected=await nativeWaveThreeActionResponse(post(selected,{}, {args:[payload]}),f.db,selected)
   assert.equal(rejected.status,422,name+" "+field)
   assert.equal(f.calls.some(([operation])=>operation===rpc),false,name+" "+field)
  }
  const f=fixture(),selected=id(name)
  assert.equal((await nativeWaveThreeActionResponse(post(selected,fields),f.db,selected)).status,200,name)
 }
})
