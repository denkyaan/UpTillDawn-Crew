import test from "node:test"
import assert from "node:assert/strict"
import {readFileSync} from "node:fs"
import app from "../src/api/worker.ts"
import {administrationCsvResponse} from "../src/api/native-administration-exports.ts"
import {financeCsv} from "../../lib/administration/finance-report.ts"

const origin="https://uptilldawn-modern-main.uptilldawn.workers.dev"
const qa="https://npbjrtiolqperdgljnhi.supabase.co"
const financePath="/api/administration/finance/summary/export"
const ticketsPath="/api/administration/ticketing/event-summary"
const salesPath="/api/administration/ticketing/export"
const payrollPath="/api/administration/payroll/export"
const one="aaaabbbb-cccc-dddd-eeee-000000000001"
const two="aaaabbbb-cccc-dddd-eeee-000000000002"
const rows=[
 {event_id:two,source:"weeztix",sale_rows:"2",quantity:"4",gross_cents:"250"},
 {event_id:one,source:"weeztix",sale_rows:"1",quantity:"3",gross_cents:"100"},
 {event_id:two,source:"eventpay",sale_rows:"3",quantity:"5",gross_cents:"500"},
]
function stub(permission=true,data={unpaid:"1",partial:"0",settled:"5",overpaid:"2"},summary=rows){
 const calls=[]
 const db={rpc:async name=>{
  calls.push(name)
  switch(name){
   case "upt_can_manage_administration":return {data:permission,error:null}
   case "upt_administration_finance_summary":return {data,error:null}
   case "upt_ticket_sales_summary":return {data:summary,error:null}
   default:throw Error("unexpected RPC "+name)
  }
 }}
 return {db,calls}
}
test("native CSV never queries finance or sales without original administration grant",async()=>{
 const x=stub(false)
 for(const kind of ["finance","tickets"]){
  const r=await administrationCsvResponse(x.db,kind)
  assert.equal(r.status,403)
  assert.deepEqual(await r.json(),{error:"forbidden"})
 }
 assert.deepEqual(x.calls,["upt_can_manage_administration","upt_can_manage_administration"])
 const broken={rpc:async name=>name==="upt_can_manage_administration"?{data:null,error:{message:"offline"}}:Promise.reject(Error("data breach"))}
 assert.equal((await administrationCsvResponse(broken,"finance")).status,503)
 const crash={rpc:async()=>{throw Error("private backend details")}}
 const denied=await administrationCsvResponse(crash,"tickets")
 assert.equal(denied.status,503)
 assert.deepEqual(await denied.json(),{error:"report_unavailable"})
})
test("original finance CSV is byte-for-byte preserved: BOM, semicolons, CRLF and filename",async()=>{
 const x=stub()
 const r=await administrationCsvResponse(x.db,"finance")
 assert.equal(r.status,200)
 assert.equal(r.headers.get("content-type"),"text/csv; charset=utf-8")
 assert.equal(r.headers.get("content-disposition"),'attachment; filename="invoice-reconciliation-summary.csv"')
 assert.equal(r.headers.get("cache-control"),"private, no-store")
 assert.equal(r.headers.get("x-content-type-options"),"nosniff")
 assert.equal(Buffer.from(await r.arrayBuffer()).toString("utf8"),financeCsv([["status","invoice_count"],["unpaid","1"],["partial","0"],["settled","5"],["overpaid","2"]]))
 assert.deepEqual(x.calls,["upt_can_manage_administration","upt_administration_finance_summary"])
})
test("original ticket CSV retains sorted event aggregation, unique sources and integer cents",async()=>{
 const x=stub()
 const r=await administrationCsvResponse(x.db,"tickets")
 assert.equal(r.status,200)
 assert.equal(r.headers.get("content-disposition"),'attachment; filename="ticket-event-summary.csv"')
 assert.equal(Buffer.from(await r.arrayBuffer()).toString("utf8"),financeCsv([
  ["event_id","source_count","sale_rows","quantity","gross_cents"],
  [one,"1","1","3","100"],
  [two,"2","5","9","750"]
 ]))
 assert.deepEqual(x.calls,["upt_can_manage_administration","upt_ticket_sales_summary"])
})
test("source invalid responses fail closed and cannot be passed as successful exports",async()=>{
 const finance=stub(true,{unpaid:"1",partial:"0",settled:"-1",overpaid:"0"})
 const r1=await administrationCsvResponse(finance.db,"finance")
 assert.equal(r1.status,503)
 assert.deepEqual(await r1.json(),{error:"invalid_report_data"})
 const badTickets=stub(true,{},[{event_id:one,source:"eventpay",sale_rows:"1",quantity:"2",gross_cents:"1.2"}])
 const r2=await administrationCsvResponse(badTickets.db,"tickets")
 assert.equal(r2.status,503)
 assert.deepEqual(await r2.json(),{error:"invalid_report_data"})
 const rpcError={rpc:async name=>name==="upt_can_manage_administration"?{data:true,error:null}:{data:null,error:{code:"offline"}}}
 for(const kind of ["finance","tickets"]){
  const r=await administrationCsvResponse(rpcError,kind)
  assert.equal(r.status,503)
  assert.deepEqual(await r.json(),{error:"report_unavailable"})
 }
})
test("duplicate stored event-source subtotals never produce a downloadable CSV",async()=>{
 for(const kind of ["tickets","ticket-sales"]){
  const duplicate=stub(true,{},[...rows,{...rows[0],gross_cents:"350"}])
  const report=await administrationCsvResponse(duplicate.db,kind)
  assert.equal(report.status,503)
  assert.equal(report.headers.get("content-disposition"),null)
  assert.deepEqual(await report.json(),{error:"invalid_report_data"})
  assert.deepEqual(duplicate.calls,["upt_can_manage_administration","upt_ticket_sales_summary"])
 }
})
test("ticket-sales CSV retains all source rows, case-insensitive event filtering and exact filename",async()=>{
 const x=stub()
 const r=await administrationCsvResponse(x.db,"ticket-sales",two.toUpperCase())
 assert.equal(r.status,200)
 assert.equal(r.headers.get("content-disposition"),'attachment; filename="ticket-sales.csv"')
 assert.equal(Buffer.from(await r.arrayBuffer()).toString("utf8"),financeCsv([
  ["event_id","source","sale_rows","quantity","gross_cents"],
  [two,"weeztix","2","4","250"],[two,"eventpay","3","5","500"]
 ]))
 assert.deepEqual(x.calls,["upt_can_manage_administration","upt_ticket_sales_summary"])
 const bad=stub()
 const rejected=await administrationCsvResponse(bad.db,"ticket-sales","a-bad-event")
 assert.equal(rejected.status,400)
 assert.deepEqual(await rejected.json(),{error:"invalid_event"})
 assert.deepEqual(bad.calls,["upt_can_manage_administration","upt_ticket_sales_summary"])
 const all=await administrationCsvResponse(stub().db,"ticket-sales")
 assert.equal(all.status,200)
 const raw=Buffer.from(await all.arrayBuffer()).toString("utf8")
 assert.ok(raw.includes(one)&&raw.includes(two))
})

