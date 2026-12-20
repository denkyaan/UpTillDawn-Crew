import assert from 'node:assert/strict'
import {registerHooks} from 'node:module'
import test from 'node:test'

const hook=registerHooks({resolve(specifier,context,nextResolve){
 if(specifier==='server-only')return {url:'data:text/javascript,export%20%7B%7D',shortCircuit:true}
 if(specifier==='./provider-account-access')specifier+='.ts'
 return nextResolve(specifier,context)
}})
const {checkProviderConnection,pontoAccessToken,pontoReadOnlyJson}=await import('../lib/administration/provider-connection-check.ts')
hook.deregister()

function fixture(t,...replies){
 const calls=[]
 t.mock.method(globalThis,'fetch',async(url,request)=>{
  assert.ok(replies.length,'no unexpected external call')
  assert.equal(request.redirect,'error')
  assert.equal(request.cache,'no-store')
  assert.ok(request.signal instanceof AbortSignal)
  calls.push({url,method:request.method,headers:request.headers,body:request.body})
  const reply=replies.shift()
  if(reply instanceof Error)throw reply
  return reply
 })
 return calls
}
const json=value=>Response.json(value)
const bank={PONTO_CLIENT_ID:'test-id',PONTO_CLIENT_SECRET:'fixture-not-a-secret'}
const token='only-fixture-token'
const doc={DOCUMENSO_BASE_URL:'https://sign.example.invalid',DOCUMENSO_API_KEY:'fake-doc-key'}

test('provider diagnostics are not configured without a complete setup',async t=>{
 const calls=fixture(t)
 for(const id of ['banking','sumup','documenso','peppol'])assert.equal(await checkProviderConnection(id,{}),'not_configured')
 assert.equal(await checkProviderConnection('sumup',{SUMUP_API_KEY:'fake'}),'not_configured')
 assert.equal(await checkProviderConnection('peppol',{BILLIT_SANDBOX_PARTY_ID:'12',BILLIT_SANDBOX_API_KEY:'fake'}),'not_configured')
 assert.deepEqual(calls,[])
})

test('SumUp diagnostics authenticate against the account endpoint, not checkout',async t=>{
 const calls=fixture(t,new Response(null,{status:204}),new Response(null,{status:403}),new Error('fixture network down'))
 assert.equal(await checkProviderConnection('sumup',{SUMUP_OAUTH_ACCESS_TOKEN:'fake-sumup-oauth'}),'connected')
 const config={SUMUP_API_KEY:'fake-sumup-key',SUMUP_MERCHANT_CODE:'example'}
 assert.equal(await checkProviderConnection('sumup',config),'unauthorized')
 assert.equal(await checkProviderConnection('sumup',config),'unavailable')
 assert.deepEqual(calls.map(x=>[x.method,x.url,x.headers.Authorization]),[
  ['GET','https://api.sumup.com/v0.1/me','Bearer fake-sumup-oauth'],
  ['GET','https://api.sumup.com/v0.1/me','Bearer fake-sumup-key'],
  ['GET','https://api.sumup.com/v0.1/me','Bearer fake-sumup-key'],
 ])
})

test('Documenso diagnostics accept a configured HTTPS origin and return no private response data',async t=>{
 const calls=fixture(t,json({private:'fixture only'}))
 assert.equal(await checkProviderConnection('documenso',doc),'connected')
 assert.deepEqual(calls.map(x=>[x.method,x.url,x.headers.Authorization]),[
  ['GET','https://sign.example.invalid/api/v2/envelope?perPage=1','fake-doc-key'],
 ])
})

test('Billit consent selects the right account endpoint; API keys remain sandbox only',async t=>{
 const calls=fixture(t,new Response(null,{status:204}),new Response(null,{status:204}),new Response(null,{status:401}))
 assert.equal(await checkProviderConnection('peppol',{BILLIT_OAUTH_ACCESS_TOKEN:'fake-billit',BILLIT_OAUTH_ENV:'production'}),'connected')
 assert.equal(await checkProviderConnection('peppol',{BILLIT_OAUTH_ACCESS_TOKEN:'fake-billit'}),'connected')
 assert.equal(await checkProviderConnection('peppol',{BILLIT_SANDBOX_API_KEY:'fake-billit',BILLIT_SANDBOX_PARTY_ID:'2040'}),'unauthorized')
 assert.deepEqual(calls.map(x=>[x.method,x.url]),[
  ['GET','https://api.billit.be/v1/account/accountInformation'],
  ['GET','https://api.sandbox.billit.be/v1/account/accountInformation'],
  ['GET','https://api.sandbox.billit.be/v1/orders'],
 ])
 assert.equal(calls[2].headers.PartyID,'2040')
})

const accountId='3fa85f64-5717-4562-b3fc-2c963f66afa6'
for(const [data,expected] of [
 [{data:[{type:'account',id:accountId,name:'should not be returned'}]},'connected'],
 [{data:[]},'needs_account_access'],
 [{data:[{type:'wrong-type',id:accountId}]},'unavailable'],
 [{unexpected:[]},'unavailable'],
])test('Ponto requires positive account evidence: '+expected,async t=>{
 const calls=fixture(t,json({access_token:token,scope:'openid ai'}),json(data))
 assert.equal(await checkProviderConnection('banking',bank),expected)
 assert.deepEqual(calls.map(x=>[x.method,x.url]),[
  ['POST','https://api.myponto.com/oauth2/token'],
  ['GET','https://api.myponto.com/accounts?page%5Blimit%5D=1'],
 ])
 assert.equal(calls[0].body,'grant_type=client_credentials')
 assert.equal(calls[1].headers.Authorization,'Bearer '+token)
})

