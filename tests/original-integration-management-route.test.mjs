import test from 'node:test'
import assert from 'node:assert/strict'
import {registerHooks} from 'node:module'
import {openIntegrationSecrets,sealIntegrationSecrets} from '../lib/administration/integration-crypto.ts'

const route=new URL('../app/api/administration/integrations/route.ts',import.meta.url).href
const store=new URL('../lib/administration/integration-store.ts',import.meta.url).href
const virtual=code=>({url:'data:text/javascript,'+encodeURIComponent(code),shortCircuit:true})
const hook=registerHooks({resolve(id,context,next){
 if(context.parentURL===route||context.parentURL===store){
  if(id==='next/server')return next('next/server.js',context)
  if(id==='server-only')return virtual('')
  if(id==='@/lib/supabase/crew-server')return virtual('export const createClient=()=>{}')
  if(id==='@/lib/administration/integration-management-access')
   return virtual('export const integrationManagementAccess=async()=>globalThis.integrationRouteFixture')
  if(id.startsWith('@/'))return next(new URL('../'+id.slice(2)+'.ts',import.meta.url).href,context)
 }
 return next(id,context)
}})
const methods=await import(route).finally(()=>hook.deregister())
const origin='https://crew.fixture.invalid'
const key=Buffer.alloc(32,32).toString('base64')
const stamp='2026-03-16T18:00:00Z'
const credentials={PONTO_CLIENT_ID:'synthetic-client',PONTO_CLIENT_SECRET:'synthetic-secret'}
const auth={WEEZTIX_ACCESS_TOKEN:'',WEEZTIX_CLIENT_ID:'fixture-client-id',WEEZTIX_CLIENT_SECRET:'fixture-client-secret',WEEZTIX_ACTIVE_EVENT_ID:'11111111-1111-4111-8111-111111111111',WEEZTIX_SCANNING_ENABLED:'false'}
const encrypted=await sealIntegrationSecrets('weeztix',auth,key)
const audit={provider:'banking',action:'connected',actor_name:'Synthetic actor',occurred_at:stamp}
const bank={provider:'banking',updated_at:stamp,updated_by:null}
const ok=data=>({data,error:null})

async function request(method,{codes={},status,body,headers={},keyAvailable=true}={}){
 const calls=[]
 const previous=process.env.UPT_INTEGRATION_ENCRYPTION_KEY
 const previousOrigin=process.env.UPT_WEEZTIX_OAUTH_ORIGIN
 process.env.UPT_INTEGRATION_ENCRYPTION_KEY=keyAvailable?key:''
 process.env.UPT_WEEZTIX_OAUTH_ORIGIN=origin
 const previousFetch=globalThis.fetch
 let network=0
 globalThis.fetch=async()=>{++network;throw Error('Live network is not part of this fixture')}
 globalThis.integrationRouteFixture=status?{ok:false,status}:{ok:true,db:{async rpc(name,args){
  calls.push([name,args])
  const action=args.p_action??'audit'
  if(Object.hasOwn(codes,action))return codes[action]
  return ok({list:[{...bank,ciphertext:'fixture-hidden'}],audit:[{...audit,detail:'fixture-hidden'}],
   read:{configured:true,ciphertext:encrypted},save:{configured:true},disconnect:{configured:false}}[action])
 }}}
 try{
  const args={method,headers:{Host:new URL(origin).host,Origin:origin,'Content-Type':'application/json',...headers}}
  if(method!=='GET')args.body=typeof body==='string'?body:JSON.stringify(body??{provider:'banking',...(method==='POST'?{credentials}:{})})
  const response=await methods[method](new Request(origin+'/api/administration/integrations',args))
  assert.equal(response.headers.get('cache-control'),'no-store')
  assert.equal(network,0)
  return {status:response.status,data:await response.json(),calls}
 }finally{
  delete globalThis.integrationRouteFixture
  globalThis.fetch=previousFetch
  if(previous===undefined)delete process.env.UPT_INTEGRATION_ENCRYPTION_KEY;else process.env.UPT_INTEGRATION_ENCRYPTION_KEY=previous
  if(previousOrigin===undefined)delete process.env.UPT_WEEZTIX_OAUTH_ORIGIN;else process.env.UPT_WEEZTIX_OAUTH_ORIGIN=previousOrigin
 }
}

