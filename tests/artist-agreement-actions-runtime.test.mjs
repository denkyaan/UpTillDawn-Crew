import assert from 'node:assert/strict'
import test from 'node:test'
import {registerHooks} from 'node:module'
import {decode,encode} from '../lib/migration/wire.ts'
import {eventArtistWorkspacePath} from '../lib/events/event-artist-workspace.ts'
import {finalAgreementsResponse} from '../modern/src/api/native-final-agreements-actions.ts'

const source='app/(app)/portals/administration/modules/artists/[id]/agreement/page.tsx'
const generated=new URL('../lib/migration/generated/app___app___portals__administration__modules__artists___id___agreement__page.ts',import.meta.url).href
const mocks={
 'server-only':'',
 'next/cache':'export const revalidatePath=value=>globalThis.artistAgreementFixture.refresh.push(value)',
 'next/navigation':"export const notFound=()=>{throw Error('NOT_FOUND')};export const redirect=path=>{throw Error('REDIRECT:'+path)}",
 '@/lib/actions/auth':'export const getCurrentUser=async()=>globalThis.artistAgreementFixture.user',
 '@/lib/supabase/crew-server':'export const createClient=async()=>globalThis.artistAgreementFixture.db',
 '@/lib/administration/contract-signing-refresh':"export const refreshContractSigningStatus=()=>{throw Error('No provider expected')}",
 '@/lib/administration/contract-approval-verifier':'export const createApprovedArtistVersionVerifier=db=>globalThis.artistAgreementFixture.verify(db)',
}
const hook=registerHooks({resolve(id,context,next){
 if(context.parentURL===generated&&Object.hasOwn(mocks,id))
  return {url:'data:text/javascript,'+encodeURIComponent(mocks[id]),shortCircuit:true}
 if(id.startsWith('@/'))return next(new URL('../'+id.slice(2)+'.ts',import.meta.url).href,context)
 return next(id,context)
}})
const actions=await import(generated).finally(()=>hook.deregister())
const id=n=>'00000000-0000-4000-8000-'+String(n).padStart(12,'0')
const [booking,other,version,request,reviewer,creator,event,agency]=[1,2,3,4,5,6,7,8].map(id)
const terms={agreement_payment_terms:'After show',agreement_cancellation_terms:'On notice',
 agreement_liability_terms:'As agreed',agreement_governing_law:'BE'}
const bookingRow={id:booking,status:'negotiating',event_id:event,artist_name:'Fixture',
 agency_contact_id:agency,performance_at:'2026-03-03T12:00:00Z',fee_amount:0,currency:'EUR',rider_notes:'Agreed',...terms}
const termsRevision='2026-03-02T11:00:00.123456+00:00'
const date='2026-03-02T11:00:00Z', recipient='agency@example.invalid'
const approved={id:version,approved_at:date,version_number:2}
const redirect='/portals/administration/modules/artists/'+booking+'/agreement'
const endpoint='https://fixture.invalid/api/migration/actions'
const form=extra=>{
 const out=new FormData()
 for(const [name,value] of Object.entries({id:booking,version_id:version,request_id:request,recipient_email:recipient,terms_revision:termsRevision,...terms,...extra}))
  out.set(name,value)
 return out
}
const response=(data,error=null)=>({data,error})
const row=(table,data, filters=[])=>({table,data,filters})
function fixture(steps,cancelData){
 const seen=[],refresh=[],verifications=[],fixtureErrors=[]
 const checked=fn=>{try{return fn()}catch(error){fixtureErrors.push(error);throw error}}
 const user={id:reviewer,approved:true,account_blocked:false,isOwner:false,isAdmin:true,realIsAdmin:true}
 let index=0
 const db={
  auth:{getUser:async()=>response({user:{id:reviewer}})},
  async rpc(name,args){
   if(name==='upt_current_session_context')return response([{...user,role:'admin',is_owner:false}])
   if(name==='upt_is_admin'){assert.deepEqual(args,{uid:reviewer});return response(true)}
   checked(()=>{
    assert.equal(name,'upt_cancel_artist_signature_preparation')
    assert.deepEqual(args,{p_request_id:request})
   })
   seen.push('cancel')
   return typeof cancelData==='function'?cancelData():response(cancelData)
  },
  from(table){
   const step=steps[index++]
   checked(()=>{assert.ok(step,'Unexpected query '+table);assert.equal(table,step.table)})
   const filters=[]
   let readSignal
   const finish=()=>{
    checked(()=>{for(const f of step.filters)assert.ok(filters.some(a=>JSON.stringify(a)===JSON.stringify(f)),JSON.stringify({f,filters}))})
    return step.resolve?step.resolve(readSignal):response(step.data,step.error??null)
   }
   const q={
    select:()=>q,retry(value){assert.equal(value,false);return q},abortSignal(value){readSignal=value;return q},eq:(...args)=>{filters.push(args);return q},in:()=>q,is:()=>q,not:()=>q,order:()=>q,limit:()=>q,
    update(value){seen.push(['update',table,value]);return q},
    insert(value){seen.push(['insert',table,value]);return q},
    async maybeSingle(){return finish()},async single(){return finish()},
    then(resolve,reject){return Promise.resolve().then(finish).then(resolve,reject)},
   }
   return q
  },
 }
 return {user,db,seen,refresh,verifications,fixtureErrors,queries:()=>index,
  verify(client){assert.equal(client,db);return async value=>{verifications.push(value);return true}}}
}
async function execute(runtime,name,fixture,fd=form(),expected=null,unavailable=false){
 globalThis.artistAgreementFixture=fixture
 try{
  if(runtime==='original'){
   if(expected)await assert.rejects(actions[name](fd),{message:'REDIRECT:'+expected})
   else if(unavailable===true)await assert.rejects(actions[name](fd),{name:'TimeoutError'})
   else if(unavailable==='snapshot_receipt')await assert.rejects(actions[name](fd),{message:'Agreement save was not confirmed; check the versions before retrying'})
   else await assert.rejects(actions[name](fd),error=>!error.message.startsWith('REDIRECT:')&&error.name!=='AssertionError')
   return
  }
  const action=source+'#'+name
  const wire=new FormData()
  wire.set('_id',action)
  wire.set('_args',JSON.stringify(encode([fd],wire)))
  const r=await finalAgreementsResponse(new Request(endpoint,{
   method:'POST',headers:{origin:'https://fixture.invalid'},body:wire,
  }),fixture.db,action)
  assert.deepEqual(fixture.fixtureErrors,[])
  assert.equal(r.status,unavailable?503:expected?200:422)
  if(expected)assert.deepEqual(await r.json(),{redirect:expected})
  else assert.equal((await r.json()).code,unavailable?({
   saveTerms:'agreement_terms_unavailable',snapshotAgreement:'agreement_snapshot_unavailable',
   approveAgreement:'agreement_approval_unavailable',prepareSignature:'signature_preparation_unavailable',cancelSignaturePreparation:'signature_preparation_unavailable',
  })[name]:'action_failed')
 }finally{delete globalThis.artistAgreementFixture}
}

