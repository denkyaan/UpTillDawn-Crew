import test from 'node:test'
import assert from 'node:assert/strict'
import app from '../src/api/worker.ts'
import {encode as encodeWire} from '../../lib/migration/wire.ts'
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
  if(url.pathname==='/auth/v1/user')return Response.json({id:user,app_metadata:{},user_metadata:{}})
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


test('the signed guestlist edit and remove routes distinguish a void confirmation from an unrelated receipt',async t=>{
 const entry='e5ed990d-215f-40c3-85b2-045403efc4b4'
 let malformed=false
 const calls=fixture(t,(name,args)=>{
  assert.ok(['upt_guestlist_update_entry','upt_guestlist_remove_entry'].includes(name))
  assert.equal(args.p_entry,entry)
  if(name==='upt_guestlist_update_entry')assert.deepEqual(args,{p_entry:entry,p_name:'Example guest',p_entry_type:'guest',p_spots:3,p_notes:'Fixture only'})
  return malformed?Response.json({saved:true}):new Response(null,{status:204})
 })
 for(const [operation,fields] of [['update',{name:'Example guest',entry_type:'guest',spots:'3',notes:'Fixture only'}],['remove',{}]]){
  const action='lib/actions/guestlist.ts#'+operation+'GuestlistEntry'
  for(const unexpected of [false,true]){
   malformed=unexpected
   const body=new FormData(),values=new FormData()
   values.set('entry_id',entry)
   for(const [key,value] of Object.entries(fields))values.set(key,value)
   body.set('_id',action)
   body.set('_args',JSON.stringify(encodeWire([values],body)))
   const res=await app.request(new Request(MAIN_ORIGIN+'/api/migration/actions',{method:'POST',
    headers:{Origin:MAIN_ORIGIN,'Sec-Fetch-Site':'same-origin',Cookie:cookie,'X-UpTillDawn-Action-Hint':action,'Accept-Language':'nl'},body}),{},env)
   assert.equal(res.headers.get('location'),null)
   if(!unexpected){
    assert.equal(res.status,200)
    assert.deepEqual(await res.json(),{value:['undefined'],refresh:true})
   }else{
    assert.equal(res.status,409)
    const result=await res.json()
    assert.equal(result.code,'guestlist_change_unconfirmed')
    assert.match(result.error,/Controleer eerst de gastenlijst/)
    assert.equal(result.refresh,undefined)
   }
  }
 }
 assert.deepEqual(calls.map(([name])=>name).filter(name=>name.startsWith('upt_guestlist_')),[
  'upt_guestlist_update_entry','upt_guestlist_update_entry','upt_guestlist_remove_entry','upt_guestlist_remove_entry'
 ])
})

test('the routed Platform QR action preserves an unconfirmed database reply without redirect or replay',async t=>{
 let invalid=false
 const calls=fixture(t,(name,args)=>{
  assert.equal(name,'upt_create_qr_resource')
  assert.deepEqual(args,{p_event:null,p_workplace:null,p_resource_type:'inventory',
   p_resource_id:null,p_title:'Fixture supplies',p_route:'/inventory'})
  return invalid?Response.json({code:{toString:null}},{status:500}):Response.json('a'.repeat(20))
 })
 const action='lib/actions/platform.ts#createQrResource'
 for(const wrong of [false,true]){
  invalid=wrong
  const body=new FormData(),values=new FormData()
  for(const [k,v] of Object.entries({resource_type:'inventory',title:'Fixture supplies',route:'/inventory'}))values.set(k,v)
  body.set('_id',action)
  body.set('_args',JSON.stringify(encodeWire([values],body)))
  const reply=await app.request(new Request(MAIN_ORIGIN+'/api/migration/actions',{method:'POST',
   headers:{Origin:MAIN_ORIGIN,'Sec-Fetch-Site':'same-origin',Cookie:cookie,'X-UpTillDawn-Action-Hint':action,'Accept-Language':'nl'},body}),{},env)
  assert.equal(reply.headers.get('location'),null)
  assert.equal(reply.status,wrong?409:200)
  const result=await reply.json()
  if(wrong){
   assert.equal(result.code,'qr_registration_unknown')
   assert.equal(result.refresh,undefined)
  }else{
   assert.equal(result.refresh,true)
  }
 }
 assert.equal(calls.filter(([name])=>name==='upt_create_qr_resource').length,2)
})
