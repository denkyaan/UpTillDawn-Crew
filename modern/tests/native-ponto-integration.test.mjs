import test from "node:test"
import assert from "node:assert/strict"
import app from "../src/api/worker.ts"
import {nativePontoGet,nativePontoPost} from "../src/api/native-ponto-integration.ts"
import {sealOAuthToken} from "../src/api/provider-oauth.ts"

const origin="https://uptilldawn-modern-main.uptilldawn.workers.dev"
const qa="https://npbjrtiolqperdgljnhi.supabase.co"
const key=btoa("k".repeat(32))
const account="11111111-1111-4111-8111-111111111111"
const transaction="22222222-2222-4222-8222-222222222222"
const configured={PONTO_CLIENT_ID:"merchant-client-123",PONTO_CLIENT_SECRET:"merchant-secret-456"}
const env={UPT_INTEGRATION_ENCRYPTION_KEY:key}
async function makeFixture({allowed=true,permissionError=null,configuredVault=true,writeError=null}={}){
 const calls=[]
 const cipher=await sealOAuthToken("banking",configured,key)
 const db={rpc:async(name,args)=>{
  calls.push({name,args})
  if(name==="upt_can_manage_integrations")return {data:allowed,error:permissionError}
  if(name==="upt_integration_credentials")return {
   data:configuredVault?{configured:true,ciphertext:cipher}:{configured:false},error:null
  }
  if(name==="upt_admin_import_bank_statement_transactions")
   return {data:{inserted:args.p_rows.length,skipped:0},error:writeError}
  throw Error("unrecognized RPC "+name)
 }}
 return {db,calls}
}
function request(body,headers={}){
 return new Request(origin+"/api/administration/integrations/ponto",{
  method:"POST",headers:{Origin:origin,"Content-Type":"application/json",...headers},
  body:JSON.stringify(body)
 })
}
function network(next=null,valueDate="2026-11-23T10:30:00Z"){
 const seen=[]
 const previous=globalThis.fetch
 globalThis.fetch=async(url,options)=>{
  const target=String(url)
  seen.push({url:target,method:options?.method||"GET",headers:options?.headers})
  if(target==="https://api.myponto.com/oauth2/token")
   return Response.json({access_token:"access-token-1234567",scope:"ai pi"})
  if(target==="https://api.myponto.com/accounts?page%5Blimit%5D=100")
   return Response.json({data:[{type:"account",id:account}]})
  if(target.includes("/transactions?page%5Blimit%5D=100"))
   return Response.json({data:[{type:"transaction",id:transaction,relationships:{
    account:{data:{type:"account",id:account}}
   },attributes:{
    currency:"EUR",amount:12.50,valueDate,
    description:"Validated transaction",remittanceInformation:"123456"
   }}],links:{next}})
  throw Error("Unrecognized provider target "+target)
 }
 return {seen,restore:()=>{globalThis.fetch=previous}}
}
test("Ponto GET lists only UUID account choices; no IBAN/transaction/provider secret leaves Worker",async()=>{
 const f=await makeFixture(),net=network()
 try{
  const r=await nativePontoGet(f.db,env)
  assert.equal(r.status,200)
  assert.deepEqual(await r.json(),{accounts:[{id:account}]})
  assert.equal(r.headers.get("cache-control"),"private, no-store")
  assert.deepEqual(f.calls.map(x=>x.name),["upt_can_manage_integrations","upt_integration_credentials"])
  assert.deepEqual(net.seen.map(x=>x.method),["POST","GET"])
  assert.ok(net.seen.every(x=>x.url.startsWith("https://api.myponto.com/")))
  assert.ok(!JSON.stringify({accounts:[{id:account}]}).includes(configured.PONTO_CLIENT_SECRET))
 }finally{net.restore()}
})
test("Ponto POST fetches only one booked page and imports it through the existing audited SQL reconciliation",async()=>{
 const f=await makeFixture(),net=network()
 try{
  const r=await nativePontoPost(f.db,request({accountId:account}),env)
  assert.equal(r.status,200)
  assert.deepEqual(await r.json(),{inserted:1,skipped:0,nextCursor:null})
  const importRpc=f.calls.find(x=>x.name==="upt_admin_import_bank_statement_transactions")
  assert.deepEqual(importRpc.args.p_rows,[{
   transactionId:"PONTO:"+account+":"+transaction,bookedOn:"2026-11-23",
   direction:"credit",amountCents:1250,paymentReference:"123456",
   description:"Validated transaction"
  }])
  assert.equal(net.seen.length,3)
  assert.equal(net.seen.filter(x=>x.method==="GET").length,2)
  assert.ok(net.seen.every(x=>!x.url.includes("payments")&&!x.url.includes("transfer")))
 }finally{net.restore()}
})
test("Ponto Main never imports a page whose next cursor did not advance",async()=>{
 const f=await makeFixture(),net=network("https://api.myponto.com/next")
 try{
  const result=await nativePontoPost(f.db,request({accountId:account,after:transaction}),env)
  assert.equal(result.status,422)
  assert.deepEqual(await result.json(),{error:"ponto_data_incompatible"})
  assert.ok(!f.calls.some(call=>call.name==="upt_admin_import_bank_statement_transactions"))
  assert.equal(net.seen.length,3)
 }finally{net.restore()}
})
test("Ponto refuses unprivileged / broken role before fetching encrypted credentials",async()=>{
 for(const options of [{allowed:false},{permissionError:{code:"unavailable"}}]){
  const f=await makeFixture(options)
  const r=await nativePontoGet(f.db,env)
  assert.equal(r.status,options.allowed===false?403:503)
  assert.deepEqual(await r.json(),{error:"access_denied"})
  assert.deepEqual(f.calls.map(x=>x.name),["upt_can_manage_integrations"])
 }
})
test("Ponto refuses unconfigured bank, invalid account UUID and CSRF without reading transactions",async()=>{
 const unconfigured=await makeFixture({configuredVault:false})
 const missing=await nativePontoGet(unconfigured.db,env)
 assert.equal(missing.status,409)
 assert.deepEqual(await missing.json(),{error:"ponto_not_configured"})
 for(const [body,headers,expected] of [
  [{accountId:"../../other",after:null},{},422],
  [{accountId:account,after:"../private"},{},422],
  [{accountId:account,after:null,override:true},{},422],
  [{accountId:account},{Origin:"https://attacker.invalid"},403]
 ]){
  const f=await makeFixture()
  const r=await nativePontoPost(f.db,request(body,headers),env)
  assert.equal(r.status,expected)
  assert.ok(!f.calls.some(x=>x.name==="upt_admin_import_bank_statement_transactions"))
 }
})
test("Ponto's provider rejects a transaction from another account without importing anything",async()=>{
 const f=await makeFixture(),old=globalThis.fetch
 globalThis.fetch=async url=>{
  const path=String(url)
  if(path.endsWith("/oauth2/token"))return Response.json({access_token:"access-token-1234567",scope:"ai"})
  if(path.includes("?page%5Blimit%5D=100")&&path.endsWith("/accounts?page%5Blimit%5D=100"))
   return Response.json({data:[{type:"account",id:account}]})
  return Response.json({data:[{type:"transaction",id:transaction,relationships:{
   account:{data:{type:"account",id:"33333333-3333-4333-8333-333333333333"}}
  },attributes:{currency:"EUR",amount:10,valueDate:"2026-11-23T12:00:00Z"}}]})
 }
 try{
  const r=await nativePontoPost(f.db,request({accountId:account}),env)
  assert.equal(r.status,422)
  assert.deepEqual(await r.json(),{error:"ponto_data_incompatible"})
  assert.ok(!f.calls.some(x=>x.name==="upt_admin_import_bank_statement_transactions"))
 }finally{globalThis.fetch=old}
})
test("both native Ponto POST and provider diagnostic POST are closed on deployed read-only QA before any old Next proxy",async()=>{
 let proxied=0
 const config={SUPABASE_URL:qa,SUPABASE_ANON_KEY:"sb_publishable_test",
  UPT_MIGRATION_ALLOW_WRITES:"false",
  MAIN_AUTH:{fetch:async()=>{proxied++;throw Error("legacy Next was invoked")}}}
 for(const path of ["/api/administration/integrations/ponto","/api/admin/provider-connection-check"]){
  const response=await app.request(origin+path,{
   method:"POST",headers:{Origin:origin,"Content-Type":"application/json"},
   body:JSON.stringify({accountId:account})
  },config)
  assert.equal(response.status,503,path)
  assert.deepEqual(await response.json(),{error:"migration_writes_disabled"})
 }
 assert.equal(proxied,0)
})

