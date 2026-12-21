import test from 'node:test'
import assert from 'node:assert/strict'
import {encode,decode} from '../../lib/migration/wire.ts'
import {finalAgreementsResponse} from '../src/api/native-final-agreements-actions.ts'

const key=n=>'71000000-0000-4000-8000-'+String(n).padStart(12,'0')
const [actor,booking,event,agency,versionId,requestId,author]=Array.from({length:7},(_,i)=>key(i+1))
const redirect='/portals/administration/modules/artists/'+booking+'/agreement'
const adminRedirect='/events/'+event+'/command?artists=agreement&booking='+booking
const signedAt='2020-06-11T12:00:00Z'
const email='agent@example.invalid'
const agreement={id:booking,artist_name:'Fixture Artist',status:'negotiating',event_id:event,agency_contact_id:agency,
 performance_at:'2028-07-14T20:00:00Z',fee_amount:'1450.00',currency:'EUR',rider_notes:'Fixture rider',
 agreement_payment_terms:'After performance',agreement_cancellation_terms:'As agreed',
 agreement_liability_terms:'Fixture liability clause',agreement_governing_law:'Belgium'}
const eventData={id:event,name:'Fixture event',start_at:'2028-07-14T18:00:00Z'}
const agencyData={id:agency,name:'Fixture agency',email}
const source='app/(app)/portals/administration/modules/artists/[id]/agreement/page.tsx#'
const origin='https://fixture.invalid'
function fixture({admin=false,reads=[],results=[],cancelReply={data:true,error:null},assignmentReply={data:[{portal:'administration',role:'administrative_staff',approved:true,revoked_at:null}],error:null}}={}){
 const changes=[],rpcs=[],unexpected=[]
 const readQueue=reads.slice(),resultQueue=results.slice()
 const db={
  auth:{getUser:async()=>({data:{user:{id:actor}},error:null})},
  rpc:async(name,params)=>{
   rpcs.push([name,params])
   if(name==='upt_current_session_context')return {data:[{
    id:actor,approved:true,account_blocked:false,is_owner:false,role:admin?'admin':'staff',effective_role:admin?'admin':'staff'
   }],error:null}
   if(name==='upt_is_admin')return {data:admin,error:null}
   if(name==='upt_my_portal_assignments')return assignmentReply
   if(name==='upt_cancel_artist_signature_preparation')return cancelReply
   unexpected.push(name);return {data:null,error:new Error('unexpected RPC')}
  },
  from(table){
   let action='read',patch,columns
   const filters=[]
   const q={
    select(value){columns=value;return q},
    eq(k,v){filters.push(['eq',k,v]);return q},
    in(k,v){filters.push(['in',k,v]);return q},
    is(k,v){filters.push(['is',k,v]);return q},
    retry(enabled){assert.equal(enabled,false);return q},
    abortSignal(signal){assert.ok(signal instanceof AbortSignal);return q},
    not(k,op,v){filters.push(['not',k,op,v]);return q},
    order(k,v){filters.push(['order',k,v]);return q},
    limit(v){filters.push(['limit',v]);return q},
    update(value){action='update';patch=value;return q},
    insert(value){action='insert';patch=value;return q},
    single:async()=>result(),
    maybeSingle:async()=>result(),
    then(resolve,reject){return Promise.resolve(result()).then(resolve,reject)}
   }
   function result(){
    if(action!=='read'){
     changes.push({action,table,patch,filters})
     const next=resultQueue.shift()
     if(next instanceof Error)throw next
     return next??{data:{id:versionId},error:null}
    }
    const next=readQueue.shift()
    if(next?.[0]!==table||next?.[1]!==columns){
     unexpected.push([table,columns])
     return {data:null,error:new Error('unexpected read')}
    }
    if(next[3])assert.deepEqual(filters,next[3])
    if(next[4] instanceof Error)throw next[4]
    return {data:next[2],error:next[4]??null}
   }
   return q
  }
 }
 return {db,changes,rpcs,verify(){assert.deepEqual(unexpected,[]);assert.deepEqual(readQueue,[]);assert.deepEqual(resultQueue,[])}}
}
const bookingColumns=Object.keys(agreement).join(',')
async function run(f,name,fields,status=200,config={}){
 const id=source+name,form=new FormData()
 for(const [k,v] of Object.entries(fields))form.set(k,v)
 const body=new FormData();body.set('_id',id);body.set('_args',JSON.stringify(encode([form],body)))
 const result=await finalAgreementsResponse(new Request(origin+'/api/migration/actions',{method:'POST',
  headers:{Origin:origin,'Sec-Fetch-Site':'same-origin'},body}),f.db,id,config)
 f.verify()
 assert.equal(result.status,status)
 return result.json()
}

