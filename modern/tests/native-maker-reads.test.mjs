import test from "node:test"
import assert from "node:assert/strict"
import app from "../src/api/worker.ts"
import {
 makerReadResponse,godSourceReadResponse,userErrorReportReadResponse
} from "../src/api/native-maker-reads.ts"

const origin="https://uptilldawn-modern-main.uptilldawn.workers.dev"
const qa="https://npbjrtiolqperdgljnhi.supabase.co"
const validId="aaaabbbb-cccc-4ddd-8eee-000000000001"
const cookie="uptilldawn-god-session=maker-token"
const rule={automation_key:"fixture",label:"Fixture rule",description:"Synthetic",enabled:true,last_run_at:null}
const roleRule=role=>({role,feature_key:"chat",label:"Fixture chat",group_key:"work",visible:true,enabled:true,condition_key:"always",sort_order:10,settings:{}})
const errors=[{id:validId,status:"reported",route:"/fixture",error_message:"Synthetic report",created_at:"2026-03-16T18:00:00Z",updated_at:"2026-03-16T18:00:00Z",reported_count:1}]
function fixture({valid=true,owner=true,approved=true,role="staff",report=errors,automationRows=[rule],roleRules=args=>({data:[roleRule(args.p_role)],error:null})}={}){
 const calls=[]
 const db={
  rpc:async(name,args)=>{
   calls.push([name,args])
   switch(name){
    case "upt_god_session_valid":return {data:valid,error:null}
    case "upt_current_is_owner":return {data:owner,error:null}
    case "upt_current_effective_role":return {data:role,error:null}
    case "upt_god_role_rules":return roleRules(args)
    case "upt_god_error_reports":return {data:errors,error:null}
    case "upt_god_data_catalog":return {data:[{table:"events"}],error:null}
    case "upt_god_data_rows":return {data:[{id:validId}],error:null}
    case "upt_god_upload_security_audit":return {data:[{status:"clean"}],error:null}
    case "upt_is_approved":return {data:approved,error:null}
    default:throw Error("Unexpected RPC "+name)
   }
  },
  from:table=>{
   calls.push(["from",table])
   if(table==="automation_rules")return {
    select:columns=>{
     calls.push(["select",columns])
     return {order:key=>{calls.push(["order",key]);return Promise.resolve({data:automationRows,error:null})}}
    }}
   if(table==="user_error_reports")return {
    select:columns=>{
     calls.push(["select",columns])
     return {eq:(column,id)=>{calls.push(["eq",column,id]);
      return {maybeSingle:async()=>({data:report[0]??null,error:null})}}}
    }}
   throw Error("Unexpected table "+table)
  }
 }
 return {db,calls}
}
function get(path,headers={}){return new Request(origin+path,{headers})}
test("Maker studio always requires original God cookie AND signed upt_god_session_valid RPC",async()=>{
 const empty=fixture()
 const missing=await makerReadResponse(empty.db,get("/api/god/rules?role=staff"),"","/api/god/rules")
 assert.equal(missing.status,401)
 assert.deepEqual(await missing.json(),{error:"Meld opnieuw aan bij God Mode."})
 assert.deepEqual(empty.calls,[])
 const invalid=fixture({valid:false})
 const denied=await makerReadResponse(invalid.db,get("/api/god/rules?role=staff"),cookie,"/api/god/rules")
 assert.equal(denied.status,401)
 assert.deepEqual(await denied.json(),{error:"God Mode sessie verlopen."})
 assert.deepEqual(invalid.calls,[["upt_god_session_valid",{p_token:"maker-token"}]])
 const wrongOrigin=fixture()
 const blocked=await makerReadResponse(wrongOrigin.db,get("/api/god/data",{Origin:"https://attacker.invalid"}),cookie,"/api/god/data")
 assert.equal(blocked.status,403)
 assert.deepEqual(wrongOrigin.calls,[])
})
test("God Mode role rules preserve validation, RLS token and original JSON",async()=>{
 const f=fixture()
 const res=await makerReadResponse(f.db,get("/api/god/rules?role=admin"),cookie,"/api/god/rules")
 assert.equal(res.status,200)
 assert.deepEqual(await res.json(),{rules:[roleRule("admin")]})
 assert.deepEqual(f.calls,[
  ["upt_god_session_valid",{p_token:"maker-token"}],
  ["upt_god_role_rules",{p_token:"maker-token",p_role:"admin"}]
 ])
 const broken=await makerReadResponse(fixture().db,get("/api/god/rules?role=god"),cookie,"/api/god/rules")
 assert.equal(broken.status,400)
 assert.deepEqual(await broken.json(),{error:"Ongeldige rol."})
})
test("God Mode keeps unavailable role rules distinct from genuinely empty settings",async()=>{
 for(const [data,error,status] of [[[],null,200],[null,null,503],[[],{code:"timeout"},503],
 [null,{message:"internal fixture"},503],[[roleRule("staff")],null,503],
 [[roleRule("admin"),roleRule("admin")],null,503]]){
  const f=fixture({roleRules:()=>({data,error})})
  const res=await makerReadResponse(f.db,get("/api/god/rules?role=admin"),cookie,"/api/god/rules")
  assert.equal(res.status,status)
  assert.equal(res.headers.get("cache-control"),"no-store")
  assert.deepEqual(await res.json(),status===200?{rules:[]}:{error:"Rolregels konden niet worden geladen."})
  assert.equal(f.calls.length,2)
 }
})
test("Maker automation rules and preview role never trust browser-supplied role or owner",async()=>{
 const f=fixture()
 const res=await makerReadResponse(f.db,get("/api/god/automation-rules"),cookie,"/api/god/automation-rules")
 assert.equal(res.status,200)
 assert.deepEqual(await res.json(),{rules:[rule]})
 assert.deepEqual(f.calls.map(x=>x[0]),[
  "upt_god_session_valid","upt_current_is_owner","from","select","order"
 ])
 const denied=fixture({owner:false})
 const r=await makerReadResponse(denied.db,get("/api/god/preview-role"),cookie,"/api/god/preview-role")
 assert.equal(r.status,403)
 assert.deepEqual(await r.json(),{error:"Alleen de maker kan rolvoorbeelden openen."})
 assert.ok(!denied.calls.some(x=>x[0]==="upt_current_effective_role"))
 const allowed=fixture({role:"responsible_lead"})
 const yes=await makerReadResponse(allowed.db,get("/api/god/preview-role"),cookie,"/api/god/preview-role")
 assert.deepEqual(await yes.json(),{role:"responsible_lead"})
})
test("Worker automation lists distinguish empty, disabled, malformed and contradictory rule receipts",async()=>{
 const path="/api/god/automation-rules"
 for(const [automationRows,status] of [[[],200],[[{...rule,enabled:false}],200],[[null],503],[[{...rule,enabled:"false"}],503],
  [[rule,{...rule,enabled:false}],503],[[{...rule,description:4}],503],[[{...rule,last_run_at:{}}],503]]){
  const f=fixture({automationRows})
  const result=await makerReadResponse(f.db,get(path),cookie,path)
  assert.equal(result.status,status)
  assert.equal(result.headers.get("cache-control"),"no-store")
  assert.deepEqual(await result.json(),status===200?{rules:automationRows}:{error:"De automatiseringsinstellingen zijn tijdelijk niet controleerbaar."})
  assert.deepEqual(f.calls.map(x=>x[0]),["upt_god_session_valid","upt_current_is_owner","from","select","order"])
 }
})

