import test from 'node:test'
import assert from 'node:assert/strict'
import {registerHooks} from 'node:module'

const lib=new URL('../lib/',import.meta.url)
const targets=['administration/access.ts','administration/page-access.ts','administration/integration-management-access.ts'].map(path=>new URL(path,lib).href)
const key=Symbol.for('upt.administration.access.fixture')
const state='globalThis[Symbol.for("upt.administration.access.fixture")]'
const bridge=source=>({url:'data:text/javascript,'+encodeURIComponent(source),shortCircuit:true})
const hooks=registerHooks({resolve(id,context,next){
 if(!targets.includes(context.parentURL))return next(id,context)
 if(id==='server-only')return bridge('export {}')
 if(id==='@/lib/actions/auth')return bridge('export const getCurrentUser=()=>'+state+'.identity()')
 if(id==='@/lib/supabase/crew-server')return bridge('export const createClient=()=>'+state+'.client()')
 if(id.startsWith('@/lib/'))return next(new URL(id.slice(6)+'.ts',lib).href,context)
 return next(id,context)
}})
const [{administrationAccess,sameOrigin},{administrationPageAccess},{integrationManagementAccess}]
 =await Promise.all(targets.map(url=>import(url))).finally(()=>hooks.deregister())

const office={id:'fixture-user',approved:true,realIsAdmin:false,isAdmin:false,isOwner:false,account_blocked:false}
const grant={portal:'administration',role:'administrative_staff',approved:true,revoked_at:null}
const unavailable={ok:false,status:503}
const denied={ok:false,status:403}
const error=()=>Error('fixture connection lost')
function fixture(t,opts={}){
 const calls=[]
 globalThis[key]={
  async identity(){calls.push('identity');if(opts.user instanceof Error)throw opts.user;return Object.hasOwn(opts,'user')?opts.user:office},
  async client(){
   calls.push('client')
   return {async rpc(name){calls.push(name);const reply=opts[name];if(reply instanceof Error)throw reply;return reply??{data:true,error:null}}}
  },
 }
 t.after(()=>delete globalThis[key])
 return calls
}
test('all Administration entry checks preserve a temporary identity failure',async t=>{
 const calls=fixture(t,{user:error()})
 for(const run of [administrationAccess,administrationPageAccess,integrationManagementAccess])
  assert.deepEqual(await run(),unavailable)
 assert.deepEqual(calls,['identity','identity','identity'])
})
test('real sign-out remains 401 and never instantiates the database client',async t=>{
 const calls=fixture(t,{user:null})
 for(const run of [administrationAccess,administrationPageAccess,integrationManagementAccess])
  assert.deepEqual(await run(),{ok:false,status:401})
 assert.deepEqual(calls,['identity','identity','identity'])
})
test('rejected authorization transports give 503, not access or an unhandled server exception',async t=>{
 const calls=fixture(t,{upt_can_manage_administration:error(),upt_my_portal_assignments:{data:[grant],error:null},upt_can_manage_integrations:error()})
 assert.deepEqual(await administrationAccess(),unavailable)
 assert.deepEqual(await integrationManagementAccess(),unavailable)
 assert.deepEqual(calls,['identity','client','upt_can_manage_administration','identity','client','upt_my_portal_assignments','upt_can_manage_integrations'])
})
test('portal assignment reply must be a complete known shape, not an unchecked truthy flag',async t=>{
 for(const data of [null,{},[null],[{...grant,approved:'true'}]]){
  fixture(t,{upt_my_portal_assignments:{data,error:null}})
  assert.deepEqual(await administrationPageAccess(),unavailable)
 }
})
test('valid empty or revoked assignments remain denied, but exact approved delegation works',async t=>{
 for(const data of [[],[{...grant,revoked_at:'2026-12-01'}]]){
  const calls=fixture(t,{upt_my_portal_assignments:{data,error:null}})
  assert.deepEqual(await integrationManagementAccess(),denied)
  assert.deepEqual(calls,['identity','client','upt_my_portal_assignments'])
 }
 fixture(t,{upt_my_portal_assignments:{data:[grant],error:null}})
 assert.equal((await administrationPageAccess()).ok,true)
 assert.equal((await administrationAccess()).ok,true)
 assert.equal((await integrationManagementAccess()).ok,true)
})
test('a Maker without the business integration grant stays denied',async t=>{
 const calls=fixture(t,{user:{...office,isOwner:true},upt_can_manage_integrations:{data:false,error:null}})
 assert.deepEqual(await integrationManagementAccess(),denied)
 assert.deepEqual(calls,['identity','client','upt_can_manage_integrations'])
})

