import test from 'node:test'
import assert from 'node:assert/strict'
import {registerHooks} from 'node:module'
import {createHash} from 'node:crypto'
import {nativeArtistContractArchive,nativeArtistContractPrint} from '../modern/src/api/native-artist-agreements.ts'

const route=new URL('../app/(app)/portals/administration/modules/artists/[id]/agreement/print/[versionId]/route.ts',import.meta.url).href
const archiveRoute=route.replace('/print/','/archive/')
const archiveServer=new URL('../lib/administration/contract-archive-server.ts',import.meta.url).href
const slot=Symbol.for('upt.artist.contract.print.fixture')
const state='globalThis[Symbol.for("upt.artist.contract.print.fixture")]'
const aliases={'@/lib/actions/auth':'getCurrentUser','@/lib/supabase/crew-server':'createClient'}
const hook=registerHooks({resolve(id,ctx,next){
 if(ctx.parentURL===archiveServer){
  if(id==='server-only')return {url:'data:text/javascript,export%20%7B%7D',shortCircuit:true}
  if(id==='./contract-archive')return next(id+'.ts',ctx)
 }
 if(ctx.parentURL&&[route,archiveRoute].some(url=>decodeURI(ctx.parentURL)===decodeURI(url))){
  if(id==='next/navigation')return next('next/navigation.js',ctx)
  if(aliases[id])return {
   url:'data:text/javascript,'+encodeURIComponent('export const '+aliases[id]+'=(...args)=>'+state+'.'+aliases[id]+'(...args)'),
   shortCircuit:true,
  }
  if(id.startsWith('@/'))return next(new URL('../'+id.slice(2)+'.ts',import.meta.url).href,ctx)
 }
 return next(id,ctx)
}})
const [{GET},{GET:downloadNext}]=await Promise.all([import(route),import(archiveRoute)]).finally(()=>hook.deregister())

