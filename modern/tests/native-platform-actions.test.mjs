import test from "node:test"
import assert from "node:assert/strict"
import {readFileSync} from "node:fs"
import app from "../src/api/worker.ts"
import {decode,encode} from "../../lib/migration/wire.ts"
import {nativeWaveTwoAllowed,nativeWaveTwoActionIds,nativePlatformAdminActionIds,
 nativeMemberActionIds,originalWaveTwoCommand,nativeWaveTwoActionResponse} from "../src/api/native-platform-actions.ts"

const origin="https://uptilldawn-modern-main.uptilldawn.workers.dev"
const qa="https://npbjrtiolqperdgljnhi.supabase.co"
const u="aaaabbbb-cccc-4ddd-8eee-000000000001"
const event="aaaabbbb-cccc-4ddd-8eee-000000000002"
const item="aaaabbbb-cccc-4ddd-8eee-000000000003"
const stamp="2026-11-24T17:30:00+01:00"
const cases=[
 ["platform.ts#setFeatureRollout",{feature_key:" checkin ",enabled:"on",audience:"responsible",rollout_percentage:"75",notes:" all "},"upt_set_feature_rollout",{p_feature_key:"checkin",p_enabled:true,p_audience:"responsible",p_rollout_percentage:75,p_notes:"all"}],
 ["platform.ts#snapshotPlatformConfiguration",{note:" QA snapshot "},"upt_snapshot_platform_configuration",{p_note:"QA snapshot"}],
 ["platform.ts#captureEventTemplate",{event_id:event,name:" Festival ",section:["workplaces","tasks"]},"upt_capture_event_template",{p_event:event,p_name:"Festival",p_sections:["workplaces","tasks"]}],
 ["platform.ts#applyEventTemplate",{template_id:item,name:" New event ",start_at:stamp,end_at:"2026-11-24T23:30:00+01:00",venue:" Hall ",address:" Main street "},"upt_apply_event_template",{p_template:item,p_name:"New event",p_start:stamp,p_end:"2026-11-24T23:30:00+01:00",p_venue:"Hall",p_address:"Main street"}],
 ["platform.ts#restorePlatformConfiguration",{version_id:item},"upt_restore_platform_configuration",{p_version:item}],
 ["platform.ts#saveAutomationRule",{automation_key:" arrival_alert ",enabled:"on",delay_minutes:"5",reminder_minutes:"60",escalation_minutes:"120",cooldown_minutes:"10",max_retries:"3",channel:["push","push","email"]},"upt_save_automation_rule",{p_key:"arrival_alert",p_enabled:true,p_delay_minutes:5,p_reminder_minutes:60,p_escalation_minutes:120,p_cooldown_minutes:10,p_max_retries:3,p_channels:["push","email"]}],
 ["workplace-catalog.ts#syncCatalogToEvent",{event_id:event},"upt_sync_workplace_catalog_to_event",{p_event:event}],
 ["onboarding.ts#completeEventOnboardingStep",{event_id:event,step:"confirmed"},"upt_complete_event_onboarding_step",{p_event:event,p_step:"confirmed"}],
 ["uptilldawn.ts#markNotificationRead",{notification_id:item},"upt_mark_notification_read",{p_notification:item}],
 ["uptilldawn.ts#acknowledgeBriefing",{id:item},"upt_acknowledge_briefing",{p_briefing:item}],
 ["uptilldawn.ts#acknowledgeInstruction",{id:item},"upt_acknowledge_personal_instruction",{p_instruction:item}]
]
const action=x=>"lib/actions/"+x
const uuidResult=new Set(cases.slice(1,4).map(row=>row[0]))
const settingsResult=new Set([cases[0][0],cases[4][0],cases[5][0]])
function fd(values={}){const f=new FormData();for(const [k,v]of Object.entries(values)){if(Array.isArray(v)){for(const x of v)f.append(k,x)}else f.set(k,v)}return f}
function post(id,fields={},options={}){
 const files=new FormData()
 files.set("_id",options.actualId??id)
 files.set("_args",options.payload??JSON.stringify(encode(options.args??[fd(fields)],files)))
 return new Request(origin+"/api/migration/actions",{method:"POST",headers:{
  Origin:options.origin??origin,"Sec-Fetch-Site":options.site??"same-origin",
  "X-UpTillDawn-Action-Hint":id,...(options.headers??{})
 },body:files,signal:options.signal})
}
function fixture({admin=true,approved=true,user=true,data=null,error=null}={}){
 const calls=[]
 const db={
  auth:{getUser:async()=>({data:{user:user?{id:u}:null},error:null})},
  rpc:async(name,args)=>{
   calls.push([name,args])
   if(name==="upt_is_approved")return {data:approved,error:null}
   if(name==="upt_is_admin")return {data:admin,error:null}
   return {data,error}
  }
 }
 return {db,calls}
}
test("11 second-wave exact original source IDs and RPC procedures are immutable",()=>{
 assert.equal(nativeWaveTwoActionIds.length,11)
 assert.equal(nativePlatformAdminActionIds.length,7)
 assert.equal(nativeMemberActionIds.length,4)
 assert.equal(new Set(nativeWaveTwoActionIds).size,11)
 assert.deepEqual([...nativeWaveTwoActionIds].sort(),cases.map(x=>action(x[0])).sort())
 const registry=readFileSync(new URL("../../lib/migration/original-action-registry.ts",import.meta.url),"utf8")
 for(const [name,fields,rpc,args]of cases){
  const id=action(name),file=name.split("#")[0]
  assert.ok(registry.includes('"'+id+'"'),id)
  assert.ok(nativeWaveTwoAllowed(id))
  assert.deepEqual(originalWaveTwoCommand(id,fd(fields)),{rpc,args,...(name==="platform.ts#applyEventTemplate"?{redirectOnData:"/events"}:{})},id)
  const src=readFileSync(new URL("../../lib/actions/"+file,import.meta.url),"utf8")
  assert.ok(src.includes("rpc('"+rpc+"'"),"Original business SQL RPC drift: "+id)
 }
 for(const unknown of ["../../src","lib/actions/auth.ts#enterNormalAppFromMakerSession",
   "lib/actions/guestlist.ts#addGuestlistEntry","","__proto__"]){
  assert.equal(nativeWaveTwoAllowed(unknown),false)
 }
})
test("7 admin and 4 member actions verify original approved role and signed user",async()=>{
 for(const [name,fields,rpc,args]of cases){
  const id=action(name),f=fixture({data:uuidResult.has(name)||rpc==="upt_acknowledge_personal_instruction"?event:rpc==="upt_sync_workplace_catalog_to_event"?{workplaces:0,items:0}:null})
  const result=await nativeWaveTwoActionResponse(post(id,fields),f.db,id)
  assert.equal(result.status,200,id)
  const json=await result.json()
  if(name==="platform.ts#setFeatureRollout"||name==="platform.ts#snapshotPlatformConfiguration"||name==="platform.ts#captureEventTemplate"){
   assert.deepEqual(decode(json.value,new FormData()),{saved:true},id)
   assert.equal(json.refresh,true)
  }else assert.deepEqual(json,name==="platform.ts#applyEventTemplate"?{redirect:"/events"}:{value:["undefined"],refresh:true},id)
  assert.equal(result.headers.get("cache-control"),"private, no-store")
  assert.deepEqual(f.calls,[
   ["upt_is_approved",undefined],
   ...(nativePlatformAdminActionIds.includes(id)?[["upt_is_admin",{uid:u}]]:[]),
   [rpc,args]
  ],id)
  for(const parameters of [{user:false},{approved:false},...(nativePlatformAdminActionIds.includes(id)?[{admin:false}]:[])]){
   const denied=fixture(parameters)
   const response=await nativeWaveTwoActionResponse(post(id,fields),denied.db,id)
   assert.equal(response.status,parameters.user===false?401:422,id)
   assert.ok(denied.calls.every(([n])=>["upt_is_approved","upt_is_admin"].includes(n)),id)
  }
 }
})
test("exact original event-template redirect only when SQL returns a new event UUID",async()=>{
 const [name,fields]=cases[3],id=action(name)
 const f=fixture({data:event})
 const response=await nativeWaveTwoActionResponse(post(id,fields),f.db,id)
 assert.equal(response.status,200)
 assert.deepEqual(await response.json(),{redirect:"/events"})
 const none=await nativeWaveTwoActionResponse(post(id,fields),fixture({data:null}).db,id)
 assert.equal(none.status,409)
 assert.equal((await none.json()).code,"platform_operation_unknown")
})
test("recovery reruns only catalog setup on the original event, clears the notice only on success",async()=>{
 const id=action("workplace-catalog.ts#syncCatalogToEvent")
 const fields={event_id:event,event_workspace:"administration",workplace_setup:"retry"}
 for(const [options,status] of [[{data:{workplaces:0,items:0}},200],[{data:null},422],[{data:{workplaces:1,items:-1}},422],[{error:{message:"sync rejected"}},422],[{admin:false},422]]){
  const f=fixture(options)
  const response=await nativeWaveTwoActionResponse(post(id,fields),f.db,id)
  assert.equal(response.status,status)
  const writes=f.calls.filter(x=>!["upt_is_approved","upt_is_admin"].includes(x[0]))
  assert.deepEqual(writes,options.admin===false?[]:[["upt_sync_workplace_catalog_to_event",{p_event:event}]])
  const payload=await response.json()
  if(status===200)assert.deepEqual(payload,{redirect:"/portals/administration/modules/events?view=management&event="+event})
  else assert.equal(payload.redirect,undefined)
 }
})
test("manual same-event catalog recovery exits a stalled request without clearing the notice",async t=>{
 t.mock.timers.enable({apis:["setTimeout"]})
 const id=action("workplace-catalog.ts#syncCatalogToEvent")
 const fields={event_id:event,event_workspace:"administration",workplace_setup:"retry"}
 const f=fixture({data:{workplaces:2,items:3}})
 const rpc=f.db.rpc
 let attempt,release
 f.db.rpc=(name,args)=>{
  const prior=rpc(name,args)
  if(name!=="upt_sync_workplace_catalog_to_event"||release)return prior
  return {
   retry(enabled){assert.equal(enabled,false);return this},
   abortSignal(signal){attempt=signal;return new Promise(resolve=>{release=resolve})}
  }
 }
 const sent=nativeWaveTwoActionResponse(post(id,fields),f.db,id)
 await new Promise(setImmediate)
 assert.ok(attempt)
 t.mock.timers.tick(5000)
 const incomplete=await sent
 assert.equal(incomplete.status,422)
 assert.equal((await incomplete.json()).redirect,undefined)
 assert.equal(attempt.aborted,true)
 release({data:{workplaces:2,items:3},error:null})
 await new Promise(setImmediate)
 assert.equal(f.calls.filter(x=>x[0]==="upt_sync_workplace_catalog_to_event").length,1)
 const retry=await nativeWaveTwoActionResponse(post(id,fields),f.db,id)
 assert.deepEqual(await retry.json(),{
  redirect:"/portals/administration/modules/events?view=management&event="+event
 })
 assert.deepEqual(f.calls.filter(x=>x[0]==="upt_sync_workplace_catalog_to_event"),[
  ["upt_sync_workplace_catalog_to_event",{p_event:event}],
  ["upt_sync_workplace_catalog_to_event",{p_event:event}],
 ])
})