test('an incomplete business-integration permission reply is not a confirmed refusal',async t=>{
 for(const data of [null,{},[], 'true', 'false']){
  const calls=fixture(t,{upt_my_portal_assignments:{data:[grant],error:null},upt_can_manage_integrations:{data,error:null}})
  assert.deepEqual(await integrationManagementAccess(),unavailable)
  assert.deepEqual(calls,['identity','client','upt_my_portal_assignments','upt_can_manage_integrations'])
 }
})

test('Administration API distinguishes confirmed denial from an unavailable permission receipt',async t=>{
 for(const [data,expected] of [[false,denied],[null,unavailable],['false',unavailable],[[],unavailable]]){
  const calls=fixture(t,{upt_can_manage_administration:{data,error:null}})
  assert.deepEqual(await administrationAccess(),expected)
  assert.deepEqual(calls,['identity','client','upt_can_manage_administration'])
 }
})
for(const field of ['identity','client'])for(const end of ['deadline','disconnect']){
 test('Administration API abandons a held '+field+' read on '+end+' before authorizing any action',async t=>{
  t.mock.timers.enable({apis:['setTimeout']})
  const entered=Promise.withResolvers(),reply=Promise.withResolvers(),controller=new AbortController(),calls=[]
  const database={rpc:async name=>{calls.push(name);return {data:true,error:null}}}
  const read=(name,value)=>{calls.push(name);if(name!==field)return Promise.resolve(value);entered.resolve();return reply.promise}
  globalThis[key]={identity:()=>read('identity',office),client:()=>read('client',database)}
  t.after(()=>delete globalThis[key])
  const pending=administrationAccess(controller.signal)
  await entered.promise
  if(end==='deadline')t.mock.timers.tick(6500)
  else controller.abort()
  const response=await Promise.race([pending,new Promise(resolve=>setImmediate(()=>resolve(null)))])
  reply.resolve(field==='identity'?office:database)
  await pending
  assert.deepEqual(response,unavailable)
  assert.deepEqual(calls,field==='identity'?['identity']:['identity','client'])
 })
}

for(const held of ['identity','client','upt_my_portal_assignments','upt_can_manage_integrations']){
 test('Original provider access responds without following a late '+held+' result',async t=>{
  const calls=[]
  let entered,release,signal,retry
  const started=new Promise(resolve=>{entered=resolve}), late=new Promise(resolve=>{release=resolve})
  function query(name,result){
   calls.push(name)
   if(name!==held)return Promise.resolve(result)
   return {
    retry(value){retry=value;return this},
    abortSignal(value){signal=value;return this},
    then(resolve,reject){entered();return late.then(()=>result).then(resolve,reject)},
   }
  }
  const database={rpc(name){
   return query(name,name==='upt_my_portal_assignments'?{data:[grant],error:null}:{data:true,error:null})
  }}
  globalThis[key]={identity:()=>query('identity',office),client:()=>query('client',database)}
  t.after(()=>delete globalThis[key])
  const actualSetTimeout=globalThis.setTimeout
  t.mock.method(globalThis,'setTimeout',(fn,delay,...args)=>actualSetTimeout(fn,delay===7000?18:delay,...args))
  const pending=integrationManagementAccess()
  await started
  let safety
  const result=await Promise.race([pending,new Promise(resolve=>{safety=actualSetTimeout(()=>resolve(null),75)})])
  clearTimeout(safety)
  const beforeRelease=[...calls]
  release()
  await pending
  await Promise.resolve()
  assert.deepEqual(result,unavailable)
  assert.deepEqual(calls,beforeRelease,'an abandoned identity, client or portal read cannot continue authorization')
  if(held.startsWith('upt_')){
   assert.equal(retry,false)
   assert.equal(signal.aborted,true)
  }
 })
}

test('administration browser forms work through the legitimate Next internal URL but not without a verified origin',()=>{
 const browser='https://crew.example.test'
 const publicRequest=headers=>new Request(browser+'/api/administration/bank-statements',{method:'POST',headers})
 const viaNext=headers=>new Request('https://localhost/api/administration/bank-statements',{method:'POST',headers})
 assert.equal(sameOrigin(publicRequest({Origin:browser})),true)
 assert.equal(sameOrigin(viaNext({Origin:browser,Host:'crew.example.test'})),true)
 assert.equal(sameOrigin(viaNext({Origin:browser,'X-Forwarded-Host':'crew.example.test'})),false)
 assert.equal(sameOrigin(publicRequest({})),false)
 assert.equal(sameOrigin(publicRequest({Origin:'https://other.example.test'})),false)
})