test("Maker data catalog, bounded row offset and error summary are token-scoped",async()=>{
 const f=fixture()
 const catalog=await makerReadResponse(f.db,get("/api/god/data"),cookie,"/api/god/data")
 assert.deepEqual(await catalog.json(),{data:[{table:"events"}]})
 const rows=await makerReadResponse(f.db,get("/api/god/data?table=events&offset=14"),cookie,"/api/god/data")
 assert.deepEqual(await rows.json(),{data:[{id:validId}]})
 assert.ok(f.calls.some(([name,args])=>name==="upt_god_data_rows"&&args.p_offset===14&&args.p_table==="events"))
 const tooLarge=fixture()
 const invalid=await makerReadResponse(tooLarge.db,get("/api/god/data?table=events&offset=100001"),cookie,"/api/god/data")
 assert.equal(invalid.status,400)
 assert.equal(tooLarge.calls.filter(x=>x[0]==="upt_god_data_rows").length,0)
 const report=fixture()
 const status=await makerReadResponse(report.db,get("/api/god/error-reports?limit=500"),cookie,"/api/god/error-reports")
 assert.deepEqual(await status.json(),{reports:errors})
 assert.ok(report.calls.some(([name,args])=>name==="upt_god_error_reports"&&args.p_limit===100))
})
test("legacy God view DTO requires owner, rejects unknown RPC, keeps no-token fallback",async()=>{
 const denied=fixture({owner:false})
 const noOwner=await godSourceReadResponse(denied.db,cookie,["upt_god_session_valid"])
 assert.equal(noOwner.status,403)
 assert.deepEqual(await noOwner.json(),{error:"view_data_unavailable"})
 const bad=await godSourceReadResponse(fixture().db,cookie,["upt_god_repository_secret"])
 assert.equal(bad.status,400)
 const missing=await godSourceReadResponse(fixture().db,"",["upt_god_upload_security_audit"])
 assert.deepEqual(await missing.json(),{value:{data:[],error:null}})
 const missingValidity=await godSourceReadResponse(fixture().db,"",["upt_god_session_valid"])
 assert.deepEqual(await missingValidity.json(),{value:{data:false,error:null}})
 const ok=fixture()
 const audit=await godSourceReadResponse(ok.db,cookie,["upt_god_upload_security_audit"])
 assert.deepEqual(await audit.json(),{value:{data:[{status:"clean"}],error:null}})
 assert.deepEqual(ok.calls.at(-1),["upt_god_upload_security_audit",{p_token:"maker-token",p_limit:200}])
})
test("stalled signed upload audit is cancelled and stays unknown, not an empty success",async t=>{
 t.mock.timers.enable({apis:["setTimeout"]})
 const f=fixture(),rpc=f.db.rpc
 let started=false,signal
 f.db.rpc=(name,args)=>{
  if(name!=="upt_god_upload_security_audit")return rpc(name,args)
  assert.deepEqual(args,{p_token:"maker-token",p_limit:200})
  started=true
  return {abortSignal:value=>{signal=value;return new Promise(()=>{})}}
 }
 const response=godSourceReadResponse(f.db,cookie,["upt_god_upload_security_audit"])
 while(!started)await Promise.resolve()
 assert.equal(signal.aborted,false)
 t.mock.timers.tick(3400)
 const result=await response
 assert.equal(signal.aborted,true)
 assert.equal(result.status,503)
 assert.equal(result.headers.get("cache-control"),"private, no-store")
 assert.deepEqual(await result.json(),{error:"view_data_unavailable"})
})
for(const name of ["upt_god_session_valid","upt_god_upload_security_audit"]){
 test("cancelled legacy Maker read settles without a replay: "+name,async()=>{
  const f=fixture(),rpc=f.db.rpc,controller=new AbortController()
  let observed,finish,signal,retries=0
  const started=new Promise(resolve=>{observed=resolve})
  const held=new Promise(resolve=>{finish=resolve})
  f.db.rpc=(fn,args)=>{
   if(fn!==name)return rpc(fn,args)
   f.calls.push([fn,args])
   const call=Object.assign(held,{
    retry(enabled){assert.equal(enabled,false);retries++;return call},
    abortSignal(value){signal=value;return call},
   })
   observed()
   return call
  }
  const pending=godSourceReadResponse(f.db,cookie,[name],controller.signal)
  let guard
  try{
   await started
   controller.abort()
   const response=await Promise.race([pending,new Promise(resolve=>{guard=setTimeout(()=>resolve(null),300)})])
   assert.ok(response,"an interrupted Maker request should not wait for storage")
   assert.equal(response.status,503)
   assert.equal(response.headers.get("cache-control"),"private, no-store")
   assert.deepEqual(await response.json(),{error:"view_data_unavailable"})
   assert.equal(signal?.aborted,true)
   assert.equal(retries,1)
   assert.deepEqual(f.calls.map(([fn])=>fn),["upt_current_is_owner",name])
  }finally{clearTimeout(guard);finish({data:true,error:null});await pending}
 })
}
test("a legacy Maker session outage does not look like a confirmed sign-out",async()=>{
 for(const [data,expectedStatus] of [[true,200],[false,200],[null,503],[[],503]]){
  const f=fixture({valid:data})
  const response=await godSourceReadResponse(f.db,cookie,["upt_god_session_valid"])
  assert.equal(response.status,expectedStatus)
  assert.deepEqual(await response.json(),expectedStatus===200?{value:{data,error:null}}:{error:"view_data_unavailable"})
  assert.deepEqual(f.calls.map(([fn])=>fn),["upt_current_is_owner","upt_god_session_valid"])
 }
})
test("error report GET preserves original approval, UUID and private RLS result",async()=>{
 const no=fixture({approved:false})
 const rejected=await userErrorReportReadResponse(no.db,get("/api/error-reports?id="+validId))
 assert.equal(rejected.status,401)
 assert.deepEqual(await rejected.json(),{error:"Aanmelden vereist."})
 assert.ok(!no.calls.some(x=>x[0]==="from"))
 const f=fixture()
 const good=await userErrorReportReadResponse(f.db,get("/api/error-reports?id="+validId))
 assert.equal(good.status,200)
 assert.deepEqual(await good.json(),{report:errors[0]})
 assert.equal(good.headers.get("cache-control"),"no-store")
 assert.deepEqual(f.calls.filter(x=>x[0]==="eq"),[["eq","id",validId]])
 const malformed=await userErrorReportReadResponse(fixture().db,get("/api/error-reports?id=../etc"))
 assert.equal(malformed.status,400)
 assert.deepEqual(await malformed.json(),{error:"Ongeldig foutrapport."})
 const cross=await userErrorReportReadResponse(fixture().db,get("/api/error-reports?id="+validId,{"Sec-Fetch-Site":"cross-site"}))
 assert.equal(cross.status,403)
 const empty=await userErrorReportReadResponse(fixture({report:[]}).db,get("/api/error-reports?id="+validId))
 assert.equal(empty.status,404)
 for(const row of [{...errors[0],id:"aaaabbbb-cccc-4ddd-8eee-000000000002"},
  {...errors[0],status:"resolved"}, {...errors[0],updated_at:"unknown"},[]]){
  const rejected=await userErrorReportReadResponse(
   fixture({report:[row]}).db,get("/api/error-reports?id="+validId))
  assert.equal(rejected.status,503)
  assert.equal(rejected.headers.get("cache-control"),"no-store")
  assert.match((await rejected.json()).error,/tijdelijk/)
 }
})
test("the seven newly native GET and read DTO endpoints deny anonymous calls without touching legacy backend",async()=>{
 let legacy=0
 const env={SUPABASE_URL:qa,SUPABASE_ANON_KEY:"sb_publishable_test",
  UPT_MIGRATION_ALLOW_WRITES:"false",
  MAIN_AUTH:{fetch:async()=>{legacy++;return Response.json({value:"leaked"})}}}
 for(const path of ["/api/god/automation-rules","/api/god/preview-role","/api/god/rules?role=admin",
  "/api/god/data","/api/god/error-reports","/api/error-reports?id="+validId]){
  const r=await app.request(origin+path,{},env)
  assert.equal(r.status,401,path)
 }
 const dto=await app.request(origin+"/api/migration/view-data",{
  method:"POST",headers:{Origin:origin,"Content-Type":"application/json"},
  body:JSON.stringify({id:"god-session-rpc",args:["upt_god_session_valid"]})
 },env)
 assert.equal(dto.status,401)
 assert.equal(legacy,0)
})
test("the standalone worker rejects a stale original bridge request before routing",async()=>{
 const env={SUPABASE_URL:qa,SUPABASE_ANON_KEY:"sb_publishable_test"}
 const direct=await app.request(origin+"/api/v1/health",{headers:{"X-UpTillDawn-Main-Bridge":"original-read-v1"}},env)
 assert.equal(direct.status,508)
 assert.deepEqual(await direct.json(),{error:"main_backend_recursion_blocked"})
})

