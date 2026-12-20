import test from 'node:test'
import assert from 'node:assert/strict'
import {registerHooks} from 'node:module'

const source=new URL('../app/api/administration/integrations/ponto/route.ts',import.meta.url).href
const connector=new URL('../lib/administration/ponto-readonly.ts',import.meta.url).href
const fixture=code=>({url:'data:text/javascript,'+encodeURIComponent(code),shortCircuit:true})
const hook=registerHooks({resolve(id,context,next){
 if(context.parentURL===source){
  if(id==='next/server')return next('next/server.js',context)
  if(id==='@/lib/administration/integration-management-access')
   return fixture('export const integrationManagementAccess=async()=>globalThis.pontoRouteFixture.access')
  if(id==='@/lib/administration/integration-store')
   return fixture('export const getManagedIntegrationConfig=async(...args)=>globalThis.pontoRouteFixture.settings(...args)')
  if(id.startsWith('@/'))return next(new URL('../'+id.slice(2)+'.ts',import.meta.url).href,context)
 }
 if(context.parentURL===connector){
  if(id==='server-only')return fixture('')
  if(id==='./ponto-import')return next(new URL('../lib/administration/ponto-import.ts',import.meta.url).href,context)
 }
 return next(id,context)
}})
const {GET,POST}=await import(source).finally(()=>hook.deregister())
const origin='https://fixture.invalid'
const account='11111111-1111-4111-8111-111111111111'
const other='22222222-2222-4222-8222-222222222222'
const tx='33333333-3333-4333-8333-333333333333'
const cursor='44444444-4444-4444-8444-444444444444'
const config={PONTO_CLIENT_ID:'synthetic-client',PONTO_CLIENT_SECRET:'synthetic-secret'}
const row={id:tx,type:'transaction',relationships:{account:{data:{type:'account',id:account}}},
 attributes:{currency:'EUR',amount:12.50,valueDate:'2026-11-23T10:30:00Z',description:'Fixture only'}}

async function invoke({method='POST',body=JSON.stringify({accountId:account}),headers={},status,
 managed=config,accounts=[{type:'account',id:account,attributes:{iban:'not returned'}}],
 moves=[row],next=null,receipt={inserted:1,skipped:0},rpcError=null,tokenResponse,accountsResponse,movesResponse,write,signal}={}){
 const calls=[],writes=[]
 const db={rpc(name,args){writes.push([name,args]);return write?write():Promise.resolve({data:receipt,error:rpcError})}}
 globalThis.pontoRouteFixture={access:status?{ok:false,status}:{ok:true,db},settings:async(client,provider)=>{
  assert.equal(client,db);assert.equal(provider,'banking');return managed
 }}
 const previous=globalThis.fetch
 globalThis.fetch=async (url,options)=>{
  const path=new URL(url)
  calls.push([path.pathname,options.method,path.search])
  assert.equal(path.origin,'https://api.myponto.com')
  assert.equal(options.redirect,'error')
  if(path.pathname==='/oauth2/token')return (typeof tokenResponse==='function'?tokenResponse(options):tokenResponse)??Response.json({access_token:'synthetic-access-token',scope:'ai'})
  if(path.pathname==='/accounts')return (typeof accountsResponse==='function'?accountsResponse(options):accountsResponse)??Response.json({data:accounts})
  assert.equal(path.pathname,'/accounts/'+account+'/transactions')
  return movesResponse??Response.json({data:moves,links:{next}})
 }
 try{
  const response=method==='GET'?await GET(new Request(origin+'/api/administration/integrations/ponto',{signal})):await POST(new Request(origin+'/api/administration/integrations/ponto',{
   method,headers:{Origin:origin,'Content-Type':'application/json',...headers},body,signal
  }))
  assert.equal(response.headers.get('cache-control'),'private, no-store')
  return {status:response.status,body:await response.json(),calls,writes}
 }finally{globalThis.fetch=previous;delete globalThis.pontoRouteFixture}
}