test("all action DB errors are redacted and no success/refresh is fabricated",async()=>{
 for(const [name,fields]of cases){
  const id=action(name)
  const db=fixture({error:{...(nativeMemberActionIds.includes(id)?{code:"P0001"}:{}),message:"private integration token leak"}})
  const response=await nativeWaveTwoActionResponse(post(id,fields),db.db,id)
  assert.equal(response.status,uuidResult.has(name)||settingsResult.has(name)?409:422,id)
  if(uuidResult.has(name)||settingsResult.has(name))assert.equal((await response.json()).code,"platform_operation_unknown")
  else assert.deepEqual(await response.json(),{error:"De actie kon niet worden uitgevoerd. Probeer opnieuw.",code:"action_failed"})
 }
})
test("CSV, JSON and forged multipart requests cannot bypass original CSRF/session/ID/validation",async()=>{
 const [name,fields]=cases[0],id=action(name)
 for(const [req,status]of [
  [post(id,fields,{origin:"https://evil.invalid"}),403],
  [post(id,fields,{site:"cross-site"}),403],
  [post(id,fields,{actualId:action(cases[1][0])}),404],
  [post(id,fields,{args:[]}),400],
  [post(id,fields,{payload:`{"foo":`}),400],
 ]){
  const f=fixture()
  const out=await nativeWaveTwoActionResponse(req,f.db,id)
  assert.equal(out.status,status)
  assert.deepEqual(f.calls,[])
 }
 for(const [id,fields]of [
  [action(cases[0][0]),{...cases[0][1],audience:"god"}],
  [action(cases[0][0]),{...cases[0][1],rollout_percentage:"101"}],
  [action(cases[5][0]),{...cases[5][1],automation_key:"INVALID ROLE"}],
  [action(cases[5][0]),{...cases[5][1],max_retries:"100"}],
  [action(cases[3][0]),{...cases[3][1],start_at:"no date"}],
  [action(cases[7][0]),{...cases[7][1],step:"unapproved"}],
  [action(cases[6][0]),{event_id:"../../etc/passwd"}]
 ]){
  const f=fixture()
  const out=await nativeWaveTwoActionResponse(post(id,fields),f.db,id)
  assert.equal(out.status,422,id)
  assert.ok(!f.calls.some(([rpc])=>!["upt_is_approved","upt_is_admin"].includes(rpc)),id)
 }
})
test("deployed QA denies all 11 new original action IDs even with forged browser hints",async()=>{
 const env={SUPABASE_URL:qa,SUPABASE_ANON_KEY:"sb_publishable_fixture",
  UPT_MIGRATION_ALLOW_WRITES:"false",MAIN_AUTH:{fetch:async()=>{throw Error("unexpected original backend call")}}}
 for(const [name,fields]of cases){
  const id=action(name),req=post(id,fields)
  const response=await app.request(req,{},env)
  assert.equal(response.status,503,id)
  assert.deepEqual(await response.json(),{error:"migration_writes_disabled"})
 }
})