test("ownership or approval outage is not an authoritative refusal and never starts the protected read",async()=>{
 const checks=[
  ["upt_current_is_owner",403,true,f=>makerReadResponse(f.db,get("/api/god/automation-rules"),cookie,"/api/god/automation-rules")],
  ["upt_current_is_owner",403,true,f=>makerReadResponse(f.db,get("/api/god/preview-role"),cookie,"/api/god/preview-role")],
  ["upt_current_is_owner",403,false,f=>godSourceReadResponse(f.db,cookie,["upt_god_upload_security_audit"])],
  ["upt_is_approved",401,false,f=>userErrorReportReadResponse(f.db,get("/api/error-reports?id="+validId))],
 ]
 for(const [gate,denial,requiresGod,run] of checks){
  for(const [result,status] of [
   [{data:false,error:null},denial], [{data:null,error:null},503],
   [{data:"true",error:null},503], [{data:false,error:{message:"synthetic outage"}},503],
   [new Error("synthetic transport error"),503],
  ]){
   const f=fixture(),rpc=f.db.rpc
   const calls=[]
   f.db.rpc=(name,args)=>{
    calls.push(name)
    if(name!==gate)return rpc(name,args)
    if(result instanceof Error)throw result
    return Promise.resolve(result)
   }
   const response=await run(f)
   assert.equal(response.status,status,gate+" expected "+status)
   assert.match(response.headers.get("cache-control"),/no-store/)
   assert.deepEqual(calls,requiresGod?["upt_god_session_valid",gate]:[gate])
   assert.ok(!f.calls.some(([name])=>name==="from"))
  }
 }
})

