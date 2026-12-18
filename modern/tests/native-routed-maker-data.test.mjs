import test from 'node:test'
import assert from 'node:assert/strict'
import app from '../src/api/worker.ts'
import {MAIN_ORIGIN,MAIN_QA_DATABASE} from '../src/api/runtime-scope.ts'

const id='76a03e81-ba61-4af6-80cb-dc659c5d00fc'
const database=new URL(MAIN_QA_DATABASE)
const env={SUPABASE_URL:database.origin,SUPABASE_ANON_KEY:'sb_publishable_maker_data_fixture',
 UPT_MIGRATION_NATIVE_AUTH_ENABLED:'true',UPT_MIGRATION_RUNTIME_TARGET:'main-standalone',
 UPT_MIGRATION_ALLOW_WRITES:'false'}
const exp=Math.floor(Date.now()/1000)+3600
const encode=value=>Buffer.from(JSON.stringify(value)).toString('base64url')
const token=encode({alg:'HS256'})+'.'+encode({sub:id,exp})+'.synthetic'
const makerToken='isolated-data-library-fixture'
const cookie='sb-'+database.hostname.split('.')[0]+'-auth-token=base64-'+encode({
 access_token:token,refresh_token:'fixture-refresh',expires_at:exp,
 user:{id,app_metadata:{},user_metadata:{}},
})+'; uptilldawn-god-session='+makerToken
const route='/api/god/data'
const validate='upt_god_session_valid',catalog='upt_god_data_catalog',rows='upt_god_data_rows'
const identity='upt_current_session_context',message='Gegevens konden niet worden geladen.'
const read=(query='',signal)=>app.request(new Request(MAIN_ORIGIN+route+query,{headers:{Cookie:cookie},signal}),{},env)

function fixture(t,{held,value=[],session=true,outage=false}={}){
 const calls=[]
 const started=Promise.withResolvers(),release=Promise.withResolvers()
 t.mock.method(globalThis,'fetch',async(input,init)=>{
  const req=new Request(input,init),url=new URL(req.url)
  assert.equal(url.origin,database.origin)
  assert.equal(req.method,'POST') // read-only RPCs; no provider or live database
  assert.equal(req.headers.get('authorization'),'Bearer '+token)
  const name=url.pathname.split('/').at(-1)
  calls.push(name)
  if(name===identity)return Response.json([{id,role:'staff',approved:true,account_blocked:false,is_owner:true}])
  const args=await req.json()
  assert.deepEqual(args,name===rows?{p_token:makerToken,p_table:'events',p_offset:14}:{p_token:makerToken})
  if(name===validate)return Response.json(session)
  assert.ok(name===catalog||name===rows)
  if(name===held){started.resolve(req.signal);await release.promise}
  return outage?Response.json({code:'PGRST000',message:'fixture unavailable'},{status:503,headers:{'retry-after':'0'}}):Response.json(value)
 })
 return {calls,started,release}
}
for(const [query,rpc] of [['',catalog],['?table=events&offset=14',rows]]){
 test('Main God Mode '+rpc+' preserves a confirmed empty list',async t=>{
  const f=fixture(t)
  const r=await read(query)
  assert.equal(r.status,200)
  assert.equal(r.headers.get('cache-control'),'private, no-store')
  assert.deepEqual(await r.json(),{data:[]})
  assert.deepEqual(f.calls,[identity,validate,rpc])
 })
 test('Main God Mode '+rpc+' refuses a non-list response without calling it empty',async t=>{
  const f=fixture(t,{value:{unconfirmed:true}})
  const r=await read(query)
  assert.equal(r.status,503)
  assert.equal(r.headers.get('cache-control'),'private, no-store')
  assert.deepEqual(await r.json(),{error:message})
  assert.deepEqual(f.calls,[identity,validate,rpc])
 })
 test('Main God Mode '+rpc+' aborts a pending read and permits an explicit retry',{timeout:1400},async t=>{
  const f=fixture(t,{held:rpc,value:[{id}]})
  t.mock.timers.enable({apis:['setTimeout']})
  try{
   const pending=read(query)
   const transport=await f.started.promise
   t.mock.timers.tick(4500)
   const r=await pending
   assert.equal(r.status,503)
   assert.equal(r.headers.get('location'),null)
   assert.equal(transport.aborted,true)
   assert.deepEqual(await r.json(),{error:message})
   f.release.resolve()
   await new Promise(resolve=>setImmediate(resolve))
   assert.deepEqual(f.calls,[identity,validate,rpc])
   const retried=await read(query)
   assert.equal(retried.status,200)
   assert.deepEqual(await retried.json(),{data:[{id}]})
   assert.deepEqual(f.calls,[identity,validate,rpc,identity,validate,rpc])
  }finally{f.release.resolve();t.mock.timers.reset()}
 })
}
test('Main God Mode catalog cannot treat database outage as a request error',async t=>{
 const f=fixture(t,{outage:true})
 const r=await read()
 assert.equal(r.status,503)
 assert.deepEqual(await r.json(),{error:message})
 assert.deepEqual(f.calls,[identity,validate,catalog])
})
test('Main God Mode library rejects invalid offset without reading table rows',async t=>{
 const f=fixture(t)
 const r=await read('?table=events&offset=100001')
 assert.equal(r.status,400)
 assert.deepEqual(await r.json(),{error:'Ongeldige gegevens.'})
 assert.deepEqual(f.calls,[identity,validate])
})

test('expired Maker session cannot read the data library',async t=>{
 const f=fixture(t,{session:false})
 const r=await read('?table=events&offset=14')
 assert.equal(r.status,401)
 assert.deepEqual(f.calls,[identity,validate])
})
