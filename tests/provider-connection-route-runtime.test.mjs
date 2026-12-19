import test from 'node:test'
import assert from 'node:assert/strict'
import {registerHooks} from 'node:module'

const endpoint=new URL('../app/api/admin/provider-connection-check/route.ts',import.meta.url).href
const stubs={
 'next/server':'export const NextResponse=Response',
 '@/lib/administration/integration-management-access':'export const integrationManagementAccess=(...a)=>globalThis.providerProbeFixture.access(...a)',
 '@/lib/administration/integration-store':'export const getManagedIntegrationConfig=(...a)=>globalThis.providerProbeFixture.managed(...a)',
 '@/lib/administration/provider-user-oauth-refresh':'export const authorizedProviderOAuthConfig=(...a)=>globalThis.providerProbeFixture.refresh(...a)',
 '@/lib/administration/provider-connection-check':'export const checkProviderConnection=(...a)=>globalThis.providerProbeFixture.probe(...a)',
}
const hooks=registerHooks({resolve(id,context,next){
 if(context.parentURL===endpoint){
  if(stubs[id])return {url:'data:text/javascript,'+encodeURIComponent(stubs[id]),shortCircuit:true}
  if(id.startsWith('@/'))return next(new URL('../'+id.slice(2)+'.ts',import.meta.url).href,context)
 }
 return next(id,context)
}})
const {POST}=await import(endpoint).finally(()=>hooks.deregister())
const origin='https://up-fixture.invalid'
const database={name:'mock signed connector'}
const missing=Symbol('missing request body')
async function run({input={provider:'sumup'},body,signal,content='application/json',site=origin,access={ok:true,db:database},managed=null,
 refresh={SUMUP_OAUTH_ACCESS_TOKEN:'refreshed-fixture'},diagnostic='connected'}={}){
 const calls=[]
 const value=x=>{if(x instanceof Error)throw x;return x}
 globalThis.providerProbeFixture={
  access:async()=>{calls.push(['auth']);return value(access)},
  managed:async(db,provider)=>{assert.equal(db,database);calls.push(['managed',provider]);return value(managed)},
  refresh:async(db,provider)=>{assert.equal(db,database);calls.push(['refresh',provider]);return value(refresh)},
  probe:async(provider,env)=>{
   calls.push(['probe',provider,Object.fromEntries(Object.entries(env).filter(([k])=>['SUMUP_OAUTH_ACCESS_TOKEN','DOCUMENSO_API_KEY'].includes(k)))])
   return value(diagnostic)
  },
 }
 const payload=body===missing?null:body??JSON.stringify(input)
 const request=new Request(origin+'/api/admin/provider-connection-check',{
  method:'POST',headers:{Origin:site,...(content?{'Content-Type':content}:{})},body:payload,signal,
  ...(payload instanceof ReadableStream?{duplex:'half'}:{}),
 })
 try{
  const result=await POST(request)
  assert.equal(result.headers.get('cache-control'),'no-store')
  assert.equal(result.headers.get('x-content-type-options'),'nosniff')
  return {status:result.status,data:await result.json(),calls,locked:request.body?.locked??false}
 }finally{delete globalThis.providerProbeFixture}
}

test('original provider diagnostic surfaces temporary signed authorization failures and preserves denial',async()=>{
 for(const [access,status,error] of [[{ok:false,status:401},401,'unauthorized'],[{ok:false,status:403},403,'forbidden'],
  [{ok:false,status:503},503,'authorization_unavailable'],[Error('temporary transport detail'),503,'authorization_unavailable']]){
  const r=await run({access})
  assert.equal(r.status,status)
  assert.deepEqual(r.data,{status:'unavailable',error})
  assert.deepEqual(r.calls,[['auth']])
 }
 const wrong=await run({site:'https://other.invalid'})
 assert.equal(wrong.status,403)
 assert.deepEqual(wrong.calls,[])
})