test("template application returns to the Office only for the fixed, known workspace",()=>{
 const id="lib/actions/platform.ts#applyEventTemplate"
 const [,,rpc,args]=cases.find(row=>row[0].endsWith("#applyEventTemplate"))
 const form=fd({template_id:item,name:"Office event",start_at:stamp,end_at:"2026-11-24T23:30:00+01:00"})
 form.set("platform_origin","administration")
 assert.equal(originalWaveTwoCommand(id,form).redirectOnData,"/portals/administration/modules/events?view=management")
 form.set("platform_origin","https://example.invalid/")
 assert.equal(originalWaveTwoCommand(id,form).redirectOnData,"/events")
 assert.equal(originalWaveTwoCommand(id,form).rpc,rpc)
 assert.equal(originalWaveTwoCommand(id,form).args.p_template,args.p_template)
})

test("configuration snapshot emits explicit save confirmation after an exact UUID receipt",async()=>{
 const [name,fields,rpc]=cases[1],id=action(name)
 const f=fixture({data:event})
 const response=await nativeWaveTwoActionResponse(post(id,fields),f.db,id)
 const payload=await response.json()
 assert.equal(response.status,200)
 assert.equal(payload.refresh,true)
 assert.deepEqual(decode(payload.value,new FormData()),{saved:true})
 assert.equal(f.calls.filter(call=>call[0]===rpc).length,1)
})
test("invalid event template sections do not start an RPC",async()=>{
 const [name,fields,rpc]=cases[2],id=action(name)
 for(const section of [[],['workplaces','workplaces'],['not-a-template-section']]){
  const f=fixture({data:event})
  const response=await nativeWaveTwoActionResponse(post(id,{...fields,section}),f.db,id)
  assert.equal(response.status,422)
  assert.equal((await response.json()).code,'platform_operation_rejected')
  assert.equal(f.calls.some(([called])=>called===rpc),false)
 }
})
test('template capture, template creation and configuration snapshot never claim an unconfirmed save',async()=>{
 for(const [name,fields,rpc] of cases.slice(1,4))for(const data of [null,undefined,true,{},'incorrect',[]]){
  const id=action(name),f=fixture({data})
  const response=await nativeWaveTwoActionResponse(post(id,fields,{headers:{'Accept-Language':'en'}}),f.db,id)
  assert.equal(response.status,409)
  const payload=await response.json()
  assert.equal(payload.code,'platform_operation_unknown')
  assert.match(payload.error,/unconfirmed/)
  assert.equal(payload.redirect,undefined)
  assert.equal(payload.refresh,undefined)
  assert.equal(f.calls.filter(call=>call[0]===rpc).length,1)
 }
})
test('template with a reversed or equal time range never starts a create',async()=>{
 const [name,fields,rpc]=cases[3],id=action(name)
 for(const end_at of [fields.start_at,'2026-11-24T18:00:00+02:00']){
  const f=fixture({data:event})
  const res=await nativeWaveTwoActionResponse(post(id,{...fields,end_at}),f.db,id)
  assert.equal(res.status,422)
  assert.equal(f.calls.some(call=>call[0]===rpc),false)
 }
})

