import test from 'node:test'
import assert from 'node:assert/strict'
import app from '../src/api/worker.ts'
import {MAIN_ORIGIN,MAIN_QA_DATABASE} from '../src/api/runtime-scope.ts'
import {GOD_SESSION_UNAVAILABLE} from '../../lib/god-session-check.ts'

const db=new URL(MAIN_QA_DATABASE)
const env={SUPABASE_URL:db.origin,SUPABASE_ANON_KEY:'sb_publishable_route_fixture',
 UPT_MIGRATION_NATIVE_AUTH_ENABLED:'true',UPT_MIGRATION_RUNTIME_TARGET:'main-standalone',
 UPT_MIGRATION_ALLOW_WRITES:'true'}
const actor='71000000-0000-4000-8000-000000000001'
const exp=Math.floor(Date.now()/1000)+3600
const encode=value=>Buffer.from(JSON.stringify(value)).toString('base64url')
const jwt=encode({alg:'HS256',typ:'JWT'})+'.'+encode({sub:actor,exp})+'.c3ludGhldGlj'
const cookie='sb-'+db.hostname.split('.')[0]+'-auth-token=base64-'+encode({
 access_token:jwt,refresh_token:'fixture-refresh',expires_at:exp,
 user:{id:actor,app_metadata:{},user_metadata:{}}})+'; uptilldawn-god-session=fixture-maker-session'
const routes=[
 ...['source','sql','overview','rules','automation-rules','logs'].map(route=>['GET','/api/god/'+route]),
 ...['automation-rules','data','error-reports','connection','source','sql','text-execution','preview-role','rules'].map(route=>['POST','/api/god/'+route]),
 ['DELETE','/api/god/connection'],
]

test('a session provider interruption says retry, not sign in again, on the routed Maker controls',async t=>{
 const before=globalThis.fetch
 const calls=[]
 let outage=true
 globalThis.fetch=async (input,init)=>{
  const request=new Request(input,init)
  const url=new URL(request.url)
  assert.equal(url.origin,db.origin)
  assert.equal(request.headers.get('authorization'),'Bearer '+jwt)
  const name=url.pathname.split('/').at(-1)
  calls.push(name)
  if(outage){
   assert.equal(name,'upt_current_session_context')
   return Response.json({code:'PGRST000',message:'fixture private error'}, {status:503})
  }
  if(name==='upt_current_session_context')return Response.json([{id:actor,role:'staff',
   approved:true,account_blocked:false,is_owner:true}])
  assert.deepEqual(await request.json(),{p_token:'fixture-maker-session'})
  if(name==='upt_god_session_valid')return Response.json(true)
  assert.equal(name,'upt_god_database_secret')
  return Response.json(null)
 }
 t.after(()=>{globalThis.fetch=before})
 for(const [method,path] of routes){
  const res=await app.request(MAIN_ORIGIN+path,{method,headers:{Cookie:cookie}},env)
  assert.equal(res.status,503,method+' '+path)
  assert.deepEqual(await res.json(),{error:GOD_SESSION_UNAVAILABLE},method+' '+path)
  assert.match(res.headers.get('Cache-Control')??'',/\bno-store\b/)
 }
 assert.equal(calls.length,routes.length,'no downstream reads or writes after an unconfirmed session')
 for(const [method,path] of routes){
  const res=await app.request(MAIN_ORIGIN+path,{method},env)
  assert.equal(res.status,401,method+' '+path)
  assert.deepEqual(await res.json(),{error:'Meld opnieuw aan bij God Mode.'},method+' '+path)
 }
 assert.equal(calls.length,routes.length,'an absent sign-in makes no upstream request')
 outage=false
 const resumed=await app.request(MAIN_ORIGIN+'/api/god/sql',{headers:{Cookie:cookie}},env)
 assert.equal(resumed.status,200)
 assert.equal((await resumed.json()).connected,false)
 assert.deepEqual(calls.slice(routes.length),['upt_current_session_context','upt_god_session_valid','upt_god_database_secret'])
})
