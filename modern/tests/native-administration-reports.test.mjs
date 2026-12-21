import test from "node:test"
import assert from "node:assert/strict"
import {readFileSync} from "node:fs"
import app from "../src/api/worker.ts"
import {MAIN_ORIGIN,MAIN_QA_DATABASE} from "../src/api/runtime-scope.ts"
import {administrationReportResponse} from "../src/api/native-administration-reports.ts"
import {reportProviderTransactions} from "../../lib/administration/provider-transaction-report.ts"
import {salesReconciliationCsv,salesReconciliationExceptionsCsv} from "../../lib/administration/sales-reconciliation-report.ts"
// These deterministic shared fixtures exercise exact canonical statement
// data and reconciliation boundaries that the Worker imports without a shim.
import "../../tests/eventpay-cashless-reconciliation.test.mjs"
import "../../tests/provider-transaction-overview.test.mjs"
import "../../tests/own-register-admin-report.test.mjs"

const origin="https://uptilldawn-modern-main.uptilldawn.workers.dev"
const qa="https://npbjrtiolqperdgljnhi.supabase.co"
const event="aaaabbbb-cccc-dddd-eeee-000000000001"
const payments=[{
 id:"aaaabbbb-cccc-dddd-eeee-000000000002",event_id:event,
 provider:"sumup",transaction_id:"payment-test-1",category:"tickets",
 sale_reference:"tix-1",status:"paid",amount_cents:"10000",
 currency:"EUR",occurred_at:"2026-11-22T11:00:00Z"
}]
const mappings=[{
 id:"aaaabbbb-cccc-dddd-eeee-000000000003",
 provider:"eventpay",external_event_id:"RAVE-1",event_id:event,
 enabled:true,created_at:"2026-11-22T11:00:00Z"
}]
function dbFixture({allow=true,permissionError=null,paymentsResult=payments,mappingsResult=mappings,
 paymentCount=paymentsResult.length,mappingCount=mappingsResult.length,mappingError=null,paymentError=null,pageResponse,mappingPageResponse}={}){
 const calls=[]
 const query=(table)=>{
  const chain={
   select:(...args)=>{calls.push([table,"select",...args]);return chain},
   order:(...args)=>{calls.push([table,"order",...args]);return chain},
   range:(...args)=>{calls.push([table,"range",...args]);return Promise.resolve(table==="admin_provider_event_mappings"?{
    data:mappingsResult.slice(args[0],args[1]+1),error:mappingError,count:mappingCount,...mappingPageResponse?.(...args)
   }:{
    data:paymentsResult.slice(args[0],args[1]+1),error:paymentError,count:paymentCount,...pageResponse?.(...args)
   })}
  }
  return chain
 }
 const db={
  rpc:async name=>{calls.push(["rpc",name]);return {data:allow,error:permissionError}},
  from:table=>{calls.push(["from",table]);return query(table)}
 }
 return {db,calls}
}
async function bodyBytes(response){return Buffer.from(await response.arrayBuffer()).toString("utf8")}
test("provider mapping uses exact RLS count and stable ordering, no legacy bridge",async()=>{
 const f=dbFixture()
 const response=await administrationReportResponse(f.db,"provider-mappings",origin+"/api/administration/provider-mappings")
 assert.equal(response.status,200)
 assert.deepEqual(await response.json(),{mappings,canActivate:true})
 assert.deepEqual(f.calls,[
  ["rpc","upt_can_manage_administration"],
  ["from","admin_provider_event_mappings"],
  ["admin_provider_event_mappings","select","id,provider,external_event_id,event_id,enabled,created_at",{count:"exact"}],
  ["admin_provider_event_mappings","order","created_at",{ascending:false}],
  ["admin_provider_event_mappings","order","id",{ascending:false}],
  ["admin_provider_event_mappings","range",0,199]
 ])
 const unavailable=await administrationReportResponse(dbFixture({mappingError:{code:"db"}}).db,"provider-mappings",origin)
 assert.equal(unavailable.status,503)
 assert.deepEqual(await unavailable.json(),{error:"mapping_read_failed"})
})
test("provider mappings include older active entries and refuse incomplete or drifting results",async()=>{
 const rows=Array.from({length:401},(_,i)=>({...mappings[0],id:"aaaabbbb-cccc-dddd-eeee-"+String(401-i).padStart(12,"0"),
  external_event_id:"RAVE-"+i,enabled:i===400}))
 const fixture=dbFixture({mappingsResult:rows})
 const complete=await administrationReportResponse(fixture.db,"provider-mappings",origin)
 assert.equal(complete.status,200)
 assert.deepEqual((await complete.json()).mappings,rows)
 assert.deepEqual(fixture.calls.filter(x=>x[1]==="range").map(x=>x.slice(2)),[[0,199],[200,399],[400,599]])
 const empty=await administrationReportResponse(dbFixture({mappingsResult:[]}).db,"provider-mappings",origin)
 assert.deepEqual(await empty.json(),{mappings:[],canActivate:true})
 for(const failing of [
  dbFixture({mappingCount:2001}),
  dbFixture({mappingCount:null}),
  dbFixture({mappingsResult:rows,mappingPageResponse:offset=>offset===200?{count:400}:{}}),
  dbFixture({mappingsResult:rows,mappingPageResponse:offset=>offset===200?{data:rows.slice(0,200)}:{}}),
  dbFixture({mappingsResult:rows,mappingPageResponse:offset=>offset===200?{data:rows.slice(200,350)}:{}}),
 ]){
  const refused=await administrationReportResponse(failing.db,"provider-mappings",origin)
  assert.equal(refused.status,503)
  assert.deepEqual(await refused.json(),{error:"mapping_read_failed"})
 }
})
test("provider mappings never return malformed stored rows as available",async()=>{
 for(const patch of [{id:"invalid"},{provider:"unknown"},{external_event_id:null},{event_id:"invalid"},{enabled:"false"},{created_at:"invalid"},{created_at:"2026-02-30T12:00:00Z"},{created_at:"2026-11-22T24:00:00Z"},{created_at:"2026-11-22"}]){
  const malformed=dbFixture({mappingsResult:[{...mappings[0],...patch}]})
  const response=await administrationReportResponse(malformed.db,"provider-mappings",origin)
  assert.equal(response.status,503,JSON.stringify(patch))
  assert.deepEqual(await response.json(),{error:"mapping_read_failed"})
 }
})
test("provider reconciliation report and BOTH CSV variants retain source outputs byte-for-byte",async()=>{
 const expected=reportProviderTransactions(payments)
 for(const [query,filename,csv] of [
  ["",null,null],
  ["?export=net",'attachment; filename="provider-sales-reconciliation.csv"',salesReconciliationCsv(expected)],
  ["?export=exceptions",'attachment; filename="provider-sales-exceptions.csv"',salesReconciliationExceptionsCsv(expected)]
 ]){
  const f=dbFixture()
  const response=await administrationReportResponse(f.db,"provider-transactions",origin+"/api/administration/provider-transactions"+query)
  assert.equal(response.status,200)
  assert.ok(f.calls.some(x=>x[0]==="admin_provider_transactions"&&x[1]==="range"&&x[2]===0&&x[3]===499))
  if(filename){
   assert.equal(response.headers.get("content-disposition"),filename)
   assert.equal(response.headers.get("content-type"),"text/csv; charset=utf-8")
   assert.equal(await bodyBytes(response),csv)
  }else assert.deepEqual(await response.json(),{report:expected,transactionCount:1,eventPayRecordedCoverage:[]})
 }
})
test("Worker refuses ambiguous reconciliation formats before requesting or exporting transactions",async()=>{
 for(const query of ["?export=net&export=exceptions","?export=exceptions&export=exceptions","?export=net&export="]){
  const f=dbFixture()
  const response=await administrationReportResponse(f.db,"provider-transactions",origin+query)
  assert.equal(response.status,400,query)
  assert.equal(response.headers.get("content-disposition"),null)
  assert.deepEqual(await response.json(),{error:"invalid_export"})
  assert.deepEqual(f.calls,[["rpc","upt_can_manage_administration"]])
 }
})
test("provider reports never export malformed enum or calendar receipts",async()=>{
 for(const patch of [{category:["tickets"]},{status:["paid"]},{occurred_at:"2026-02-31T12:00:00Z"}]){
  for(const query of ["","?export=net","?export=exceptions"]){
   const f=dbFixture({paymentsResult:[{...payments[0],...patch}]})
   const response=await administrationReportResponse(f.db,"provider-transactions",origin+query)
   assert.equal(response.status,503,JSON.stringify(patch)+query)
   assert.equal(response.headers.get("content-disposition"),null)
   assert.deepEqual(await response.json(),{error:"invalid_reconciliation_data"})
  }
 }
})
test("EventPay import freshness respects signed report scope; no extra or live provider read",async()=>{
 const one={...payments[0],provider:"eventpay",category:"topups",imported_at:"2026-11-23T12:34:56.123456+00:00"}
 const f=dbFixture({paymentsResult:[one]})
 const r=await administrationReportResponse(f.db,"provider-transactions",origin)
 assert.equal(r.status,200)
 assert.deepEqual((await r.json()).eventPayRecordedCoverage,[{
  eventId:event,count:1,lastTransactionAt:"2026-11-22T11:00:00.000Z",
  lastRecordedAt:"2026-11-23T12:34:56.123456Z"
 }])
 assert.equal(f.calls.filter(x=>x[0]==="from").length,1)
 assert.match(f.calls.find(x=>x[1]==="select")[2],/imported_at$/)
})
test("permission is reverified on every report request before reading any financial data",async()=>{
 for(const kind of ["provider-mappings","provider-transactions"]){
  const refused=dbFixture({allow:false})
  const response=await administrationReportResponse(refused.db,kind,origin)
  assert.equal(response.status,403)
  assert.deepEqual(await response.json(),{error:"access_denied"})
  assert.deepEqual(refused.calls,[["rpc","upt_can_manage_administration"]])
  const expired=dbFixture({allow:false,permissionError:{code:"offline"}})
  const unavailable=await administrationReportResponse(expired.db,kind,origin)
  assert.equal(unavailable.status,503)
  assert.deepEqual(expired.calls,[["rpc","upt_can_manage_administration"]])
 }
})
test("malformed query, incomplete snapshot and invalid provider totals fail closed",async()=>{
 const invalid=dbFixture()
 const bad=await administrationReportResponse(invalid.db,"provider-transactions",origin+"?export=../../accounts")
 assert.equal(bad.status,400)
 assert.deepEqual(await bad.json(),{error:"invalid_export"})
 assert.deepEqual(invalid.calls,[["rpc","upt_can_manage_administration"]])
 for(const fixture of [
  dbFixture({paymentCount:5001}),
  dbFixture({paymentCount:null}),
  dbFixture({paymentCount:0}),
  dbFixture({paymentError:{code:"offline"}})
 ]){
  const response=await administrationReportResponse(fixture.db,"provider-transactions",origin)
  assert.equal(response.status,503)
  assert.deepEqual(await response.json(),{error:"reconciliation_unavailable_or_too_large"})
 }
 const invalidPayment=dbFixture({paymentsResult:[{...payments[0],currency:"USD"}]})
 const invalidResponse=await administrationReportResponse(invalidPayment.db,"provider-transactions",origin)
 assert.equal(invalidResponse.status,503)
 assert.deepEqual(await invalidResponse.json(),{error:"invalid_reconciliation_data"})
})
test("provider reconciliation pages past a 1000-row cap and rejects incomplete or drifting exports",async()=>{
 const rows=Array.from({length:1201},(_,i)=>({
  ...payments[0],id:"aaaabbbb-cccc-dddd-eeee-"+String(1201-i).padStart(12,"0"),
  transaction_id:"transaction-"+i,sale_reference:"sale-"+i
 }))
 const full=dbFixture({paymentsResult:rows})
 const complete=await administrationReportResponse(full.db,"provider-transactions",origin)
 assert.equal(complete.status,200)
 assert.equal((await complete.json()).transactionCount,1201)
 assert.deepEqual(full.calls.filter(x=>x[1]==="range").map(x=>x.slice(2)),[[0,499],[500,999],[1000,1499]])
 for(const change of [
  offset=>offset===500?{count:1202}:{},
  offset=>offset===500?{data:rows.slice(0,500)}:{},
  offset=>offset===500?{data:rows.slice(500,900)}:{},
 ]){
  const failed=dbFixture({paymentsResult:rows,pageResponse:change})
  const response=await administrationReportResponse(failed.db,"provider-transactions",origin+"?export=net")
  assert.equal(response.status,503)
  assert.equal(response.headers.get("content-disposition"),null)
 }
})
test("both provider GET routes deny anonymous access and never forward to old Next",async()=>{
 let legacy=0
 const env={SUPABASE_URL:qa,SUPABASE_ANON_KEY:"sb_publishable_fixture",
 UPT_MIGRATION_ALLOW_WRITES:"false",MAIN_AUTH:{fetch:async()=>{legacy++;return Response.json({private:true})}}}
 for(const path of ["/api/administration/provider-mappings","/api/administration/provider-transactions",
  "/api/administration/provider-transactions?export=net"]){
  const response=await app.request(origin+path,{},env)
  assert.equal(response.status,401)
  assert.deepEqual(await response.json(),{error:"access_denied"})
 }
 for(const path of ["/api/administration/provider-mappings","/api/administration/provider-transactions"]){
  const response=await app.request(origin+path,{method:"POST",headers:{Origin:origin,"Content-Type":"application/json"},body:"{}"},env)
  assert.equal(response.status,503)
  assert.deepEqual(await response.json(),{error:"migration_writes_disabled"})
 }
 assert.equal(legacy,0)
})
test("native provider report uses the exact source report serializers and query bounds",()=>{
 const source=readFileSync(new URL("../../app/api/administration/provider-transactions/route.ts",import.meta.url),"utf8")
 const native=readFileSync(new URL("../src/api/native-administration-reports.ts",import.meta.url),"utf8")
 for(const term of ["reportProviderTransactions(","salesReconciliationCsv(","salesReconciliationExceptionsCsv(","readProviderTransactionSnapshot("]){
  assert.ok(source.includes(term)&&native.includes(term),term)
 }
 assert.ok(native.includes('upt_can_manage_administration'))
 assert.ok(!native.includes('MAIN_AUTH'))
})

