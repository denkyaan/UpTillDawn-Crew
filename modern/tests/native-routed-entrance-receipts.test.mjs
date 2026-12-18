import test from 'node:test'
import assert from 'node:assert/strict'
import app from '../src/api/worker.ts'
import {MAIN_ORIGIN,MAIN_QA_DATABASE} from '../src/api/runtime-scope.ts'

const dbOrigin=new URL(MAIN_QA_DATABASE).origin
const user='e5ed990d-215f-40c3-85b2-045403efc4b1'
const event='e5ed990d-215f-40c3-85b2-045403efc4b2'
const workplace='e5ed990d-215f-40c3-85b2-045403efc4b3'
const env={SUPABASE_URL:dbOrigin,SUPABASE_ANON_KEY:'sb_publishable_receipt_fixture',
 UPT_MIGRATION_NATIVE_AUTH_ENABLED:'true',UPT_MIGRATION_RUNTIME_TARGET:'main-standalone',
 UPT_MIGRATION_ALLOW_WRITES:'true',UPT_MIGRATION_SCANNING_ENABLED:'true',
 UPT_INTEGRATION_ENCRYPTION_KEY:btoa('q'.repeat(32))}
const exp=Math.floor(Date.now()/1000)+3600
const encode=value=>Buffer.from(JSON.stringify(value)).toString('base64url')
const token=encode({alg:'HS256'})+'.'+encode({sub:user,exp})+'.fixture'
const cookie='sb-'+new URL(dbOrigin).hostname.split('.')[0]+'-auth-token=base64-'+encode({
 access_token:token,refresh_token:'no-live-token',expires_at:exp,user:{id:user,app_metadata:{},user_metadata:{}},
})
function fixture(t,answer){
 const requests=[]
 t.mock.method(globalThis,'fetch',async(input,init)=>{
  const req=new Request(input,init),url=new URL(req.url)
  assert.equal(url.origin,dbOrigin,'No provider or real tenant may be contacted')
  assert.equal(req.headers.get('authorization'),'Bearer '+token)
  const name=url.pathname.split('/').at(-1)
  const args=await req.json()
  requests.push([name,args])
  if(name==='upt_current_session_context')return Response.json([{id:user,role:'admin',effective_role:'admin',
   approved:true,account_blocked:false,is_owner:false}])
  if(name==='upt_is_approved'||name==='upt_is_admin')return Response.json(true)
  return answer(name,args)
 })
 return requests
}
function importRequest(signed=true){
 const body=new FormData()
 body.set('event_id',event)
 body.set('file',new File(['name,spots\nFixture artist,2\n'],'fixture.csv',{type:'text/csv'}))
 return new Request(MAIN_ORIGIN+'/api/guestlist/import',{method:'POST',
  headers:{Origin:MAIN_ORIGIN,'Sec-Fetch-Site':'same-origin',...(signed?{Cookie:cookie}:{})},body})
}
function scannerRequest(signed=true){
 return new Request(MAIN_ORIGIN+'/api/weeztix/scan',{method:'POST',
  headers:{Origin:MAIN_ORIGIN,'Content-Type':'application/json',...(signed?{Cookie:cookie}:{})},
  body:JSON.stringify({eventId:event,workplaceId:workplace,barcode:'FIXTURE_NOT_A_TICKET'}),
 })
}
test('signed guestlist upload verifies the exact simulated import once and never treats a lost receipt as saved',async t=>{
 let sent=0
 const calls=fixture(t,(name,args)=>{
  assert.equal(name,'upt_guestlist_import')
  assert.equal(args.p_event,event)
  assert.equal(args.p_entries.length,1)
  assert.equal(args.p_entries[0].name,'Fixture artist')
  sent++
  return sent===1?Response.json({inserted:1,duplicates:0,supplemented:0}):new Response(null,{status:204})
 })
 const confirmed=await app.request(importRequest(),{},env)
 assert.equal(confirmed.status,200)
 assert.deepEqual(await confirmed.json(),{inserted:1,duplicates:0,supplemented:0})
 const unconfirmed=await app.request(importRequest(),{},env)
 assert.equal(unconfirmed.status,502)
 assert.equal(unconfirmed.headers.get('location'),null)
 assert.equal(calls.filter(([name])=>name==='upt_guestlist_import').length,2)
 assert.equal((await app.request(importRequest(false),{},env)).status,401)
 assert.equal(sent,2)
})
test('entrance QR distinguishes unavailable configuration from admission and stops before provider I/O',async t=>{
 const calls=fixture(t,(name,args)=>{
  assert.equal(name,'upt_weeztix_scan_secrets')
  assert.deepEqual(args,{p_event_id:event,p_workplace_id:workplace})
  return Response.json({configured:false})
 })
 const disabled=await app.request(scannerRequest(),{},{...env,UPT_MIGRATION_SCANNING_ENABLED:'false'})
 assert.equal(disabled.status,503)
 assert.deepEqual(await disabled.json(),{ok:false,code:'not_configured'})
 assert.equal(calls.length,0)
 const missing=await app.request(scannerRequest(false),{},env)
 assert.equal(missing.status,401)
 const notReady=await app.request(scannerRequest(),{},env)
 assert.equal(notReady.status,503)
 assert.deepEqual(await notReady.json(),{ok:false,code:'not_configured'})
 assert.deepEqual(calls.map(([name])=>name),['upt_current_session_context','upt_weeztix_scan_secrets'])
})