test("stalled Maker ownership read times out, requests no retry and never loads preview",async t=>{
 t.mock.timers.enable({apis:["setTimeout"]})
 const f=fixture(),rpc=f.db.rpc
 let gateCalls=0,retries=[],signal
 f.db.rpc=(name,args)=>{
  if(name!=="upt_current_is_owner")return rpc(name,args)
  gateCalls++
  return {retry:enabled=>{retries.push(enabled);return {
   abortSignal:value=>{signal=value;return new Promise(()=>{})}
  }}}
 }
 const response=makerReadResponse(f.db,get("/api/god/preview-role"),cookie,"/api/god/preview-role")
 await new Promise(resolve=>setImmediate(resolve))
 t.mock.timers.tick(4500)
 await new Promise(resolve=>setImmediate(resolve))
 assert.equal(signal?.aborted,true)
 assert.equal((await response).status,503)
 assert.equal(gateCalls,1)
 assert.deepEqual(retries,[false])
 assert.deepEqual(f.calls,[["upt_god_session_valid",{p_token:"maker-token"}]])
})
test("God Data does not report empty or populated results after an incomplete read receipt",async()=>{
 for(const error of [undefined,false,0,""]){
  const f=fixture()
  const lookup=f.db.rpc
  let reads=0
  f.db.rpc=(name,args)=>{
   if(name!=="upt_god_data_catalog"&&name!=="upt_god_data_rows")return lookup(name,args)
   reads++
   const data=name==="upt_god_data_rows"?[{id:validId}]:[]
   return Promise.resolve(error===undefined?{data}:{data,error})
  }
  for(const path of ["/api/god/data","/api/god/data?table=events&offset=0"]){
   const response=await makerReadResponse(f.db,get(path),cookie,"/api/god/data")
   assert.equal(response.status,503)
   assert.deepEqual(await response.json(),{error:"Gegevens konden niet worden geladen."})
  }
  assert.equal(reads,2)
 }
})