test('aborted provider report permission read does not surface a server error or fetch report rows',async()=>{
 const ctl=new AbortController()
 const rpc=()=>{throw Error('fixture permission transport stopped')}
 const db={rpc,from:()=>assert.fail('report rows may not be read')}
 ctl.abort()
 const response=await administrationReportResponse(db,'provider-mappings',origin,ctl.signal)
 assert.equal(response.status,503)
 assert.deepEqual(await response.json(),{error:'access_denied'})
})

test("signed Main wiring serves provider mapping and CSV snapshots and rechecks authorization",async t=>{
 const database=new URL(MAIN_QA_DATABASE),prior=globalThis.fetch
 const expires=Math.floor(Date.now()/1000)+3600
 const encode=value=>Buffer.from(JSON.stringify(value)).toString("base64url")
 const token=encode({alg:"HS256",typ:"JWT"})+"."+encode({sub:event,exp:expires})+".Zml4dHVyZQ"
 const cookie="sb-"+database.hostname.split(".")[0]+"-auth-token=base64-"+encode({
  access_token:token,refresh_token:"fixture-refresh",expires_at:expires,user:{id:event,app_metadata:{},user_metadata:{}},
 })
 const calls=[]
 let allow=true,unavailable=false
 globalThis.fetch=async (input,init)=>{
  const req=new Request(input,init),url=new URL(req.url)
  assert.equal(url.origin,database.origin,"the Worker must not call a live provider")
  assert.equal(req.headers.get("authorization"),"Bearer "+token)
  const name=url.pathname.split("/").at(-1)
  calls.push(name)
  if(name==="upt_current_session_context")return Response.json([{id:event,role:"admin",approved:true,account_blocked:false,is_owner:false}])
  if(name==="upt_can_manage_administration")return Response.json(allow)
  assert.equal(req.method,"GET")
  assert.match(req.headers.get("prefer")??"",/count=exact/)
  assert.equal(url.searchParams.get("offset"),"0")
  const rows=name==="admin_provider_event_mappings"?mappings:payments
  assert.ok(["admin_provider_event_mappings","admin_provider_transactions"].includes(name))
  return Response.json(rows,{headers:{"Content-Range":unavailable?"0-0/2":"0-0/1"}})
 }
 t.after(()=>{globalThis.fetch=prior})
 const env={SUPABASE_URL:database.origin,SUPABASE_ANON_KEY:"sb_publishable_route_fixture",
  UPT_MIGRATION_NATIVE_AUTH_ENABLED:"true",UPT_MIGRATION_RUNTIME_TARGET:"main-standalone",UPT_MIGRATION_ALLOW_WRITES:"false"}
 const request=path=>app.request(new Request(MAIN_ORIGIN+path,{headers:{Cookie:cookie}}),{},env)
 const prefix="/api/administration/provider-"
 const maps=await request(prefix+"mappings")
 assert.equal(maps.status,200)
 assert.deepEqual(await maps.json(),{mappings,canActivate:true})
 assert.deepEqual(calls.splice(0),["upt_current_session_context","upt_can_manage_administration","admin_provider_event_mappings"])
 const csvResponse=await request(prefix+"transactions?export=net")
 assert.equal(csvResponse.status,200)
 assert.equal(csvResponse.headers.get("cache-control"),"private, no-store")
 assert.equal(await bodyBytes(csvResponse),salesReconciliationCsv(reportProviderTransactions(payments)))
 assert.deepEqual(calls.splice(0),["upt_current_session_context","upt_can_manage_administration","admin_provider_transactions"])
 unavailable=true
 const incomplete=await request(prefix+"transactions?export=net")
 assert.equal(incomplete.status,503)
 assert.equal(incomplete.headers.get("content-disposition"),null)
 assert.deepEqual(calls.splice(0),["upt_current_session_context","upt_can_manage_administration","admin_provider_transactions"])
 allow=false
 const revoked=await request(prefix+"mappings")
 assert.equal(revoked.status,403)
 assert.deepEqual(calls,["upt_current_session_context","upt_can_manage_administration"])
})

