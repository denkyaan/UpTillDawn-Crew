import test from 'node:test'
import assert from 'node:assert/strict'
import app from '../src/api/worker.ts'
import {MAIN_ORIGIN,MAIN_QA_DATABASE} from '../src/api/runtime-scope.ts'

const db=new URL(MAIN_QA_DATABASE)
const env={SUPABASE_URL:db.origin,SUPABASE_ANON_KEY:'sb_publishable_route_fixture',
 UPT_MIGRATION_NATIVE_AUTH_ENABLED:'true',UPT_MIGRATION_RUNTIME_TARGET:'main-standalone',
 UPT_MIGRATION_ALLOW_WRITES:'false'}
const actor='71000000-0000-4000-8000-000000000001'
const exp=Math.floor(Date.now()/1000)+3600
const encode=value=>Buffer.from(JSON.stringify(value)).toString('base64url')
const jwt=encode({alg:'HS256',typ:'JWT'})+'.'+encode({sub:actor,exp})+'.c3ludGhldGlj'
const cookie='sb-'+db.hostname.split('.')[0]+'-auth-token=base64-'+encode({
 access_token:jwt,refresh_token:'fixture-refresh',expires_at:exp,
 user:{id:actor,app_metadata:{},user_metadata:{}}})

test('temporary identity and assignment failures retry the same switch, not login or another portal',async t=>{
 const before=globalThis.fetch
 let mode='identity-error'
 const seen=[]
 globalThis.fetch=async (input,init)=>{
  const req=new Request(input,init)
  const url=new URL(req.url)
  assert.equal(url.origin,db.origin)
  assert.equal(req.headers.get('authorization'),'Bearer '+jwt)
  const name=url.pathname.split('/').at(-1)
  seen.push(name)
  const missing=()=>Response.json({code:'PGRST000',message:'fixture private error'},{status:503})
  if(name==='upt_current_session_context'){
   if(mode==='identity-error')return missing()
   return Response.json([{id:actor,role:'staff',approved:true,account_blocked:false,is_owner:false}])
  }
  assert.equal(name,'upt_my_portal_assignments')
  if(mode==='assignment-error')return missing()
  if(mode==='assignment-unknown')return Response.json(null)
  return Response.json(mode==='assignment-valid'?[{portal:'promotion',role:'promoter',approved:true,revoked_at:null}]:[])
 }
 t.after(()=>{globalThis.fetch=before})
 const call=(portal='promotion',language='',signIn=true,accept='de')=>app.request(MAIN_ORIGIN+'/portals/switch/'+portal,{
  headers:{'Accept-Language':accept,...(signIn?{Cookie:cookie+(language?'; uptilldawn-language='+language:'')}: {})},
 },env)
 for(const [language,label] of [
  ['nl','Opnieuw proberen'],['fr','Réessayer'],['en','Try again'],['de','Erneut versuchen'],
 ]){
  const res=await call('promotion',language)
  assert.equal(res.status,503)
  assert.equal(res.headers.get('Content-Type'),'text/html; charset=utf-8')
  assert.equal(res.headers.get('Cache-Control'),'private, no-store')
  assert.equal(res.headers.get('Location'),null)
  assert.equal(res.headers.has('Set-Cookie'),false)
  const html=await res.text()
  assert.match(html,new RegExp('<html lang="'+language+'">'))
  assert.match(html,new RegExp('<a href="/portals/switch/promotion">'+label+'</a>'))
  assert.doesNotMatch(html,/fixture private error/)
 }
 assert.deepEqual(seen,Array(4).fill('upt_current_session_context'))
 const absent=await call('promotion','en',false)
 assert.equal(absent.status,307)
 assert.equal(absent.headers.get('Location'),'/login')
 assert.equal(seen.length,4)
 for(mode of ['assignment-error','assignment-unknown']){
  const res=await call()
  assert.equal(res.status,503)
  assert.match(await res.text(),/<html lang="de">/)
  assert.equal(res.headers.get('Location'),null)
  assert.equal(res.headers.has('Set-Cookie'),false)
 }
 mode='assignment-denied'
 const denied=await call()
 assert.equal(denied.status,307)
 assert.equal(denied.headers.get('Location'),'/portals')
 assert.equal(denied.headers.has('Set-Cookie'),false)
 mode='assignment-valid'
 const resumed=await call()
 assert.equal(resumed.status,307)
 assert.equal(resumed.headers.get('Location'),'/portals/promotion')
 assert.match(resumed.headers.get('Set-Cookie')??'',/uptilldawn-last-portal=promotion/)
 assert.deepEqual(seen.slice(4),Array(4).fill(['upt_current_session_context','upt_my_portal_assignments']).flat())
})
