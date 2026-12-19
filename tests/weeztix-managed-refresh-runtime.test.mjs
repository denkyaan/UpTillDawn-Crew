import test from 'node:test'
import assert from 'node:assert/strict'
import {registerHooks} from 'node:module'

const source=new URL('../lib/administration/weeztix-refresh.ts',import.meta.url).href
const slot=Symbol.for('upt.weeztix.managed.fixture')
const state='globalThis[Symbol.for("upt.weeztix.managed.fixture")]'
const storeNames=['claimScopedWeeztixRefresh','commitScopedWeeztixRefresh','getScopedWeeztixConnection','releaseScopedWeeztixRefresh']
const hook=registerHooks({resolve(id,ctx,next){
 if(ctx.parentURL===source){
  if(id==='server-only')return {url:'data:text/javascript,export%20%7B%7D',shortCircuit:true}
  if(id==='@/lib/supabase/crew-server')return {url:'data:text/javascript,export%20const%20createClient=()=>{}',shortCircuit:true}
  if(id==='@/lib/administration/integration-store')return {url:'data:text/javascript,'+encodeURIComponent(storeNames.map(name=>
   'export const '+name+'=(...args)=>'+state+'.'+name+'(...args)').join(';')),shortCircuit:true}
  if(id==='@/lib/administration/weeztix-oauth')return {url:'data:text/javascript,'+encodeURIComponent(
   'export const requestWeeztixOAuthTokens=(...args)=>'+state+'.requestWeeztixOAuthTokens(...args)'),shortCircuit:true}
 }
 return next(id,ctx)
}})
const {resolveManagedWeeztixAccessToken:resolve}=await import(source).finally(()=>hook.deregister())

const epoch=1780000000
const event='10000000-0000-4000-8000-000000000001'
const workplace='10000000-0000-4000-8000-000000000002'
const otherEvent='10000000-0000-4000-8000-000000000003'
const claim='10000000-0000-4000-8000-000000000004'
const db={opaqueFixture:true}
const oldToken='fixture-start-token'
const rotatedToken='fixture-rotated-token'
const oldCipher='synthetic-connection-not-a-secret'
const prior={
 WEEZTIX_ACCESS_TOKEN:oldToken,
 WEEZTIX_REFRESH_TOKEN:'fixture-renew-token',
 WEEZTIX_CLIENT_ID:'fixture-client-id',
 WEEZTIX_CLIENT_SECRET:'fixture-client-input',
 WEEZTIX_SCANNING_ENABLED:'true',
 WEEZTIX_ACTIVE_EVENT_ID:event,
 WEEZTIX_TOKEN_EXPIRES_AT:String(epoch+180),
}
const tokens={
 WEEZTIX_ACCESS_TOKEN:rotatedToken,WEEZTIX_REFRESH_TOKEN:'fixture-next-renewal',
 WEEZTIX_TOKEN_EXPIRES_AT:String(epoch+7200),
}
const resolveFor=(config={},signal)=>resolve(db,event,workplace,{config:{...prior,...config},ciphertext:oldCipher},signal)
function fixture(t,opts={}){
 t.mock.method(Date,'now',()=>epoch*1000)
 t.mock.method(globalThis,'fetch',()=>assert.fail('provider network forbidden in fixture'))
 const operations=[]
 const capture=(key,value)=>async (...args)=>{
  const cancellable=key==='claim'||key==='release'
  if(cancellable)assert.ok(args.at(-1) instanceof AbortSignal)
  operations.push([key,...(cancellable?args.slice(0,-1):args)])
  if(value instanceof Error)throw value
  return typeof value==='function'?value(...args):value
 }
 globalThis[slot]={
  claimScopedWeeztixRefresh:capture('claim',Object.hasOwn(opts,'lease')?opts.lease:claim),
  commitScopedWeeztixRefresh:capture('commit',opts.commit??true),
  getScopedWeeztixConnection:capture('stored',opts.fresh??null),
  releaseScopedWeeztixRefresh:capture('release',opts.release??null),
  requestWeeztixOAuthTokens:capture('refresh',Object.hasOwn(opts,'tokens')?opts.tokens:tokens),
 }
 t.after(()=>delete globalThis[slot])
 return operations
}

for(const [title,config,wanted] of [
 ['manual token with no declared expiry',{WEEZTIX_TOKEN_EXPIRES_AT:undefined,WEEZTIX_REFRESH_TOKEN:undefined},{token:oldToken,reason:null}],
 ['already expired with no refresh credentials',{WEEZTIX_TOKEN_EXPIRES_AT:String(epoch-1),WEEZTIX_REFRESH_TOKEN:undefined},{token:null,reason:'provider_auth_expired'}],
 ['known future expiry with no refresh credentials',{WEEZTIX_TOKEN_EXPIRES_AT:String(epoch+180),WEEZTIX_REFRESH_TOKEN:undefined},{token:oldToken,reason:null}],
 ['invalid current token with long-valid expiry and no credentials',{WEEZTIX_ACCESS_TOKEN:'bad',WEEZTIX_REFRESH_TOKEN:undefined,WEEZTIX_TOKEN_EXPIRES_AT:String(epoch+7200)},{token:null,reason:'provider_auth_expired'}],
 ['malformed declared expiry',{WEEZTIX_TOKEN_EXPIRES_AT:'unreadable'},{token:null,reason:'provider_auth_expired'}],
 ['valid token outside the refresh interval',{WEEZTIX_TOKEN_EXPIRES_AT:String(epoch+7200)},{token:oldToken,reason:null}],
])test('managed scanner handles '+title+' without asking for an OAuth exchange',async t=>{
 const operations=fixture(t)
 assert.deepEqual(await resolveFor(config),wanted)
 assert.deepEqual(operations,[])
 assert.equal(fetch.mock.callCount(),0)
})