const id=n=>'a2000000-0000-4000-8000-'+String(n).padStart(12,'0')
const [bookingId,versionId,otherVersion,actorId]=[1,2,3,4].map(id)
const snapshot={
 agreement_payment_terms:'30 days after event',agreement_cancellation_terms:'Standard cancellation',
 agreement_liability_terms:'Each party responsible',agreement_governing_law:'Belgian law',
 event_name:'Event & Crew',event_start_at:'2025-02-02T18:00:00Z',
 agency_name:'Mock agency',agency_email:'agency@example.test',currency:'EUR',fee_amount:200,
}
const record={id:versionId,version_number:4,snapshot,approved_at:'2025-02-01T10:00:00Z'}
const pdf=Buffer.from('%PDF-1.4\n1 0 obj\n<<>>\nendobj\n%%EOF\n')
const hash=createHash('sha256').update(pdf).digest('hex')
const filePath='artist/'+versionId+'/v4/signed-'+hash+'.pdf'
const archiveRequest=(path=filePath)=>new Request('https://office.fixture.invalid/agreement/archive?path='+encodeURIComponent(path))
const user={id:actorId,approved:true,isAdmin:true}
const delegated={portal:'administration',role:'administrative_staff',approved:true,revoked_at:null}
const getNext=()=>GET(new Request('https://office.fixture.invalid/agreement/print'),{params:Promise.resolve({id:bookingId,versionId})})
const callNext=async(call)=>{try{return await call()}catch(e){if(e.digest==='NEXT_HTTP_ERROR_FALLBACK;404')return new Response(null,{status:404});throw e}}
const readNext=()=>callNext(getNext)
function fixture(t,opts={}){
 const log=[]
 const db={
  storage:{from(bucket){
   assert.equal(bucket,'administration-contracts')
   return {async download(path,options,requestOptions){
    if(requestOptions){assert.deepEqual(options,{});assert.ok(requestOptions.signal instanceof AbortSignal)}
    log.push(['download',path])
    if(opts.storageThrow)throw opts.storageThrow
    return opts.storageResult??{data:new Blob([pdf]),error:null}
   }}
  }},
  rpc(name){
   assert.equal(name,'upt_my_portal_assignments')
   log.push(['assignment'])
   const result={data:Object.hasOwn(opts,'assignment')?opts.assignment:[delegated],error:opts.assignmentError??null}
   return {
    then(resolve,reject){return Promise.resolve(result).then(resolve,reject)},
    retry(enabled){assert.equal(enabled,false);return this},
    abortSignal(signal){assert.ok(signal instanceof AbortSignal);return Promise.resolve(result)},
   }
  },
  from(table){
   assert.equal(table,'admin_artist_agreement_versions')
   const filters=[]
   const query={select(fields){
    assert.ok(['id,version_number,snapshot,approved_at','id,version_number,approved_at'].includes(fields));return query
   },eq(key,value){filters.push([key,value]);return query},
   retry(enabled){assert.equal(enabled,false);return query},
   abortSignal(signal){assert.ok(signal instanceof AbortSignal);opts.observeVersionSignal?.(signal);return query},
   async maybeSingle(){
    log.push(filters)
    if(opts.readVersion)return opts.readVersion()
    return {data:Object.hasOwn(opts,'row')?opts.row:record,error:opts.error??null}
   }}
   return query
  },
 }
 globalThis[slot]={getCurrentUser:async()=>opts.readUser?opts.readUser():opts.user??user,createClient:async()=>db}
 t.after(()=>delete globalThis[slot])
 return {db,log}
}
test('Next and Main Worker print the exact approved contract version with matching digest and no caching',async t=>{
 const f=fixture(t)
 t.mock.method(globalThis,'fetch',()=>assert.fail('provider network forbidden in fixture'))
 const previous=process.env.CONTRACT_ISSUER_EMAIL; process.env.CONTRACT_ISSUER_EMAIL='contracts@example.test'; t.after(()=>{if(previous===undefined)delete process.env.CONTRACT_ISSUER_EMAIL;else process.env.CONTRACT_ISSUER_EMAIL=previous})
 const a=await readNext(),b=await nativeArtistContractPrint(f.db,bookingId,versionId,'contracts@example.test')
 assert.equal(a.status,200);assert.equal(b.status,200)
 for(const response of [a,b]){
  assert.equal(response.headers.get('cache-control'),'private, no-store')
  assert.equal(response.headers.get('content-disposition'),'inline; filename="agreement-4.html"')
  assert.match(response.headers.get('x-contract-sha256'),/^[a-f0-9]{64}$/)
 }
 assert.equal(a.headers.get('x-contract-sha256'),b.headers.get('x-contract-sha256'))
 const original=await a.text(),worker=await b.text()
 assert.equal(original,worker)
 assert.match(original,/Event &amp; Crew/)
 assert.match(original,/Agreed fee: 200 EUR/)
 assert.deepEqual(f.log,Array.from({length:2},()=>[['id',versionId],['booking_id',bookingId]]))
})
for(const [runtime,read] of [['Next',readNext],['Main Worker',f=>nativeArtistContractPrint(f.db,bookingId,versionId)]]){
 test(runtime+' shows temporary contract-read failures as unavailable, not missing',async t=>{
  const f=fixture(t,{row:null,error:{code:'503',message:'unpublished fixture diagnostic'}})
  const response=await read(f)
  assert.equal(response.status,503)
  assert.equal(response.headers.get('cache-control'),'private, no-store')
  assert.doesNotMatch(await response.text(),/unpublished fixture diagnostic/)
 })
 test(runtime+' does not print a different contract version, missing record or draft',async t=>{
  for(const row of [{...record,id:otherVersion},null,{...record,approved_at:null},{...record,approved_at:'not-a-date'}]){
   const f=fixture(t,{row})
   assert.equal((await read(f)).status,404)
  }
  const denied=fixture(t,{row:null,error:{code:'42501'}})
  assert.equal((await read(denied)).status,404)
 })
}
test('Next allows an assigned Administration reader and stops on unavailable assignments',async t=>{
 const allowed=fixture(t,{user:{...user,isAdmin:false}})
 assert.equal((await readNext()).status,200)
 assert.deepEqual(allowed.log,[['assignment'],[['id',versionId],['booking_id',bookingId]]])
 const unavailable=fixture(t,{user:{...user,isAdmin:false},assignmentError:{code:'503'}})
 assert.equal((await readNext()).status,503)
 assert.deepEqual(unavailable.log,[['assignment']])
})