const bookingTable='admin_artist_bookings', versions='admin_artist_agreement_versions'
const requests='admin_artist_agreement_signature_requests', counterparty='admin_counterparties'
const selection=row(bookingTable,{id:booking,event_id:event},[['id',booking],['event_id',event]])
for(const runtime of ['original','Main']){
 test(runtime+' agreement terms require the exact booking receipt and keep the Admin event route',async()=>{
  for(const actual of [null,{id:other},{id:booking}]){
   const f=fixture([selection,row(bookingTable,actual,[['id',booking],['event_id',event],['updated_at',termsRevision]])])
   const url=eventArtistWorkspacePath(event,{view:'agreement',bookingId:booking})
   await execute(runtime,'saveTerms',f,form({admin_artist_event:event}),actual?.id===booking?url:null,runtime==='Main'&&actual?.id===other)
   assert.equal(f.seen.length,1)
   assert.equal(f.refresh.length,runtime==='original'&&actual?.id===booking?1:0)
  }
 })
 test(runtime+' agreement editor without an authoritative revision cannot submit a stale update',async()=>{
  for(const stamp of ['', '2026-02-30T14:00:00Z', '2030-01-01']){
   const f=fixture([])
   await execute(runtime,'saveTerms',f,form({terms_revision:stamp}))
   assert.equal(f.queries(),0)
   assert.deepEqual(f.seen,[])
  }
 })
 test(runtime+' requires one text value for every agreement field and never partially overwrites the draft',async()=>{
  for(const field of ['id','terms_revision',...Object.keys(terms)]){
   for(const malformed of ['missing','duplicate','file']){
    const fd=form({admin_artist_event:event})
    if(malformed==='missing')fd.delete(field)
    if(malformed==='duplicate')fd.append(field,'Unconfirmed input')
    if(malformed==='file')fd.set(field,new File(['ignored'],'terms.txt'))
    const f=fixture([selection,row(bookingTable,{id:booking})])
    await execute(runtime,'saveTerms',f,fd)
    assert.equal(f.queries(),0,field+': '+malformed)
    assert.deepEqual(f.seen,[])
   }
  }
  const tooLong=fixture([])
  await execute(runtime,'saveTerms',tooLong,form({agreement_payment_terms:'x'.repeat(3001)}))
  assert.equal(tooLong.queries(),0)
  const confirmed=fixture([row(bookingTable,{id:booking},[['id',booking],['updated_at',termsRevision]])])
  await execute(runtime,'saveTerms',confirmed,form({agreement_payment_terms:'  ',agreement_governing_law:' BE  '}),redirect)
  const [, , {updated_at,...values}]=confirmed.seen[0]
  assert.deepEqual(values,{...terms,agreement_payment_terms:null})
  assert.ok(Date.parse(updated_at)>Date.parse(termsRevision))
 })
 test(runtime+' stale agreement editor cannot save over the already updated terms',async()=>{
  let liveRevision=termsRevision,stored=''
  const submit=async payment=>{
   const f=fixture([{...row(bookingTable,null,[['id',booking],['updated_at',termsRevision]]),
    resolve(){
     if(liveRevision!==termsRevision)return response(null)
     const [operation,table,changes]=f.seen[0]
     assert.deepEqual([operation,table],['update',bookingTable])
     liveRevision=changes.updated_at
     stored=changes.agreement_payment_terms
     return response({id:booking})
    }}])
   await execute(runtime,'saveTerms',f,form({agreement_payment_terms:payment}),liveRevision===termsRevision?redirect:null)
   assert.equal(f.seen.length,1)
  }
  await submit('Current confirmed terms')
  assert.notEqual(liveRevision,termsRevision)
  await submit('Older editor text that must not overwrite')
  assert.equal(stored,'Current confirmed terms')
 })
 test(runtime+' complete agreement snapshot is scoped, and partial or mismatched data does not create a version',async()=>{
  const steps=[row(bookingTable,bookingRow,[['id',booking]]),
   row(counterparty,{id:agency,name:'Fixture agency',email:recipient},[['id',agency]]),
   row('events',{id:event,name:'Fixture event',start_at:date},[['id',event]]),
   row(versions,{booking_id:booking,version_number:2},[['booking_id',booking]]),
   row(versions,{id:version,booking_id:booking,version_number:3})]
  const good=fixture(steps)
  await execute(runtime,'snapshotAgreement',good,form(),redirect)
  assert.equal(good.seen.length,1)
  assert.equal(good.seen[0][2].version_number,3)
  assert.equal(good.seen[0][2].snapshot.agency_email,recipient)
  for(const receipt of [null,{id:version,booking_id:other,version_number:3},{id:version,booking_id:booking,version_number:2}]){
   const f=fixture([...steps.slice(0,-1),row(versions,receipt)])
   await execute(runtime,'snapshotAgreement',f,form(),null,'snapshot_receipt')
   assert.equal(f.seen.length,1)
   assert.deepEqual(f.refresh,[])
  }
  for(const bad of [{...bookingRow,id:other},{...bookingRow,rider_notes:''},{...bookingRow,fee_amount:-1},{...bookingRow,status:undefined},{...bookingRow,status:'awaiting_sync'}]){
   const f=fixture([row(bookingTable,bad)])
   await execute(runtime,'snapshotAgreement',f)
   assert.equal(f.queries(),1)
   assert.deepEqual(f.seen,[])
  }
 })
 test(runtime+' contract creation deadline stops a stalled read but does not race a confirmed write',async t=>{
  t.mock.timers.enable({apis:['setTimeout']})
  const signalGate=Promise.withResolvers(),releaseRead=Promise.withResolvers()
  const reads=[row(bookingTable,bookingRow,[['id',booking]]),
   row(counterparty,{id:agency,name:'Fixture agency',email:recipient},[['id',agency]]),
   row('events',{id:event,name:'Fixture event',start_at:date},[['id',event]])]
  const versionRead=row(versions,{booking_id:booking,version_number:2},[['booking_id',booking]])
  const goodReceipt={id:version,booking_id:booking,version_number:3}
  const delayed=fixture([...reads,{...versionRead,resolve(signal){signalGate.resolve(signal);return releaseRead.promise}}])
  const result=execute(runtime,'snapshotAgreement',delayed,form(),null,true)
  const signal=await signalGate.promise
  assert.ok(signal instanceof AbortSignal)
  assert.equal(delayed.queries(),4)
  t.mock.timers.tick(7000)
  await result
  assert.equal(signal.aborted,true)
  releaseRead.resolve(response(versionRead.data))
  await new Promise(resolve=>setImmediate(resolve))
  assert.deepEqual(delayed.seen,[])
  assert.deepEqual(delayed.fixtureErrors,[])

  const started=Promise.withResolvers(),commit=Promise.withResolvers()
  const saving=fixture([...reads,versionRead,{...row(versions,null),resolve(signal){
   started.resolve(signal)
   return commit.promise
  }}])
  const outcome=execute(runtime,'snapshotAgreement',saving,form(),redirect)
  const writeSignal=await started.promise
  assert.ok(writeSignal instanceof AbortSignal)
  t.mock.timers.tick(6999)
  assert.equal(writeSignal.aborted,false)
  commit.resolve(response(goodReceipt))
  await outcome
  assert.equal(saving.seen.length,1)
  assert.equal(saving.seen[0][2].version_number,3)
 })
 for(const [operation,read,receipt] of [
  ['snapshotAgreement',[row(bookingTable,bookingRow),row(counterparty,{id:agency,name:'Fixture agency',email:recipient}),
   row('events',{id:event,name:'Fixture event',start_at:date}),row(versions,{booking_id:booking,version_number:2})],
   {id:version,booking_id:booking,version_number:3}],
  ['approveAgreement',[row(versions,{id:version,created_by:creator,approved_at:null})],{id:version}],
  ['cancelSignaturePreparation',[row(requests,{id:request,agreement_version_id:version,status:'prepared'}),
   row(versions,{id:version})],true],
 ])test(runtime+' returns unconfirmed '+operation+' without repeating the write',async t=>{
  const started=Promise.withResolvers(),release=Promise.withResolvers()
  t.mock.timers.enable({apis:['setTimeout']})
  const cancel=operation==='cancelSignaturePreparation'
  const f=fixture(cancel?read:[...read,{...row(versions,receipt),resolve(signal){
   started.resolve(signal);return release.promise
  }}])
  if(cancel){
   const rpc=f.db.rpc
   f.db.rpc=(name,args)=>{
    if(name!=='upt_cancel_artist_signature_preparation')return rpc(name,args)
    assert.deepEqual(args,{p_request_id:request})
    f.seen.push('cancel')
    const query={retry(enabled){assert.equal(enabled,false);return query},abortSignal(signal){
     started.resolve(signal);return release.promise
    }}
    return query
   }
  }
  const outcome=execute(runtime,operation,f,form(),null,true)
  const settled=Promise.allSettled([outcome])
  try{
   const signal=await started.promise
   assert.equal(signal.aborted,false)
   t.mock.timers.tick(7000)
   const result=await Promise.race([settled,new Promise(resolve=>setImmediate(()=>resolve(null)))])
   assert.equal(signal.aborted,true)
   assert.equal(result?.[0]?.status,'fulfilled',result?.[0]?.reason?.stack)
  }finally{release.resolve(response(receipt));await settled;t.mock.timers.reset()}
  assert.equal(f.seen.length,1)
  assert.equal(f.queries(),read.length+(cancel?0:1))
  assert.deepEqual(f.refresh,[])
 })
 test(runtime+' missing contract inputs never write a new snapshot',async()=>{
  for(const [party,eventDetails,prior] of [
   [null,{id:event,name:'Event',start_at:date},2],
   [{id:agency,name:'Agency',email:'invalid'},{id:event,name:'Event',start_at:date},2],
   [{id:agency,name:'Agency',email:recipient},{id:event,name:'Event',start_at:'invalid'},2],
   [{id:agency,name:'Agency',email:recipient},{id:event,name:'Event',start_at:date},Number.MAX_SAFE_INTEGER],
  ]){
   const f=fixture([row(bookingTable,bookingRow),row(counterparty,party),row('events',eventDetails),
    row(versions,{booking_id:booking,version_number:prior})])
   await execute(runtime,'snapshotAgreement',f)
   assert.equal(f.queries(),4)
   assert.deepEqual(f.seen,[])
   assert.deepEqual(f.fixtureErrors,[])
  }
 })
 test(runtime+' rejects a wrong source record, empty negotiated terms and a contradictory revision',async()=>{
  const party={id:agency,name:'Fixture agency',email:recipient}
  const eventRow={id:event,name:'Fixture event',start_at:date}
  const revision={booking_id:booking,version_number:2}
  for(const [partyResult,eventResult,previous,retryable=false] of [
   [response({...party,id:other}),response(eventRow),response(revision)],
   [response(party),response({...eventRow,id:other}),response(revision)],
   [response(party),response(eventRow),response({...revision,booking_id:other})],
   [response(party),response(eventRow),response({...revision,version_number:0})],
   [response(party),response(eventRow),response(undefined)],
   [{data:party},response(eventRow),response(revision),true],
   [response(party),{data:eventRow},response(revision),true],
   [response(party),response(eventRow),{data:null},true],
   [response(party),response({...eventRow,start_at:'2026-02-31T12:00:00Z'}),response(revision)],
  ]){
   const f=fixture([row(bookingTable,bookingRow),{...row(counterparty),resolve:()=>partyResult},
    {...row('events'),resolve:()=>eventResult},{...row(versions),resolve:()=>previous}])
   await execute(runtime,'snapshotAgreement',f,form(),null,runtime!=='original'&&retryable)
   assert.equal(f.queries(),4)
   assert.deepEqual(f.seen,[])
   assert.deepEqual(f.refresh,[])
  }
  for(const bookingPatch of [{fee_amount:''},{fee_amount:false},{fee_amount:'0x10'},{fee_amount:1.101},{agreement_payment_terms:'  '}]){
   const f=fixture([row(bookingTable,{...bookingRow,...bookingPatch})])
   await execute(runtime,'snapshotAgreement',f)
   assert.equal(f.queries(),1)
   assert.deepEqual(f.seen,[])
  }
  const first=fixture([row(bookingTable,bookingRow),row(counterparty,party),row('events',eventRow),row(versions,null),
   row(versions,{id:version,booking_id:booking,version_number:1})])
  await execute(runtime,'snapshotAgreement',first,form(),redirect)
  assert.equal(first.seen[0][2].version_number,1)
 })
 test(runtime+' agreement approval never writes after a timed-out reviewer preflight',async t=>{
  t.mock.timers.enable({apis:['setTimeout']})
  const started=Promise.withResolvers(),release=Promise.withResolvers()
  const f=fixture([{...row(versions,null),resolve(signal){started.resolve(signal);return release.promise}},
   row(versions,{id:version},[['id',version],['booking_id',booking]])])
  globalThis.artistAgreementFixture=f
  try{
   const action=source+'#approveAgreement'
   const wire=new FormData()
   wire.set('_id',action)
   wire.set('_args',JSON.stringify(encode([form()],wire)))
   const result=(runtime==='original'?actions.approveAgreement(form()):finalAgreementsResponse(new Request(endpoint,{
    method:'POST',headers:{origin:'https://fixture.invalid'},body:wire,
   }),f.db,action)).then(async value=>({status:value?.status,body:await value?.json()}),error=>({name:error.name}))
   const signal=await started.promise
   t.mock.timers.tick(7000)
   const early=await Promise.race([result,new Promise(resolve=>setImmediate(()=>resolve(null)))])
   release.resolve(response({id:version,created_by:creator,approved_at:null}))
   await result
   assert.equal(signal?.aborted,true)
   assert.deepEqual(early,runtime==='original'?{name:'TimeoutError'}:
    {status:503,body:{error:'De actie kon niet worden uitgevoerd. Probeer opnieuw.',code:'agreement_approval_unavailable'}})
   assert.deepEqual(f.seen,[])
   assert.deepEqual(f.refresh,[])
  }finally{delete globalThis.artistAgreementFixture}
 })
 test(runtime+' separate reviewer and exact approval receipt are both required',async()=>{
  for(const [record,receipt,expectUpdate] of [
   [{id:other,created_by:creator},null,false],[{id:version,created_by:reviewer},null,false],
   [{id:version},null,false],[{id:version,created_by:creator},{id:other},true],
   [{id:version,created_by:creator},{id:version},true],
  ]){
   const f=fixture([row(versions,record,[['id',version],['booking_id',booking]]),
    row(versions,receipt,[['id',version],['booking_id',booking]])])
   await execute(runtime,'approveAgreement',f,form(),receipt?.id===version?redirect:null,expectUpdate&&receipt?.id!==version?'unknown':false)
   assert.equal(f.seen.length,expectUpdate?1:0)
  }
 })
 test(runtime+' agreement actions refuse ambiguous selections before reading or writing a record',async()=>{
  for(const [name,field] of [
   ['snapshotAgreement','id'],['approveAgreement','version_id'],
   ['prepareSignature','recipient_email'],['cancelSignaturePreparation','request_id'],
   ['refreshSigning','version'],
  ]){
   const fd=form({booking_id:booking,version:'2'})
   fd.append(field,String(fd.get(field)))
   const steps=[row(versions,null),row(requests,null)]
   if(name==='snapshotAgreement'||name==='approveAgreement')steps[0]=row(name==='snapshotAgreement'?bookingTable:versions,null)
   if(name==='cancelSignaturePreparation')steps[0]=row(requests,null)
   const f=fixture(steps)
   await execute(runtime,name,f,fd)
   assert.equal(f.queries(),0,name)
   assert.deepEqual(f.seen,[])
  }
 })
 test(runtime+' signature preparation requires the exact approved version and matching contact',async()=>{
  const confirmed={id:request,agreement_version_id:version,recipient_email:recipient,status:'prepared'}
  for(const [record,contact,receipt,write,ok] of [
   [{...approved,id:other},recipient,null,false,false],
   [approved,'wrong@example.invalid',null,false,false],
   [approved,recipient,null,true,false],
   [approved,recipient,{...confirmed,agreement_version_id:other},true,false],
   [approved,recipient,{...confirmed,recipient_email:'wrong@example.invalid'},true,false],
   [approved,recipient,{...confirmed,status:'cancelled'},true,false],
   [approved,recipient,confirmed,true,true],
  ]){
   const steps=[row(versions,record,[['booking_id',booking],['id',version]])]
   if(runtime==='Main'&&record.id===version)steps.push(row(versions,approved,[['id',version],['version_number',2]]))
   steps.push(row(bookingTable,bookingRow,[['id',booking]]),row(counterparty,{id:agency,email:contact},[['id',agency]]),row(requests,receipt))
   const f=fixture(steps)
   await execute(runtime,'prepareSignature',f,form(),ok?redirect:null,write&&!ok?'unknown':false)
   assert.equal(f.seen.length,write?1:0)
   if(ok)assert.deepEqual(f.seen[0],['insert',requests,{agreement_version_id:version,recipient_email:recipient}])
  }
 })
 test(runtime+' signature preparation rejects changed event, dossier, status, or party receipts',async()=>{
  for(const [target,party] of [
   [{...bookingRow,id:other},undefined],
   [{...bookingRow,event_id:other},undefined],
   [{...bookingRow,status:null},undefined],
   [bookingRow,{id:other,email:recipient}],
  ]){
   const steps=[selection,row(versions,approved),...(runtime==='Main'?[row(versions,approved)]:[]),
    row(bookingTable,target,[['id',booking],['event_id',event]]),...(party?[row(counterparty,party,[['id',agency]])]:[])]
   const f=fixture(steps)
   await execute(runtime,'prepareSignature',f,form({admin_artist_event:event}))
   assert.equal(f.queries(),steps.length)
   assert.deepEqual(f.seen,[])
  }
 })
 if(runtime==='Main')test('Main signature preparation ignores an approval receipt for another revision',async()=>{
  const f=fixture([row(versions,approved),row(versions,{...approved,version_number:approved.version_number+1})])
  await execute(runtime,'prepareSignature',f)
  assert.equal(f.queries(),2)
  assert.deepEqual(f.seen,[])
 })
 test(runtime+' signature preparation and cancellation never write after timed-out preflight',async t=>{
  t.mock.timers.enable({apis:['setTimeout']})
  for(const name of ['prepareSignature','cancelSignaturePreparation']){
   const started=Promise.withResolvers(),release=Promise.withResolvers()
   const prepare=name==='prepareSignature'
   const prepared={id:request,agreement_version_id:version,recipient_email:recipient,status:'prepared'}
   const heldRow=prepare?row(counterparty,{id:agency,email:recipient}):row(versions,{id:version})
   const held={...heldRow,resolve(signal){started.resolve(signal);return release.promise}}
   const steps=prepare?[row(versions,approved),...(runtime==='Main'?[row(versions,approved)]:[]),row(bookingTable,bookingRow),held,row(requests,prepared)]:
    [row(requests,prepared),held]
   const f=fixture(steps,true)
   globalThis.artistAgreementFixture=f
   try{
    const action=source+'#'+name
    const wire=new FormData()
    wire.set('_id',action)
    wire.set('_args',JSON.stringify(encode([form()],wire)))
    const result=(runtime==='original'?actions[name](form()):finalAgreementsResponse(new Request(endpoint,{
     method:'POST',headers:{origin:'https://fixture.invalid'},body:wire,
    }),f.db,action)).then(async value=>({status:value?.status,code:(await value?.json())?.code}),error=>({name:error.name}))
    const signal=await started.promise
    t.mock.timers.tick(7000)
    const early=await Promise.race([result,new Promise(resolve=>setImmediate(()=>resolve(null)))])
    release.resolve(response(heldRow.data))
    await result
    assert.deepEqual(f.seen,[])
    assert.equal(signal?.aborted,true)
    assert.deepEqual(early,runtime==='original'?{name:'TimeoutError'}:
     {status:503,code:'signature_preparation_unavailable'})
    assert.deepEqual(f.refresh,[])
   }finally{delete globalThis.artistAgreementFixture}
  }
 })
 test(runtime+' returns unknown confirmation after a stalled signature insert without replay',async t=>{
  t.mock.timers.enable({apis:['setTimeout']})
  const started=Promise.withResolvers(),release=Promise.withResolvers()
  const draft={id:request,agreement_version_id:version,recipient_email:recipient,status:'prepared'}
  const inserted={...row(requests,draft),resolve(signal){started.resolve(signal);return release.promise}}
  const preflight=[row(versions,approved),...(runtime==='Main'?[row(versions,approved)]:[]),
   row(bookingTable,bookingRow),row(counterparty,{id:agency,email:recipient})]
  const f=fixture([...preflight,inserted])
  globalThis.artistAgreementFixture=f
  try{
   const action=source+'#prepareSignature',wire=new FormData()
   wire.set('_id',action)
   wire.set('_args',JSON.stringify(encode([form()],wire)))
   const result=(runtime==='original'?actions.prepareSignature(form()):finalAgreementsResponse(new Request(endpoint,{
    method:'POST',headers:{origin:'https://fixture.invalid'},body:wire,
   }),f.db,action)).then(async value=>({status:value.status,code:(await value.json()).code}),error=>({name:error.name}))
   const signal=await started.promise
   try{
    assert.equal(signal?.aborted,false)
    t.mock.timers.tick(7000)
    const early=await Promise.race([result,new Promise(resolve=>setImmediate(()=>resolve(null)))])
    assert.equal(signal.aborted,true)
    assert.deepEqual(early,runtime==='original'?{name:'TimeoutError'}:
     {status:503,code:'signature_preparation_unavailable'})
   }finally{release.resolve(response(draft));await result}
   assert.deepEqual(f.seen,[['insert',requests,{agreement_version_id:version,recipient_email:recipient}]])
   assert.equal(f.queries(),preflight.length+1)
   assert.deepEqual(f.refresh,[])
  }finally{delete globalThis.artistAgreementFixture}
 })
 for(const [operation,receipt,reads,table] of [
  ['approveAgreement',{id:version},[row(versions,{id:version,created_by:creator,approved_at:null})],versions],
  ['prepareSignature',{id:request,agreement_version_id:version,recipient_email:recipient,status:'prepared'},[
   row(versions,approved),...(runtime==='Main'?[row(versions,approved)]:[]),row(bookingTable,bookingRow),
   row(counterparty,{id:agency,email:recipient}),
  ],requests],
  ['cancelSignaturePreparation',true,[row(requests,{id:request,agreement_version_id:version,status:'prepared'}),
   row(versions,{id:version})],null],
 ])test(runtime+' '+operation+' distinguishes an uncertain write from a rejected write without replay',async()=>{
  for(const [reply,expected,state] of [
   [{data:receipt},null,'unknown'],[{data:receipt,error:false},null,'unknown'],
   [{data:null,error:{code:'57014'}},null,'unknown'],
   [{data:null,error:{code:'23514'}},null,false],
   [{data:receipt,error:null},redirect,false],
  ]){
   const f=fixture(table?[...reads,{...row(table,null),resolve:()=>reply}]:reads,()=>reply)
   await execute(runtime,operation,f,form(),expected,state)
   assert.equal(f.seen.length,1)
   assert.equal(f.refresh.length,runtime==='original'&&expected?1:0)
  }
 })
 test(runtime+' signature cancellation requires matching records and an actual boolean receipt',async()=>{
  for(const [record,belonging,receipt,expectedCancel] of [
   [other,version,true,false],[request,other,true,false],[request,version,'false',true],
   [request,version,false,true],[request,version,true,true],
  ]){
   const f=fixture([row(requests,{id:record,agreement_version_id:version,status:'prepared'},[['id',request]]),
    row(versions,{id:belonging},[['id',version],['booking_id',booking]])],receipt)
   await execute(runtime,'cancelSignaturePreparation',f,form(),expectedCancel&&receipt===true?redirect:null,expectedCancel&&typeof receipt!=='boolean'?'unknown':false)
   assert.deepEqual(f.seen,expectedCancel?['cancel']:[])
  }
 })
}