test("platform settings do not report success or replay without a confirmed void result",async()=>{
 const translated={nl:/niet bevestigd/,fr:/pas confirmée/,en:/unconfirmed/,de:/nicht bestätigt/}
 for(const [name,fields,rpc] of cases.filter(([name])=>settingsResult.has(name))){
  const key=action(name)
  for(const [locale,expected] of Object.entries(translated)){
   const f=fixture({data:false})
   const response=await nativeWaveTwoActionResponse(post(key,fields,{headers:{"Accept-Language":locale}}),f.db,key)
   assert.equal(response.status,409)
   const result=await response.json()
   assert.equal(result.code,"platform_operation_unknown")
   assert.match(result.error,expected)
   assert.equal('refresh' in result,false)
   assert.equal(f.calls.filter(([name])=>name===rpc).length,1)
  }
  const f=fixture({data:null,error:{code:'P0001',message:'fixture'}})
  const response=await nativeWaveTwoActionResponse(post(key,fields,{headers:{"Accept-Language":"en"}}),f.db,key)
  assert.equal(response.status,422)
  assert.match((await response.json()).error,/setting was rejected/)
 }
 const [name,fields]=cases[5]
 const command=originalWaveTwoCommand(action(name),fd({...fields,channel:["push","push","in_app","push"]}))
 assert.deepEqual(command.args.p_channels,["push","in_app"])
})