test('original provider diagnostic rejects invalid form data without reading credentials and releases the body',async()=>{
 const batches=[
  [{content:'application/json-other'},415],[{content:''},415],[{body:missing},400],
  [{body:'{oops'},400],[{body:new Uint8Array([255])},400],[{input:[]},400],
  [{input:{provider:'unknown'}},422],[{input:{provider:'sumup',unexpected:true}},422],
  [{body:JSON.stringify({provider:'sumup',description:'x'.repeat(256)})},413],
  [{body:new ReadableStream({start(controller){controller.error(Error('transport dropped'))}})},400],
 ]
 for(const [options,status] of batches){
  const r=await run(options)
  assert.equal(r.status,status)
  assert.equal(r.locked,false)
  assert.deepEqual(r.calls,[['auth']])
 }
})

test('original provider diagnostic uses only the saved configuration, with scope but without disclosure',async()=>{
 for(const provider of ['sumup','documenso','banking','peppol']){
  const r=await run({input:{provider},managed:{DOCUMENSO_API_KEY:'managed-description-fixture'},content:'Application/JSON; charset=UTF-8'})
  assert.equal(r.status,200)
  assert.deepEqual(r.data,{status:'connected',scope:provider==='banking'?'bank_accounts_read_only':'credentials_only'})
  assert.deepEqual(r.calls[2],['probe',provider,{DOCUMENSO_API_KEY:'managed-description-fixture'}])
  assert.equal(r.locked,false)
 }
 const r=await run({diagnostic:'not_configured'})
 assert.equal(r.data.status,'not_configured')
})

test('an original OAuth refresh failure is not displayed as working credentials',async()=>{
 const managed={SUMUP_OAUTH_ACCESS_TOKEN:'expired-fixture'}
 for(const refresh of [null,Error('oauth_reauthorization_required'),Error('oauth_environment_changed')]){
  const r=await run({managed,refresh})
  assert.deepEqual(r.data,{status:'unavailable',error:'provider_reauthorization_required'})
  assert.equal(r.status,409)
  assert.deepEqual(r.calls,[['auth'],['managed','sumup'],['refresh','sumup']])
 }
 const ok=await run({managed})
 assert.deepEqual(ok.calls.at(-1),['probe','sumup',{SUMUP_OAUTH_ACCESS_TOKEN:'refreshed-fixture'}])
 assert.equal(ok.data.status,'connected')
 for(const options of [{managed:Error('storage details')},{managed,refresh:Error('provider detail')}]){
  const r=await run(options)
  assert.equal(r.status,503)
  assert.deepEqual(r.data,{status:'unavailable',error:'integration_storage_unavailable'})
  assert.ok(!r.calls.some(c=>c[0]==='probe'))
 }
 const unknown=await run({diagnostic:Error('internal diagnostic')})
 assert.equal(unknown.status,503)
 assert.deepEqual(unknown.data,{status:'unavailable',error:'provider_unavailable'})
})

test('Original stops reading an interrupted diagnostic form before loading saved configuration',async()=>{
 const controller=new AbortController()
 let cancelled=0,reading
 const started=new Promise(resolve=>{reading=resolve})
 const body=new ReadableStream({
  start(stream){stream.enqueue(new TextEncoder().encode('{"provider":'))},
  pull(){reading()},
  cancel(){cancelled++},
 },{highWaterMark:0})
 const pending=run({body,signal:controller.signal})
 await started
 controller.abort()
 const response=await pending
 assert.deepEqual(response,{status:400,data:{status:'unavailable',error:'invalid_request'},calls:[['auth']],locked:false})
 assert.equal(cancelled,1)
})

test('Original releases an unfinished form at the four-second deadline',async t=>{
 t.mock.timers.enable({apis:['setTimeout']})
 let cancelled=0,reading
 const started=new Promise(resolve=>{reading=resolve})
 const body=new ReadableStream({
  start(stream){stream.enqueue(new TextEncoder().encode('{"provider":'))},
  pull(){reading()},
  cancel(){cancelled++},
 },{highWaterMark:0})
 const pending=run({body})
 await started
 t.mock.timers.tick(3999)
 assert.equal(cancelled,0)
 t.mock.timers.tick(1)
 const response=await pending
 assert.deepEqual(response,{status:408,data:{status:'unavailable',error:'invalid_request'},calls:[['auth']],locked:false})
 assert.equal(cancelled,1)
})
