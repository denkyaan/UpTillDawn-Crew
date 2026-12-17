import test from 'node:test'
import assert from 'node:assert/strict'
import {registerHooks} from 'node:module'
import {NextRequest} from 'next/server.js'
import {confirmedWeeztixEvent,weeztixClientPair} from '../lib/administration/weeztix-oauth-selection.ts'

const base=new URL('../app/api/administration/integrations/weeztix/',import.meta.url)
const start=new URL('start/route.ts',base).href,callback=new URL('callback/route.ts',base).href
const callsTo='globalThis.weeztixRouteFixture'
const imports={
 '@/lib/administration/integration-management-access':'export const integrationManagementAccess=(...a)=>'+callsTo+'.access(...a)',
 '@/lib/administration/integration-store':'export const getManagedIntegrationConfig=(...a)=>'+callsTo+'.managed(...a);export const saveIntegrationCredentials=(...a)=>'+callsTo+'.save(...a)',
 '@/lib/administration/weeztix-oauth':'export const WEEZTIX_AUTH_BASE="https://login.weeztix.com/login";export const WEEZTIX_OAUTH_STATE_COOKIE="upt_weeztix_oauth_state";export const weeztixCallbackUrl=(...a)=>'+callsTo+'.uri(...a);export const requestWeeztixOAuthTokens=(...a)=>'+callsTo+'.token(...a)',
}
const hooks=registerHooks({resolve(id,ctx,next){
 if(ctx.parentURL===start||ctx.parentURL===callback){
  if(imports[id])return {url:'data:text/javascript,'+encodeURIComponent(imports[id]),shortCircuit:true}
  if(id==='next/server')return next('next/server.js',ctx)
  if(id.startsWith('@/'))return next(new URL('../'+id.slice(2)+'.ts',import.meta.url).href,ctx)
 }
 return next(id,ctx)
}})
const [{GET:begin},{GET:finish}]=await Promise.all([import(start),import(callback)]).finally(()=>hooks.deregister())

const actor='10000000-0000-4000-8000-000000000001',event='10000000-0000-4000-8000-000000000002'
const origin='https://loopback-fixture.invalid',prefix='/api/administration/integrations/weeztix/'
const state='a'.repeat(64),managed={WEEZTIX_CLIENT_ID:'fixture-client',WEEZTIX_CLIENT_SECRET:'fixture-secret'}
function fixture(t,opts={}){
 const calls=[]
 const valid={data:{id:event},error:null}
 const reader={
  abortSignal(signal){assert.ok(signal instanceof AbortSignal);return this},
  async maybeSingle(){calls.push('select');if(opts.selection instanceof Error)throw opts.selection;return opts.selection??valid},
 }
 const db={from(table){
  assert.equal(table,'events')
  return {select(column){assert.equal(column,'id');return {eq(key,id){assert.equal(key,'id');assert.equal(id,event);return reader}}}}
 }}
 globalThis.weeztixRouteFixture={
  access:async()=>opts.access??{ok:true,user:{id:actor},db},
  uri:()=>{if(opts.badOrigin)throw Error('fixture origin');return origin+prefix+'callback'},
  managed:async(s,provider)=>{assert.equal(s,db);assert.equal(provider,'weeztix');calls.push('managed');if(opts.manageError)throw Error('fixture managed');return opts.managed??managed},
  save:async(s,provider,fields)=>{assert.equal(s,db);assert.equal(provider,'weeztix');assert.equal(fields.WEEZTIX_ACTIVE_EVENT_ID,event);calls.push('save');if(opts.saveError)throw Error('fixture save');},
  token:async fields=>{assert.equal(fields.redirect_uri,origin+prefix+'callback');calls.push('token');if(opts.tokenMissing)return null;return {WEEZTIX_ACCESS_TOKEN:'fixture-token',WEEZTIX_REFRESH_TOKEN:'fixture-refresh',WEEZTIX_TOKEN_EXPIRES_AT:'2000000000'}},
 }
 for(const key of ['UPT_WEEZTIX_OAUTH_CLIENT_ID','UPT_WEEZTIX_OAUTH_CLIENT_SECRET']){
  const old=process.env[key];delete process.env[key]
  t.after(()=>{if(old===undefined)delete process.env[key];else process.env[key]=old})
 }
 t.after(()=>delete globalThis.weeztixRouteFixture)
 return {
  calls,begin:(query='eventId='+event)=>begin(new NextRequest(origin+prefix+'start?'+query)),
  finish:(query='state='+state+'&code=fixture-code')=>finish(new NextRequest(origin+prefix+'callback?'+query,{headers:{Cookie:'upt_weeztix_oauth_state='+state+':'+actor+':'+event}})),
 }
}
const notice=r=>new URL(r.headers.get('location')).searchParams.get('weeztix_oauth')