test('denied or incomplete Ponto consent cannot become a successful account check',async t=>{
 const calls=fixture(t,new Response(null,{status:403}),json({access_token:token,scope:'openid'}),
  json({access_token:'short',scope:'ai'}),new Response('bad response',{status:502}))
 for(const expected of ['unauthorized','unavailable','unavailable','unavailable'])
  assert.deepEqual(await pontoAccessToken(bank),{state:expected,token:null})
 assert.ok(calls.every(x=>x.url==='https://api.myponto.com/oauth2/token'))
})

test('Ponto read handles an unavailable or oversized provider response without returning payload',async t=>{
 const url='/accounts?page%5Blimit%5D=1'
 const calls=fixture(t,new Response(null,{status:503}),new Response('x'.repeat(2048)),
  new Response('{}',{headers:{'content-length':'2048'}}),new Response('not json'),new Response(null,{status:204}))
 for(let i=0;i<5;i++)await assert.rejects(pontoReadOnlyJson(url,token,1024),/ponto_read_unavailable/)
 assert.equal(calls.length,5)
})

const native=await import('../modern/src/api/native-provider-probes.ts')
const runtimes=[['Original',checkProviderConnection],['Main Worker',native.checkProviderConnection]]
for(const [runtime,check] of runtimes)for(const held of ['fetch','token-body','account-body']){
 test(runtime+' connection checks stop an unfinished '+held+' at the shared deadline',async t=>{
  t.mock.timers.enable({apis:['setTimeout']})
  const started=Promise.withResolvers(),pendingFetch=Promise.withResolvers()
  let cancelled=0,controller
  const stream=new ReadableStream({
   start(value){controller=value},
   pull(){started.resolve()},
   cancel(){cancelled++},
  },{highWaterMark:0})
  const calls=[]
  t.mock.method(globalThis,'fetch',(url,options)=>{
   calls.push({url,signal:options.signal})
   const name=new URL(url).pathname
   assert.equal(name,calls.length===1?'/oauth2/token':'/accounts')
   if(held==='fetch'){started.resolve();return pendingFetch.promise}
   if(held==='account-body'&&calls.length===1)return Promise.resolve(json({access_token:token,scope:'ai'}))
   return Promise.resolve(new Response(stream,{headers:{'content-type':'application/json'}}))
  })
  let outcome
  const checking=check('banking',bank).then(result=>{outcome=result})
  try{
   await started.promise
   t.mock.timers.tick(6499)
   await new Promise(resolve=>setImmediate(resolve))
   assert.equal(outcome,undefined)
   t.mock.timers.tick(1)
   await new Promise(resolve=>setImmediate(resolve))
   assert.equal(outcome,'unavailable')
   assert.equal(calls.at(-1)?.signal.aborted,true)
   assert.equal(cancelled,held==='fetch'?0:1)
  }finally{
   if(held==='fetch')pendingFetch.resolve(json({access_token:token,scope:'ai'}))
   else if(!cancelled){
    controller.close()
   }
   await checking
  }
  assert.equal(calls.length,held==='account-body'?2:1)
 })
}

for(const [runtime,check] of runtimes)test(runtime+' cancels an abandoned probe and discards a late provider response',async t=>{
 const controller=new AbortController(),started=Promise.withResolvers(),reply=Promise.withResolvers()
 let calls=0,cancels=0
 t.mock.method(globalThis,'fetch',(_url,options)=>{
  calls++
  started.resolve(options.signal)
  return reply.promise
 })
 const result=check('banking',bank,controller.signal)
 const signal=await started.promise
 controller.abort()
 assert.equal(await result,'unavailable')
 assert.equal(signal.aborted,true)
 reply.resolve(new Response(new ReadableStream({cancel(){cancels++}})))
 await new Promise(resolve=>setImmediate(resolve))
 assert.equal(calls,1)
 assert.equal(cancels,1)
})

for(const [runtime,check] of runtimes)test(runtime+' reports provider downtime without leaking the response or retrying',async t=>{
 let discarded=0
 const outage=status=>new Response(new ReadableStream({
  pull(){assert.fail('provider outage body should not be read')},
  cancel(){discarded++},
 },{highWaterMark:0}),{status})
 const calls=fixture(t,outage(503),outage(429))
 const billit={BILLIT_SANDBOX_PARTY_ID:'2040',BILLIT_SANDBOX_API_KEY:'synthetic-sandbox-key'}
 for(let i=0;i<2;i++)assert.equal(await check('peppol',billit),'unavailable')
 assert.deepEqual(calls.map(x=>[x.method,x.url]),Array(2).fill(['GET','https://api.sandbox.billit.be/v1/orders']))
 assert.equal(discarded,2)
})

test('signing health stays unconfigured for a local development address or an unavailable connector',async t=>{
 const network=t.mock.method(globalThis,'fetch',async()=>assert.fail('Unconfigured services must not make a network request'))
 const local={DOCUMENSO_BASE_URL:'https://192.168.10.11',DOCUMENSO_API_KEY:'synthetic-fixture-key'}
 assert.equal(await checkProviderConnection('documenso',local),'not_configured')
 assert.equal(await checkProviderConnection('unlisted-fixture-service',local),'not_configured')
 assert.equal(network.mock.callCount(),0)
})