for(const blocked of ["upt_can_manage_integrations","upt_integration_credentials"]){
 test("Ponto POST stops at an interrupted "+blocked+" without starting bank import",async t=>{
  const cancel=new AbortController()
  const calls=[]
  const accepted=await sealOAuthToken("banking",configured,key)
  let resume
  const db={rpc(name){
   calls.push(name)
   const result=name==="upt_can_manage_integrations"?{data:true,error:null}:
    {data:{configured:true,ciphertext:accepted},error:null}
   if(name!==blocked)return Promise.resolve(result)
   return new Promise(resolve=>{resume=()=>resolve(result);queueMicrotask(()=>cancel.abort())})
  }}
  const net=network()
  t.after(net.restore)
  const pending=nativePontoPost(db,new Request(request({accountId:account}),{signal:cancel.signal}),env)
  const raced=await Promise.race([pending,new Promise(resolve=>setTimeout(()=>resolve(null),60))])
  // Release the synthetic read so even the pre-fix request cannot run past the test.
  assert.ok(resume)
  resume()
  await pending
  assert.ok(raced,"the request must finish without waiting for the interrupted read")
  assert.equal(raced.status,503)
  assert.deepEqual(await raced.json(),{error:blocked==="upt_can_manage_integrations"?"access_denied":"ponto_unavailable"})
  assert.deepEqual(calls,blocked==="upt_can_manage_integrations"?[blocked]:
   ["upt_can_manage_integrations",blocked])
  assert.deepEqual(net.seen,[])
 })
}