test('provider overview and exports refuse a newer row inserted in an older page despite matching counts',async()=>{
 const rows=Array.from({length:501},(_,i)=>({...payments[0],
  id:"aaaabbbb-cccc-dddd-eeee-"+String(501-i).padStart(12,"0"),
  transaction_id:"example-"+i,sale_reference:"sale-"+i
 }))
 rows[500].occurred_at="2026-11-22T12:00:00.000001+01:00"
 for(const query of ["","?export=net","?export=exceptions"]){
  const fixture=dbFixture({paymentsResult:rows})
  const response=await administrationReportResponse(fixture.db,"provider-transactions",origin+query)
  assert.equal(response.status,503)
  assert.equal(response.headers.get("content-disposition"),null)
  assert.deepEqual(await response.json(),{error:"reconciliation_unavailable_or_too_large"})
 }
})

test('EventPay reports retain precise signed per-event freshness and never invent an import timestamp',async t=>{
 const network=t.mock.method(globalThis,'fetch',async()=>assert.fail('snapshot reports do not request a live provider'))
 const eid2='aaaabbbb-cccc-dddd-eeee-000000000022'
 const record=(n,eventId,occurredAt,importedAt,patch={})=>({...payments[0],
  id:'aaaabbbb-cccc-dddd-eeee-'+String(n).padStart(12,'0'),
  event_id:eventId,provider:'eventpay',category:'bar',transaction_id:'fixture-entry-'+n,
  occurred_at:occurredAt,imported_at:importedAt,...patch})
 const rows=[
  record(16,eid2,'2026-11-25T10:00:00Z','2026-11-26T14:00:00-03:00'),
  record(15,event.toUpperCase(),'2026-11-24T11:00:00Z','2026-11-26T11:00:00Z'),
  record(14,event,'2026-11-23T12:00:00Z',undefined),
  record(13,eid2,'2026-11-22T13:00:00Z','2026-11-24T16:00:00Z'),
 ]
 const report=await administrationReportResponse(dbFixture({paymentsResult:rows}).db,'provider-transactions',origin)
 assert.equal(report.status,200)
 assert.equal(report.headers.get('cache-control'),'private, no-store')
 const body=await report.json()
 assert.equal(body.transactionCount,4)
 assert.deepEqual(body.eventPayRecordedCoverage,[
  {eventId:event,count:2,lastTransactionAt:'2026-11-24T11:00:00.000Z',lastRecordedAt:null},
  {eventId:eid2,count:2,lastTransactionAt:'2026-11-25T10:00:00.000Z',lastRecordedAt:'2026-11-26T17:00:00.000Z'},
 ])
 for(const invalid of [
  {...rows[1],amount_cents:0},
  {...rows[1],amount_cents:'30.50'},
  {...rows[1],sale_reference:''},
  {...rows[1],transaction_id:''},
  {...rows[1],transaction_id:rows[0].transaction_id},
  {...rows[1],category:'tickets'},
  {...rows[1],provider:'eventix',category:'topups'},
 ]){
  const check=await administrationReportResponse(dbFixture({paymentsResult:[rows[0],invalid]}).db,'provider-transactions',origin+'?export=net')
  assert.equal(check.status,503)
  assert.equal(check.headers.get('content-disposition'),null)
  assert.deepEqual(await check.json(),{error:'invalid_reconciliation_data'})
 }
 assert.equal(network.mock.callCount(),0)
})