test('complete agreement snapshots preserve agency, event and negotiated terms at the next revision',async()=>{
 const reads=[
  ['admin_artist_bookings','id,event_id',{id:booking,event_id:event},[['eq','id',booking],['eq','event_id',event]]],
  ['admin_artist_bookings',bookingColumns,agreement,[['eq','id',booking],['eq','event_id',event]]],
  ['admin_counterparties','id,name,email',agencyData,[['eq','id',agency]]],
  ['events','id,name,start_at',eventData,[['eq','id',event]]],
  ['admin_artist_agreement_versions','booking_id,version_number',{booking_id:booking,version_number:4},[['eq','booking_id',booking],['order','version_number',{ascending:false}],['limit',1]]],
 ]
 for(const conflict of [false,true]){
  const f=fixture({admin:true,reads,results:[{data:conflict?null:{id:versionId,booking_id:booking,version_number:5},error:conflict?{code:'23505',message:'parallel fixture edit'}:null}]})
  const result=await run(f,'snapshotAgreement',{id:booking,admin_artist_event:event},conflict?422:200)
  assert.deepEqual(conflict?result.code:result,conflict?'action_failed':{redirect:adminRedirect})
  assert.deepEqual(f.changes,[{action:'insert',table:'admin_artist_agreement_versions',filters:[],patch:{
   booking_id:booking,version_number:5,snapshot:{...agreement,agency_name:agencyData.name,agency_email:email,
    event_name:eventData.name,event_start_at:eventData.start_at}
  }}])
 }
})

test('incomplete rider and missing event details do not produce a partial agreement snapshot',async()=>{
 const missingRider=fixture({reads:[['admin_artist_bookings',bookingColumns,{...agreement,rider_notes:' '}]]})
 assert.equal((await run(missingRider,'snapshotAgreement',{id:booking},422)).code,'action_failed')
 assert.deepEqual(missingRider.changes,[])
 const missingEvent=fixture({reads:[['admin_artist_bookings',bookingColumns,agreement],
  ['admin_counterparties','id,name,email',agencyData],['events','id,name,start_at',null],
  ['admin_artist_agreement_versions','booking_id,version_number',null]]})
 assert.equal((await run(missingEvent,'snapshotAgreement',{id:booking},422)).code,'action_failed')
 assert.deepEqual(missingEvent.changes,[])
})

test('agreement creation does not treat an impossible time or incomplete prior revision as confirmed',async()=>{
 for(const [bookingRow,eventRow,previous] of [
  [{...agreement,performance_at:'2028-07-14T24:00:00Z'},eventData,null],
  [agreement,{...eventData,start_at:'2028-02-31T18:00:00Z'},null],
  [agreement,eventData,{version_number:null}],
 ]){
  const f=fixture({reads:[
   ['admin_artist_bookings',bookingColumns,bookingRow],['admin_counterparties','id,name,email',agencyData],
   ['events','id,name,start_at',eventRow],['admin_artist_agreement_versions','booking_id,version_number',previous],
  ]})
  assert.equal((await run(f,'snapshotAgreement',{id:booking},422)).code,'action_failed')
  assert.deepEqual(f.changes,[])
 }
})

test('another admin can approve a pending revision; ordinary stale approvals do not overwrite it',async()=>{
 const pending=['admin_artist_agreement_versions','id,created_by,approved_at',{id:versionId,created_by:author,approved_at:null},
  [['eq','id',versionId],['eq','booking_id',booking]]]
 for(const stale of [false,true]){
  const f=fixture({admin:true,reads:[pending],results:[{data:stale?null:{id:versionId},error:null}]})
  const response=await run(f,'approveAgreement',{id:booking,version_id:versionId},stale?422:200)
  assert.deepEqual(stale?response.code:response,stale?'action_failed':{redirect})
  const [{action,table,patch,filters}]=f.changes
  assert.deepEqual({action,table,filters},{action:'update',table:'admin_artist_agreement_versions',
   filters:[['eq','id',versionId],['eq','booking_id',booking],['is','approved_at',null]]})
  assert.equal(patch.approved_by,actor)
  assert.ok(Number.isFinite(Date.parse(patch.approved_at)))
 }
 const own=fixture({admin:true,reads:[[pending[0],pending[1],{id:versionId,created_by:actor,approved_at:null},pending[3]]]})
 assert.equal((await run(own,'approveAgreement',{id:booking,version_id:versionId},422)).code,'action_failed')
 assert.deepEqual(own.changes,[])
})