test("approved payroll rows are exported byte-identically; invalid event, empty, oversized and malformed sets fail closed",async()=>{
 const event=one
 const payrollRow={
  session_id:two,event_id:event,event_name:"Fixture rave",user_id:one,
  full_name:"Crew person",timesheet_status:"approved",
  started_at:"2026-11-22T10:00:00Z",ended_at:"2026-11-22T11:00:00Z",
  gross_seconds:"3600",break_seconds:"600",net_seconds:"3000"
 }
 const calls=[]
 const db={rpc:async(name,args)=>{
  calls.push({name,args})
  if(name==="upt_can_manage_administration")return {data:true,error:null}
  if(name==="upt_administration_payroll_rows")return {data:[payrollRow],error:null}
  throw Error("unexpected RPC")
 }}
 const r=await administrationCsvResponse(db,"payroll",event)
 assert.equal(r.status,200)
 assert.equal(r.headers.get("content-disposition"),'attachment; filename="approved-payroll-'+event+'.csv"')
 const {payrollCsv}=await import("../../lib/administration/payroll-export.ts")
 assert.equal(Buffer.from(await r.arrayBuffer()).toString("utf8"),payrollCsv([payrollRow]))
 assert.deepEqual(calls,[{name:"upt_can_manage_administration",args:undefined},
  {name:"upt_administration_payroll_rows",args:{p_event:event}}])
 const invalid=await administrationCsvResponse(db,"payroll","traversal")
 assert.equal(invalid.status,422)
 assert.deepEqual(await invalid.json(),{error:"event_required"})
 assert.equal(calls.length,3)
 for(const [rows,code,status]of [
  [[],"no_approved_timesheets",422],
  [new Array(10001).fill(payrollRow),"export_too_large",413],
  [[{...payrollRow,net_seconds:"3700"}],"invalid_payroll_data",409]
 ]){
  const scoped={rpc:async name=>name==="upt_can_manage_administration"?{data:true,error:null}:{data:rows,error:null}}
  const res=await administrationCsvResponse(scoped,"payroll",event)
  assert.equal(res.status,status)
  assert.deepEqual(await res.json(),{error:code})
 }
 const failed={rpc:async name=>name==="upt_can_manage_administration"?{data:true,error:null}:{data:null,error:{code:"offline"}}}
 const report=await administrationCsvResponse(failed,"payroll",event)
 assert.equal(report.status,409)
 assert.deepEqual(await report.json(),{error:"payroll_unavailable"})
})