test('read-only report separates accepted refund, top-up liability and each manual exception from booked revenue',async()=>{
 const row=(n,changes)=>({...payments[0],id:'aaaabbbb-cccc-dddd-eeee-'+String(n).padStart(12,'0'),
  transaction_id:'fixture-'+n,sale_reference:'sale-'+n,...changes})
 const rows=[
  row(30,{amount_cents:900,sale_reference:'same-ticket'}),
  row(29,{amount_cents:300,status:'refunded',sale_reference:'same-ticket'}),
  row(28,{provider:'eventix',amount_cents:900,sale_reference:'same-ticket'}),
  row(27,{provider:'eventix',amount_cents:1000,sale_reference:'same-ticket'}),
  row(26,{amount_cents:600,sale_reference:null}),
  row(25,{amount_cents:700,status:'pending'}),
  row(24,{provider:'eventpay',category:'topups',amount_cents:1000,imported_at:'2026-11-22T11:10:00Z'}),
 ]
 const f=dbFixture({paymentsResult:rows})
 const json=await administrationReportResponse(f.db,'provider-transactions',origin)
 assert.equal(json.status,200)
 const dto=await json.json()
 assert.equal(dto.transactionCount,7)
 assert.deepEqual(dto.report.totals,{tickets:600,merch:0,tokens:0,bar:0,topups:1000})
 assert.deepEqual(dto.report.exceptions,{
  conflicts:['eventix:fixture-27'],unmatched:['sumup:fixture-26'],duplicates:['eventix:fixture-28'],
  pending:[JSON.stringify(['sumup','fixture-25'])],
 })
 assert.equal(dto.report.acceptedCount,3)
 const statement=await administrationReportResponse(f.db,'provider-transactions',origin+'?export=net')
 const net=await bodyBytes(statement)
 assert.match(net,/"tickets";"900";"300";"600";"2";"sale"/)
 assert.match(net,/"topups";"1000";"0";"1000";"1";"prepaid-liability"/)
 assert.doesNotMatch(net,/fixture-2[5-8]/)
 const breaks=await administrationReportResponse(f.db,'provider-transactions',origin+'?export=exceptions')
 const exceptions=await bodyBytes(breaks)
 assert.match(exceptions,/"conflicts";"eventix:fixture-27"/)
 assert.match(exceptions,/"unmatched";"sumup:fixture-26"/)
 assert.match(exceptions,/"duplicates";"eventix:fixture-28"/)
 assert.match(exceptions,/"pending";.*sumup.*fixture-25/)
 assert.ok(f.calls.every(call=>call[0]!=='rpc'||call[1]==='upt_can_manage_administration'))
})

