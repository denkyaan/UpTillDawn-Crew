import test from 'node:test'
import assert from 'node:assert/strict'
import app from '../src/api/worker.ts'

test('session GET uses one bearer-authenticated PostgREST request and fails closed',async()=>{
 const base='http://127.0.0.1:54321'
 const fixtureKey='sb_publishable_session_rpc_test_only'
 const sample='ThisIsAnOpaqueSessionTransportFixture0123456789'
 const owner='0850a530-9d99-4311-8078-1a2c71db3e84'
 const input={id:owner,role:'staff',effective_role:'staff',approved:true,account_blocked:false,is_owner:false}
 const originalFetch=globalThis.fetch
 const calls=[]
 let status=200,body=[input]
 globalThis.fetch=async (input,init)=>{
  const req=new Request(input,init)
  const u=new URL(req.url)
  assert.equal(u.origin,base)
  assert.equal(u.pathname,'/rest/v1/rpc/upt_current_session_context')
  assert.equal(req.method,'POST')
  assert.equal(req.headers.get('authorization'),'Bearer '+sample)
  assert.equal(req.headers.get('apikey'),fixtureKey)
  assert.deepEqual(await req.json(),{})
  calls.push('session-context')
  return Response.json(body,{status})
 }
 const session=(token=sample)=>app.request('http://127.0.0.1:8787/api/v1/session',{
  headers:token?{Authorization:'Bearer '+token}:{}
 },{SUPABASE_URL:base,SUPABASE_ANON_KEY:fixtureKey})
 try{
  const verified=await session()
  assert.equal(verified.status,200)
  assert.equal(verified.headers.get('cache-control'),'private, no-store')
  assert.deepEqual(await verified.json(),{id:owner,role:'staff',effectiveRole:'staff',owner:false})
  assert.deepEqual(calls,['session-context'])
  assert.equal((await session('')).status,401)
  assert.equal(calls.length,1)
  status=401;body={code:'PGRST301',message:'Rejected synthetic fixture bearer'}
  assert.equal((await session()).status,401)
  status=200;body=[{...input,account_blocked:true}]
  assert.equal((await session()).status,403)
  body=[input,input]
  assert.equal((await session()).status,403)
  status=503;body={code:'PGRST000',message:'Synthetic read unavailability'}
  assert.equal((await session()).status,503)
  assert.equal(calls.length,5)
 }finally{
  globalThis.fetch=originalFetch
 }
})