test('Original artist agreements keep approved Administration access, without treating unavailable assignments as revoked',async()=>{
 const operations=['saveTerms','snapshotAgreement','approveAgreement','prepareSignature','cancelSignaturePreparation','refreshSigning']
 for(const name of operations){
  for(const mode of ['unavailable','revoked','no-assignment-rows']){
   const f=fixture([])
   f.user.isAdmin=false
   f.user.realIsAdmin=name==='approveAgreement'
   let lookups=0
   f.db.rpc=(rpc)=>{
    assert.equal(rpc,'upt_my_portal_assignments')
    lookups++
    const query={
     retry(active){assert.equal(active,false);return query},
     abortSignal(signal){assert.ok(signal instanceof AbortSignal);return query},
     then(resolve,reject){
      return Promise.resolve(mode==='unavailable'?response(null,{code:'FETCH_ERROR'}):mode==='no-assignment-rows'?response(null):response([
       {portal:'administration',role:'administrative_staff',approved:true,revoked_at:date},
      ])).then(resolve,reject)
     }
    }
    return query
   }
   globalThis.artistAgreementFixture=f
   try{
    await assert.rejects(actions[name](form({booking_id:booking,version:'2'})),
     {message:mode==='unavailable'||(mode==='no-assignment-rows'&&name==='saveTerms')?'Administration access temporarily unavailable':'REDIRECT:/portals'})
    assert.equal(lookups,1)
    assert.equal(f.queries(),0)
    assert.deepEqual(f.seen,[])
    assert.deepEqual(f.refresh,[])
   }finally{delete globalThis.artistAgreementFixture}
  }
 }
 const f=fixture([row(bookingTable,{id:booking},[['id',booking]])])
 f.user.isAdmin=false
 f.user.realIsAdmin=false
 f.db.rpc=name=>{
  assert.equal(name,'upt_my_portal_assignments')
  return {retry(flag){
   assert.equal(flag,false)
   return {abortSignal(signal){
    assert.equal(signal.aborted,false)
    return Promise.resolve(response([{portal:'administration',role:'administrative_staff',approved:true,revoked_at:null}]))
   }}
  }}
 }
 await execute('original','saveTerms',f,form(),redirect)
 assert.equal(f.seen.length,1)
})

