import test from 'node:test'
import assert from 'node:assert/strict'
import {registerHooks} from 'node:module'

const source=new URL('../app/api/weeztix/scan/route.ts',import.meta.url).href
const doubles={
 '@/lib/actions/auth':'getCurrentUser',
 '@/lib/supabase/crew-server':'createClient',
 '@/lib/administration/integration-store':'getScopedWeeztixConnection',
 '@/lib/administration/weeztix-refresh':'resolveManagedWeeztixAccessToken',
}
const hook=registerHooks({resolve(id,ctx,next){
 if(ctx.parentURL===source){
  if(id==='next/server')return next('next/server.js',ctx)
  if(doubles[id])return {
   url:'data:text/javascript,'+encodeURIComponent('export const '+doubles[id]+'=(...args)=>globalThis.__weeztixScannerFixture.'+doubles[id]+'(...args)'),
   shortCircuit:true,
  }
  if(id.startsWith('@/'))return next(new URL('../'+id.slice(2)+'.ts',import.meta.url).href,ctx)
 }
 return next(id,ctx)
}})
const {POST}=await import(source).finally(()=>hook.deregister())

const origin='https://entrance.fixture.invalid'
const id=n=>'42000000-0000-4000-8000-'+String(n).padStart(12,'0')
const [eventId,workplaceId,userId]=[1,2,3].map(id)
const barcode='Synthetic-AbC123'
const managedToken='local-fixture-managed-token',legacyToken='local-fixture-legacy-token'
const legacyConfig={WEEZTIX_SCANNING_ENABLED:'true',WEEZTIX_ACTIVE_EVENT_ID:eventId,WEEZTIX_ACCESS_TOKEN:legacyToken}
const managed={config:{WEEZTIX_SCANNING_ENABLED:'true',WEEZTIX_ACTIVE_EVENT_ID:eventId},ciphertext:'unused-fixture'}
const normalUser={id:userId,approved:true,account_blocked:false}

async function scan(t,options={}){
 const {
  user=normalUser,status=204,interruption=null,offline=null,configured=managed,
  resolution={token:managedToken},rows={},body=JSON.stringify({eventId,workplaceId,barcode}),
  contentType='application/json',environment=legacyConfig,signal,provider,
 }=options
 const calls=[],upstream=[]
 const defaults={
  workplaces:{id:workplaceId,event_id:eventId,name:'Entrée / Guestlist',is_active:true},
  events:{id:eventId,status:'active'},
  shifts:[{id:id(4)}],
  responsible_assignments:[],
 }
 function load(table){
  if(interruption===table)throw Error('Local simulated read interrupted')
  return {data:table in rows?rows[table]:defaults[table],error:offline===table?{message:'fixture unavailable'}:null}
 }
 const db={from(table){
  const read={table,scope:[],excluded:[]}
  calls.push(read)
  return {
   select(fields){read.fields=fields;return this},
   eq(key,value){read.scope.push([key,value]);return this},
   neq(key,value){read.excluded.push([key,value]);return this},
   async maybeSingle(){return load(table)},
   async limit(n){read.limit=n;return load(table)},
  }
 }}
 globalThis.__weeztixScannerFixture={
  async getCurrentUser(){if(interruption==='session')throw Error('Local auth service interrupted');return user},
  async createClient(){if(interruption==='connection')throw Error('Local startup interrupted');return db},
  async getScopedWeeztixConnection(...args){
   assert.deepEqual(args,[db,eventId,workplaceId])
   if(interruption==='configuration')throw Error('Local connection lookup interrupted')
   return configured
  },
  async resolveManagedWeeztixAccessToken(...args){
   assert.deepEqual(args.slice(0,4),[db,eventId,workplaceId,managed])
   assert.ok(args[4] instanceof AbortSignal)
   if(interruption==='refresh')throw Error('Local refresh interrupted')
   return resolution
  },
 }
 const fetchMock=t.mock.method(globalThis,'fetch',async(url,init)=>{
  upstream.push({url,init})
  assert.equal(url,'https://api.weeztix.com/order/scanbarcode/'+barcode)
  if(interruption==='provider')throw new DOMException('Local network interrupted','TimeoutError')
  if(provider)return provider(init.signal)
  return new Response(status===204?null:'fixture response ignored',{status})
 })
 const original=Object.fromEntries(Object.keys(legacyConfig).map(k=>[k,process.env[k]]))
 try{
  for(const key of Object.keys(legacyConfig)){
   if(environment[key]===undefined)delete process.env[key]
   else process.env[key]=environment[key]
  }
  const headers={Origin:origin,'Content-Type':contentType}
  const request=new Request(origin+'/api/weeztix/scan',{method:'POST',headers,body,signal,...(body instanceof ReadableStream?{duplex:'half'}:{})})
  const response=await POST(request)
  assert.equal(response.headers.get('cache-control'),'no-store')
  return {status:response.status,receipt:await response.json(),calls,upstream}
 }finally{
  fetchMock.mock.restore()
  delete globalThis.__weeztixScannerFixture
  for(const [key,value] of Object.entries(original)){
   if(value===undefined)delete process.env[key]
   else process.env[key]=value
  }
 }
}
function outcome(result,status,code,upstream=0){
 assert.equal(result.status,status)
 assert.deepEqual(result.receipt,{ok:code==='admitted',code})
 assert.equal(result.upstream.length,upstream)
}