test("abandoning a prepared Ponto page never starts the import",async t=>{
 const f=await makeFixture()
 const abort=new AbortController()
 const net=network()
 const providerFetch=globalThis.fetch
 t.after(net.restore)
 globalThis.fetch=async (url,options)=>{
  const reply=await providerFetch(url,options)
  if(String(url).includes("/transactions?"))abort.abort()
  return reply
 }
 const result=await nativePontoPost(f.db,new Request(request({accountId:account}),{signal:abort.signal}),env)
 assert.equal(result.status,503)
 assert.deepEqual(await result.json(),{error:"ponto_unavailable"})
 assert.deepEqual(f.calls.map(x=>x.name),["upt_can_manage_integrations","upt_integration_credentials"])
 assert.equal(net.seen.length,3)
})

test('Ponto import exits on a missing receipt without retrying the pending bank entry',async t=>{
 const fixture=await makeFixture(),net=network()
 const rpc=fixture.db.rpc
 let attempts=0,abort,allowRetry
 fixture.db.rpc=(name,args)=>{
  if(name!=='upt_admin_import_bank_statement_transactions')return rpc(name,args)
  attempts++
  const pending={retry(enabled){allowRetry=enabled;return pending},abortSignal(signal){abort=signal;return pending},then(){return new Promise(()=>{})}}
  return pending
 }
 const normal=setTimeout
 globalThis.setTimeout=(fn,ms,...args)=>normal(fn,ms===8000?10:ms,...args)
 t.after(()=>{net.restore();globalThis.setTimeout=normal})
 const response=await nativePontoPost(fixture.db,request({accountId:account}),env)
 assert.equal(response.status,503)
 assert.deepEqual(await response.json(),{error:'unexpected_import_result'})
 assert.equal(allowRetry,false)
 assert.equal(abort.aborted,true)
 assert.equal(attempts,1)
 assert.equal(net.seen.length,3)
})

for(const phase of ['token','accounts'])for(const closed of [true,false])
 test('Main Ponto '+(closed?'cancels':'bounds')+' an unavailable account view during '+phase,{timeout:1500},async t=>{
  const f=await makeFixture(),entered=Promise.withResolvers(),release=Promise.withResolvers()
  const controller=new AbortController(),calls=[]
  t.mock.method(globalThis,'fetch',(url,options)=>{
   const path=new URL(url).pathname
   calls.push(path)
   if(path===(phase==='token'?'/oauth2/token':'/accounts')){
    entered.resolve(options.signal)
    return release.promise
   }
   if(path==='/oauth2/token')return Response.json({access_token:'access-token-1234567',scope:'ai'})
   if(path==='/accounts')return Response.json({data:[{type:'account',id:account}]})
   throw Error('Unexpected mocked route '+path)
  })
  t.mock.timers.enable({apis:['setTimeout']})
  try{
   const pending=nativePontoGet(f.db,env,controller.signal)
   const transport=await entered.promise
   if(closed)controller.abort()
   else t.mock.timers.tick(12000)
   const result=await pending
   assert.equal(result.status,503)
   assert.equal(transport.aborted,true)
   assert.deepEqual(await result.json(),{error:'ponto_unavailable'})
   release.resolve(Response.json(phase==='token'?{access_token:'access-token-1234567',scope:'ai'}:{data:[{type:'account',id:account}]}))
   await new Promise(resolve=>setImmediate(resolve))
   assert.deepEqual(calls,phase==='token'?['/oauth2/token']:['/oauth2/token','/accounts'])
   assert.deepEqual(f.calls.map(x=>x.name),['upt_can_manage_integrations','upt_integration_credentials'])
  }finally{release.resolve();t.mock.timers.reset()}
 })