test('Original Ponto GET only discloses authorized account IDs, including confirmed empty lists',async()=>{
 for(const [accounts,expected] of [[undefined,[{id:account}]],[[],[]]]){
  const result=await invoke({method:'GET',accounts})
  assert.equal(result.status,200)
  assert.deepEqual(result.body,{accounts:expected})
  assert.deepEqual(result.calls.map(([path,method])=>[path,method]),[['/oauth2/token','POST'],['/accounts','GET']])
  assert.deepEqual(result.writes,[])
 }
})
test('Original Ponto preserves configuration, consent and provider failures without writes',async()=>{
 for(const [options,status,error] of [
  [{status:403},403,'access_denied'],
  [{status:503},503,'access_denied'],
  [{managed:null},409,'ponto_not_configured'],
  [{tokenResponse:new Response(null,{status:401})},401,'ponto_unauthorized'],
  [{tokenResponse:Response.json({access_token:'synthetic-access-token',scope:'unknown'})},401,'ponto_unauthorized'],
  [{accounts:[{type:'account',id:account},{type:'account',id:account}]},422,'ponto_data_incompatible'],
  [{accountsResponse:new Response('not json')},422,'ponto_data_incompatible'],
  [{accountsResponse:new Response('{}',{headers:{'content-type':'application/json','content-length':'131073'}})},422,'ponto_data_incompatible'],
  [{accountsResponse:new Response(null,{status:503})},503,'ponto_unavailable']
 ]){
  const r=await invoke({method:'GET',...options})
  assert.equal(r.status,status)
  assert.deepEqual(r.body,{error})
  assert.deepEqual(r.writes,[])
  if(options.status||options.managed===null)assert.deepEqual(r.calls,[])
 }
})
test('Original Ponto handles invalid import requests before accessing bank data',async()=>{
 for(const [options,expected] of [
  [{headers:{Origin:'https://other.invalid'}},403],
  [{headers:{'Content-Type':'text/plain'}},415],
  [{body:'{'},400],
  [{body:' '.repeat(257)},413],
  [{body:'[]'},422],
  [{body:JSON.stringify({accountId:account,after:'invalid'})},422],
  [{body:JSON.stringify({accountId:account,extra:true})},422]
 ]){
  const r=await invoke(options)
  assert.equal(r.status,expected)
  assert.deepEqual(r.calls,[])
  assert.deepEqual(r.writes,[])
 }
})
test('Original Ponto does not book an unlisted account or a confirmed empty page',async()=>{
 const denied=await invoke({body:JSON.stringify({accountId:other})})
 assert.equal(denied.status,403)
 assert.deepEqual(denied.body,{error:'ponto_account_not_authorized'})
 assert.equal(denied.calls.length,2)
 assert.deepEqual(denied.writes,[])
 const empty=await invoke({moves:[]})
 assert.deepEqual(empty.body,{inserted:0,skipped:0,nextCursor:null})
 assert.deepEqual(empty.writes,[])
})
test('Original Ponto fetches one page and only confirms the exact receipt counts',async()=>{
 for(const [options,status,body] of [
  [{receipt:{inserted:0,skipped:1}},200,{inserted:0,skipped:1,nextCursor:tx}],
  [{receipt:null},503,{error:'unexpected_import_result'}],
  [{receipt:{inserted:0,skipped:0}},503,{error:'unexpected_import_result'}],
  [{receipt:{inserted:-1,skipped:2}},503,{error:'unexpected_import_result'}],
  [{rpcError:false},503,{error:'unexpected_import_result'}],
  [{rpcError:{code:'HTTP_503'}},503,{error:'unexpected_import_result'}],
  [{rpcError:{code:'22023'}},422,{error:'import_rejected'}],
  [{rpcError:{code:'23505'}},409,{error:'conflicting_transaction'}],
  [{rpcError:{code:'42501'}},403,{error:'access_denied'}]
 ]){
  const r=await invoke({body:JSON.stringify({accountId:account,after:cursor}),next:'https://api.myponto.com/next',...options})
  assert.equal(r.status,status)
  assert.deepEqual(r.body,body)
  assert.deepEqual(r.calls.at(-1),['/accounts/'+account+'/transactions','GET','?page%5Blimit%5D=100&page%5Bafter%5D='+cursor])
  assert.deepEqual(r.writes,[['upt_admin_import_bank_statement_transactions',{p_rows:[{
   transactionId:'PONTO:'+account+':'+tx,bookedOn:'2026-11-23', direction:'credit',amountCents:1250,
   paymentReference:'',description:'Fixture only'
  }]}]])
 }
})

test('Original Ponto skips the import when the next page cursor did not advance',async()=>{
 const paged={...row,id:'abc33333-3333-4333-8333-333333333333'}
 for(const after of [paged.id,paged.id.toUpperCase()]){
  const result=await invoke({body:JSON.stringify({accountId:account,after}),moves:[paged],next:'https://api.myponto.com/next'})
  assert.equal(result.status,422)
  assert.deepEqual(result.body,{error:'ponto_data_incompatible'})
  assert.deepEqual(result.writes,[])
  assert.equal(result.calls.length,3)
 }
})

