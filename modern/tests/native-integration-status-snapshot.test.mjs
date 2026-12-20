import test from 'node:test'
import assert from 'node:assert/strict'
import app from '../src/api/worker.ts'

const origin='https://crew.fixture.invalid'
const database='https://supabase.fixture.invalid'
const actor='44111111-2222-4333-8444-555555555555'
const encode=value=>Buffer.from(JSON.stringify(value)).toString('base64url')
const token=encode({alg:'HS256',typ:'JWT'})+'.'+encode({sub:actor,exp:Math.floor(Date.now()/1000)+3600})+'.Zml4dHVyZQ'
const timestamp='2026-12-17T09:49:00.000Z'
const providers=['banking','documenso','peppol','sumup','weeztix']
const rows=providers.map(provider=>({provider,updated_at:timestamp,updated_by:actor,encrypted_credentials:'fixture-not-returned'}))
const url=origin+'/api/v1/integrations/status'

test('signed integration status refuses incomplete snapshots without showing false disconnections',async t=>{
 const prior=globalThis.fetch,calls=[]
 t.after(()=>{globalThis.fetch=prior})
 let configuration=rows, permission=true, permissionFails=false, listFails=false, waitForList=null
 globalThis.fetch=async (input,init)=>{
  const req=new Request(input,init),path=new URL(req.url)
  assert.equal(path.origin,database)
  assert.equal(req.headers.get('authorization'),'Bearer '+token)
  const name=path.pathname.split('/').at(-1)
  calls.push(name)
  if(name==='user')return Response.json({id:actor,app_metadata:{},user_metadata:{}})
  if(name==='upt_current_session_context')return Response.json([{id:actor,role:'admin',approved:true,account_blocked:false,is_owner:false}])
  if(name==='upt_can_manage_integrations')return permissionFails?Response.json({code:'offline'},{status:503}):Response.json(permission)
  assert.equal(name,'upt_integration_credentials')
  assert.deepEqual(await req.json(),{p_action:'list'})
  if(waitForList)return waitForList(req.signal)
  return listFails?Response.json({code:'offline'},{status:503}):Response.json(configuration)
 }
 const env={SUPABASE_URL:database,SUPABASE_ANON_KEY:'publishable-synthetic',UPT_MIGRATION_ALLOW_WRITES:'false'}
 const run=()=>app.request(url,{headers:{Authorization:'Bearer '+token}},env)
 let r=await run()
 assert.equal(r.status,200)
 assert.deepEqual(await r.json(),{configured:providers.map(provider=>({provider,updatedAt:timestamp})),
  connectionFlow:'requires_configured_provider_oauth',oauthReady:{sumup:false,peppol:false}})
 configuration=[]
 r=await run()
 assert.deepEqual((await r.json()).configured,[])
 for(const invalid of [[rows[0],null],[rows[0],rows[0]],[rows[0],{...rows[1],updated_at:'unknown'}],
  [{provider:'unexpected',updated_at:timestamp}],[{provider:'banking'}],null,
  [null], ['settings'], [[rows[0]]], [...rows,rows[0]],
  [{...rows[0],updated_at:'2026-02-29T09:49:00.000Z'}],
  [{...rows[0],updated_at:'2026-04-31T09:49:00+02:00'}],
  [{...rows[0],updated_at:'2026-12-17T09:49:00'}],
  [{...rows[0],updated_at:'2026-12-17T24:00:00Z'}],
  [{...rows[0],updated_at:'2026-12-17T09:49:00.123456789Z'}],
 ]){
  configuration=invalid
  r=await run()
  assert.equal(r.status,503)
  assert.deepEqual(await r.json(),{error:'integration_status_unavailable'})
  assert.equal(r.headers.get('cache-control'),'private, no-store')
 }
 configuration=[{...rows[0],updated_at:'2028-02-29T09:49:00.123456+01:00'}]
 r=await run()
 assert.equal(r.status,200)
 assert.deepEqual((await r.json()).configured,[{provider:'banking',updatedAt:'2028-02-29T09:49:00.123456+01:00'}])
 configuration=rows
 listFails=true
 r=await run()
 assert.equal(r.status,503)
 listFails=false
 calls.length=0
 permission=false
 r=await run()
 assert.equal(r.status,403)
 assert.ok(!calls.includes('upt_integration_credentials'))
 permissionFails=true
 calls.length=0
 r=await run()
 assert.equal(r.status,503)
 assert.ok(!calls.includes('upt_integration_credentials'))

 permission=true
 permissionFails=false
 calls.length=0
 const cancel=new AbortController()
 let finishList,ready
 const started=new Promise(resolve=>{ready=resolve})
 waitForList=signal=>new Promise(resolve=>{finishList=resolve;ready(signal)})
 const response=app.request(url,{headers:{Authorization:'Bearer '+token},signal:cancel.signal},env)
 const readSignal=await started
 cancel.abort()
 r=await response
 assert.equal(r.status,503)
 assert.deepEqual(await r.json(),{error:'integration_status_unavailable'})
 assert.equal(readSignal.aborted,true)
 finishList(Response.json(rows))
 await new Promise(resolve=>setImmediate(resolve))
 assert.equal(calls.filter(name=>name==='upt_integration_credentials').length,1)
})

test('leaving the integration screen aborts the signed identity read without retrying or loading settings',async t=>{
 const prior=globalThis.fetch,calls=[]
 const cancel=new AbortController()
 let ready,finish
 const started=new Promise(resolve=>{ready=resolve})
 globalThis.fetch=async (input,init)=>{
  const req=new Request(input,init)
  const name=new URL(req.url).pathname.split('/').at(-1)
  calls.push(name)
  if(name==='user')return Response.json({id:actor,app_metadata:{},user_metadata:{}})
  assert.equal(name,'upt_current_session_context')
  return new Promise(resolve=>{finish=resolve;ready(req.signal)})
 }
 const env={SUPABASE_URL:database,SUPABASE_ANON_KEY:'publishable-synthetic',UPT_MIGRATION_ALLOW_WRITES:'false'}
 const response=app.request(url,{headers:{Authorization:'Bearer '+token},signal:cancel.signal},env)
 t.after(()=>{globalThis.fetch=prior})
 const readSignal=await started
 cancel.abort()
 try{
  const result=await response
  assert.equal(result.status,503)
  assert.deepEqual(await result.json(),{error:'identity_unavailable'})
  assert.equal(result.headers.get('cache-control'),'private, no-store')
  assert.equal(readSignal.aborted,true)
 }finally{
  finish(Response.json([{id:actor,role:'admin',approved:true,account_blocked:false,is_owner:false}]))
  await new Promise(resolve=>setImmediate(resolve))
 }
 assert.deepEqual(calls,['user','upt_current_session_context'])
})