test('Main Ponto releases an interrupted booked page without attempting import',async t=>{
 const fixture=await makeFixture(),net=network(),provider=globalThis.fetch
 t.after(net.restore)
 const client=new AbortController()
 let finish,started,cancelled=false,timer
 const body=new ReadableStream({start(c){finish=()=>c.close()},pull(){started()},cancel(){cancelled=true}},{highWaterMark:0})
 const reading=new Promise(resolve=>{started=resolve})
 globalThis.fetch=async (url,options)=>{
  const response=await provider(url,options)
  return String(url).includes('/transactions?')?new Response(body,{headers:{'content-type':'application/json'}}):response
 }
 const pending=nativePontoPost(fixture.db,new Request(request({accountId:account}),{signal:client.signal}),env)
 await reading
 client.abort()
 const result=await Promise.race([pending,new Promise(resolve=>{timer=setTimeout(()=>resolve(null),300)})])
 clearTimeout(timer)
 if(!result){finish();await pending}
 assert.ok(result,'bank page must stop without an EOF from the transport')
 assert.equal(result.status,503)
 assert.equal(cancelled,true)
 assert.equal(net.seen.length,3)
 assert.deepEqual(fixture.calls.map(x=>x.name),['upt_can_manage_integrations','upt_integration_credentials'])
})

test('Ponto reports the exact audited import refusal without repeating the request',async()=>{
 for(const [code,status,error] of [
  ['23505',409,'conflicting_transaction'],['42501',403,'access_denied'],['22023',422,'import_rejected'],['OTHER',503,'unexpected_import_result'],
 ]){
  const fixture=await makeFixture({writeError:{code}}),net=network()
  try{
   const response=await nativePontoPost(fixture.db,request({accountId:account}),env)
   assert.equal(response.status,status)
   assert.deepEqual(await response.json(),{error})
   assert.equal(fixture.calls.filter(x=>x.name==='upt_admin_import_bank_statement_transactions').length,1)
  }finally{net.restore()}
 }
})

test('the routed bank import preserves refusal versus an unknown permission without contacting the bank',async t=>{
 const fixtureActor='513a0800-0000-4000-8000-000000000022'
 const encode=o=>Buffer.from(JSON.stringify(o)).toString('base64url')
 const exp=Math.floor(Date.now()/1000)+3600
 const token=encode({alg:'HS256'})+'.'+encode({sub:fixtureActor,exp})+'.synthetic'
 const session={access_token:token,refresh_token:'fixture-refresh',expires_at:exp,
  user:{id:fixtureActor,app_metadata:{},user_metadata:{}}}
 const localeRequest=(headers={})=>request({accountId:'not-an-account'},headers)
 const cookie='sb-'+new URL(qa).hostname.split('.')[0]+'-auth-token=base64-'+encode(session)
 const bindings={SUPABASE_URL:qa,SUPABASE_ANON_KEY:'sb_publishable_ponto_route_fixture',
  UPT_MIGRATION_RUNTIME_TARGET:'main-qa',UPT_MIGRATION_NATIVE_AUTH_ENABLED:'true',UPT_MIGRATION_ALLOW_WRITES:'true'}
 const calls=[]
 let permission=false
 t.mock.method(globalThis,'fetch',async(input,init)=>{
  const req=new Request(input,init),path=new URL(req.url)
  assert.equal(path.origin,qa,'the bank/provider cannot be contacted by this preflight')
  const name=path.pathname.split('/').at(-1)
  calls.push(name)
  assert.equal(req.headers.get('authorization'),'Bearer '+token)
  if(name==='upt_current_session_context')return Response.json([{id:fixtureActor,role:'staff',approved:true,account_blocked:false,is_owner:false}])
  assert.equal(name,'upt_can_manage_integrations')
  return Response.json(permission)
 })
 const blocked=await app.request(localeRequest(),{},bindings)
 assert.equal(blocked.status,401)
 assert.deepEqual(await blocked.json(),{error:'access_denied'})
 assert.deepEqual(calls,[])
 for(const [data,status] of [[false,403],[null,503],[[true],503],['false',503],[true,422]]){
  calls.length=0;permission=data
  const outcome=await app.request(localeRequest({Cookie:cookie}),{},bindings)
  assert.equal(outcome.status,status)
  assert.deepEqual(await outcome.json(),{error:status===422?'invalid_request':'access_denied'})
  assert.deepEqual(calls,['upt_current_session_context','upt_can_manage_integrations'])
 }
})

