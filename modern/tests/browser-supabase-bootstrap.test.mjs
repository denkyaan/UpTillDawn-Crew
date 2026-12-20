import test from 'node:test'
import assert from 'node:assert/strict'
import {registerHooks} from 'node:module'

const source=new URL('../src/lib/supabase.ts',import.meta.url).href
const env=Symbol.for('upt.candidate.browser-bootstrap.env')
const hook=registerHooks({load(url,context,next){
 const result=next(url,context)
 if(url!==source)return result
 // Vite normally injects these two public values in the browser build.
 // Keep the real module and Supabase client, substituting only their build env.
 return {...result,source:String(result.source).replaceAll(
  'import.meta.env','globalThis[Symbol.for("upt.candidate.browser-bootstrap.env")]')}
}})
const {supabase}=await import(source).finally(()=>hook.deregister())

test('Main uses one configured PKCE browser client and does not send an RLS read before startup is configured',async t=>{
 const requests=[]
 t.mock.method(globalThis,'fetch',async (input,init)=>{
  const req=new Request(input,init)
  const target=new URL(req.url)
  assert.equal(target.origin,'https://crew-auth.fixture.invalid')
  assert.equal(target.pathname,'/rest/v1/rpc/upt_is_approved')
  assert.equal(req.method,'GET')
  assert.equal(req.headers.get('apikey'),'sb_publishable_loopback_only')
  requests.push(target.pathname)
  return Response.json(true)
 })
 t.after(()=>delete globalThis[env])

 for(const config of [{},{VITE_SUPABASE_URL:'https://crew-auth.fixture.invalid'}]){
  globalThis[env]=config
  assert.throws(supabase,{message:'Missing public Supabase configuration'})
 }
 assert.deepEqual(requests,[])
 globalThis[env]={
  VITE_SUPABASE_URL:'https://crew-auth.fixture.invalid',
  VITE_SUPABASE_ANON_KEY:'sb_publishable_loopback_only',
 }
 const database=supabase()
 assert.equal(supabase(),database)
 assert.equal(database.auth.flowType,'pkce')
 const checked=await database.rpc('upt_is_approved',{}, {get:true}).retry(false)
 assert.equal(checked.error,null)
 assert.equal(checked.data,true)
 assert.deepEqual(requests,['/rest/v1/rpc/upt_is_approved'])
})