test('signature preparation stores a draft for the approved version and current agency, without sending',async()=>{
 const verified={id:versionId,version_number:3,approved_at:signedAt}
 const reads=[
  ['admin_artist_agreement_versions','id,version_number,approved_at',verified,[['eq','id',versionId],['eq','booking_id',booking]]],
  ['admin_artist_agreement_versions','id,version_number,approved_at',verified,[['eq','id',versionId],['eq','version_number',3]]],
  ['admin_artist_bookings','id,event_id,agency_contact_id,status',{id:booking,event_id:event,agency_contact_id:agency,status:'negotiating'}],
  ['admin_counterparties','id,email',{id:agency,...agencyData}],
 ]
 const f=fixture({reads,results:[{data:{id:requestId,agreement_version_id:versionId,recipient_email:email,status:'prepared'},error:null}]})
 assert.deepEqual(await run(f,'prepareSignature',{id:booking,version_id:versionId,recipient_email:' AGENT@EXAMPLE.INVALID '}),{redirect})
 assert.deepEqual(f.changes,[{action:'insert',table:'admin_artist_agreement_signature_requests',
  patch:{agreement_version_id:versionId,recipient_email:email},filters:[]}])
 const changed=fixture({reads:[reads[0],[reads[1][0],reads[1][1],{...verified,approved_at:'2020-06-12T12:00:00Z'},reads[1][3]]]})
 assert.equal((await run(changed,'prepareSignature',{id:booking,version_id:versionId,recipient_email:email},422)).code,'action_failed')
 assert.deepEqual(changed.changes,[])
})

test('an invalid confirmed-time field is rejected before drafting a signature or reading the agency',async()=>{
 for(const approved_at of ['2020-06-11','2020-02-31T12:00:00Z','2020-06-11T24:00:00Z']){
  const f=fixture({reads:[['admin_artist_agreement_versions','id,version_number,approved_at',{
   id:versionId,version_number:3,approved_at,
  }]]})
  assert.equal((await run(f,'prepareSignature',{id:booking,version_id:versionId,recipient_email:email},422)).code,'action_failed')
  assert.deepEqual(f.changes,[])
 }
})

test('cancellation calls the prepared-request operation for the matching booking only',async()=>{
 const prepared=['admin_artist_agreement_signature_requests','id,agreement_version_id,status',
  {id:requestId,agreement_version_id:versionId,status:'prepared'},[['eq','id',requestId]]]
 const lookup=['admin_artist_agreement_versions','id',{id:versionId},[['eq','id',versionId],['eq','booking_id',booking]]]
 for(const cancelledAllowed of [true,false]){
  const f=fixture({reads:[prepared,cancelledAllowed?lookup:[lookup[0],lookup[1],null,lookup[3]]]})
  const result=await run(f,'cancelSignaturePreparation',{id:booking,request_id:requestId},cancelledAllowed?200:422)
  assert.deepEqual(cancelledAllowed?result:result.code,cancelledAllowed?{redirect}:'action_failed')
  assert.deepEqual(f.rpcs.filter(([name])=>name.includes('signature')),
   cancelledAllowed?[['upt_cancel_artist_signature_preparation',{p_request_id:requestId}]]:[])
  assert.deepEqual(f.changes,[])
 }
})