test('a configured Weeztix link requires a confirmed selected event; absent and unavailable are different',async t=>{
 for(const [selection,status,error] of [
  [{data:null,error:null},404,'unknown_event'],
  [{data:{},error:null},503,'events_unavailable'],
  [{data:{id:actor},error:null},503,'events_unavailable'],
  [{data:null,error:{message:'fixture database unavailable'}},503,'events_unavailable'],
  [Error('temporary fixture read interruption'),503,'events_unavailable'],
 ])await t.test(error,async sub=>{
  const f=fixture(sub,{selection})
  const result=await f.begin()
  assert.equal(result.status,status)
  assert.deepEqual(await result.json(),{error})
  assert.equal(result.headers.get('location'),null)
  assert.equal(result.headers.get('set-cookie'),null)
  assert.deepEqual(f.calls,['managed','select'])
 })
})
test('Weeztix does not expose a consent link without a matching paired application configuration',async t=>{
 const f=fixture(t,{managed:{WEEZTIX_CLIENT_ID:'fixture-client'}})
 const r=await f.begin()
 assert.equal(r.status,409)
 assert.equal(r.headers.get('location'),null)
 assert.deepEqual(f.calls,['managed'])
})
test('when event confirmation fails during return, leave the original settings intact and require a new attempt',async t=>{
 for(const selection of [{data:{},error:null},{data:null,error:null},Error('interrupted synthetic database read')])await t.test('unconfirmed event',async sub=>{
  const f=fixture(sub,{selection})
  const r=await f.finish()
  assert.equal(r.status,303)
  assert.equal(notice(r),'failed')
  assert.match(r.headers.get('set-cookie'),/Max-Age=0/)
  assert.deepEqual(f.calls,['managed','select'])
 })
})
test('a complete synthetic Weeztix connection starts and returns through the existing portal',async t=>{
 const f=fixture(t)
 const r=await f.begin()
 assert.equal(r.status,303)
 const consent=new URL(r.headers.get('location'))
 assert.equal(consent.origin,'https://login.weeztix.com')
 assert.equal(consent.searchParams.get('client_id'),managed.WEEZTIX_CLIENT_ID)
 assert.match(consent.searchParams.get('state'),/^[0-9a-f]{64}$/)
 assert.match(r.headers.get('set-cookie'),/HttpOnly/)
 assert.equal(r.headers.get('cache-control'),'no-store')
 const allowed=await f.finish()
 assert.equal(notice(allowed),'connected')
 const denied=await f.finish('state='+state+'&error=access_denied')
 assert.equal(notice(denied),'denied')
 assert.deepEqual(f.calls,['managed','select','managed','select','token','save'])
})

test('the event lookup is bounded and ignores replies after interruption',async()=>{
 const outer=new AbortController()
 let observed
 assert.equal(await confirmedWeeztixEvent(event,outer.signal,signal=>{
  observed=signal
  return new Promise(()=>{})
 },15),'unavailable')
 assert.equal(observed.aborted,true)
 outer.abort()
 assert.equal(await confirmedWeeztixEvent(event,outer.signal,()=>assert.fail('read must not start')),'unavailable')
 assert.equal(await confirmedWeeztixEvent('AAAAAAAA-0000-4000-8000-000000000002',new AbortController().signal,
  async()=>({data:{id:'aaaaaaaa-0000-4000-8000-000000000002'},error:null})),'confirmed')
})
test('platform credentials and the complete legacy pair never get mixed',()=>{
 assert.deepEqual(weeztixClientPair('platform-id','platform-secret',managed),
  {clientId:'platform-id',clientSecret:'platform-secret'})
 assert.deepEqual(weeztixClientPair('platform-id',undefined,managed),
  {clientId:managed.WEEZTIX_CLIENT_ID,clientSecret:managed.WEEZTIX_CLIENT_SECRET})
 assert.equal(weeztixClientPair(undefined,'platform-secret',{WEEZTIX_CLIENT_ID:'old-id'}),null)
})
test('the original endpoints report unavailable configuration without a redirect or changing settings',async t=>{
 await t.test('missing callback origin',async sub=>{
  const f=fixture(sub,{badOrigin:true})
  const r=await f.begin()
  assert.equal(r.status,503)
  assert.deepEqual(await r.json(),{error:'oauth_not_configured'})
  assert.equal(notice(await f.finish()),'failed')
  assert.deepEqual(f.calls,[])
 })
 await t.test('credential storage interrupted',async sub=>{
  const f=fixture(sub,{manageError:true})
  const r=await f.begin()
  assert.equal(r.status,503)
  assert.deepEqual(await r.json(),{error:'connection_unavailable'})
  assert.equal(notice(await f.finish()),'failed')
  assert.deepEqual(f.calls,['managed','managed'])
 })
})