test('Original permanent admin in a preview role must confirm current Administration access before approving',async()=>{
 const f=fixture([row(versions,{id:version,created_by:creator,approved_at:null},[['id',version],['booking_id',booking]]),
  row(versions,{id:version},[['id',version],['booking_id',booking]])])
 f.user.isAdmin=false
 f.db.rpc=name=>{
  assert.equal(name,'upt_my_portal_assignments')
  return {retry:(flag)=>{
   assert.equal(flag,false)
   return {abortSignal:signal=>{assert.equal(signal.aborted,false)
    return Promise.resolve(response([{portal:'administration',role:'administrative_staff',approved:true,revoked_at:null}]))
   }}
  }}
 }
 await execute('original','approveAgreement',f,form(),redirect)
 assert.equal(f.seen.length,1)
 assert.equal(f.refresh.length,1)
})

test('an Administration assignment alone cannot approve an artist agreement',async()=>{
 const f=fixture([])
 f.user.isAdmin=false
 f.user.realIsAdmin=false
 f.db.rpc=()=>assert.fail('Must not look up an agreement or elevated permission')
 globalThis.artistAgreementFixture=f
 try{
  await assert.rejects(actions.approveAgreement(form()),{message:'REDIRECT:/portals'})
  assert.equal(f.queries(),0)
  assert.deepEqual(f.seen,[])
 }finally{delete globalThis.artistAgreementFixture}
})

for(const runtime of ['original','Main']){
 test(runtime+' agreement terms stop before saving when the event scope cannot be confirmed',{timeout:1500},async t=>{
  const started=Promise.withResolvers(),release=Promise.withResolvers()
  const scope={...selection,resolve(signal){started.resolve(signal);return release.promise}}
  const f=fixture([scope])
  t.mock.timers.enable({apis:['setTimeout']})
  try{
   const result=execute(runtime,'saveTerms',f,form({admin_artist_event:event}),null,true)
   const outcome=Promise.allSettled([result])
   const signal=await started.promise
   assert.ok(signal instanceof AbortSignal,'The existing event scope read must be cancellable')
   t.mock.timers.tick(7000)
   assert.equal(signal.aborted,true)
   const [settled]=await outcome
   assert.equal(settled.status,'fulfilled',settled.reason?.stack)
   assert.deepEqual(f.seen,[])
   assert.deepEqual(f.refresh,[])
  }finally{release.resolve(response(null));t.mock.timers.reset()}
 })
}