test('signing refresh reads a matching remote envelope without changing the local agreement or ledger',async t=>{
 const cfg={DOCUMENSO_API_KEY:'synthetic-fixture-key',DOCUMENSO_BASE_URL:'https://app.documenso.com'}
 const args={booking_id:booking,version_id:versionId,version:'3'}
 let status='COMPLETED',type='application/json',id='fixture-envelope'
 const request=t.mock.method(globalThis,'fetch',async(url,init)=>{
  assert.equal(url,'https://app.documenso.com/api/v2/envelope/fixture-envelope')
  assert.equal(init.method,undefined)
  assert.equal(init.cache,'no-store')
  assert.equal(init.redirect,'error')
  assert.equal(init.headers.Accept,'application/json')
  assert.equal(init.headers.Authorization,'synthetic-fixture-key')
  assert.equal(init.signal.aborted,false)
  // Two local chunks exercise body decoding, not the live provider.
  const body=JSON.stringify({id,status}),encodeText=new TextEncoder()
  return new Response(new ReadableStream({start(controller){
   controller.enqueue(encodeText.encode(body.slice(0,12)))
   controller.enqueue(encodeText.encode(body.slice(12)))
   controller.close()
  }}),{headers:{'Content-Type':type}})
 })
 const end=(ledgerStatus='sent')=>fixture({reads:[
  ['admin_artist_agreement_versions','id',{id:versionId},
   [['eq','id',versionId],['eq','booking_id',booking],['eq','version_number',3],['not','approved_at','is',null]]],
  ['administration_contract_signing_requests','document_id,document_version,envelope_id,status',
   {document_id:versionId,document_version:3,envelope_id:'fixture-envelope',status:ledgerStatus},
   [['eq','document_type','artist'],['eq','document_id',versionId],['eq','document_version',3]]],
 ]})
 const completed=end()
 const result=await run(completed,'refreshSigning',args,200,cfg)
 assert.equal(result.redirect,undefined)
 assert.equal(result.refresh,false)
 assert.deepEqual(decode(result.value,new FormData()),{bookingId:booking,versionId,version:3,state:'sent',remoteState:'completed',requiresReconciliation:true})
 assert.deepEqual(completed.changes,[])
 assert.equal(request.mock.callCount(),1)
 status='PENDING'
 const terminal=end('completed')
 assert.equal((await run(terminal,'refreshSigning',args,422,cfg)).code,'action_failed')
 assert.deepEqual(terminal.changes,[])
 id='another-fixture-envelope'
 const mismatch=end()
 assert.equal((await run(mismatch,'refreshSigning',args,422,cfg)).code,'action_failed')
 assert.deepEqual(mismatch.changes,[])
 type='text/html'
 const malformed=end()
 assert.equal((await run(malformed,'refreshSigning',args,422,cfg)).code,'action_failed')
 assert.deepEqual(malformed.changes,[])
 assert.equal(request.mock.callCount(),4)
})

test('an unfinished approval or unconfigured signing connection skips the provider read entirely',async t=>{
 const request=t.mock.method(globalThis,'fetch',async()=>assert.fail('provider read should have been skipped'))
 const args={booking_id:booking,version_id:versionId,version:'3'}
 const versionRead=['admin_artist_agreement_versions','id',{id:versionId}]
 const missingApproval=fixture({reads:[[versionRead[0],versionRead[1],null]]})
 assert.equal((await run(missingApproval,'refreshSigning',args,422)).code,'action_failed')
 const unconfigured=fixture({reads:[versionRead,[
  'administration_contract_signing_requests','document_id,document_version,envelope_id,status',
  {document_id:versionId,document_version:3,envelope_id:'fixture-envelope',status:'sent'},
 ]]})
 assert.equal((await run(unconfigured,'refreshSigning',args,422)).code,'action_failed')
 assert.equal(request.mock.callCount(),0)
 for(const f of [missingApproval,unconfigured])assert.deepEqual(f.changes,[])
})

test('read-only signing status ends on deadline when the response body stalls and can be retried explicitly',async t=>{
 t.mock.timers.enable({apis:['setTimeout']})
 const args={booking_id:booking,version_id:versionId,version:'3'}
 const cfg={DOCUMENSO_API_KEY:'synthetic-fixture-key'}
 const current=()=>fixture({reads:[
  ['admin_artist_agreement_versions','id',{id:versionId}],
  ['administration_contract_signing_requests','document_id,document_version,envelope_id,status',
   {document_id:versionId,document_version:3,envelope_id:'fixture-envelope',status:'sent'}],
 ]})
 let entered,active,cancelled=0,calls=0
 const began=new Promise(resolve=>{entered=resolve})
 const fetchMock=t.mock.method(globalThis,'fetch',async(_url,init)=>{
  active=init.signal
  if(++calls===1)return new Response(new ReadableStream({
   pull(){entered()},cancel(){cancelled++},
  },{highWaterMark:0}),{headers:{'Content-Type':'application/json'}})
  return Response.json({id:'fixture-envelope',status:'PENDING'})
 })
 const first=current(),result=run(first,'refreshSigning',args,503,cfg)
 await began
 t.mock.timers.tick(7000)
 assert.equal((await result).code,'signing_status_unavailable')
 assert.equal(cancelled,1)
 assert.equal(active.aborted,true)
 assert.equal(fetchMock.mock.callCount(),1)
 assert.deepEqual(first.changes,[])
 const retry=current()
 const confirmed=await run(retry,'refreshSigning',args,200,cfg)
 assert.equal(confirmed.redirect,undefined)
 assert.equal(confirmed.refresh,false)
 assert.equal(decode(confirmed.value,new FormData()).remoteState,'sent')
 assert.equal(fetchMock.mock.callCount(),2)
 assert.deepEqual(retry.changes,[])
})