test('Original integration settings read exactly sanitized metadata and actual Weeztix readiness',async()=>{
 const expected={integrations:[bank],audit:[audit],weeztixOauthReady:true,
  weeztixOauthCallbackUrl:origin+'/api/administration/integrations/weeztix/callback',secureStoreAvailable:true}
 assert.deepEqual((await request('GET')).data,expected)
 assert.deepEqual((await request('GET',{headers:{Host:'unregistered.fixture.invalid'}})).data,{...expected,weeztixOauthCallbackUrl:null})
 const none=await request('GET',{codes:{list:ok([]),audit:ok([]),read:ok({configured:false})},keyAvailable:false})
 assert.deepEqual(none.data,{...expected,integrations:[],audit:[],weeztixOauthReady:false,secureStoreAvailable:false})
})
test('Original integration settings distinguish no integrations from incomplete signed records',async()=>{
 for(const codes of [{list:ok(null)},{audit:ok([null])},{read:ok(null)}]){
  const r=await request('GET',{codes})
  assert.equal(r.status,503)
  assert.deepEqual(r.data,{error:'integration_storage_unavailable'})
  assert.equal(r.calls.length,3)
 }
 for(const method of ['GET','POST','DELETE']){
  const denied=await request(method,{status:403})
  assert.deepEqual(denied,{status:403,data:{error:'forbidden'},calls:[]})
 }
})
test('Original settings save only confirmed encrypted data and expose no credential values',async()=>{
 const done=await request('POST')
 assert.equal(done.status,200)
 assert.deepEqual(done.data,{ok:true,configured:true})
 assert.equal(done.calls.length,1)
 const [[rpc,args]]=done.calls
 assert.equal(rpc,'upt_integration_credentials')
 assert.equal(args.p_action,'save')
 assert.equal(args.p_provider,'banking')
 assert.deepEqual(await openIntegrationSecrets('banking',args.p_ciphertext,key),credentials)
 for(const [options,status,error,expectedWrites] of [
  [{codes:{save:ok(null)}},503,'integration_storage_unavailable',1],
  [{keyAvailable:false},503,'integration_master_key_unavailable',0],
  [{body:{provider:'banking',credentials:{}}},422,'invalid_credentials',0],
  [{body:{provider:'other'}},422,'invalid_provider',0],
  [{body:{provider:'sumup',credentials:{}}},409,'connect_via_provider_login',0],
  [{body:{provider:'weeztix',credentials:{...auth,WEEZTIX_REFRESH_TOKEN:'fixture'}}},422,'invalid_body',0],
  [{body:{provider:'banking',credentials,extra:true}},400,'invalid_body',0],
 ]){
  const r=await request('POST',options)
  assert.equal(r.status,status)
  assert.deepEqual(r.data,{error})
  assert.equal(r.calls.length,expectedWrites)
 }
})
test('Original settings do not confirm a disconnect without a matching receipt',async()=>{
 const done=await request('DELETE')
 assert.deepEqual(done,{status:200,data:{ok:true,configured:false},calls:[
  ['upt_integration_credentials',{p_action:'disconnect',p_provider:'banking',p_ciphertext:null}]
 ]})
 const failure=await request('DELETE',{codes:{disconnect:ok({configured:true})}})
 assert.equal(failure.status,503)
 assert.deepEqual(failure.data,{error:'integration_storage_unavailable'})
 assert.equal(failure.calls.length,1)
 const malformed=await request('DELETE',{body:{provider:'banking',extra:true}})
 assert.deepEqual(malformed,{status:422,data:{error:'invalid_provider'},calls:[]})
})
test('Original settings reject lost or malformed form data before any durable update',async()=>{
 for(const method of ['POST','DELETE']){
  for(const [options,status,error] of [
   [{headers:{Origin:''}},403,'forbidden'],
   [{headers:{'Content-Type':'text/plain'}},415,'invalid_body'],
   [{body:'{'},400,'invalid_body'],
   [{body:' '.repeat(method==='POST'?10241:513)},400,'invalid_body'],
   [{body:'[]'},400,'invalid_body']
  ]){
   assert.deepEqual(await request(method,options),{status,data:{error},calls:[]})
  }
 }
})

test('original write route does not start a vault edit if the request is aborted during permission',async t=>{
 t.after(()=>delete globalThis.integrationRouteFixture)
 let allow
 globalThis.integrationRouteFixture=new Promise(resolve=>{allow=resolve})
 const calls=[]
 const stop=new AbortController()
 const result=methods.DELETE(new Request(origin+'/api/administration/integrations',{
  method:'DELETE',headers:{Origin:origin,'Content-Type':'application/json'},
  body:JSON.stringify({provider:'banking'}),signal:stop.signal,
 }))
 await Promise.resolve()
 stop.abort()
 allow({ok:true,db:{rpc(...args){calls.push(args);return ok({configured:false})}}})
 assert.equal((await result).status,503)
 assert.deepEqual(calls,[])
})

test('original write route stops a hung vault disconnect without automatic retry',async t=>{
 t.mock.timers.enable({apis:['setTimeout']})
 t.after(()=>delete globalThis.integrationRouteFixture)
 let started
 const ready=new Promise(resolve=>{started=resolve})
 const calls=[]
 const q={retry(enabled){assert.equal(enabled,false);return q},abortSignal(signal){
  started(signal)
  return new Promise((_,reject)=>signal.addEventListener('abort',()=>reject(signal.reason),{once:true}))
 }}
 globalThis.integrationRouteFixture={ok:true,db:{rpc(...args){calls.push(args);return q}}}
 const response=methods.DELETE(new Request(origin+'/api/administration/integrations',{
  method:'DELETE',headers:{Origin:origin,'Content-Type':'application/json'},
  body:JSON.stringify({provider:'banking'}),
 }))
 const signal=await Promise.race([ready,response.then(()=>assert.fail('Expected the vault write'))])
 t.mock.timers.tick(8000)
 const result=await response
 assert.equal(signal.aborted,true)
 assert.equal(result.status,503)
 assert.deepEqual(await result.json(),{error:'integration_storage_unavailable'})
 assert.deepEqual(calls,[['upt_integration_credentials',{p_action:'disconnect',p_provider:'banking',p_ciphertext:null}]])
})