for(const runtime of ['original','Main']){
 test(runtime+' agreement terms stop waiting for an unconfirmed save without replay',{timeout:1500},async t=>{
  const started=Promise.withResolvers(),release=Promise.withResolvers()
  const pending={...row(bookingTable,{id:booking},[['id',booking]]),
   resolve(signal){started.resolve(signal);return release.promise}}
  const f=fixture([pending])
  t.mock.timers.enable({apis:['setTimeout']})
  try{
   const result=execute(runtime,'saveTerms',f,form(),null,true)
   const outcome=Promise.allSettled([result])
   const signal=await started.promise
   assert.equal(signal.aborted,false)
   t.mock.timers.tick(6000)
   assert.equal(signal.aborted,true)
   const [settled]=await outcome
   assert.equal(settled.status,'fulfilled',settled.reason?.stack)
   release.resolve(response({id:booking}))
   await new Promise(resolve=>setImmediate(resolve))
   assert.equal(f.seen.length,1)
   assert.deepEqual(f.refresh,[])
  }finally{release.resolve(response(null));t.mock.timers.reset()}
 })
}

test('agreement terms treat an invalid signed Administration grant as unavailable in both runtimes',async()=>{
 for(const data of [null,[null],[{portal:'administration',role:'administrative_staff',approved:'yes',revoked_at:null}]]){
  const f=fixture([])
  f.user.isAdmin=false
  f.user.realIsAdmin=false
  const rpc=f.db.rpc
  f.db.rpc=(name,args)=>{
   if(name==='upt_current_session_context')return Promise.resolve(response([{...f.user,role:'staff',is_owner:false}]))
   if(name!=='upt_my_portal_assignments')return rpc(name,args)
   const query={retry(enabled){assert.equal(enabled,false);return query},abortSignal(signal){
    assert.equal(signal.aborted,false)
    return Promise.resolve(response(data))
   }}
   return query
  }
  globalThis.artistAgreementFixture=f
  try{
   await assert.rejects(actions.saveTerms(form()),{message:'Administration access temporarily unavailable'})
  }finally{delete globalThis.artistAgreementFixture}
  const action=source+'#saveTerms',wire=new FormData()
  wire.set('_id',action)
  wire.set('_args',JSON.stringify(encode([form()],wire)))
  const result=await finalAgreementsResponse(new Request(endpoint,{method:'POST',headers:{origin:'https://fixture.invalid'},body:wire}),f.db,action)
  assert.equal(result.status,503)
  assert.equal((await result.json()).code,'agreement_terms_unavailable')
  assert.equal(f.queries(),0)
  assert.deepEqual(f.seen,[])
 }
})

const availableAgency=row(counterparty,{id:agency,name:'Fixture agency',email:recipient})
const scheduledEvent=row('events',{id:event,name:'Fixture event',start_at:date})
const artifact={id:version,booking_id:booking,version_number:3}
const preparation={id:request,agreement_version_id:version,recipient_email:recipient,status:'prepared'}
const selectedVersion=row(versions,{id:version,created_by:creator,approved_at:null},[['id',version],['booking_id',booking]])
const selectedPreparation=row(requests,{id:request,agreement_version_id:version,status:'prepared'},[['id',request]])
const inEvent=row(bookingTable,bookingRow,[['id',booking],['event_id',event]])
for(const [operation,steps,rpc,kind]of [
 ['snapshotAgreement',[selection,inEvent,availableAgency,scheduledEvent,row(versions,{booking_id:booking,version_number:2}),row(versions,artifact)],null,'insert'],
 ['approveAgreement',[selection,selectedVersion,row(versions,{id:version})],null,'update'],
 ['prepareSignature',[selection,row(versions,approved),inEvent,availableAgency,row(requests,preparation)],null,'insert'],
 ['cancelSignaturePreparation',[selection,selectedPreparation,row(versions,{id:version},[['id',version],['booking_id',booking]])],true,'cancel'],
])test('original '+operation+' stays in the Admin event dossier after one confirmed action',async()=>{
 const f=fixture(steps,rpc)
 await execute('original',operation,f,form({admin_artist_event:event}),eventArtistWorkspacePath(event,{view:'agreement',bookingId:booking}))
 assert.equal(f.seen.length,1)
 assert.equal(typeof f.seen[0]==='string'?f.seen[0]:f.seen[0][0],kind)
 assert.equal(f.queries(),steps.length)
 assert.deepEqual(f.refresh,[redirect])
 assert.deepEqual(f.fixtureErrors,[])
})

for(const operation of ['saveTerms','snapshotAgreement','approveAgreement','prepareSignature','cancelSignaturePreparation','refreshSigning']){
 test('original '+operation+' keeps an expired or blocked form out of the contract ledger',async()=>{
  for(const [identity,expected]of [[null,'/login'],[{approved:false},'/portals'],[{approved:true,account_blocked:true},'/portals']]){
   const f=fixture([])
   f.user=identity?{...f.user,...identity}:null
   globalThis.artistAgreementFixture=f
   try{
    await assert.rejects(actions[operation](form({booking_id:booking,version:'2'})),{message:'REDIRECT:'+expected})
    assert.equal(f.queries(),0)
    assert.deepEqual(f.seen,[])
    assert.deepEqual(f.refresh,[])
   }finally{delete globalThis.artistAgreementFixture}
  }
 })
}

for(const [operation,keys]of [
 ['approveAgreement',['id','version_id']],
 ['prepareSignature',['id','version_id']],
 ['cancelSignaturePreparation',['id','request_id']],
 ['refreshSigning',['booking_id','version_id']],
]){
 test('original '+operation+' rejects a cleared selection before reading the agreement',async()=>{
  for(const key of keys){
   const f=fixture([])
   const input=form({booking_id:booking,version:'2'})
   input.delete(key)
   globalThis.artistAgreementFixture=f
   try{
    await assert.rejects(actions[operation](input),{message:'NOT_FOUND'})
    assert.equal(f.queries(),0)
    assert.deepEqual(f.seen,[])
    assert.deepEqual(f.refresh,[])
   }finally{delete globalThis.artistAgreementFixture}
  }
 })
}

test('original snapshots never read parties or write a revision if the selected event changed or closed',async()=>{
 for(const bad of [{...bookingRow,event_id:other},{...bookingRow,status:'cancelled'}]){
  const f=fixture([selection,row(bookingTable,bad,[['id',booking],['event_id',event]])])
  await execute('original','snapshotAgreement',f,form({admin_artist_event:event}))
  assert.equal(f.queries(),2)
  assert.deepEqual(f.seen,[])
  assert.deepEqual(f.refresh,[])
 }
})

test('original signature preparation refuses a revoked or unverifiable version without a write',async()=>{
 const f=fixture([row(versions,approved)])
 f.verify=()=>async expected=>{assert.equal(expected.documentId,version);return false}
 globalThis.artistAgreementFixture=f
 try{
  await assert.rejects(actions.prepareSignature(form()),{message:'Approved agreement version verification failed'})
  assert.equal(f.queries(),1)
  assert.deepEqual(f.seen,[])
 }finally{delete globalThis.artistAgreementFixture}
})

test('original signature preparation does not create a request if the agency contact lookup could not be confirmed',async()=>{
 const f=fixture([row(versions,approved),row(bookingTable,bookingRow),{...availableAgency,error:{code:'57014'}}])
 globalThis.artistAgreementFixture=f
 try{
  await assert.rejects(actions.prepareSignature(form()),{message:'Agency contact lookup failed'})
  assert.equal(f.queries(),3)
  assert.deepEqual(f.seen,[])
  assert.deepEqual(f.refresh,[])
 }finally{delete globalThis.artistAgreementFixture}
})