test('expired Administration assignment cannot start a booking or provider read when it eventually returns',async t=>{
 t.mock.timers.enable({apis:['setTimeout']})
 const args={booking_id:booking,version_id:versionId,version:'3'}
 const f=fixture(),rpc=f.db.rpc
 let release,entered
 const held=new Promise(resolve=>{release=resolve})
 const began=new Promise(resolve=>{entered=resolve})
 f.db.rpc=(name,params)=>{
  if(name!=='upt_my_portal_assignments')return rpc(name,params)
  entered()
  return held.then(()=>rpc(name,params))
 }
 const provider=t.mock.method(globalThis,'fetch',async()=>assert.fail('provider must not be reached'))
 const result=run(f,'refreshSigning',args,503)
 await began
 t.mock.timers.tick(7000)
 assert.equal((await result).code,'signing_status_unavailable')
 release()
 await new Promise(resolve=>setImmediate(resolve))
 f.verify()
 assert.deepEqual(f.changes,[])
 assert.equal(provider.mock.callCount(),0)
})

test('signing refresh distinguishes real JSON envelopes from malformed provider responses without touching the agreement',async t=>{
 const args={booking_id:booking,version_id:versionId,version:'3'}
 const cfg={DOCUMENSO_API_KEY:'synthetic-fixture-key'}
 const current=()=>fixture({reads:[
  ['admin_artist_agreement_versions','id',{id:versionId}],
  ['administration_contract_signing_requests','document_id,document_version,envelope_id,status',
   {document_id:versionId,document_version:3,envelope_id:'fixture-envelope',status:'sent'}],
 ]})
 const confirmed={id:'fixture-envelope',status:'PENDING'}
 const encodeText=new TextEncoder()
 let cancelled=0,reply
 const provider=t.mock.method(globalThis,'fetch',async()=>reply())
 const scenarios=[
  ['correct media type with charset',200,()=>new Response(JSON.stringify(confirmed),{headers:{'Content-Type':'Application/JSON; charset=utf-8'}})],
  ['declared length matches the complete envelope',200,()=>new Response(JSON.stringify(confirmed),{headers:{'Content-Type':'application/json','Content-Length':String(JSON.stringify(confirmed).length)}})],
  ['fetch exposes decompressed bytes, not the encoded length',200,()=>new Response(JSON.stringify(confirmed),{headers:{'Content-Type':'application/json','Content-Length':'23','Content-Encoding':'gzip'}})],
  ['body ends before the declared identity length',422,()=>new Response(JSON.stringify(confirmed),{headers:{'Content-Type':'application/json','Content-Length':'150','Content-Encoding':'identity'}})],
  ['body exceeds the declared length',422,()=>new Response(JSON.stringify(confirmed),{headers:{'Content-Type':'application/json','Content-Length':'10'}})],
  ['JSONP media type',422,()=>new Response(JSON.stringify(confirmed),{headers:{'Content-Type':'application/jsonp'}})],
  ['JSON only in parameter',422,()=>new Response(JSON.stringify(confirmed),{headers:{'Content-Type':'text/plain; profile=application/json'}})],
  ['provider outage',422,()=>Response.json(confirmed,{status:503})],
  ['missing body',422,()=>new Response(null,{headers:{'Content-Type':'application/json'}})],
  ['non-decimal length',422,()=>new Response(JSON.stringify(confirmed),{headers:{'Content-Type':'application/json','Content-Length':'7e0'}})],
  ['declared oversized body',422,()=>new Response('{}',{headers:{'Content-Type':'application/json','Content-Length':'65537'}})],
  ['malformed JSON',422,()=>new Response('{',{headers:{'Content-Type':'application/json'}})],
  ['invalid UTF-8 bytes',422,()=>new Response(new Uint8Array([0xc3,0x28]),{headers:{'Content-Type':'application/json'}})],
  ['unknown envelope status',422,()=>Response.json({...confirmed,status:'OTHER'})],
  ['stream beyond the bound',422,()=>new Response(new ReadableStream({
   start(controller){controller.enqueue(encodeText.encode(' '.repeat(65536)));controller.enqueue(encodeText.encode('x'))},
   cancel(){cancelled++},
  }),{headers:{'Content-Type':'application/json'}})],
 ]
 for(const [name,status,respond] of scenarios)await t.test(name,async()=>{
  reply=respond
  const f=current(),before=provider.mock.callCount()
  const result=await run(f,'refreshSigning',args,status,cfg)
  assert.equal(provider.mock.callCount(),before+1)
  assert.deepEqual(f.changes,[])
  assert.equal(result.redirect,undefined)
  if(status===200)assert.equal(decode(result.value,new FormData()).remoteState,'sent')
  else assert.equal(result.code,'action_failed')
 })
 assert.equal(cancelled,1)
})