test('Original Ponto times out one unconfirmed import without resending the SQL operation',async t=>{
 let abort,allowRetry
 const pending={retry(enabled){allowRetry=enabled;return pending},abortSignal(signal){abort=signal;return pending},then(){return new Promise(()=>{})}}
 const original=setTimeout
 globalThis.setTimeout=(fn,ms,...args)=>original(fn,ms===8000?10:ms,...args)
 t.after(()=>{globalThis.setTimeout=original})
 const r=await invoke({write:()=>pending})
 assert.equal(r.status,503)
 assert.deepEqual(r.body,{error:'unexpected_import_result'})
 assert.equal(allowRetry,false)
 assert.equal(abort.aborted,true)
 assert.equal(r.writes.length,1)
 assert.equal(r.calls.length,3)
})

for(const phase of ['token','accounts'])for(const closed of [true,false])
 test('Original Ponto '+(closed?'cancels':'bounds')+' an unavailable account view during '+phase,{timeout:1500},async t=>{
  const entered=Promise.withResolvers(),release=Promise.withResolvers()
  const controller=new AbortController()
  const held=options=>{entered.resolve(options.signal);return release.promise}
  t.mock.timers.enable({apis:['setTimeout']})
  try{
   const pending=invoke({method:'GET',signal:controller.signal,
    ...(phase==='token'?{tokenResponse:held}:{accountsResponse:held})})
   const transport=await entered.promise
   if(closed)controller.abort()
   else t.mock.timers.tick(12000)
   const result=await pending
   assert.equal(result.status,503)
   assert.equal(transport.aborted,true)
   assert.deepEqual(result.body,{error:'ponto_unavailable'})
   release.resolve(Response.json(phase==='token'?{access_token:'synthetic-access-token',scope:'ai'}:{data:[{type:'account',id:account}]}))
   await new Promise(resolve=>setImmediate(resolve))
   assert.deepEqual(result.calls.map(([path])=>path),phase==='token'?['/oauth2/token']:['/oauth2/token','/accounts'])
   assert.deepEqual(result.writes,[])
  }finally{release.resolve();t.mock.timers.reset()}
 })

for(const stop of ['cancel','deadline']){
 test('Original Ponto releases a booked page on '+stop+' without attempting import',async t=>{
  const client=new AbortController()
  let started,cancelled=false
  const body=new ReadableStream({pull(){started()},cancel(){cancelled=true}},{highWaterMark:0})
  const reading=new Promise(resolve=>{started=resolve})
  if(stop==='deadline')t.mock.timers.enable({apis:['setTimeout']})
  try{
   const pending=invoke({signal:client.signal,movesResponse:new Response(body,{headers:{'content-type':'application/json'}})})
   await reading
   if(stop==='cancel')client.abort()
   else t.mock.timers.tick(8_000)
   const result=await pending
   assert.equal(result.status,503)
   assert.deepEqual(result.body,{error:'ponto_unavailable'})
   assert.equal(cancelled,true)
   assert.equal(result.calls.length,3)
   assert.deepEqual(result.writes,[])
  }finally{t.mock.timers.reset()}
 })
}

test('Original Ponto refuses uncertain write receipts and invalid booking times without duplicating writes',async()=>{
 const unknown=await invoke({write:()=>Promise.resolve({data:{inserted:1,skipped:0}})})
 assert.deepEqual([unknown.status,unknown.body,unknown.writes.length],
  [503,{error:'unexpected_import_result'},1])
 for(const valueDate of ['2026-11-23T24:00:00Z','2026-11-23T10:30:00','2026-11-23T10:30:00+15:00']){
  const invalid=await invoke({moves:[{...row,attributes:{...row.attributes,valueDate}}]})
  assert.deepEqual([invalid.status,invalid.body,invalid.writes],[422,{error:'ponto_data_incompatible'},[]])
 }
 const local=await invoke({moves:[{...row,attributes:{...row.attributes,valueDate:'2026-11-23T00:00:01.123456+01:00'}}]})
 assert.equal(local.status,200)
 assert.equal(local.writes.length,1)
 assert.equal(local.writes[0][1].p_rows[0].bookedOn,'2026-11-23')
})