test('original signed Administration role can work on its dossier but cannot open the Admin event version',async()=>{
 for(const [operation,steps,cancel]of [
  ['snapshotAgreement',[row(bookingTable,bookingRow),availableAgency,scheduledEvent,row(versions,{booking_id:booking,version_number:2}),row(versions,artifact)],null],
  ['prepareSignature',[row(versions,approved),row(bookingTable,bookingRow),availableAgency,row(requests,preparation)],null],
  ['cancelSignaturePreparation',[selectedPreparation,row(versions,{id:version})],true],
 ]){
  const access=f=>{
   f.user.isAdmin=false
   f.user.realIsAdmin=false
   const other=f.db.rpc
   f.db.rpc=(name,args)=>{
    if(name!=='upt_my_portal_assignments')return other(name,args)
    return {retry(flag){
     assert.equal(flag,false)
     return {abortSignal(signal){
      assert.ok(signal instanceof AbortSignal)
      return Promise.resolve(response([{portal:'administration',role:'administrative_staff',approved:true,revoked_at:null}]))
     }}
    }}
   }
   return f
  }
  const inOffice=access(fixture(steps,cancel))
  await execute('original',operation,inOffice,form(),redirect)
  assert.equal(inOffice.seen.length,1)
  assert.deepEqual(inOffice.refresh,[redirect])
  const unassigned=access(fixture([]))
  globalThis.artistAgreementFixture=unassigned
  try{
   await assert.rejects(actions[operation](form({admin_artist_event:event})),{message:'Admin event workspace required'})
   assert.equal(unassigned.queries(),0)
   assert.deepEqual(unassigned.seen,[])
   assert.deepEqual(unassigned.refresh,[])
  }finally{delete globalThis.artistAgreementFixture}
 }
})

test('original contract scope check does not confuse a moved booking with an unavailable agreement',async()=>{
 const f=fixture([row(bookingTable,{id:booking,event_id:other},[['id',booking],['event_id',event]])])
 globalThis.artistAgreementFixture=f
 try{
  await assert.rejects(actions.snapshotAgreement(form({admin_artist_event:event})),{message:'Booking not found in this event'})
  assert.equal(f.queries(),1)
  assert.deepEqual(f.seen,[])
  assert.deepEqual(f.refresh,[])
 }finally{delete globalThis.artistAgreementFixture}
})

const signingLedger='administration_contract_signing_requests'
const envelope='fixture-envelope'
const ledgerRow={document_id:version,document_version:2,envelope_id:envelope,status:'sent'}
const versionScope=[['id',version],['booking_id',booking],['version_number',2]]
const ledgerScope=[['document_type','artist'],['document_id',version],['document_version',2]]
function refreshNative(f,extra={},config={},signal){
 const action=source+'#refreshSigning'
 const wire=new FormData()
 wire.set('_id',action)
 wire.set('_args',JSON.stringify(encode([form({booking_id:booking,version:'2',...extra})],wire)))
 return finalAgreementsResponse(new Request(endpoint,{method:'POST',
  headers:{origin:'https://fixture.invalid'},body:wire,signal,
 }),f.db,action,config)
}
async function unconfirmedStatus(res,status=422,code='action_failed'){
 assert.equal(res.status,status)
 assert.deepEqual(await res.json(),{error:'De actie kon niet worden uitgevoerd. Probeer opnieuw.',code})
}
test('original-suite native signing status does not contact a transport until the approved version, existing envelope and configuration are confirmed',async t=>{
 t.mock.method(globalThis,'fetch',()=>assert.fail('this test must not reach a signing transport'))
 for(const [steps,fields,config,reads] of [
  [[],{version:'1.5'},{},0],
  [[row(versions,null,versionScope)],{},{},1],
  [[row(versions,{id:version},versionScope),row(signingLedger,null,ledgerScope)],{},{},2],
  [[row(versions,{id:version},versionScope),{...row(signingLedger,null,ledgerScope),error:{message:'ledger unavailable'}}],{},{},2],
  [[row(versions,{id:version},versionScope),row(signingLedger,{...ledgerRow,document_version:3},ledgerScope)],{},{},2],
  [[row(versions,{id:version},versionScope),row(signingLedger,ledgerRow,ledgerScope)],{},{},2],
 ]){
  const f=fixture(steps)
  await unconfirmedStatus(await refreshNative(f,fields,config))
  assert.equal(f.queries(),reads)
  assert.deepEqual(f.seen,[])
  assert.deepEqual(f.fixtureErrors,[])
 }
 assert.equal(globalThis.fetch.mock.callCount(),0)
})

test('original-suite native signing refresh shows a read-only reconciliation only for the exact envelope and valid state',async t=>{
 const config={DOCUMENSO_API_KEY:'synthetic-fixture-not-a-key'}
 const payload=JSON.stringify({id:envelope,status:'COMPLETED'})
 const jsonResponse=(body,headers={},status=200)=>new Response(body,{status,headers:{
  'Content-Type':'application/json; charset=utf-8',...headers,
 }})
 const reply=[
  [()=>jsonResponse(payload,{'Content-Length':String(Buffer.byteLength(payload))}),'completed'],
  [()=>jsonResponse(JSON.stringify({id:envelope,status:'PENDING'}),{'Content-Encoding':'gzip','Content-Length':'25'}),'sent'],
  [()=>jsonResponse('<html>Maintenance</html>',{'Content-Type':'text/html'}),null],
  [()=>jsonResponse(payload,{},503),null],
  [()=>jsonResponse(payload,{'Content-Length':'65537'}),null],
  [()=>jsonResponse(payload,{'Content-Length':String(Buffer.byteLength(payload)+1)}),null],
  [()=>jsonResponse(payload,{'Content-Length':String(Buffer.byteLength(payload)-1)}),null],
  [()=>jsonResponse(null),null],
  [()=>jsonResponse(JSON.stringify({id:envelope,status:'PROCESSING'})),null],
  [()=>jsonResponse(JSON.stringify({id:'another-envelope',status:'COMPLETED'})),null],
 ]
 const mock=t.mock.method(globalThis,'fetch',async(url,options)=>{
  assert.equal(url,'https://app.documenso.com/api/v2/envelope/'+envelope)
  assert.equal(options.cache,'no-store')
  return reply[mock.mock.callCount()][0]()
 })
 for(const [,expected] of reply){
  const f=fixture([row(versions,{id:version},versionScope),row(signingLedger,ledgerRow,ledgerScope)])
  const result=await refreshNative(f,{},config)
  if(expected){
   assert.equal(result.status,200)
   const data=await result.json()
   assert.equal(data.refresh,false)
   assert.deepEqual(decode(data.value,new FormData()),{bookingId:booking,versionId:version,version:2,
    state:'sent',remoteState:expected,requiresReconciliation:expected!=='sent'})
  }else await unconfirmedStatus(result)
  assert.equal(f.queries(),2)
  assert.deepEqual(f.seen,[],'refresh never persists a remote change')
  assert.deepEqual(f.fixtureErrors,[])
 }
 assert.equal(mock.mock.callCount(),reply.length)
})

test('native agreement confirms scoped snapshot, approval, preparation and cancellation only inside the selected Admin event dossier',async()=>{
 const context=row(bookingTable,{id:booking,event_id:event},[['id',booking],['event_id',event]])
 const scopedTerms=row(bookingTable,{id:booking},[['id',booking],['updated_at',termsRevision],['event_id',event]])
 const trusted=row(versions,approved,[['id',version],['version_number',2]])
 for(const [operation,steps,cancel,write] of [
  ['saveTerms',[context,scopedTerms],null,'update'],
  ['snapshotAgreement',[context,inEvent,availableAgency,scheduledEvent,
   row(versions,{booking_id:booking,version_number:2},[['booking_id',booking]]),
   row(versions,artifact)],null,'insert'],
  ['approveAgreement',[context,selectedVersion,row(versions,{id:version})],null,'update'],
  ['prepareSignature',[context,row(versions,approved),trusted,inEvent,availableAgency,row(requests,preparation)],null,'insert'],
  ['cancelSignaturePreparation',[context,selectedPreparation,row(versions,{id:version},[['id',version],['booking_id',booking]])],true,'cancel'],
 ]){
  const f=fixture(steps,cancel)
  await execute('Main',operation,f,form({admin_artist_event:event}),eventArtistWorkspacePath(event,{view:'agreement',bookingId:booking}))
  assert.equal(f.seen.length,1,operation)
  assert.equal(typeof f.seen[0]==='string'?f.seen[0]:f.seen[0][0],write)
  assert.equal(f.queries(),steps.length)
  assert.deepEqual(f.fixtureErrors,[])
 }
})

test('native event agreement refuses changed scope and impossible approval evidence before creating an artefact or signature request',async()=>{
 const context=row(bookingTable,{id:booking,event_id:event},[['id',booking],['event_id',event]])
 for(const [operation,steps,options] of [
  ['snapshotAgreement',[row(bookingTable,{id:booking,event_id:other},[['id',booking],['event_id',event]])],{admin_artist_event:event}],
  ['snapshotAgreement',[context,row(bookingTable,{...bookingRow,event_id:other},[['id',booking],['event_id',event]])],{admin_artist_event:event}],
  ['snapshotAgreement',[context,row(bookingTable,{...bookingRow,status:'cancelled'},[['id',booking],['event_id',event]])],{admin_artist_event:event}],
  ['prepareSignature',[row(versions,{...approved,approved_at:'2026-02-31T12:00:00Z'})],{}],
  ['prepareSignature',[row(versions,{...approved,approved_at:'2090-01-03T19:00:00Z'})],{}],
  ['prepareSignature',[row(versions,approved),row(versions,approved),row(bookingTable,bookingRow),
   {...availableAgency,error:{code:'Fixture contact unavailable'}}],{}],
 ]){
  const f=fixture(steps)
  await execute('Main',operation,f,form(options),null,steps.some(step=>step.error))
  assert.equal(f.queries(),steps.length,operation)
  assert.deepEqual(f.seen,[])
  assert.deepEqual(f.refresh,[])
 }
})