for(const [runtime,read] of [
 ['Next',(_f,r)=>callNext(()=>downloadNext(r,{params:Promise.resolve({id:bookingId,versionId})}))],
 ['Main Worker',(f,r)=>nativeArtistContractArchive(f.db,r,bookingId,versionId)],
]){
 test(runtime+' only downloads the confirmed contract version and distinguishes transient version lookup failures',async t=>{
  const confirmed=fixture(t)
  const response=await read(confirmed,archiveRequest())
  assert.equal(response.status,200)
  assert.equal(response.headers.get('cache-control'),'private, no-store')
  assert.equal(response.headers.get('content-disposition'),'attachment; filename="agreement-4.pdf"')
  assert.deepEqual(Buffer.from(await response.arrayBuffer()),pdf)
  assert.deepEqual(confirmed.log,[[['id',versionId],['booking_id',bookingId]],['download',filePath]])
  for(const [options,status] of [
   [{row:{...record,id:otherVersion}},404],
   [{row:null,error:{code:'42501'}},404],
   [{row:null,error:{code:'503'}},503],
  ]){
   const f=fixture(t,options)
   assert.equal((await read(f,archiveRequest())).status,status)
   assert.deepEqual(f.log,[[['id',versionId],['booking_id',bookingId]]])
  }
 })
}

for(const [runtime,read] of [
 ['Next',(_f,r)=>callNext(()=>downloadNext(r,{params:Promise.resolve({id:bookingId,versionId})}))],
 ['Main Worker',(f,r)=>nativeArtistContractArchive(f.db,r,bookingId,versionId)],
]){
 test(runtime+' shows temporary archive storage failures as unavailable without retrying the download',async t=>{
  for(const options of [
   {storageResult:{data:null,error:{status:503,message:'private storage fixture'}}},
   {storageResult:{data:null,error:{status:429,message:'private storage fixture'}}},
   {storageResult:{data:null,error:null}},
   {storageThrow:new TypeError('private storage fixture')},
  ]){
   const f=fixture(t,options)
   const response=await read(f,archiveRequest())
   assert.equal(response.status,503)
   assert.equal(response.headers.get('cache-control'),'private, no-store')
   assert.doesNotMatch(await response.text(),/private storage fixture/)
   assert.deepEqual(f.log,[[['id',versionId],['booking_id',bookingId]],['download',filePath]])
  }
 })
 test(runtime+' does not expose a stored archive that is missing, denied or invalid',async t=>{
  for(const options of [
   {storageResult:{data:null,error:{status:404}}},
   {storageResult:{data:null,error:{status:403}}},
   {storageResult:{data:null,error:{status:400,statusCode:'NoSuchKey'}}},
   {storageResult:{data:new Blob(['not a PDF']),error:null}},
  ]){
   const f=fixture(t,options)
   const response=await read(f,archiveRequest())
   assert.equal(response.status,404)
  }
 })
}

test('Original prints a historical agreement without inventing a missing fee',async t=>{
 const withoutFee={...snapshot}
 delete withoutFee.fee_amount
 const f=fixture(t,{row:{...record,snapshot:withoutFee}})
 const result=await readNext()
 assert.equal(result.status,200)
 assert.match(await result.text(),/30 days after event/)
 const printed=await (await readNext()).text()
 assert.doesNotMatch(printed,/Agreed fee/)
 assert.deepEqual(f.log,Array.from({length:2},()=>[['id',versionId],['booking_id',bookingId]]))
})

test('Original reports incomplete approved snapshots as missing instead of printing a partial agreement',async t=>{
 const incomplete=[
  null,[], 'old-format export',
  {...snapshot,agreement_payment_terms:undefined},
  {...snapshot,agreement_payment_terms:" \t "},
  {...snapshot,agreement_governing_law:''},
  {...snapshot,agency_email:'pending'},
 ]
 for(const historical of incomplete){
  const f=fixture(t,{row:{...record,snapshot:historical}})
  assert.equal((await readNext()).status,404)
  assert.deepEqual(f.log,[[['id',versionId],['booking_id',bookingId]]])
 }
})

const readOriginalArchive=request=>callNext(()=>downloadNext(request,{params:Promise.resolve({id:bookingId,versionId})}))

test('Original archive distinguishes an unsigned or not-yet-filed agreement from unavailable version metadata',async t=>{
 for(const [row,request,status] of [
  [{...record,approved_at:null},archiveRequest(),404],
  [record,new Request('https://office.fixture.invalid/agreement/archive'),404],
  [{...record,version_number:null},archiveRequest(),503],
 ]){
  const f=fixture(t,{row})
  assert.equal((await readOriginalArchive(request)).status,status)
  assert.deepEqual(f.log,[[['id',versionId],['booking_id',bookingId]]])
 }
})