test("Ponto aborts an unreadable or oversized import request before opening credentials",async t=>{
 const network=t.mock.method(globalThis,"fetch",async()=>{throw Error("Provider must not be called for a rejected request")})
 for(const [body,status] of [["{",400],[JSON.stringify({accountId:account,after:"x".repeat(256)}),413]]){
  const f=await makeFixture()
  const result=await nativePontoPost(f.db,new Request(origin+"/api/administration/integrations/ponto",{
   method:"POST",headers:{Origin:origin,"Content-Type":"application/json"},body,
  }),env)
  assert.equal(result.status,status)
  assert.match(result.headers.get("cache-control"),/no-store/)
  assert.deepEqual(await result.json(),{error:"invalid_request"})
  assert.deepEqual(f.calls.map(x=>x.name),["upt_can_manage_integrations"])
 }
 assert.equal(network.mock.callCount(),0)
})

for(const valueDate of ['2026-11-23T24:00:00Z','2026-11-23T10:30:00','2026-11-23T10:30:00+15:00']){
 test('Ponto import cannot create a bank posting for an invalid booking time '+valueDate,async t=>{
  const f=await makeFixture(),net=network(null,valueDate)
  t.after(net.restore)
  const result=await nativePontoPost(f.db,request({accountId:account}),env)
  assert.equal(result.status,422)
  assert.deepEqual(await result.json(),{error:'ponto_data_incompatible'})
  assert.deepEqual(f.calls.map(x=>x.name),['upt_can_manage_integrations','upt_integration_credentials'])
 })
}

test('Ponto distinguishes confirmed database rejection from an unknown import result and never repeats it',async t=>{
 const net=network()
 t.after(net.restore)
 for(const [reply,status,error] of [
  [{data:{inserted:1,skipped:0}},503,'unexpected_import_result'],
  [{data:{inserted:1,skipped:0},error:false},503,'unexpected_import_result'],
  [{data:{inserted:1,skipped:0},error:{code:'HTTP_503'}},503,'unexpected_import_result'],
  [{data:null,error:{code:'23505'}},409,'conflicting_transaction'],
  [{data:null,error:{code:'42501'}},403,'access_denied'],
  [{data:null,error:{code:'22023'}},422,'import_rejected'],
 ]){
  const f=await makeFixture()
  const db={rpc(name,args){if(name==='upt_admin_import_bank_statement_transactions'){
   f.calls.push({name,args})
   return Promise.resolve(reply)
  }
  return f.db.rpc(name,args)}}
  const result=await nativePontoPost(db,request({accountId:account}),env)
  assert.equal(result.status,status)
  assert.deepEqual(await result.json(),{error})
  assert.equal(f.calls.filter(x=>x.name==='upt_admin_import_bank_statement_transactions').length,1)
 }
})