test('closing the native signing status dialog drops a late ledger read without contacting a transport',async t=>{
 const started=Promise.withResolvers(),pending=Promise.withResolvers()
 const f=fixture([row(versions,{id:version},versionScope),{
  ...row(signingLedger,null,ledgerScope),
  resolve(signal){started.resolve(signal);return pending.promise},
 }])
 const transport=t.mock.method(globalThis,'fetch',()=>assert.fail('cancelled signing status must not use a transport'))
 const leave=new AbortController()
 const lookup=refreshNative(f,{},{DOCUMENSO_API_KEY:'synthetic-fixture-not-a-key'},leave.signal)
 const signal=await started.promise
 leave.abort()
 const result=await lookup
 assert.equal(signal.aborted,true)
 await unconfirmedStatus(result,503,'signing_status_unavailable')
 pending.resolve(response(ledgerRow))
 await new Promise(resolve=>setImmediate(resolve))
 assert.deepEqual(f.seen,[])
 assert.equal(transport.mock.callCount(),0)
 assert.deepEqual(f.fixtureErrors,[])
})

test('native agreement snapshot rejects a definitive save refusal separately from an unverified new version',async()=>{
 const context=row(bookingTable,{id:booking,event_id:event},[['id',booking],['event_id',event]])
 const prior=row(versions,{booking_id:booking,version_number:2},[['booking_id',booking]])
 const workspace=eventArtistWorkspacePath(event,{view:'agreement',bookingId:booking})
 for(const [reply,expected,unknown] of [
  [{data:null,error:{code:'23505'}},null,false],
  [{data:null,error:{code:'23514'}},null,false],
  [{data:null,error:{code:'PGRST000'}},null,true],
  [{data:artifact},null,true],
  [{data:{...artifact,id:''},error:null},null,true],
  [{data:{...artifact,booking_id:other},error:null},null,true],
  [{data:{...artifact,version_number:'3'},error:null},null,true],
  [()=>{throw new Error('Temporary fixture snapshot write interruption')},null,true],
  [{data:artifact,error:null},workspace,false],
 ]){
  const steps=[context,inEvent,availableAgency,scheduledEvent,prior,
   {...row(versions,null),resolve:()=>typeof reply==='function'?reply():reply}]
  const f=fixture(steps)
  await execute('Main','snapshotAgreement',f,form({admin_artist_event:event}),expected,unknown)
  assert.equal(f.seen.length,1)
  assert.equal(f.queries(),steps.length)
  const [method,table,{booking_id,version_number,snapshot}]=f.seen[0]
  assert.deepEqual([method,table,booking_id,version_number],['insert',versions,booking,3])
  assert.deepEqual([snapshot.agency_email,snapshot.event_name,snapshot.fee_amount],[recipient,'Fixture event',0])
 }
})

test('native version preparation refuses expired approval information, unavailable dossier reads or changed recipient before creating a local draft',async()=>{
 const head=row(versions,approved),trusted=row(versions,approved)
 const valid=[head,trusted,row(bookingTable,bookingRow),availableAgency,row(requests,preparation)]
 for(const [steps,patch] of [
  [[],{recipient_email:' '}],[[],{recipient_email:'not a mailbox'}],
  [[row(versions,{...approved,version_number:0})],{}],
  [[row(versions,{...approved,approved_at:null})],{}],
  [[head,row(versions,{...approved,approved_at:'2026-03-02T11:01:00Z'})],{}],
  [[head,{...trusted,error:{code:'PGRST000'}}],{}],
  [[head,trusted,row(bookingTable,{...bookingRow,status:'cancelled'})],{}],
  [[head,trusted,row(bookingTable,{...bookingRow,agency_contact_id:null})],{}],
  [[head,trusted,{...row(bookingTable,bookingRow),error:{code:'PGRST000'}}],{}],
  [[...valid.slice(0,3),row(counterparty,{id:agency,email:null})],{}],
  [[...valid.slice(0,3),row(counterparty,{id:agency,email:'old-contact@agency.example.invalid'})],{}],
 ]){
  const f=fixture(steps)
  await execute('Main','prepareSignature',f,form(patch),null,steps.some(step=>step.error))
  assert.equal(f.queries(),steps.length)
  assert.deepEqual(f.seen,[])
 }
 const ready=fixture(valid)
 await execute('Main','prepareSignature',ready,form({recipient_email:'  '+recipient.toUpperCase()+' '}),redirect)
 assert.deepEqual(ready.seen,[['insert',requests,{agreement_version_id:version,recipient_email:recipient}]])
})

test('closing a native snapshot during its latest revision lookup prevents a late metadata write',async()=>{
 const view=new AbortController(),started=Promise.withResolvers(),pending=Promise.withResolvers()
 const f=fixture([row(bookingTable,bookingRow),availableAgency,scheduledEvent,
  {...row(versions,null),resolve:signal=>{started.resolve(signal);return pending.promise}}])
 const selected=source+'#snapshotAgreement'
 const wire=new FormData()
 wire.set('_id',selected)
 wire.set('_args',JSON.stringify(encode([form()],wire)))
 const result=finalAgreementsResponse(new Request(endpoint,{method:'POST',headers:{origin:'https://fixture.invalid'},body:wire,signal:view.signal}),f.db,selected)
 const inFlight=await started.promise
 assert.equal(inFlight.aborted,false)
 view.abort()
 try{
  const response=await result
  assert.equal(response.status,503)
  assert.equal((await response.json()).code,'agreement_snapshot_unavailable')
  assert.equal(inFlight.aborted,true)
 }finally{pending.resolve(response({booking_id:booking,version_number:2}))}
 await new Promise(setImmediate)
 assert.deepEqual(f.seen,[])
})

test('native agreement editor does not conflate an interrupted save confirmation with a rejected edit',async()=>{
 const failed={...row(bookingTable,null,[['id',booking],['updated_at',termsRevision]]),error:{code:'PGRST000'}}
 const f=fixture([failed])
 await execute('Main','saveTerms',f,form(),null,true)
 assert.equal(f.seen.length,1)
 assert.deepEqual(f.refresh,[])
})

test('Original agreement editor warns against immediate replay after an uncertain terms save',async()=>{
 const failed={...row(bookingTable,null,[['id',booking],['updated_at',termsRevision]]),error:{code:'PGRST000'}}
 const f=fixture([failed])
 globalThis.artistAgreementFixture=f
 try{
  await assert.rejects(actions.saveTerms(form()),{message:'Agreement terms save was not confirmed; check the current terms before retrying'})
  assert.equal(f.seen.length,1)
  assert.deepEqual(f.refresh,[])
 }finally{delete globalThis.artistAgreementFixture}
})

test('terms rejection stays definitive for a stale revision or signed refusal and an explicit fresh edit still works',async()=>{
 const fresh='2026-03-02T11:00:00.123457+00:00'
 for(const runtime of ['original','Main']){
  for(const error of [null,{code:'23514'}]){
   const f=fixture([{...row(bookingTable,null,[['id',booking],['updated_at',termsRevision]]),error}])
   if(runtime==='original'){
    globalThis.artistAgreementFixture=f
    try{await assert.rejects(actions.saveTerms(form()),{message:'Agreement terms cannot be changed for this booking'})}
    finally{delete globalThis.artistAgreementFixture}
   }else await execute(runtime,'saveTerms',f)
   assert.equal(f.seen.length,1)
   assert.deepEqual(f.refresh,[])
  }
  const f=fixture([row(bookingTable,{id:booking},[['id',booking],['updated_at',fresh]])])
  await execute(runtime,'saveTerms',f,form({terms_revision:fresh,agreement_payment_terms:'Freshly reviewed'}),redirect)
  assert.equal(f.seen[0][2].agreement_payment_terms,'Freshly reviewed')
  assert.equal(f.seen.length,1)
 }
})

test('native approval tells the reviewer when the version lookup was unavailable and safely accepts an explicit fresh retry',async()=>{
 for(const lookup of [
  ()=>response(null,{code:'PGRST000'}),
  ()=>({data:{id:version,created_by:creator,approved_at:null}}),
  ()=>{throw Error('Temporary agreement version read interruption')},
 ]){
  const unavailable=fixture([{...selectedVersion,resolve:lookup}])
  await execute('Main','approveAgreement',unavailable,form(),null,true)
  assert.equal(unavailable.queries(),1)
  assert.deepEqual(unavailable.seen,[],'no version write starts without an acknowledged preflight')
  const recovered=fixture([selectedVersion,row(versions,{id:version},[['id',version],['booking_id',booking]])])
  await execute('Main','approveAgreement',recovered,form(),redirect)
  assert.equal(recovered.queries(),2)
  assert.equal(recovered.seen.length,1)
  assert.deepEqual(recovered.seen[0].slice(0,2),['update',versions])
  assert.equal(recovered.seen[0][2].approved_by,reviewer)
  assert.ok(Number.isFinite(Date.parse(recovered.seen[0][2].approved_at)))
 }
})