test('Maker rules view publishes only confirmed settings for the currently selected role',async()=>{
 for(const role of ['staff','responsible_lead','admin']){
  const chat={...roleRule(role),settings:{menu:'crew'}},stock={...roleRule(role),feature_key:'stock',
   label:'Voorraad',condition_key:'assigned_workplace_role',sort_order:20,visible:true,enabled:false}
  const known=[chat,stock]
  for(const [reply,status] of [
   [{data:known},503],
   [{data:known,error:null},200],
   [{data:[chat,{...stock,enabled:null}],error:null},503],
   [{data:[chat,{...stock,condition_key:'pending'}],error:null},503],
   [{data:[chat,{...stock,sort_order:20.5}],error:null},503],
   [{data:[chat,{...stock,feature_key:''}],error:null},503],
   [{data:[chat,{...stock,label:null}],error:null},503],
   [{data:known,error:{code:'temporary_service'}},503],
  ]){
   const f=fixture({roleRules:()=>reply})
   const response=await makerReadResponse(f.db,get('/api/god/rules?role='+role),cookie,'/api/god/rules')
   assert.equal(response.status,status,role)
   assert.equal(response.headers.get('cache-control'),'no-store')
   assert.deepEqual(await response.json(),status===200?{rules:known}:{error:'Rolregels konden niet worden geladen.'})
   assert.deepEqual(f.calls.at(-1),['upt_god_role_rules',{p_token:'maker-token',p_role:role}])
   assert.equal(f.calls.length,2)
  }
 }
})