test('Worker saves negotiated terms only for the selected booking, revision and event and never repeats a lost write',async t=>{
 const fields={id:booking,terms_revision:'2028-07-14T18:00:00.123Z',
  agreement_payment_terms:' Net 30 ',agreement_cancellation_terms:'   ',
  agreement_liability_terms:' Existing clause ',agreement_governing_law:' Belgium '}
 const scope=['admin_artist_bookings','id,event_id',{id:booking,event_id:event},[['eq','id',booking],['eq','event_id',event]]]
 const provider=t.mock.method(globalThis,'fetch',async()=>assert.fail('saving local terms cannot contact an external service'))
 const stable=fixture({admin:true,reads:[scope],results:[{data:{id:booking},error:null}]})
 assert.deepEqual(await run(stable,'saveTerms',{...fields,admin_artist_event:event}),{redirect:adminRedirect})
 const write=stable.changes[0],{updated_at,...terms}=write.patch
 assert.deepEqual(terms,{agreement_payment_terms:'Net 30',agreement_cancellation_terms:null,
  agreement_liability_terms:'Existing clause',agreement_governing_law:'Belgium'})
 assert.ok(Date.parse(updated_at)>Date.parse(fields.terms_revision))
 assert.deepEqual(write.filters,[['eq','id',booking],['eq','updated_at',fields.terms_revision],
  ['in','status',['enquiry','negotiating']],['eq','event_id',event]])
 const stale=fixture({results:[{data:null,error:null}]})
 assert.equal((await run(stale,'saveTerms',fields,422)).code,'action_failed')
 assert.equal(stale.changes.length,1)
 const interrupted=fixture({results:[new Error('fixture connection lost')]})
 const uncertain=await run(interrupted,'saveTerms',fields,503)
 assert.equal(uncertain.code,'agreement_terms_unavailable')
 assert.equal(uncertain.redirect,undefined)
 assert.equal(interrupted.changes.length,1)
 for(const [options,edited,status,code] of [
  [{},{...fields,terms_revision:'2028-02-31T18:00:00Z'},422,'action_failed'],
  [{assignmentReply:{data:null,error:null}},fields,503,'agreement_terms_unavailable'],
  [{assignmentReply:{data:null,error:{message:'fixture lost assignment read'}}},fields,503,'agreement_terms_unavailable'],
 ]){
  const f=fixture(options)
  assert.equal((await run(f,'saveTerms',edited,status)).code,code)
  assert.deepEqual(f.changes,[])
 }
 assert.equal(provider.mock.callCount(),0)
})

test('interrupted snapshot, approval and cancellation receipts do not redirect, reopen or replay the local action',async t=>{
 const provider=t.mock.method(globalThis,'fetch',async()=>assert.fail('local agreement commands do not call a signing service'))
 const snapshotReads=[['admin_artist_bookings',bookingColumns,agreement],
  ['admin_counterparties','id,name,email',agencyData],['events','id,name,start_at',eventData],
  ['admin_artist_agreement_versions','booking_id,version_number',null]]
 const snapshot=fixture({reads:snapshotReads,results:[new Error('fixture connection interrupted')]})
 const snap=await run(snapshot,'snapshotAgreement',{id:booking},503)
 assert.equal(snap.code,'agreement_snapshot_unavailable')
 assert.equal(snap.redirect,undefined)
 assert.equal(snapshot.changes.length,1)
 assert.equal(snapshot.changes[0].patch.version_number,1)
 const approval=fixture({admin:true,reads:[
  ['admin_artist_agreement_versions','id,created_by,approved_at',{id:versionId,created_by:author,approved_at:null}],
 ],results:[{data:{id:versionId}}]})
 const approved=await run(approval,'approveAgreement',{id:booking,version_id:versionId},503)
 assert.equal(approved.code,'agreement_approval_unavailable')
 assert.equal(approved.redirect,undefined)
 assert.equal(approval.changes.length,1)
 const cancelReads=[
  ['admin_artist_agreement_signature_requests','id,agreement_version_id,status',{id:requestId,agreement_version_id:versionId,status:'prepared'}],
  ['admin_artist_agreement_versions','id',{id:versionId}],
 ]
 for(const [cancelReply,status,code] of [
  [{data:true},503,'signature_preparation_unavailable'],
  [{data:false,error:null},422,'action_failed'],
 ]){
  const cancelled=fixture({reads:cancelReads,cancelReply})
  const observed=await run(cancelled,'cancelSignaturePreparation',{id:booking,request_id:requestId},status)
  assert.equal(observed.code,code)
  assert.equal(observed.redirect,undefined)
  assert.deepEqual(cancelled.rpcs.filter(([name])=>name.includes('signature')),
   [['upt_cancel_artist_signature_preparation',{p_request_id:requestId}]])
  assert.deepEqual(cancelled.changes,[])
 }
 assert.equal(provider.mock.callCount(),0)
})