test('native approval keeps definitive version/author restrictions separate from a concurrent approval or lost write response',async()=>{
 for(const value of [
  null,{id:other,created_by:creator,approved_at:null},{id:version,created_by:null,approved_at:null},
  {id:version,created_by:reviewer,approved_at:null},{id:version,created_by:creator,approved_at:date},
 ]){
  const blocked=fixture([row(versions,value,selectedVersion.filters)])
  await execute('Main','approveAgreement',blocked)
  assert.deepEqual(blocked.seen,[])
  assert.equal(blocked.queries(),1)
 }
 for(const [reply,unavailable] of [
  [response(null),false],[response(null,{code:'23514'}),false],
  [response({id:other}),true],[{data:{id:version}},true],
 ]){
  const attempted=fixture([selectedVersion,{...row(versions,null,[['id',version],['booking_id',booking]]),resolve:()=>reply}])
  await execute('Main','approveAgreement',attempted,form(),null,unavailable)
  assert.equal(attempted.seen.length,1)
  assert.equal(attempted.queries(),2)
 }
})

test('native signature preparation and cancellation require acknowledged local records at each read before writing',async()=>{
 const plan=[
  {operation:'prepareSignature',reads:[row(versions,approved),row(versions,approved),row(bookingTable,bookingRow),availableAgency],
   save:[row(requests,preparation)],write:'insert'},
  {operation:'cancelSignaturePreparation',reads:[selectedPreparation,row(versions,{id:version},[['id',version],['booking_id',booking]])],
   save:[],rpc:true,write:'cancel'},
 ]
 for(const {operation,reads,save,rpc,write} of plan){
  for(const [index,entry] of reads.entries()){
   for(const unreliable of [{data:entry.data},{data:entry.data,error:false},{data:null,error:{code:'PGRST000'}}]){
    const uncertain=fixture([...reads.slice(0,index),{...entry,resolve:()=>unreliable}])
    await execute('Main',operation,uncertain,form(),null,true)
    assert.equal(uncertain.queries(),index+1)
    assert.deepEqual(uncertain.seen,[],'no draft changes follow an unacknowledged lookup')
   }
  }
  const recovered=fixture([...reads,...save],rpc)
  await execute('Main',operation,recovered,form(),redirect)
  assert.equal(recovered.seen.length,1)
  assert.equal(Array.isArray(recovered.seen[0])?recovered.seen[0][0]:recovered.seen[0],write)
 }
})

test('Original prepare and cancel keep the local signature draft unchanged if any exact dossier read was not acknowledged',async()=>{
 for(const [operation,reads,success,cancel] of [
  ['prepareSignature',[
   [row(versions,approved),'Approved agreement version required'],
   [row(bookingTable,bookingRow),'Booking unavailable'],
   [availableAgency,'Agency contact lookup failed'],
  ],[row(requests,preparation)],undefined],
  ['cancelSignaturePreparation',[
   [selectedPreparation,'Preparation unavailable'],
   [row(versions,{id:version},[['id',version],['booking_id',booking]]),'Preparation version lookup failed'],
  ],[],true],
 ]){
  for(const [index,[step,message]] of reads.entries())for(const receipt of [{data:step.data},{data:step.data,error:false},{data:null,error:{code:'PGRST000'}}]){
   const queue=reads.map(([read],at)=>at===index?{...read,resolve:()=>receipt}:read)
   const f=fixture([...queue,...success],cancel)
   globalThis.artistAgreementFixture=f
   try{await assert.rejects(actions[operation](form()),{message})}
   finally{delete globalThis.artistAgreementFixture}
   assert.equal(f.queries(),index+1)
   assert.deepEqual(f.seen,[])
   assert.deepEqual(f.refresh,[])
   assert.deepEqual(f.fixtureErrors,[])
  }
  const fresh=fixture([...reads.map(([step])=>step),...success],cancel)
  await execute('original',operation,fresh,form(),redirect)
  assert.equal(fresh.seen.length,1)
  assert.deepEqual(fresh.refresh,[redirect])
 }
})

test('Original event dossier terms and approval never write from unacknowledged current context and keep exact supported retries',async()=>{
 const confirmed=eventArtistWorkspacePath(event,{view:'agreement',bookingId:booking})
 const formForScope=()=>form({admin_artist_event:event})
 const savedTerms=row(bookingTable,{id:booking},[['id',booking],['event_id',event],['updated_at',termsRevision]])
 const savedApproval=row(versions,{id:version},[['id',version],['booking_id',booking]])
 for(const [operation,complete] of [
  ['saveTerms',[selection,savedTerms]],['approveAgreement',[selection,selectedVersion,savedApproval]],
 ]){
  for(const [step,value,message] of [
   [0,{data:selection.data},'Agreement unavailable'],
   [0,{data:selection.data,error:false},'Agreement unavailable'],
   [0,{data:null,error:{code:'PGRST000'}},'Agreement unavailable'],
   [0,response(null),'Booking not found in this event'],
   [0,response({id:booking,event_id:other}),'Booking not found in this event'],
   ...(operation==='approveAgreement'?[
    [1,{data:selectedVersion.data},'Agreement unavailable'],
    [1,{data:selectedVersion.data,error:false},'Agreement unavailable'],
    [1,{data:null,error:{code:'PGRST000'}},'Agreement unavailable'],
    [1,response(null),'Approval requires a different authorized user'],
   ]:[]),
  ]){
   const queue=complete.map((read,index)=>index===step?{...read,resolve:()=>value}:read)
   const f=fixture(queue),draft=formForScope(),before=[...draft]
   globalThis.artistAgreementFixture=f
   try{await assert.rejects(actions[operation](draft),{message})}
   finally{delete globalThis.artistAgreementFixture}
   assert.equal(f.queries(),step+1)
   assert.deepEqual([...draft],before)
   assert.deepEqual(f.seen,[])
   assert.deepEqual(f.refresh,[])
   assert.deepEqual(f.fixtureErrors,[])
  }
  const recovered=fixture(complete)
  await execute('original',operation,recovered,formForScope(),confirmed)
  assert.equal(recovered.seen.length,1)
  assert.equal(recovered.seen[0][0],'update')
  assert.deepEqual(recovered.refresh,[redirect])
 }
})

test('native Admin agreement actions distinguish an unacknowledged event dossier from a confirmed missing booking',async()=>{
 const selection=row(bookingTable,{id:booking,event_id:event},[['id',booking],['event_id',event]])
 const variants=[
  ['saveTerms',[row(bookingTable,{id:booking},[['id',booking],['updated_at',termsRevision],['event_id',event]])]],
  ['snapshotAgreement',[inEvent,availableAgency,scheduledEvent,row(versions,{booking_id:booking,version_number:2},[['booking_id',booking]]),row(versions,artifact)]],
  ['approveAgreement',[selectedVersion,row(versions,{id:version})]],
  ['prepareSignature',[row(versions,approved),row(versions,approved,[['id',version],['version_number',2]]),inEvent,availableAgency,row(requests,preparation)]],
  ['cancelSignaturePreparation',[selectedPreparation,row(versions,{id:version},[['id',version],['booking_id',booking]])],true],
 ]
 const workspace=eventArtistWorkspacePath(event,{view:'agreement',bookingId:booking})
 for(const [operation,steps,cancel] of variants){
  const submitted=form({admin_artist_event:event})
  const original=[...submitted]
  for(const resolve of [
   ()=>({data:selection.data}),()=>response(selection.data,false),()=>response(selection.data,''),
   ()=>response(selection.data,{code:'PGRST000'}),()=>Promise.reject(TypeError('Fixture read unavailable')),
  ]){
   const f=fixture([{...selection,resolve}])
   await execute('Main',operation,f,submitted,null,true)
   assert.equal(f.queries(),1,operation)
   assert.deepEqual(f.seen,[],operation)
   assert.deepEqual([...submitted],original,operation)
  }
  for(const data of [null,{id:booking,event_id:other}]){
   const f=fixture([{...selection,data}])
   await execute('Main',operation,f,submitted)
   assert.equal(f.queries(),1,operation)
   assert.deepEqual(f.seen,[],operation)
  }
  const confirmed=fixture([selection,...steps],cancel)
  await execute('Main',operation,confirmed,submitted,workspace)
  assert.equal(confirmed.seen.length,1,operation)
 }
})