test("all four crew confirmation buttons reject ambiguous acknowledgements without refreshing",async()=>{
 for(const [name,fields,rpc,args] of cases.slice(-4)){
  const id=action(name)
  const expected=rpc==="upt_acknowledge_personal_instruction"?item:null
  const invalid=expected===null?[{},true,item]:[null,true,"00000000-0000-0000-0000-000000000000"]
  for(const data of invalid){
   const f=fixture({data})
   const result=await nativeWaveTwoActionResponse(post(id,fields,{headers:{Cookie:"uptilldawn-language=en"}}),f.db,id)
   assert.equal(result.status,409,id)
   const body=await result.json()
   assert.equal(body.code,"crew_confirmation_unconfirmed")
   assert.match(body.error,/not confirmed/i)
   assert.equal(body.refresh,undefined)
   assert.deepEqual(f.calls,[["upt_is_approved",undefined],[rpc,args]])
  }
  for(const [lang,copy] of [['nl',/niet bevestigd/],['fr',/n’est pas confirmée/],['de',/nicht bestätigt/]]){
   const f=fixture({data:invalid[0]})
   const result=await nativeWaveTwoActionResponse(post(id,fields,{headers:{Cookie:"uptilldawn-language="+lang}}),f.db,id)
   assert.equal(result.status,409,id)
   assert.equal(result.headers.get("cache-control"),"private, no-store")
   assert.match((await result.json()).error,copy)
   assert.deepEqual(f.calls,[["upt_is_approved",undefined],[rpc,args]])
  }
 }
})

test("interrupted event template does not retry, refresh, or navigate to another section",async()=>{
 const [name,fields,rpc]=cases.find(x=>x[0]==="platform.ts#applyEventTemplate")
 const id=action(name),f=fixture(),controller=new AbortController(),base=f.db.rpc
 let entered,release,signal,retry
 const sent=new Promise(resolve=>{entered=resolve}), late=new Promise(resolve=>{release=resolve})
 f.db.rpc=(method,args)=>{
  if(method!==rpc)return base(method,args)
  f.calls.push([method,args])
  return {
   retry(value){retry=value;return this},
   abortSignal(value){signal=value;return this},
   then(resolve,reject){entered();return late.then(resolve,reject)},
  }
 }
 const pending=nativeWaveTwoActionResponse(post(id,{...fields,platform_origin:"administration"},{signal:controller.signal}),f.db,id)
 await sent
 controller.abort()
 release({data:event,error:null})
 const response=await pending,body=await response.json()
 assert.equal(response.status,409)
 assert.equal(body.code,"platform_operation_unknown")
 assert.equal(body.refresh,undefined)
 assert.equal(body.redirect,undefined)
 assert.equal(retry,false)
 assert.equal(signal?.aborted,true)
 assert.equal(f.calls.filter(([name])=>name===rpc).length,1)
})