test('Original delegated archivist can retry an unavailable assignment lookup without contacting storage early',async t=>{
 const viewer={...user,isAdmin:false}
 for(const result of [{assignment:null},{assignmentError:{code:'503'}}]){
  const failed=fixture(t,{user:viewer,...result})
  const response=await readOriginalArchive(archiveRequest())
  assert.equal(response.status,503)
  assert.deepEqual(await response.json(),{error:'access_unavailable'})
  assert.deepEqual(failed.log,[['assignment']])
 }
 const f=fixture(t,{user:viewer})
 assert.deepEqual(Buffer.from(await (await readOriginalArchive(archiveRequest())).arrayBuffer()),pdf)
 assert.deepEqual(f.log,[['assignment'],[['id',versionId],['booking_id',bookingId]],['download',filePath]])
})

test('Original archive cancels the navigation without using a late profile',async t=>{
 const started=Promise.withResolvers(),pending=Promise.withResolvers()
 const f=fixture(t,{readUser(){started.resolve();return pending.promise}})
 const controller=new AbortController()
 const request=new Request(archiveRequest(),{signal:controller.signal})
 const response=readOriginalArchive(request)
 try{
  await started.promise
  controller.abort()
  const result=await response
  assert.equal(result.status,503)
  assert.deepEqual(await result.json(),{error:'access_unavailable'})
 }finally{pending.resolve(user)}
 await new Promise(resolve=>setImmediate(resolve))
 assert.deepEqual(f.log,[])
})

test('Original print releases a cancelled version read and ignores a late approval',async t=>{
 const started=Promise.withResolvers(),pending=Promise.withResolvers()
 let transport
 const f=fixture(t,{
  observeVersionSignal(signal){transport=signal},
  readVersion(){started.resolve();return pending.promise},
 })
 const controller=new AbortController()
 const request=new Request('https://office.fixture.invalid/agreement/print',{signal:controller.signal})
 const result=GET(request,{params:Promise.resolve({id:bookingId,versionId})})
 try{
  await started.promise
  controller.abort()
  const response=await result
  assert.equal(transport.aborted,true)
  assert.equal(response.status,503)
  assert.equal(response.headers.get('x-contract-sha256'),null)
  assert.deepEqual(await response.json(),{error:'contract_read_unavailable'})
 }finally{pending.resolve({data:record,error:null})}
 await new Promise(resolve=>setImmediate(resolve))
 assert.deepEqual(f.log,[[['id',versionId],['booking_id',bookingId]]])
})

test('Original print treats an unconfirmed Administration grant as unavailable, then retries safely',async t=>{
 const viewer={...user,isAdmin:false}
 const uncertain=fixture(t,{user:viewer,assignment:null})
 const response=await readNext()
 assert.equal(response.status,503)
 assert.deepEqual(await response.json(),{error:'access_unavailable'})
 assert.deepEqual(uncertain.log,[['assignment']])
 const confirmed=fixture(t,{user:viewer})
 assert.equal((await readNext()).status,200)
 assert.deepEqual(confirmed.log,[['assignment'],[['id',versionId],['booking_id',bookingId]]])
})

test('Original print does not publish a contract with inconsistent version metadata',async t=>{
 for(const version_number of [null,0,1.5]){
  const f=fixture(t,{row:{...record,version_number}})
  const response=await readNext()
  assert.equal(response.status,503)
  assert.equal(response.headers.get('content-disposition'),null)
  assert.deepEqual(await response.json(),{error:'contract_read_unavailable'})
  assert.deepEqual(f.log,[[['id',versionId],['booking_id',bookingId]]])
 }
})

test('both artist print routes refuse impossible calendar dates in the approved snapshot',async t=>{
 for(const [row,status] of [
  [{...record,snapshot:{...snapshot,event_start_at:'2025-02-29T18:00:00Z'}},404],
  [{...record,approved_at:'2025-04-31T12:00:00+02:00'},404],
  [{...record,snapshot:{...snapshot,event_start_at:'2024-02-29T23:00:00.010001+01:00'}},200],
  [{...record,snapshot:{...snapshot,event_start_at:'2024-02-29'}},200],
 ]){
  const f=fixture(t,{row})
  const replies=await Promise.all([readNext(),nativeArtistContractPrint(f.db,bookingId,versionId)])
  for(const response of replies){
   assert.equal(response.status,status,JSON.stringify(row))
   assert.equal(Boolean(response.headers.get('content-disposition')),status===200)
   if(status!==200)assert.doesNotMatch(await response.text(),/Event &amp; Crew/)
  }
  assert.deepEqual(f.log,Array.from({length:2},()=>[['id',versionId],['booking_id',bookingId]]))
 }
})