test('temporary transaction snapshot interruptions do not look like a zero-value report',async()=>{
 const f=dbFixture()
 const abort=new AbortController()
 abort.abort()
 const response=await administrationReportResponse(f.db,'provider-transactions',origin+'?export=net',abort.signal)
 assert.equal(response.status,503)
 assert.equal(response.headers.get('content-disposition'),null)
 assert.ok(f.calls.every(call=>call[0]!=='from'))
 const confirmedEmpty=dbFixture({paymentsResult:[]})
 const recovered=await administrationReportResponse(confirmedEmpty.db,'provider-transactions',origin)
 assert.equal(recovered.status,200)
 const body=await recovered.json()
 assert.equal(body.transactionCount,0)
 assert.deepEqual(body.report.totals,{tickets:0,merch:0,tokens:0,bar:0,topups:0})
})

test('a known first integration mapping page cannot be shown as complete when the next page was interrupted',async()=>{
 const rows=Array.from({length:201},(_,i)=>({...mappings[0],id:"aaaabbbb-cccc-dddd-eeee-"+String(201-i).padStart(12,"0"),
  external_event_id:"CREW-FIXTURE-"+i,enabled:i===200}))
 const controller=new AbortController()
 const reached=Promise.withResolvers(),pending=Promise.withResolvers()
 const ranges=[]
 const f=dbFixture({mappingsResult:rows})
 const original=f.db.from
 f.db.from=table=>{
  const q=original(table)
  const range=q.range
  q.range=(from,to)=>{
   if(from===0)return range(from,to)
   const operation={retry(value){assert.equal(value,false);return operation},abortSignal(signal){
    ranges.push([from,to,signal])
    reached.resolve()
    return pending.promise
   }}
   return operation
  }
  return q
 }
 const result=administrationReportResponse(f.db,"provider-mappings",origin,controller.signal)
 await reached.promise
 controller.abort()
 const unavailable=await result
 assert.equal(unavailable.status,503)
 assert.deepEqual(await unavailable.json(),{error:"mapping_read_failed"})
 assert.equal(unavailable.headers.get('cache-control'),'private, no-store')
 assert.equal(ranges.length,1)
 assert.deepEqual(ranges[0].slice(0,2),[200,399])
 assert.equal(ranges[0][2].aborted,true)
 pending.resolve({data:[rows[200]],error:null,count:rows.length})
 await new Promise(setImmediate)
 assert.equal(ranges.length,1)
 const refreshed=await administrationReportResponse(dbFixture({mappingsResult:rows}).db,"provider-mappings",origin)
 assert.equal(refreshed.status,200)
 assert.deepEqual(await refreshed.json(),{mappings:rows,canActivate:true})
})