test("all four candidate CSV export paths reject anonymous callers natively, without Next binding",async()=>{
 let forwarded=0
 const env={SUPABASE_URL:qa,SUPABASE_ANON_KEY:"sb_publishable_test",
  UPT_MIGRATION_ALLOW_WRITES:"false",
  MAIN_AUTH:{fetch:async()=>{forwarded++;return Response.json({private:"upstream"})}}
 }
 for(const path of [financePath,ticketsPath,salesPath,payrollPath]){
  const r=await app.request(origin+path,{},env)
  assert.equal(r.status,401,path)
  assert.deepEqual(await r.json(),{error:path===payrollPath?"access_denied":"forbidden"})
  assert.equal(r.headers.get("cache-control"),"private, no-store")
 }
 assert.equal(forwarded,0)
})
test("source and new CSV routes share exact validators and require signed RLS permission",()=>{
 const file=path=>readFileSync(new URL(path,import.meta.url),"utf8")
 const originalFinance=file("../../app/api/administration/finance/summary/export/route.ts")
 const originalTickets=file("../../app/api/administration/ticketing/event-summary/route.ts")
 const native=file("../src/api/native-administration-exports.ts")
 const worker=file("../src/api/worker.ts")
 for(const expression of ["financeCsv(","financeSummaryKeys","validateFinanceSummary(","upt_administration_finance_summary"])
  assert.ok(originalFinance.includes(expression)&&native.includes(expression),expression)
 for(const expression of ["financeCsv(","ticketSalesByEvent(","validateTicketSalesSummary(","upt_ticket_sales_summary"])
  assert.ok(originalTickets.includes(expression)&&native.includes(expression),expression)
 assert.ok(native.includes('upt_can_manage_administration'))
 assert.ok(native.includes('["status","invoice_count"]'))
 assert.ok(native.includes('["event_id","source_count","sale_rows","quantity","gross_cents"]'))
 assert.ok(worker.includes('sourceReadSession(c.req.raw,c.env)'))
 assert.ok(worker.includes('attachSourceCookies(await administrationCsvResponse('))
 const qaConfig=JSON.parse(file("../wrangler.main-qa.jsonc"))
 assert.equal(qaConfig.vars.UPT_MIGRATION_ALLOW_WRITES,"false")
})

const exportOrigin="https://uptilldawn-main.uptilldawn.workers.dev"
const exportEnv={SUPABASE_URL:qa,SUPABASE_ANON_KEY:"sb_publishable_route_fixture",
 UPT_MIGRATION_NATIVE_AUTH_ENABLED:"true",UPT_MIGRATION_RUNTIME_TARGET:"main-standalone",
 UPT_MIGRATION_ALLOW_WRITES:"false"}
const encode=value=>Buffer.from(JSON.stringify(value)).toString("base64url")
const epoch=Math.floor(Date.now()/1000)
const accessToken=encode({alg:"HS256",typ:"JWT"})+"."+encode({sub:one,exp:epoch+3600})+".synthetic"
const cookie="sb-"+new URL(qa).hostname.split(".")[0]+"-auth-token=base64-"+encode({
 access_token:accessToken,refresh_token:"fixture-refresh",expires_at:epoch+3600,
 user:{id:one,app_metadata:{},user_metadata:{}},
})
const payroll={session_id:two,event_id:one,event_name:"Fixture rave",user_id:one,
 full_name:"Crew person",timesheet_status:"approved",started_at:"2026-11-22T10:00:00Z",
 ended_at:"2026-11-22T11:00:00Z",gross_seconds:"3600",break_seconds:"600",net_seconds:"3000"}