test('a malformed revision or old local signing ledger never initiates provider sync',async t=>{
 const provider=t.mock.method(globalThis,'fetch',async()=>assert.fail('cannot query an unverified envelope'))
 const args={booking_id:booking,version_id:versionId,version:'3'}
 const versionRead=['admin_artist_agreement_versions','id',{id:versionId}]
 const ledger=(row)=>['administration_contract_signing_requests','document_id,document_version,envelope_id,status',row]
 for(const [fields,reads] of [
  [{...args,version:'2.5'},[]],
  [{...args,version:''},[]],
  [args,[versionRead,ledger({document_id:versionId,document_version:2,envelope_id:'old-fixture-version'})]],
  [args,[versionRead,ledger({document_id:versionId,document_version:3,envelope_id:null})]],
 ]){
  const f=fixture({reads})
  assert.equal((await run(f,'refreshSigning',fields,422)).code,'action_failed')
  assert.deepEqual(f.changes,[])
 }
 assert.equal(provider.mock.callCount(),0)
})

test('signature preparation only shows a saved local draft for a complete acknowledged preparation',async t=>{
 const fetch=t.mock.method(globalThis,'fetch',async()=>assert.fail('preparation must not contact a signing provider'))
 const verified={id:versionId,version_number:3,approved_at:signedAt}
 const reads=[
  ['admin_artist_agreement_versions','id,version_number,approved_at',verified],
  ['admin_artist_agreement_versions','id,version_number,approved_at',verified],
  ['admin_artist_bookings','id,event_id,agency_contact_id,status',{id:booking,event_id:event,agency_contact_id:agency,status:'confirmed'}],
  ['admin_counterparties','id,email',{id:agency,email}],
 ]
 const exact={id:requestId,agreement_version_id:versionId,recipient_email:email,status:'prepared'}
 for(const [result,status,code] of [
  [new Error('fixture connection lost'),503,'signature_preparation_unavailable'],
  [{data:exact},503,'signature_preparation_unavailable'],
  [{data:{...exact,id:null},error:null},503,'signature_preparation_unavailable'],
  [{data:{...exact,agreement_version_id:requestId},error:null},503,'signature_preparation_unavailable'],
  [{data:{...exact,status:'pending'},error:null},503,'signature_preparation_unavailable'],
  [{data:{...exact,recipient_email:'old-contact@example.invalid'},error:null},503,'signature_preparation_unavailable'],
  [{data:null,error:{code:'23514',message:'fixture rejected'}},422,'action_failed'],
  [{data:exact,error:null},200,null],
 ]){
  const f=fixture({reads,results:[result]})
  const response=await run(f,'prepareSignature',{id:booking,version_id:versionId,recipient_email:email},status)
  if(code)assert.deepEqual([response.code,response.redirect],[code,undefined])
  else assert.deepEqual(response,{redirect})
  assert.deepEqual(f.changes,[{action:'insert',table:'admin_artist_agreement_signature_requests',
   patch:{agreement_version_id:versionId,recipient_email:email},filters:[]}])
 }
 assert.equal(fetch.mock.callCount(),0)
})

test('incomplete agreement data is rejected; an unconfirmed revision does not redirect or replay',async()=>{
 const good=[agreement,agencyData,eventData,{booking_id:booking,version_number:4}]
 for(const [index,patch] of [
  [0,{status:'cancelled'}],[0,{fee_amount:null}],
  [1,{name:' '}],[1,{email:'unset'}],
  [2,{name:' '}],[2,{start_at:''}],
  [3,{booking_id:event}],[3,{version_number:1.5}],[3,{version_number:Number.MAX_SAFE_INTEGER}],
 ]){
  const fixtures=good.map((value,i)=>i===index?{...value,...patch}:value)
  const reads=[['admin_artist_bookings',bookingColumns,fixtures[0]]]
  if(index!==0)reads.push(['admin_counterparties','id,name,email',fixtures[1]],
   ['events','id,name,start_at',fixtures[2]],['admin_artist_agreement_versions','booking_id,version_number',fixtures[3]])
  const f=fixture({reads})
  const response=await run(f,'snapshotAgreement',{id:booking},422)
  assert.equal(response.code,'action_failed')
  assert.deepEqual(f.changes,[])
 }
 const [a,b,c]=good
 for(const result of [
  {data:null,error:null},{data:null,error:{code:'PGRST000'}},
  {data:{id:versionId,booking_id:booking,version_number:4},error:null},
  {data:{id:versionId,booking_id:event,version_number:5},error:null},
 ]){
  const f=fixture({reads:[['admin_artist_bookings',bookingColumns,a],['admin_counterparties','id,name,email',b],
   ['events','id,name,start_at',c],['admin_artist_agreement_versions','booking_id,version_number',good[3]]],
   results:[result]})
  const response=await run(f,'snapshotAgreement',{id:booking},503)
  assert.equal(response.code,'agreement_snapshot_unavailable')
  assert.equal(response.redirect,undefined)
  assert.equal(f.changes.length,1)
  assert.equal(f.changes[0].patch.version_number,5)
 }
})