for(const blocked of ["auth","approval","receipt"])test("single notification read has a bounded "+blocked+" and does not replay",async t=>{
 t.mock.timers.enable({apis:["setTimeout"]})
 const id=action("uptilldawn.ts#markNotificationRead")
 let release,active
 const calls=[]
 const hung=signal=>{active=signal;return new Promise(resolve=>{release=resolve})}
 const db={
  auth:{getUser:()=>blocked==="auth"?hung():Promise.resolve({data:{user:{id:u}},error:null})},
  rpc:(name,args)=>{
   calls.push([name,args])
   const gate=name==="upt_is_approved",output={data:gate?true:null,error:null}
   return {
    retry(enabled){assert.equal(enabled,false);return this},
    abortSignal(signal){assert.ok(signal);return blocked===(gate?"approval":"receipt")?hung(signal):Promise.resolve(output)}
   }
  },
 }
 const response=nativeWaveTwoActionResponse(post(id,{notification_id:item}),db,id)
 await new Promise(setImmediate)
 assert.ok(release)
 t.mock.timers.tick(blocked==="receipt"?8000:7000)
 const unresolved=await response
 assert.equal(unresolved.status,409)
 assert.equal((await unresolved.json()).code,"crew_confirmation_unconfirmed")
 if(active)assert.equal(active.aborted,true)
 release(blocked==="auth"?{data:{user:{id:u}},error:null}:{data:blocked==="approval"?true:null,error:null})
 await new Promise(setImmediate)
 assert.deepEqual(calls,blocked==="auth"?[]:blocked==="approval"?[["upt_is_approved",undefined]]:
  [["upt_is_approved",undefined],["upt_mark_notification_read",{p_notification:item}]])
})

test('Main rejects absent rollout percentages before mutation; explicit zero stays valid',async()=>{
 const id=action('platform.ts#setFeatureRollout')
 const base={feature_key:'test_feature',enabled:'on',audience:'staff'}
 for(const fields of [base,{...base,rollout_percentage:''},{...base,rollout_percentage:'   '},
  {...base,rollout_percentage:'100.5'},{...base,rollout_percentage:'101'},
  {...base,rollout_percentage:'1e2'},{...base,rollout_percentage:'0x10'},{...base,rollout_percentage:['10','20']}]){
  const {db,calls}=fixture()
  const response=await nativeWaveTwoActionResponse(post(id,fields),db,id)
  assert.equal(response.status,422)
  assert.equal(calls.some(c=>c[0]==='upt_set_feature_rollout'),false)
 }
 const {db,calls}=fixture()
 const result=await nativeWaveTwoActionResponse(post(id,{...base,rollout_percentage:'0'}),db,id)
 assert.equal(result.status,200)
 assert.equal(calls.find(c=>c[0]==='upt_set_feature_rollout')[1].p_rollout_percentage,0)
})

test('Worker automation sends unconfigured timing as NULL and rejects malformed forms without saving',async()=>{
 const id=action('platform.ts#saveAutomationRule'),base={automation_key:'event_readiness',enabled:'on',reminder_minutes:'',escalation_minutes:'',channel:['email']}
 for(const invalid of [
  {automation_key:['event_readiness','different']},{enabled:'1'},{cooldown_minutes:'1e2'},{delay_minutes:'-0'},
  {delay_minutes:'9007199254740992'},{reminder_minutes:'000'},{escalation_minutes:'-1'},{channel:['push','sms']},
 ]){
  const f=fixture()
  const response=await nativeWaveTwoActionResponse(post(id,{...base,...invalid}),f.db,id)
  assert.equal(response.status,422)
  assert.equal((await response.json()).code,'platform_operation_rejected')
  assert.equal(f.calls.some(([name])=>name==='upt_save_automation_rule'),false)
 }
 const f=fixture()
 const result=await nativeWaveTwoActionResponse(post(id,base),f.db,id)
 assert.equal(result.status,200)
 assert.deepEqual(f.calls.filter(([name])=>name==='upt_save_automation_rule'),[['upt_save_automation_rule',{
  p_key:'event_readiness',p_enabled:true,p_delay_minutes:0,p_reminder_minutes:null,p_escalation_minutes:null,
  p_cooldown_minutes:0,p_max_retries:0,p_channels:['email'],
 }]])
})