test('Next entrance accepts only the confirmed provider status and submits the selected barcode once',async t=>{
 const result=await scan(t)
 outcome(result,200,'admitted',1)
 assert.deepEqual(result.calls.find(x=>x.table==='shifts').scope,[['user_id',userId],['event_id',eventId],['workplace_id',workplaceId]])
 assert.deepEqual(result.calls.find(x=>x.table==='shifts').excluded,[['status','cancelled'],['response_status','declined']])
 const {init}=result.upstream[0]
 assert.equal(init.headers.Authorization,'Bearer '+managedToken)
 assert.equal(init.method,'POST')
 assert.equal(init.redirect,'error')
 assert.equal(init.cache,'no-store')
 assert.ok(init.signal instanceof AbortSignal)
})

test('Next entrance shows each ordinary provider outcome without retrying an uncertain scan',async t=>{
 for(const [status,http,code] of [[200,503,'provider_unavailable'],[400,409,'provider_rejected'],[401,503,'provider_auth_expired'],[403,403,'provider_denied'],[404,404,'ticket_not_found'],[429,503,'provider_busy'],[502,503,'provider_unavailable']]){
  outcome(await scan(t,{status}),http,code,1)
 }
 outcome(await scan(t,{interruption:'provider'}),503,'provider_unavailable',1)
})

test('Next entrance does not contact the provider for a signed operator with no assignment or an archived event',async t=>{
 outcome(await scan(t,{rows:{shifts:[]}}),403,'forbidden')
 outcome(await scan(t,{rows:{events:{id:eventId,status:'archived'}}}),403,'forbidden')
 outcome(await scan(t,{rows:{workplaces:{id:workplaceId,is_active:true,name:'Bar'}}}),403,'forbidden')
 outcome(await scan(t,{rows:{shifts:[],responsible_assignments:[{workplace_id:workplaceId}]}}),200,'admitted',1)
 const manager=await scan(t,{user:{...normalUser,isAdmin:true}})
 outcome(manager,200,'admitted',1)
 assert.deepEqual(manager.calls.map(x=>x.table),['workplaces','events'])
})

test('Next entrance does not silently substitute older credentials when a managed setting is disabled or renewing',async t=>{
 for(const config of [{WEEZTIX_SCANNING_ENABLED:'false',WEEZTIX_ACTIVE_EVENT_ID:eventId},{WEEZTIX_SCANNING_ENABLED:'true',WEEZTIX_ACTIVE_EVENT_ID:id(9)}]){
  outcome(await scan(t,{configured:{config}}),503,'not_configured')
 }
 for(const reason of ['provider_auth_expired','provider_auth_refreshing','provider_unavailable',null]){
  outcome(await scan(t,{resolution:{token:null,reason}}),503,reason??'provider_auth_expired')
 }
 const result=await scan(t,{configured:null})
 outcome(result,200,'admitted',1)
 assert.equal(result.upstream[0].init.headers.Authorization,'Bearer '+legacyToken)
 outcome(await scan(t,{configured:null,environment:{}}),503,'not_configured')
})

test('Next entrance returns actionable unavailability for interrupted signed reads before the scan',async t=>{
 for(const table of ['workplaces','events','shifts','responsible_assignments']){
  outcome(await scan(t,{offline:table}),503,'authorization_unavailable')
 }
 for(const interruption of ['session','connection','workplaces','events','shifts','responsible_assignments','configuration']){
  outcome(await scan(t,{interruption}),503,'authorization_unavailable')
 }
 outcome(await scan(t,{interruption:'refresh'}),503,'provider_unavailable')
})

test('Next entrance explains incomplete requests without reaching the provider',async t=>{
 outcome(await scan(t,{user:null}),401,'unauthorized')
 outcome(await scan(t,{user:{...normalUser,approved:false}}),403,'forbidden')
 outcome(await scan(t,{contentType:'text/plain'}),415,'invalid_request')
 for(const body of ['{','[]',JSON.stringify({eventId,workplaceId}),JSON.stringify({eventId,workplaceId,barcode:'x'}),' '.repeat(1030)]){
  outcome(await scan(t,{body}),422,'invalid_request')
 }
})

test('Next entrance closes an interrupted QR upload before querying or scanning',async t=>{
 let begin,end,cancelled=false
 const reading=new Promise(resolve=>{begin=resolve})
 const client=new AbortController()
 const stream=new ReadableStream({start(controller){end=()=>controller.close()},
  pull(){begin()},cancel(){cancelled=true}},{highWaterMark:0})
 const posted=scan(t,{body:stream,signal:client.signal})
 await reading
 client.abort()
 let timer
 const result=await Promise.race([posted,new Promise(resolve=>{timer=setTimeout(()=>resolve(null),300)})])
 clearTimeout(timer)
 if(!result){end();await posted}
 assert.ok(result,'an interrupted upload must release the pending scan')
 outcome(result,400,'invalid_request')
 assert.deepEqual(result.calls,[])
 assert.equal(cancelled,true)
})

test('Next entrance returns an unknown result after a stalled vendor response and does not resubmit',async t=>{
 const started=Promise.withResolvers(),late=Promise.withResolvers()
 t.mock.timers.enable({apis:['setTimeout']})
 try{
  const result=scan(t,{provider:signal=>{started.resolve(signal);return late.promise}})
  const upstream=await started.promise
  t.mock.timers.tick(8500)
  outcome(await result,503,'provider_unavailable',1)
  assert.equal(upstream.aborted,true)
  late.resolve(new Response(null,{status:204}))
 }finally{late.resolve(new Response(null,{status:204}));t.mock.timers.reset()}
})