test('agreement terms can be cleared or saved at their full length without confirming an unrelated revision',async()=>{
 const base={id:booking,terms_revision:'2028-07-14T18:00:00.123Z',
  agreement_payment_terms:'A'.repeat(3000),agreement_cancellation_terms:'',
  agreement_liability_terms:' ',agreement_governing_law:' Belgium '}
 const lookup=['admin_artist_bookings','id,event_id',{id:booking,event_id:event},[['eq','id',booking],['eq','event_id',event]]]
 for(const scoped of [false,true]){
  const fields={...base,...(scoped?{admin_artist_event:event}:{})}
  for(const [receipt,status,code] of [
   [{data:{id:booking},error:null},200,null],
   [{data:{id:versionId},error:null},503,'agreement_terms_unavailable'],
   [{data:{id:booking}},503,'agreement_terms_unavailable'],
   [{data:null,error:null},422,'action_failed'],
   [{data:null,error:{code:'23514'}},422,'action_failed'],
   [{data:null,error:{code:'503'}},503,'agreement_terms_unavailable'],
  ]){
   const f=fixture({admin:scoped,reads:scoped?[lookup]:[],results:[receipt]})
   const result=await run(f,'saveTerms',fields,status)
   if(code)assert.deepEqual([result.code,result.redirect],[code,undefined])
   else assert.deepEqual(result,{redirect:scoped?adminRedirect:redirect})
   assert.equal(f.changes.length,1)
   const {patch,filters}=f.changes[0],{updated_at,...terms}=patch
   assert.equal(Date.parse(updated_at)>Date.parse(base.terms_revision),true)
   assert.deepEqual(terms,{
    agreement_payment_terms:'A'.repeat(3000),
    agreement_cancellation_terms:null,
    agreement_liability_terms:null,
    agreement_governing_law:'Belgium',
   })
   assert.deepEqual(filters,[['eq','id',booking],['eq','updated_at',base.terms_revision],
    ['in','status',['enquiry','negotiating']],...(scoped?[['eq','event_id',event]]:[])])
  }
 }
 for(const field of Object.keys(base).filter(key=>key.startsWith('agreement_'))){
  const tooLong=fixture()
  assert.equal((await run(tooLong,'saveTerms',{...base,[field]:'x'.repeat(3001)},422)).code,'action_failed')
  assert.deepEqual(tooLong.changes,[])
  const missing=fixture(),{[field]:omitted,...partial}=base
  assert.ok(typeof omitted==='string')
  assert.equal((await run(missing,'saveTerms',partial,422)).code,'action_failed')
  assert.deepEqual(missing.changes,[])
 }
})

for(const [i,title] of ['booking','agency','event','previous revision'].entries()){
 test('agreement snapshot stays retryable after an interrupted '+title+' read',async()=>{
  for(const failure of [{code:'57014'},new Error('fixture connection lost')]){
   const rows=[
    ['admin_artist_bookings',bookingColumns,agreement],
    ['admin_counterparties','id,name,email',agencyData],
    ['events','id,name,start_at',eventData],
    ['admin_artist_agreement_versions','booking_id,version_number',{booking_id:booking,version_number:4}],
   ]
   const interrupted=rows.map((entry,j)=>i===j?[entry[0],entry[1],null,undefined,failure]:entry)
   const f=fixture({reads:i===0?interrupted.slice(0,1):interrupted})
   const result=await run(f,'snapshotAgreement',{id:booking},503)
   assert.equal(result.code,'agreement_snapshot_unavailable')
   assert.equal(result.redirect,undefined)
   assert.deepEqual(f.changes,[])
   const fresh=fixture({reads:rows,results:[{data:{id:versionId,booking_id:booking,version_number:5},error:null}]})
   assert.deepEqual(await run(fresh,'snapshotAgreement',{id:booking}),{redirect})
   assert.equal(fresh.changes.length,1)
   assert.equal(fresh.changes[0].patch.version_number,5)
  }
 })
}