const routed=[
 [financePath,"upt_administration_finance_summary",{unpaid:"1",partial:"0",settled:"5",overpaid:"2"},"invoice-reconciliation-summary.csv"],
 [ticketsPath,"upt_ticket_sales_summary",rows,"ticket-event-summary.csv"],
 [salesPath+"?event="+one,"upt_ticket_sales_summary",rows,"ticket-sales.csv"],
 [payrollPath+"?event="+one,"upt_administration_payroll_rows",[payroll],"approved-payroll-"+one+".csv"],
]
const sessionRpc="upt_current_session_context",permissionRpc="upt_can_manage_administration"
const identity={id:one,role:"staff",approved:true,account_blocked:false,is_owner:false}
function routedFixture(t,resolve){
 const calls=[]
 t.mock.method(globalThis,"fetch",async(input,init)=>{
  const req=new Request(input,init)
  const url=new URL(req.url)
  assert.equal(url.origin,qa,"All requests must be handled by the simulated database")
  assert.equal(req.method,"POST")
  assert.equal(req.headers.get("authorization"),"Bearer "+accessToken)
  assert.match(url.pathname,/^\/rest\/v1\/rpc\//)
  const name=url.pathname.split("/").at(-1)
  calls.push({name,signal:req.signal})
  if(name===sessionRpc)return Response.json([identity])
  return resolve(name,req)
 })
 return calls
}
const requestCsv=(path,signal)=>app.request(new Request(exportOrigin+path,{headers:{Cookie:cookie},signal}),{},exportEnv)
test("all four signed Main CSV downloads keep the original reports and event scope",async t=>{
 let route
 const calls=routedFixture(t,async(name,req)=>{
  if(name===permissionRpc)return Response.json(true)
  assert.equal(name,route[1])
  assert.deepEqual(await req.json(),name==="upt_administration_payroll_rows"?{p_event:one}:{})
  return Response.json(route[2])
 })
 for(route of routed){
  const before=calls.length
  const response=await requestCsv(route[0])
  assert.equal(response.status,200,route[0])
  assert.equal(response.headers.get("content-disposition"),'attachment; filename="'+route[3]+'"')
  assert.equal(response.headers.get("cache-control"),"private, no-store")
  assert.equal(response.headers.get("x-content-type-options"),"nosniff")
  assert.equal(response.headers.get("location"),null)
  const csv=await response.text()
  assert.ok(csv.includes(";"))
  if(route[0].startsWith(salesPath+"?")){assert.ok(csv.includes(one));assert.ok(!csv.includes(two))}
  assert.deepEqual(calls.slice(before).map(c=>c.name),[sessionRpc,permissionRpc,route[1]])
 }
})
test("signed Main CSV returns no attachment or false empty result when the grant or data read fails",async t=>{
 let mode="denied"
 let route
 const calls=routedFixture(t,name=>{
  if(name===permissionRpc)return mode==="denied"?Response.json(false):mode==="grant-outage"?
   Response.json({message:"private fixture"},{status:503}):Response.json(true)
  assert.equal(name,route[1])
  return Response.json({message:"private report fixture"},{status:503})
 })
 for(route of routed)for(mode of ["denied","grant-outage","report-outage"]){
  const before=calls.length
  const payroll=route[0].startsWith(payrollPath)
  const res=await requestCsv(route[0])
  const outage=mode==="report-outage"
  assert.equal(res.status,mode==="denied"?403:outage&&payroll?409:503)
  assert.deepEqual(await res.json(),{error:outage?(payroll?"payroll_unavailable":"report_unavailable"):(payroll?"access_denied":"forbidden")})
  assert.equal(res.headers.get("content-disposition"),null)
  assert.equal(res.headers.get("cache-control"),"private, no-store")
  assert.deepEqual(calls.slice(before).map(c=>c.name),outage?[sessionRpc,permissionRpc,route[1]]:[sessionRpc,permissionRpc])
 }
})
test("leaving a signed CSV download aborts the real Worker request without replay or late success",{timeout:5_000},async t=>{
 let pending
 let stall=permissionRpc
 let report=financePath
 const calls=routedFixture(t,name=>{
  if(name!==stall&&name===permissionRpc)return Response.json(true)
  assert.equal(name,stall)
  pending.started.resolve()
  return pending.reply.promise
 })
 for(const [which,path,reply,status,error] of [
  [permissionRpc,financePath,true,503,"report_unavailable"],
  ["upt_administration_payroll_rows",payrollPath+"?event="+one,[payroll],409,"payroll_unavailable"],
 ]){
  stall=which
  report=path
  pending={started:Promise.withResolvers(),reply:Promise.withResolvers()}
  const before=calls.length
  const controller=new AbortController()
  const response=requestCsv(report,controller.signal)
  await pending.started.promise
  controller.abort()
  const result=await response
  assert.equal(result.status,status)
  assert.deepEqual(await result.json(),{error})
  assert.equal(result.headers.get("content-disposition"),null)
  assert.equal(calls.at(-1).signal.aborted,true)
  pending.reply.resolve(Response.json(reply))
  await new Promise(resolve=>setImmediate(resolve))
  assert.deepEqual(calls.slice(before).map(c=>c.name),which===permissionRpc?
   [sessionRpc,permissionRpc]:[sessionRpc,permissionRpc,which])
 }
})

test("signed Main serves original notifications, read-only download and empty-address paths with no provider traffic",async t=>{
 let route,mode
 const hits=[]
 const doc={id:two,kind:"sales_invoice",document_number:"FIXTURE-01",status:"issued",currency:"EUR",gross_amount:12.50,
  due_date:null,issue_date:"2026-11-22",original_invoice_id:null}
 const payment={id:one,document_id:two,amount:2.50}
 const scopes={...exportEnv,UPT_MIGRATION_NATIVE_AUTH_ENABLED:"true"}
 const request=path=>app.request(new Request(exportOrigin+path,{headers:{Cookie:cookie}}),{},scopes)
 t.mock.method(globalThis,"fetch",async(input,init)=>{
  const req=new Request(input,init),url=new URL(req.url)
  assert.equal(url.origin,qa,"All requests are synthetic; no geocoder, provider or real connection")
  assert.equal(req.headers.get("authorization"),"Bearer "+accessToken)
  const name=url.pathname.split("/").at(-1)
  hits.push([req.method,name])
  const rpc=url.pathname.startsWith("/rest/v1/rpc/")
  if(name===sessionRpc)return Response.json([{...identity,role:"admin"}])
  if(rpc){
   if(name==="upt_push_public_key")return Response.json("BFixturePublicKey")
   if(name==="upt_notification_badge_count")return mode==="unavailable"?Response.json({message:"offline"},{status:503}):Response.json(4)
   if(name==="upt_is_approved")return Response.json(true)
   if(name==="upt_is_admin"){
    assert.deepEqual(await req.json(),{uid:one})
    return Response.json(route!=="/api/facebook-event")
   }
   if(name==="upt_visible_operational_profiles"&&req.method==="GET")return Response.json([],{headers:{"Content-Range":"*/0"}})
   if(name==="upt_audit_export")return mode==="audit-unavailable"?Response.json({message:"offline"},{status:503}):Response.json(null)
   assert.fail("unexpected synthetic RPC "+name)
  }
  assert.equal(req.method,"GET")
  if(name==="admin_financial_documents")return Response.json([doc],{headers:{"Content-Range":"0-0/1"}})
  if(name==="admin_financial_payments")return Response.json([payment],{headers:{"Content-Range":mode==="incomplete"?"0-0/2":"0-0/1"}})
  assert.ok(route==="/api/uptilldawn/export"&&[
   "work_sessions","break_sessions","workplace_transitions","events","shifts","workplaces",
   "responsible_assignments","check_ins","briefings","briefing_acknowledgements","tasks","task_assignments",
  ].includes(name),"unexpected table "+name)
  return Response.json([],{headers:{"Content-Range":"*/0"}})
 })
 const checked=async(path,status)=>{
  const res=await request(path)
  assert.equal(res.status,status,path)
  assert.equal(res.headers.get("cache-control"),"private, no-store")
  assert.equal(res.headers.get("x-content-type-options"),"nosniff")
  assert.equal(res.headers.get("location"),null)
  return res
 }
 route="/api/push/config"
 assert.deepEqual(await (await checked(route,200)).json(),{publicKey:"BFixturePublicKey",unreadCount:4})
 mode="unavailable"
 assert.deepEqual(await (await checked(route,200)).json(),{publicKey:"BFixturePublicKey",unreadCount:null})
 route="/api/administration/finance/export";mode="complete"
 const csv=await checked(route,200)
 assert.match(csv.headers.get("content-disposition"),/administration-finance\.csv/)
 assert.equal((await csv.text()).split("\r\n")[1],
  financeCsv([[two,"FIXTURE-01","sales_invoice","issued","2026-11-22","","EUR","12.50","2.50","0.00","10.00","0.00","no_due_date",""]]).slice(1).trimEnd())
 mode="incomplete"
 const incomplete=await checked(route,503)
 assert.equal(incomplete.headers.get("content-disposition"),null)
 assert.deepEqual(await incomplete.json(),{error:"Incomplete payment export"})
 route="/api/uptilldawn/export";mode="audit-unavailable"
 const before=hits.length
 const failed=await checked(route,503)
 assert.equal(failed.headers.get("content-disposition"),null)
 assert.match(await failed.text(),/kon niet worden geaudit/)
 assert.equal(hits.slice(before).filter(([,name])=>name==="upt_audit_export").length,1)
 mode="ok"
 const xlsx=await checked(route,200)
 assert.match(xlsx.headers.get("content-disposition"),/uptilldawn-uren\.xlsx/)
 const bytes=Buffer.from(await xlsx.arrayBuffer())
 assert.equal(bytes.subarray(0,4).toString("hex"),"504b0304")
 assert.ok(bytes.includes(Buffer.from("Werkpleksegmenten")))
 route="/api/uptilldawn/sales-export"
 const sales=await checked(route,400)
 assert.match(await sales.text(),/Ongeldig evenement of werkplek/)
 route="/api/geocode/autocomplete"
 const beforeLookup=hits.length
 assert.deepEqual(await (await checked(route+"?q=L",200)).json(),{results:[]})
 assert.deepEqual(hits.slice(beforeLookup).map(([,name])=>name),[sessionRpc,"upt_is_approved"])
 route="/api/facebook-event"
 const denied=await checked(route,403)
 assert.equal(denied.headers.get("content-disposition"),null)
})

test("signed administration integration status returns only confirmed, redacted metadata",async t=>{
 const when="2026-12-10T12:00:00Z"
 let action="available"
 const calls=routedFixture(t,async(name,req)=>{
  if(name==="upt_can_manage_integrations")return Response.json(action!=="denied")
  const input=await req.json()
  if(name==="upt_integration_audit_recent"){
   assert.deepEqual(input,{p_limit:15})
   return Response.json([{provider:"banking",action:"updated",actor_name:"Fixture",occurred_at:when,secret:"not-output"}])
  }
  assert.equal(name,"upt_integration_credentials")
  if(input.p_action==="list"){
   assert.deepEqual(input,{p_action:"list",p_provider:null,p_ciphertext:null})
   return Response.json([{provider:action==="invalid"?"unknown-provider":"banking",updated_at:when,updated_by:null,ciphertext:"not-output"}])
  }
  assert.deepEqual(input,{p_action:"read",p_provider:"weeztix",p_ciphertext:null})
  return Response.json({configured:false})
 })
 const path="/api/administration/integrations"
 const available=await requestCsv(path)
 assert.equal(available.status,200)
 assert.match(available.headers.get("cache-control"),/no-store/)
 assert.equal(available.headers.get("location"),null)
 assert.deepEqual(await available.json(),{
  integrations:[{provider:"banking",updated_at:when,updated_by:null}],
  audit:[{provider:"banking",action:"updated",actor_name:"Fixture",occurred_at:when}],
  weeztixOauthReady:false,weeztixOauthCallbackUrl:null,secureStoreAvailable:false,
 })
 assert.equal(calls.length,5)
 action="invalid"
 const unavailable=await requestCsv(path)
 assert.equal(unavailable.status,503)
 assert.deepEqual(await unavailable.json(),{error:"integration_storage_unavailable"})
 action="denied"
 const denied=await requestCsv(path)
 assert.equal(denied.status,403)
 assert.deepEqual(calls.slice(10).map(c=>c.name),[sessionRpc,"upt_can_manage_integrations"])
})

test("signed Ponto route never starts a provider request without verified stored configuration",async t=>{
 const calls=routedFixture(t,async(name,req)=>{
  if(name==="upt_can_manage_integrations")return Response.json(true)
  assert.equal(name,"upt_integration_credentials")
  assert.equal((await req.json()).p_provider,"banking")
  return Response.json({configured:false})
 })
 const res=await requestCsv("/api/administration/integrations/ponto")
 assert.equal(res.status,409)
 assert.match(res.headers.get("cache-control"),/no-store/)
 assert.deepEqual(await res.json(),{error:"ponto_not_configured"})
 assert.deepEqual(calls.map(c=>c.name),[sessionRpc,"upt_can_manage_integrations","upt_integration_credentials"])
})

test('Worker payroll includes approved and locked crew shifts while preserving exact seconds and optional name',async()=>{
 const base={event_id:one,event_name:'Fixture event',user_id:two,full_name:'Fictieve crew',
  timesheet_status:'approved',started_at:'2026-10-25T00:15:00.125Z',ended_at:'2026-10-25T01:15:00.125Z',
  gross_seconds:3600,break_seconds:'900',net_seconds:2700}
 const rows=[
  {...base,session_id:one},
  {...base,session_id:two,full_name:null,timesheet_status:'locked',started_at:'2026-10-25T01:15:00.125Z',
   ended_at:'2026-10-25T01:15:01.125Z',gross_seconds:'1',break_seconds:0,net_seconds:'1'},
 ]
 const asked=[]
 const db={rpc:async(name,args)=>{
  asked.push([name,args])
  return {data:name==='upt_can_manage_administration'?true:rows,error:null}
 }}
 const response=await administrationCsvResponse(db,'payroll',one)
 assert.equal(response.status,200)
 assert.equal(response.headers.get('cache-control'),'private, no-store')
 assert.equal(response.headers.get('content-disposition'),'attachment; filename="approved-payroll-'+one+'.csv"')
 const [,approved,locked]=Buffer.from(await response.arrayBuffer()).toString('utf8').trim().split('\r\n')
 assert.match(approved,/"Fictieve crew";"approved";"2026-10-25T00:15:00\.125Z";"2026-10-25T01:15:00\.125Z";"3600";"900";"2700";"0\.750000"$/)
 assert.match(locked,/"";"locked";"2026-10-25T01:15:00\.125Z";"2026-10-25T01:15:01\.125Z";"1";"0";"1";"0\.000278"$/)
 assert.deepEqual(asked,[['upt_can_manage_administration',undefined],['upt_administration_payroll_rows',{p_event:one}]])
})

test('Worker payroll never issues a partial download when a single approved shift cannot be calculated',async()=>{
 const valid={session_id:one,event_id:one,event_name:'Fixture event',user_id:one,full_name:null,
  timesheet_status:'approved',started_at:'2026-02-20T10:00:00Z',ended_at:'2026-02-20T11:00:00Z',
  gross_seconds:3600,break_seconds:'600',net_seconds:3000}
 const variants=[
  {event_id:null},{event_name:''},{user_id:''},{session_id:''},{session_id:one},{timesheet_status:'submitted'},
  {gross_seconds:-3600},{gross_seconds:Number.MAX_SAFE_INTEGER+1},{gross_seconds:'9007199254740993'},
  {gross_seconds:'3.6e3'},{gross_seconds:' 3600 '},{gross_seconds:'03600'},{break_seconds:'0.25'},
  {net_seconds:''},{net_seconds:3010},
  {started_at:'2026-02-30T10:00:00Z'},{started_at:'2026-02-20T10:00:00+00:00'},
  {ended_at:'2026-02-20T09:00:00Z'},{ended_at:'2026-02-20T11:00:00.011Z'},
  {gross_seconds:3500,break_seconds:600,net_seconds:2900},
 ]
 for(const change of variants){
  const rows=[valid,{...valid,session_id:two,...change}]
  const calls=[]
  const db={rpc:async(name,args)=>{calls.push([name,args]);return {data:name==='upt_can_manage_administration'?true:rows,error:null}}}
  const response=await administrationCsvResponse(db,'payroll',one)
  assert.equal(response.status,409,JSON.stringify(change))
  assert.equal(response.headers.get('content-disposition'),null)
  assert.deepEqual(await response.json(),{error:'invalid_payroll_data'})
  assert.deepEqual(calls,[['upt_can_manage_administration',undefined],['upt_administration_payroll_rows',{p_event:one}]])
 }
})