test('one scoped lease commits a validated rotation and is released exactly once',async t=>{
 const operations=fixture(t)
 assert.deepEqual(await resolveFor(),{token:rotatedToken,reason:null})
 assert.deepEqual(operations,[
  ['claim',db,event,workplace],
  ['refresh',{grant_type:'refresh_token',refresh_token:prior.WEEZTIX_REFRESH_TOKEN,
   client_id:prior.WEEZTIX_CLIENT_ID,client_secret:prior.WEEZTIX_CLIENT_SECRET}],
  ['commit',db,event,workplace,claim,oldCipher,{...prior,...tokens}],
  ['release',db,event,workplace,claim],
 ])
})

for(const [title,options,config,wanted,steps] of [
 ['a missing current token renewed when a valid refresh is available',{},{WEEZTIX_ACCESS_TOKEN:undefined,WEEZTIX_TOKEN_EXPIRES_AT:String(epoch+7200)},{token:rotatedToken,reason:null},['claim','refresh','commit','release']],
 ['an active refresh with a usable old token',{lease:null},{},{token:oldToken,reason:null},['claim']],
 ['an active refresh after expiry',{lease:null},{WEEZTIX_TOKEN_EXPIRES_AT:String(epoch-1)},{token:null,reason:'provider_auth_refreshing'},['claim']],
 ['a lease failure after expiry',{lease:new Error('fixture unavailable')},{WEEZTIX_TOKEN_EXPIRES_AT:String(epoch-1)},{token:null,reason:'provider_unavailable'},['claim']],
 ['a lease failure with a valid token',{lease:new Error('fixture unavailable')},{},{token:oldToken,reason:null},['claim']],
 ['a temporarily unavailable refresh',{tokens:null},{},{token:oldToken,reason:null},['claim','refresh','release']],
 ['a refused refresh after expiry',{tokens:null},{WEEZTIX_TOKEN_EXPIRES_AT:String(epoch-1)},{token:null,reason:'provider_auth_expired'},['claim','refresh','release']],
 ['a failed commit',{commit:new Error('fixture unavailable')},{},{token:null,reason:'provider_unavailable'},['claim','refresh','commit','release']],
 ['a changed connection with a usable verified token',{commit:false,fresh:{config:{...prior,...tokens}}},{},{token:rotatedToken,reason:null},['claim','refresh','commit','stored','release']],
 ['a changed connection with an expired token',{commit:false,fresh:{config:{...prior,WEEZTIX_TOKEN_EXPIRES_AT:String(epoch-1)}}},{},{token:null,reason:'provider_auth_refreshing'},['claim','refresh','commit','stored','release']],
 ['a changed connection with malformed expiry',{commit:false,fresh:{config:{...prior,WEEZTIX_TOKEN_EXPIRES_AT:'unreadable'}}},{},{token:null,reason:'provider_auth_refreshing'},['claim','refresh','commit','stored','release']],
 ['a connection disabled while refreshing',{commit:false,fresh:{config:{...prior,...tokens,WEEZTIX_SCANNING_ENABLED:'false'}}},{},{token:null,reason:'provider_auth_refreshing'},['claim','refresh','commit','stored','release']],
 ['a connection reassigned to another event',{commit:false,fresh:{config:{...prior,...tokens,WEEZTIX_ACTIVE_EVENT_ID:otherEvent}}},{},{token:null,reason:'provider_auth_refreshing'},['claim','refresh','commit','stored','release']],
])test('managed scanner handles '+title+' without replaying the refresh',async t=>{
 const operations=fixture(t,options)
 assert.deepEqual(await resolveFor(config),wanted)
 assert.deepEqual(operations.map(([action])=>action),steps)
 assert.equal(fetch.mock.callCount(),0)
})

test('Original managed refresh keeps the confirmed token when optional lease release stalls',async t=>{
 const started=Promise.withResolvers(),late=Promise.withResolvers()
 const ops=fixture(t,{release:(_db,_event,_workplace,_claim,signal)=>{started.resolve(signal);return late.promise}})
 t.mock.timers.enable({apis:['setTimeout']})
 try{
  const result=resolveFor()
  const transport=await started.promise
  t.mock.timers.tick(1250)
  assert.deepEqual(await result,{token:rotatedToken,reason:null})
  assert.equal(transport.aborted,true)
  assert.deepEqual(ops.map(call=>call[0]),['claim','refresh','commit','release'])
 }finally{late.resolve();t.mock.timers.reset()}
})

test('Original entrance stops an aborted claim before requesting rotation',async t=>{
 const started=Promise.withResolvers(),reply=Promise.withResolvers(),parent=new AbortController()
 const ops=fixture(t,{lease:(_db,_event,_workplace,signal)=>{started.resolve(signal);return reply.promise}})
 const answer=resolveFor({},parent.signal)
 try{
  const signal=await started.promise
  parent.abort()
  assert.deepEqual(await answer,{token:null,reason:'provider_unavailable'})
  assert.equal(signal.aborted,true)
 }finally{reply.resolve(claim)}
 assert.deepEqual(ops.map(entry=>entry[0]),['claim'])
})

test('Original refresh still commits an exchange already underway when the scanner closes',async t=>{
 const started=Promise.withResolvers(),reply=Promise.withResolvers(),parent=new AbortController()
 const ops=fixture(t,{tokens:()=>{started.resolve();return reply.promise}})
 const answer=resolveFor({},parent.signal)
 try{
  await started.promise
  parent.abort()
  reply.resolve(tokens)
  assert.deepEqual(await answer,{token:rotatedToken,reason:null})
 }finally{reply.resolve(tokens)}
 assert.deepEqual(ops.map(entry=>entry[0]),['claim','refresh','commit','release'])
})