test('all seven event preparation steps confirm only the exact completion and leave the same event usable',async()=>{
 const id=action('onboarding.ts#completeEventOnboardingStep')
 const rpc='upt_complete_event_onboarding_step'
 for(const step of ['briefing','safety','map','workplace','responsible','inventory','confirmed']){
  const f=fixture()
  const response=await nativeWaveTwoActionResponse(post(id,{event_id:event,step}),f.db,id)
  assert.equal(response.status,200,step)
  assert.deepEqual(await response.json(),{value:['undefined'],refresh:true})
  assert.deepEqual(f.calls,[['upt_is_approved',undefined],[rpc,{p_event:event,p_step:step}]])
 }
 for(const fields of [{event_id:event},{event_id:event,step:'ready'},{step:'confirmed'},{event_id:'',step:'briefing'}]){
  const f=fixture()
  const response=await nativeWaveTwoActionResponse(post(id,fields),f.db,id)
  assert.equal(response.status,422,JSON.stringify(fields))
  assert.equal((await response.json()).code,'action_failed')
  assert.deepEqual(f.calls,[['upt_is_approved',undefined]])
 }
})

test('interrupted preparation and missing prerequisites never advertise completion or replay',async()=>{
 const id=action('onboarding.ts#completeEventOnboardingStep'), rpc='upt_complete_event_onboarding_step'
 const fields={event_id:event,step:'inventory'}
 for(const [result,status,code] of [
  [{data:null,error:{code:'P0001',message:'Inventory prerequisite incomplete'}},422,'action_failed'],
  [{data:null,error:{code:'FETCH_ERROR'}},409,'crew_confirmation_unconfirmed'],
  [{data:null},409,'crew_confirmation_unconfirmed'],
  [new TypeError('Fixture connection lost'),409,'crew_confirmation_unconfirmed'],
 ]){
  const f=fixture(),base=f.db.rpc
  f.db.rpc=async(name,args)=>{
   if(name!==rpc)return base(name,args)
   f.calls.push([name,args])
   if(result instanceof Error)throw result
   return result
  }
  const response=await nativeWaveTwoActionResponse(post(id,fields),f.db,id)
  assert.equal(response.status,status)
  const failure=await response.json()
  assert.equal(failure.code,code)
  assert.equal(failure.refresh,undefined)
  assert.equal(failure.redirect,undefined)
  assert.deepEqual(f.calls,[['upt_is_approved',undefined],[rpc,{p_event:event,p_step:'inventory'}]])
 }
 const corrected=fixture()
 assert.equal((await nativeWaveTwoActionResponse(post(id,fields),corrected.db,id)).status,200)
 assert.equal(corrected.calls.filter(([name])=>name===rpc).length,1)
})

test('an unfinished preparation form is distinguished from a valid refreshable platform action',async()=>{
 const id=action('onboarding.ts#completeEventOnboardingStep'), rpc='upt_complete_event_onboarding_step'
 const headers={Origin:origin,'Sec-Fetch-Site':'same-origin'}
 const build=(body,type)=>new Request(origin+'/api/migration/actions',{method:'POST',
  headers:{...headers,...(type?{'Content-Type':type}:{})},body})
 const absent=new FormData()
 absent.set('_id',id)
 const f=fixture()
 for(const [request,status,code] of [
  [build(),415,'invalid_content_type'],
  [build('incomplete upload','multipart/form-data; boundary=fixture'),413,'invalid_form'],
  [post(id,{event_id:event,step:'briefing',note:'x'.repeat(65_536)}),413,'invalid_form'],
  [build(absent),413,'invalid_arguments'],
 ]){
  const response=await nativeWaveTwoActionResponse(request,f.db,id)
  assert.equal(response.status,status)
  assert.equal((await response.json()).code,code)
 }
 assert.deepEqual(f.calls,[])
 const response=await nativeWaveTwoActionResponse(post(id,{event_id:event,step:'briefing'}),f.db,id)
 assert.deepEqual(await response.json(),{value:['undefined'],refresh:true})
 assert.deepEqual(f.calls,[['upt_is_approved',undefined],[rpc,{p_event:event,p_step:'briefing'}]])
})