test('personal report tracking requires one current selection and preserves status without a new report',async()=>{
 const tracked='/api/error-reports?id='+validId
 const second='aaaabbbb-cccc-4ddd-8eee-000000000002'
 const ambiguous=fixture()
 const mixed=await userErrorReportReadResponse(ambiguous.db,get(tracked+'&id='+second))
 assert.equal(mixed.status,400)
 assert.deepEqual(await mixed.json(),{error:'Ongeldig foutrapport.'})
 assert.ok(!ambiguous.calls.some(([kind])=>kind==='from'))
 const current={...errors[0],updated_at:'2026-03-16T18:00:00.010002Z'}
 for(const [row,status] of [
  [{...current,status:'processing'},200],
  [{...current,status:'needs_maker',maker_action_required:true},200],
  [{...current,status:'failed',auto_action:'reload'},200],
  [{...current,status:'dismissed'},200],
  [{...current,status:'resolved',resolved_at:'2026-03-16T18:00:00.010003Z',maker_action_required:false},503],
  [{...current,status:'resolved',resolved_at:'2026-03-16T18:00:00.010001Z',maker_action_required:true},503],
  [{...current,status:'auto_resolved',resolved_at:'2026-03-16T18:00:00.010001Z',maker_action_required:false},200],
 ]){
  const f=fixture({report:[row]})
  const response=await userErrorReportReadResponse(f.db,get(tracked))
  assert.equal(response.status,status,JSON.stringify(row))
  assert.equal(response.headers.get('cache-control'),'no-store')
  if(status===200)assert.deepEqual(await response.json(),{report:row})
  else assert.match((await response.json()).error,/tijdelijk/)
  assert.deepEqual(f.calls.filter(([kind])=>kind==='eq'),[['eq','id',validId]])
  assert.equal(f.calls[0][0],'upt_is_approved')
 }
})
