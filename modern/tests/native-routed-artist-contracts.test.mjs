import test from 'node:test'
import assert from 'node:assert/strict'
import {createHash} from 'node:crypto'
import {encode as wireEncode,decode as wireDecode} from '../../lib/migration/wire.ts'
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
function fixture(t,{grant=true,stall,pdfResult=pdf,agreement=row}={}){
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
    return Response.json((req.headers.get('accept')??'').includes('vnd.pgrst.object')?agreement:agreement?[agreement]:[])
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


for(const operation of ['print','archive']){
 test('Main artist '+operation+' does not publish an unavailable version number or a draft',async t=>{
  for(const [agreement,status] of [
   [{...row,version_number:null},503],
   [{...row,version_number:0},503],
   [{...row,approved_at:null},404],
   [null,404],
  ]){
   const f=fixture(t,{agreement})
   const response=await read(operation)
   assert.equal(response.status,status)
   assert.equal(response.headers.get('content-disposition'),null)
   assert.equal(response.headers.get('cache-control'),'private, no-store')
   assert.deepEqual(f.calls,[identity,access,record])
   t.mock.restoreAll()
  }
 })
}
test('Main artist print keeps historical agreements without a separately recorded fee usable',async t=>{
 const oldSnapshot={...row.snapshot}
 delete oldSnapshot.fee_amount
 const f=fixture(t,{agreement:{...row,snapshot:oldSnapshot}})
 const response=await read('print')
 assert.equal(response.status,200)
 const html=await response.text()
 assert.match(html,/Fictief evenement/)
 assert.doesNotMatch(html,/Agreed fee/)
 assert.deepEqual(f.calls,[identity,access,record])
})

const refreshAction='app/(app)/portals/administration/modules/artists/[id]/agreement/page.tsx#refreshSigning'
const signingLedger='administration_contract_signing_requests'
const envelope='fixture-approved-envelope'
function refreshSignedVersion(config){
 const fields=new FormData()
 for(const [name,value] of Object.entries({booking_id:booking,version_id:version,version:'4'}))fields.set(name,value)
 const body=new FormData()
 body.set('_id',refreshAction)
 body.set('_args',JSON.stringify(wireEncode([fields],body)))
 return app.request(new Request(MAIN_ORIGIN+'/api/migration/actions',{
  method:'POST',headers:{Cookie:cookie,Origin:MAIN_ORIGIN,'Sec-Fetch-Site':'same-origin','X-UpTillDawn-Action-Hint':refreshAction},body,
 }),{},{...env,UPT_MIGRATION_ALLOW_WRITES:'true',...config})
}
for(const connected of [false,true])test('Main signed artist status '+(connected?'reports simulated provider status without writing':'keeps a disconnected provider idle'),async t=>{
 const seen=[]
 const provider='https://app.documenso.com'
 const providerPath='/api/v2/envelope/'+envelope
 t.mock.method(globalThis,'fetch',async(input,init)=>{
  const req=new Request(input,init),url=new URL(req.url)
  assert.ok(url.origin===database.origin||url.origin===provider,'all traffic is intercepted in-process')
  if(url.origin===provider){
   assert.equal(connected,true)
   assert.equal(url.pathname,providerPath)
   assert.equal(req.method,'GET')
   assert.equal(req.headers.get('authorization'),'synthetic-connection-only')
   seen.push('provider-read')
   return Response.json({id:envelope,status:'COMPLETED'})
  }
  assert.equal(req.headers.get('authorization'),'Bearer '+token)
  const name=url.pathname.split('/').at(-1)
  seen.push(name)
  if(name==='user'){
   assert.equal(req.method,'GET')
   return Response.json({id:actor,app_metadata:{},user_metadata:{}})
  }
  if(name===identity||name==='upt_is_admin'){
   assert.equal(req.method,'POST')
   return Response.json(name===identity?[{id:actor,role:'admin',approved:true,account_blocked:false,is_owner:false}]:true)
  }
  assert.equal(req.method,'GET','contract state must never be written')
  if(name===record){
   assert.equal(url.searchParams.get('id'),'eq.'+version)
   assert.equal(url.searchParams.get('booking_id'),'eq.'+booking)
   assert.equal(url.searchParams.get('version_number'),'eq.4')
   return Response.json({id:version})
  }
  assert.equal(name,signingLedger)
  assert.equal(url.searchParams.get('document_id'),'eq.'+version)
  assert.equal(url.searchParams.get('document_version'),'eq.4')
  return Response.json({document_id:version,document_version:4,envelope_id:envelope,status:'sent'})
 })
 const response=await refreshSignedVersion(connected?{DOCUMENSO_BASE_URL:provider,DOCUMENSO_API_KEY:'synthetic-connection-only'}:{})
 assert.equal(response.status,connected?200:422)
 assert.equal(response.headers.get('cache-control'),'private, no-store')
 const result=await response.json()
 if(connected){
  assert.deepEqual(wireDecode(result.value,new FormData()),{bookingId:booking,versionId:version,version:4,state:'sent',remoteState:'completed',requiresReconciliation:true})
  assert.equal(result.refresh,false)
 }else assert.equal(result.code,'action_failed')
 assert.deepEqual(seen,[identity,'user',identity,'upt_is_admin',record,signingLedger,...(connected?['provider-read']:[])])
})

test('Main historical print accepts exact dates and normalized contacts but never prints unusable agreement data',async t=>{
 for(const [name,replace,snapshot,status,visible] of [
  ['dated contract',{}, {event_start_at:'2024-02-29',agency_name:' Les   Artistes ',agency_email:'Artists@EXAMPLE.TEST'},200,/Les Artistes/],
  ['zoned contract',{approved_at:'2024-02-29T18:00:00+01:00'}, {event_start_at:'2024-02-29T20:00:00+01:00',fee_amount:0},200,/Agreed fee: 0 EUR/],
  ['date rolled by the calendar',{}, {event_start_at:'2025-02-29'},404],
  ['empty party',{}, {agency_name:'  '},404],
  ['invalid stored party email',{}, {agency_email:'not available'},404],
  ['missing event label',{}, {event_name:undefined},404],
  ['future approval',{approved_at:'2099-12-31T00:00:00Z'},{},404],
  ['empty payment text',{}, {agreement_payment_terms:'  '},404],
  ['overlong event label',{}, {event_name:'A'.repeat(241)},404],
 ])await t.test(name,async sub=>{
  const f=fixture(sub,{agreement:{...row,...replace,snapshot:{...row.snapshot,...snapshot}}})
  const response=await read('print')
  assert.equal(response.status,status)
  assert.equal(response.headers.get('cache-control'),'private, no-store')
  if(visible){
   assert.equal(response.headers.get('content-disposition'),'inline; filename="agreement-4.html"')
   assert.match(await response.text(),visible)
  }else{
   assert.equal(response.headers.get('content-disposition'),null)
   assert.doesNotMatch(await response.text(),/draft_for_signature|Agreed fee/)
  }
  assert.deepEqual(f.calls,[identity,access,record])
 })
})
