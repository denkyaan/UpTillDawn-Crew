import test from 'node:test'
import assert from 'node:assert/strict'
import {createHash} from 'node:crypto'
import app from '../src/api/worker.ts'
import {MAIN_ORIGIN,MAIN_QA_DATABASE} from '../src/api/runtime-scope.ts'

const key=n=>'513a0800-0000-4000-8000-'+String(n).padStart(12,'0')
const [actor,booking,version]=[1,2,3].map(key)
const database=new URL(MAIN_QA_DATABASE)
const env={SUPABASE_URL:database.origin,SUPABASE_ANON_KEY:'sb_publishable_contract_fixture',
 UPT_MIGRATION_NATIVE_AUTH_ENABLED:'true',UPT_MIGRATION_RUNTIME_TARGET:'main-standalone',
 UPT_MIGRATION_ALLOW_WRITES:'false'}
const exp=Math.floor(Date.now()/1000)+3600
const encode=x=>Buffer.from(JSON.stringify(x)).toString('base64url')
const token=encode({alg:'HS256'})+'.'+encode({sub:actor,exp})+'.synthetic'
const session={access_token:token,refresh_token:'fixture-refresh',expires_at:exp,user:{id:actor,app_metadata:{},user_metadata:{}}}
const cookie='sb-'+database.hostname.split('.')[0]+'-auth-token=base64-'+encode(session)
const pdf=Buffer.from('%PDF-1.4\n1 0 obj\n<<>>\nendobj\n%%EOF\n')
const hash=createHash('sha256').update(pdf).digest('hex')
const storagePath='artist/'+version+'/v4/signed-'+hash+'.pdf'
const path=(operation)=>'/portals/administration/modules/artists/'+booking+'/agreement/'+operation+'/'+version+
 (operation==='archive'?'?path='+encodeURIComponent(storagePath):'')
const read=(operation,includeCookie=true)=>app.request(new Request(MAIN_ORIGIN+path(operation),{headers:includeCookie?{Cookie:cookie}:{}}),{},env)
const row={id:version,version_number:4,approved_at:'2025-02-01T10:00:00Z',snapshot:{
 agreement_payment_terms:'30 days',agreement_cancellation_terms:'Standard cancellation',
 agreement_liability_terms:'Each party responsible',agreement_governing_law:'Belgian law',
 event_name:'Fictief evenement',event_start_at:'2025-02-02T18:00:00Z',
 agency_name:'Mock agency',agency_email:'agency@example.test',currency:'EUR',fee_amount:200,
}}
const identity='upt_current_session_context',access='upt_can_manage_administration',record='admin_artist_agreement_versions'
function fixture(t,{grant=true,stall,pdfResult=pdf}={}){
 const calls=[]
 const started=Promise.withResolvers(),release=Promise.withResolvers()
 t.mock.method(globalThis,'fetch',async(input,init)=>{
  const req=new Request(input,init),url=new URL(req.url)
  assert.equal(url.origin,database.origin)
  assert.equal(req.headers.get('authorization'),'Bearer '+token)
  const name=url.pathname.startsWith('/storage/')?'pdf':url.pathname.split('/').at(-1)
  calls.push(name)
  if(stall===name){started.resolve(req.signal);await release.promise}
  switch(name){
   case identity:return Response.json([{id:actor,role:'staff',approved:true,account_blocked:false,is_owner:false}])
   case access:return Response.json(grant)
   case record:
    assert.equal(url.searchParams.get('id'),'eq.'+version)
    assert.equal(url.searchParams.get('booking_id'),'eq.'+booking)
    return Response.json((req.headers.get('accept')??'').includes('vnd.pgrst.object')?row:[row])
   case 'pdf':
    assert.ok(url.pathname.endsWith('/administration-contracts/'+storagePath))
    return new Response(pdfResult,{headers:{'content-type':'application/pdf'}})
   default:throw Error('Unexpected mocked route '+name)
  }
 })
 return {calls,started,release}
}
for(const operation of ['print','archive']){
 test('Main routed artist '+operation+' returns only the authorized booked contract version',async t=>{
  const f=fixture(t)
  const response=await read(operation)
  assert.equal(response.status,200)
  assert.equal(response.headers.get('cache-control'),'private, no-store')
  assert.equal(response.headers.get('location'),null)
  if(operation==='print'){
   assert.match(response.headers.get('content-disposition'),/^inline;/)
   assert.match(await response.text(),/Fictief evenement/)
  }else{
   assert.match(response.headers.get('content-disposition'),/^attachment;/)
   assert.deepEqual(Buffer.from(await response.arrayBuffer()),pdf)
  }
  assert.deepEqual(f.calls,operation==='print'?[identity,access,record]:[identity,access,record,'pdf'])
 })
}
test('Main artist document leaves ordinary sign-in and denied access unchanged',async t=>{
 const f=fixture(t,{grant:false})
 const anonymous=await read('print',false)
 assert.equal(anonymous.status,307)
 assert.equal(anonymous.headers.get('location'),'/login')
 assert.deepEqual(f.calls,[])
 const denied=await read('archive')
 assert.equal(denied.status,307)
 assert.equal(denied.headers.get('location'),'/portals')
 assert.deepEqual(f.calls,[identity,access])
})
for(const [stage,operation,expected] of [
 [access,'print',[identity,access]],[record,'archive',[identity,access,record]],['pdf','archive',[identity,access,record,'pdf']],
]){
 test('Main artist '+operation+' stops waiting when '+stage+' stalls, without replay or redirect',async t=>{
  const f=fixture(t,{stall:stage})
  t.mock.timers.enable({apis:['setTimeout']})
  try{
   const pending=read(operation)
   const transportSignal=await f.started.promise
   t.mock.timers.tick(7000)
   const response=await pending
   assert.equal(response.status,503)
   assert.deepEqual(await response.json(),{error:'contract_read_unavailable'})
   assert.equal(response.headers.get('cache-control'),'private, no-store')
   assert.equal(response.headers.get('location'),null)
   assert.equal(transportSignal.aborted,true)
   f.release.resolve()
   await new Promise(resolve=>setImmediate(resolve))
   assert.deepEqual(f.calls,expected)
  }finally{f.release.resolve();t.mock.timers.reset()}
 })
}


test('Main artist archive never offers an empty or mismatched storage object as a download',async t=>{
 for(const pdfResult of [Buffer.alloc(0),Buffer.from('%PDF-1.4\nUnexpected archived object\n%%EOF\n')]){
  const f=fixture(t,{pdfResult})
  const response=await read('archive')
  assert.equal(response.status,404)
  assert.equal(response.headers.get('content-disposition'),null)
  assert.equal(response.headers.get('cache-control'),'private, no-store')
  assert.deepEqual(f.calls,[identity,access,record,'pdf'])
  t.mock.restoreAll()
 }
})