for(const [name,fields,rpc,args] of [cases[7],cases[9],cases[10]])test('leaving '+name+' aborts its signed transport instead of only ignoring a late result',async()=>{
 const id=action(name)
 const controller=new AbortController()
 const started=Promise.withResolvers(),reply=Promise.withResolvers()
 const calls=[]
 const db={
  auth:{getUser:async()=>({data:{user:{id:u}},error:null})},
  rpc(method,input){
   calls.push([method,input])
   if(method==='upt_is_approved')return Promise.resolve({data:true,error:null})
   assert.equal(method,rpc)
   let retryMode,active
   const q={
    retry(enabled){retryMode=enabled;return q},
    abortSignal(signal){active=signal;return q},
    then(resolve,reject){started.resolve([retryMode,active]);return reply.promise.then(resolve,reject)},
   }
   return q
  },
 }
 const waiting=nativeWaveTwoActionResponse(post(id,fields,{signal:controller.signal}),db,id)
 const [retryMode,signal]=await started.promise
 controller.abort()
 try{
  const result=await waiting
  assert.equal(result.status,409)
  assert.equal((await result.json()).code,'crew_confirmation_unconfirmed')
  assert.equal(retryMode,false)
  assert.ok(signal instanceof AbortSignal)
  assert.equal(signal.aborted,true)
 }finally{
  reply.resolve({data:rpc==='upt_acknowledge_personal_instruction'?item:null,error:null})
 }
 await new Promise(setImmediate)
 assert.deepEqual(calls,[['upt_is_approved',undefined],[rpc,args]])
})

test('crew onboarding reports unconfirmed completion in the active display language without moving to another step',async()=>{
 const selected=action('onboarding.ts#completeEventOnboardingStep')
 const rpc='upt_complete_event_onboarding_step'
 const labels={
  nl:'Wijziging niet bevestigd. Controleer de status voordat je het opnieuw probeert.',
  fr:'La modification n’est pas confirmée. Vérifiez son statut avant de réessayer.',
  en:'The change was not confirmed. Check its status before trying again.',
  de:'Die Änderung ist nicht bestätigt. Prüfe den Status, bevor du es erneut versuchst.',
 }
 for(const [i,step] of ['briefing','safety','map','workplace','responsible','inventory','confirmed'].entries()){
  const locale=['fr','en','de','nl'][i%4]
  const fields={event_id:event,step}
  for(const [receipt,status,expected] of [
   [{data:null,error:{code:'23514',message:'Prerequisite was not ready'}},422,null],
   [{data:{step,completed:true},error:null},409,labels[locale]],
   [{data:null,error:null},200,null],
  ]){
   const f=fixture(receipt)
   const result=await nativeWaveTwoActionResponse(post(selected,fields,{headers:{
    Cookie:'other=value; uptilldawn-language='+locale,'Accept-Language':locale==='nl'?'fr':'nl',
   }}),f.db,selected)
   assert.equal(result.status,status,step)
   assert.equal(result.headers.get('cache-control'),'private, no-store')
   const body=await result.json()
   if(expected)assert.deepEqual(body,{code:'crew_confirmation_unconfirmed',error:expected})
   else if(status===200)assert.deepEqual(body,{value:['undefined'],refresh:true})
   else assert.equal(body.code,'action_failed')
   assert.equal(body.redirect,undefined)
   assert.deepEqual(f.calls,[['upt_is_approved',undefined],[rpc,{p_event:event,p_step:step}]])
  }
 }
 for(const language of ['fr','de','en','pt']){
  const f=fixture({data:false})
  const result=await nativeWaveTwoActionResponse(post(selected,{event_id:event,step:'inventory'},{headers:{
   Cookie:'uptilldawn-language=unknown','Accept-Language':language,
  }}),f.db,selected)
  assert.equal(result.status,409)
  assert.equal((await result.json()).error,labels[language]??labels.nl)
 }
})