test('Ponto rejects incomplete or malformed booked pages before touching the local bank register',async t=>{
 const base={type:'transaction',id:transaction,relationships:{account:{data:{type:'account',id:account}}},
  attributes:{currency:'EUR',amount:12.50,valueDate:'2026-11-23T10:30:00Z'}}
 const a=base.attributes
 const input=(change)=>({...base,attributes:{...a,...change}})
 for(const [label,payload] of [
  ['absence',null],
  ['missing data',{}],
  ['oversized batch',{data:Array(101).fill(base)}],
  ['non-object row',{data:[[]]}],
  ['duplicate row',{data:[base,base]}],
  ['pending instead of booked',{data:[{...base,type:'pendingTransaction'}]}],
  ['unattributed row',{data:[{...base,relationships:null}]}],
  ['missing account type',{data:[{...base,relationships:{account:{data:{id:account}}}}]}],
  ['invalid attributes',{data:[{...base,attributes:[]}]}],
  ['non-EUR currency',{data:[input({currency:'USD'})]}],
  ['text amount',{data:[input({amount:'12.50'})]}],
  ['fractional cents',{data:[input({amount:12.503})]}],
  ['zero movement',{data:[input({amount:0})]}],
  ['object remittance',{data:[input({remittanceInformation:{reference:'invoice'}})]}],
  ['multiline remittance',{data:[input({remittanceInformation:'payment\nfor invoice'})]}],
  ['oversized description',{data:[input({description:'x'.repeat(401)})]}],
  ['missing booking date',{data:[input({valueDate:null})]}],
  ['empty continuation',{data:[],links:{next:'https://fixture.invalid/untrusted'}}],
 ])await t.test(label,async q=>{
  const f=await makeFixture()
  const provider=q.mock.method(globalThis,'fetch',async target=>{
   const url=new URL(target)
   assert.equal(url.origin,'https://api.myponto.com','do not follow fixture link URLs')
   if(url.pathname==='/oauth2/token')return Response.json({access_token:'access-token-1234567',scope:'ai pi'})
   if(url.pathname==='/accounts')return Response.json({data:[{id:account,type:'account'}]})
   assert.equal(url.pathname,'/accounts/'+account+'/transactions')
   return Response.json(payload)
  })
  const result=await nativePontoPost(f.db,request({accountId:account}),env)
  assert.equal(result.status,422)
  assert.deepEqual(await result.json(),{error:'ponto_data_incompatible'})
  assert.equal(provider.mock.callCount(),3)
  assert.deepEqual(f.calls.map(x=>x.name),['upt_can_manage_integrations','upt_integration_credentials'])
 })
})

test('Ponto reports a confirmed empty booked page without creating a local import',async t=>{
 const f=await makeFixture()
 const seen=t.mock.method(globalThis,'fetch',async target=>{
  const url=new URL(target)
  assert.equal(url.origin,'https://api.myponto.com')
  if(url.pathname==='/oauth2/token')return Response.json({access_token:'access-token-1234567',scope:'ai pi'})
  if(url.pathname==='/accounts')return Response.json({data:[{id:account,type:'account'}]})
  assert.equal(url.pathname,'/accounts/'+account+'/transactions')
  assert.equal(url.searchParams.get('page[after]'),transaction)
  return Response.json({data:[],links:{next:null}})
 })
 const r=await nativePontoPost(f.db,request({accountId:account,after:transaction}),env)
 assert.equal(r.status,200)
 assert.deepEqual(await r.json(),{inserted:0,skipped:0,nextCursor:null})
 assert.equal(seen.mock.callCount(),3)
 assert.deepEqual(f.calls.map(x=>x.name),['upt_can_manage_integrations','upt_integration_credentials'])
})

for(const [stage,status] of [['token',401],['accounts',401],['accounts',503]])test('Ponto account list is not shown as empty after provider '+stage+' returns '+status,async t=>{
 const f=await makeFixture()
 let failure=true
 const seen=t.mock.method(globalThis,'fetch',async target=>{
  const url=new URL(target)
  assert.equal(url.origin,'https://api.myponto.com')
  if(url.pathname==='/oauth2/token'){
   if(failure&&stage==='token')return Response.json({error:'fixture'}, {status})
   return Response.json({access_token:'access-token-1234567',scope:'ai pi'})
  }
  assert.equal(url.pathname,'/accounts')
  if(failure)return Response.json({error:'fixture'}, {status})
  return Response.json({data:[]})
 })
 const first=await nativePontoGet(f.db,env)
 assert.equal(first.status,status)
 assert.deepEqual(await first.json(),{error:status===401?'ponto_unauthorized':'ponto_unavailable'})
 const firstRequests=stage==='token'?1:2
 assert.equal(seen.mock.callCount(),firstRequests)
 failure=false
 const afterReload=await nativePontoGet(f.db,env)
 assert.equal(afterReload.status,200)
 assert.deepEqual(await afterReload.json(),{accounts:[]})
 assert.equal(seen.mock.callCount(),firstRequests+2)
 assert.deepEqual(f.calls.map(x=>x.name),Array(2).fill(['upt_can_manage_integrations','upt_integration_credentials']).flat())
})