test('EventPay snapshots preserve the latest transaction and import as distinct exact instants',async()=>{
 const transaction=(index,occurred_at,imported_at)=>({...payments[0],provider:'eventpay',category:'bar',
  id:'aaaabbbb-cccc-dddd-eeee-'+String(index).padStart(12,'0'),
  transaction_id:'fixture-'+index,sale_reference:'receipt-'+index,occurred_at,imported_at})
 const rows=[
  transaction(51,'2026-11-25T10:00:00.123001+00:00','2026-11-25T12:15:00.500+01:00'),
  transaction(50,'2026-11-25T11:00:00.123+01:00','2026-11-25T11:15:00.500001Z'),
  transaction(49,'2026-11-25T10:00:00.123Z','2026-11-25T11:15:00.500002Z'),
 ]
 // The first item here is the latest transaction, but the latest import is
 // the last item: import order and transaction occurrence are independent.
 const f=dbFixture({paymentsResult:rows})
 const response=await administrationReportResponse(f.db,'provider-transactions',origin)
 assert.equal(response.status,200,await response.clone().text())
 const report=await response.json()
 assert.deepEqual(report.eventPayRecordedCoverage,[{eventId:event,count:3,
  lastTransactionAt:'2026-11-25T10:00:00.123001Z',lastRecordedAt:'2026-11-25T11:15:00.500002Z'}])
 assert.equal(report.report.acceptedCount,3)
 assert.deepEqual(f.calls.filter(call=>call[0]==='from'),[['from','admin_provider_transactions']])
})
