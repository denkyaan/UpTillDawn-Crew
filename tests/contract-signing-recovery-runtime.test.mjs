import test from 'node:test'
import assert from 'node:assert/strict'
import {createHash} from 'node:crypto'
import {registerHooks} from 'node:module'

const loader=registerHooks({resolve(specifier,context,next){
 if(context.parentURL?.includes('/lib/administration/')){
  if(specifier==='server-only')return {url:'data:text/javascript,export {}',shortCircuit:true}
  if(/^\.\/(contract-|documenso)/.test(specifier)&&!specifier.endsWith('.ts'))return next(specifier+'.ts',context)
 }
 return next(specifier,context)
}})
const dir='../lib/administration/'
const {reconcileSigningState,checkContractSigningState}=await import(dir+'contract-signing-status.ts')
const {inspectVerifiedSigningTransition}=await import(dir+'contract-signing-verified-transition.ts')
const {advanceSigningLedger}=await import(dir+'contract-signing-ledger.ts')
const {retryContractSigningSync}=await import(dir+'contract-signing-retry.ts')
const {retrieveAndArchiveSignedContract}=await import(dir+'contract-signed-retrieve.ts')
const {recoverSignedContractArchive}=await import(dir+'contract-signing-recovery.ts')
const {getContractSigningStatus}=await import(dir+'documenso-envelope.ts')
const {inspectContractServiceReadiness}=await import(dir+'contract-service-readiness.ts')
loader.deregister()

const pdf=new TextEncoder().encode('%PDF-1.7\nSynthetic completed agreement\n%%EOF\n')
const envelopeId='recorded-fixture'
const id='11111111-2222-4333-8444-555555555555'
const identity={documentType:'artist',documentId:id,version:3}
const record={...identity,sourceSha256:'c'.repeat(64),state:'sent',envelopeId,signedPdfPath:null}
const completed={...record,state:'completed'}
const pdfPath=`artist/${id}/v3/signed-${createHash('sha256').update(pdf).digest('hex')}.pdf`
const json=(payload,init={})=>new Response(JSON.stringify(payload),{...init,headers:{'content-type':'application/json',...init.headers}})
const pdfResponse=(body=pdf,headers={})=>new Response(body,{headers:{'content-type':'application/pdf',...headers}})
function mockProvider(t,{status='COMPLETED',httpStatus,pdfResult,onRead}={}){
 t.mock.method(globalThis,'fetch',async(input,init)=>{
  const raw=typeof input==='string'?input:input.toString()
  const url=new URL(raw)
  assert.equal(url.origin,'https://signing.example.test')
  assert.equal(init?.method??'GET','GET','fixtures never create or send signatures')
  onRead?.(url.pathname,init)
  if(url.pathname==='/api/health'||url.pathname==='/api/certificate-status')return json({status:'ok'})
  assert.equal(init?.headers.Authorization,'synthetic-token')
  if(url.pathname===`/api/v2/envelope/${envelopeId}`)return httpStatus?.()??json({id:envelopeId,status})
  if(url.pathname===`/api/v2/envelope/download/${envelopeId}`)return pdfResult?.()??pdfResponse()
  assert.fail('Unexpected provider request: '+url.pathname)
 })
 const old=[process.env.DOCUMENSO_BASE_URL,process.env.DOCUMENSO_API_KEY]
 process.env.DOCUMENSO_BASE_URL='https://signing.example.test';process.env.DOCUMENSO_API_KEY='synthetic-token'
 t.after(()=>['DOCUMENSO_BASE_URL','DOCUMENSO_API_KEY'].forEach((key,i)=>old[i]===undefined?delete process.env[key]:process.env[key]=old[i]))
}
function ledger(reads,{transitionOk=true,archiveOk=true}={}){
 const changes=[],files=[]
 return {changes,files,async load(key){assert.deepEqual(key,identity);assert.ok(reads.length);return reads.shift()},
  async transition(change){changes.push(change);return transitionOk},
  async recordSignedPdf(entry){files.push(entry);return archiveOk},
  async attachEnvelope(){assert.fail('an existing envelope must not be reattached')},
 }
}
function storage(initial=[]){
 const objects=new Map(initial),uploads=[]
 return {objects,uploads,client:{storage:{from(bucket){
  assert.equal(bucket,'administration-contracts')
  return {
   async upload(path,bytes,options){assert.equal(options.upsert,false);uploads.push(path);objects.set(path,new Blob([bytes]));return {error:null}},
   async download(path){return {data:objects.get(path)??null,error:null}}
  }
 }}}}
}

test('complete local-vs-remote signature state matrix and read-only transition proposal',async t=>{
 mockProvider(t)
 const tokens={DRAFT:'draft',PENDING:'sent',COMPLETED:'completed',REJECTED:'rejected',CANCELLED:'cancelled'}
 const allowed={draft:Object.keys(tokens),sent:['PENDING','COMPLETED','REJECTED','CANCELLED'],completed:['COMPLETED'],rejected:['REJECTED'],cancelled:['CANCELLED']}
 for(const [local,accepted] of Object.entries(allowed))for(const remote of [...Object.keys(tokens),'UNKNOWN']){
  if(accepted.includes(remote))assert.equal(reconcileSigningState(local,remote),tokens[remote],local+'/'+remote)
  else assert.throws(()=>reconcileSigningState(local,remote),/Unexpected signing state transition/,local+'/'+remote)
 }
 assert.equal(await checkContractSigningState({envelopeId,current:'sent'}),'completed')
 for(const currentState of ['sent','completed']){
  assert.deepEqual(await inspectVerifiedSigningTransition({persistedEnvelopeId:envelopeId,currentState}),
   {envelopeId,previous:currentState,proposed:'completed',changed:currentState==='sent'})
 }
 await assert.rejects(inspectVerifiedSigningTransition({persistedEnvelopeId:'',currentState:'sent'}),/Invalid envelope/)
})

test('signature retry is a conditional transition and never advances a stale or unchanged record',async t=>{
 mockProvider(t)
 const expected={envelopeId,expectedState:'sent',nextState:'completed'}
 const success=ledger([record,record])
 assert.deepEqual(await retryContractSigningSync({record,ledger:success}),{state:'completed',updated:true})
 assert.deepEqual(success.changes,[expected])
 const unchanged=ledger([completed,completed])
 assert.deepEqual(await retryContractSigningSync({record:completed,ledger:unchanged}),{state:'completed',updated:false})
 await advanceSigningLedger({ledger:unchanged,envelopeId,expectedState:'completed',nextState:'completed'})
 assert.deepEqual(unchanged.changes,[])
 for(const [value,reads,pattern] of [
  [{...record,envelopeId:null},[],/has no envelope/],
  [record,[null],/ledger record changed/],
  [record,[completed],/state changed/],
  [record,[record,null],/changed during remote/],
  [record,[record,{...record,signedPdfPath:pdfPath}],/changed during remote/],
  [record,[record,{...record,sourceSha256:'different'}],/changed during remote/],
 ]){
  const fixture=ledger(reads)
  await assert.rejects(retryContractSigningSync({record:value,ledger:fixture}),pattern)
  assert.deepEqual(fixture.changes,[])
 }
 const conflict=ledger([record,record],{transitionOk:false})
 await assert.rejects(retryContractSigningSync({record,ledger:conflict}),/changed concurrently/)
 await assert.rejects(advanceSigningLedger({ledger:conflict,...expected}),/ledger conflict/)
})

test('invalid signature service responses do not turn into a reported state',async t=>{
 let provide
 mockProvider(t,{httpStatus:()=>provide()})
 for(const [factory,pattern] of [
  [()=>json({id:envelopeId,status:['PENDING']}),/Invalid Documenso status/],
 [()=>new Response('',{status:503}),/request failed/],
  [()=>new Response('<html>',{headers:{'content-type':'text/html'}}),/non-JSON/],
  [()=>json({}, {headers:{'content-length':'invalid'}}),/length invalid/],
  [()=>json({}, {headers:{'content-length':'65537'}}),/length invalid/],
  [()=>new Response('x'.repeat(65537),{headers:{'content-type':'application/json'}}),/too large/],
  [()=>new Response('{',{headers:{'content-type':'application/json'}}),/Invalid Documenso JSON/],
  [()=>json({id:'another-envelope',status:'COMPLETED'}),/Invalid Documenso status/],
  [()=>json({id:envelopeId,status:'UNKNOWN'}),/Invalid Documenso status/],
 ]){
  provide=factory
  await assert.rejects(getContractSigningStatus(envelopeId),pattern)
 }
 const r=await inspectContractServiceReadiness()
 assert.equal(r.ready,false,'service availability does not authorize dispatch')
 assert.ok(r.checks.find(c=>c.id==='documenso_reachable').ok)
 assert.equal(r.checks.find(c=>c.id==='dispatch_enabled').ok,false)
 assert.doesNotMatch(JSON.stringify(r),/synthetic-token/)
})

test('signed PDF recovery archives once, checks provenance and keeps concurrent results intact',async t=>{
 let downloads=0
 mockProvider(t,{pdfResult:()=>{downloads++;return pdfResponse()}})
 const archive=storage()
 const base={record:completed,client:archive.client,approvedVersionVerified:true}
 const first=ledger([completed,completed,completed])
 assert.deepEqual(await recoverSignedContractArchive({...base,ledger:first}),{path:pdfPath,recovered:true})
 assert.equal(downloads,1)
 assert.deepEqual(first.files,[{envelopeId,path:pdfPath}])
 assert.deepEqual(archive.uploads,[pdfPath])
 const existing={...completed,signedPdfPath:pdfPath}
 const second=ledger([existing])
 assert.deepEqual(await recoverSignedContractArchive({...base,record:existing,ledger:second}),{path:pdfPath,recovered:false})
 assert.equal(downloads,1)
 assert.deepEqual(second.files,[])
 for(const [overrides,reads,pattern] of [
  [{record},[],/not completed/],
  [{approvedVersionVerified:false},[],/Approved version required/],
  [{},[null],/changed/],
  [{},[completed,null],/Stale signing/],
  [{},[completed,existing],/already recorded/],
 ]){
  const fixture=ledger(reads)
  await assert.rejects(recoverSignedContractArchive({...base,...overrides,ledger:fixture}),pattern)
  assert.deepEqual(fixture.files,[])
 }
 assert.deepEqual(archive.uploads,[pdfPath])
})

test('direct signed-file retrieval checks every incomplete envelope without fetching a PDF or touching storage',async t=>{
 let status
 const reads=[]
 mockProvider(t,{httpStatus:()=>json({id:envelopeId,status}),onRead:path=>reads.push(path)})
 const client={storage:{from(){assert.fail('an incomplete envelope must not access the archive')}}}
 for(const value of ['PENDING','DRAFT','REJECTED','CANCELLED']){
  status=value
  await assert.rejects(retrieveAndArchiveSignedContract({
   ...identity,persistedEnvelopeId:envelopeId,approvedVersionVerified:true,client
  }),/signature not complete/)
 }
 assert.deepEqual(reads,Array(4).fill('/api/v2/envelope/'+envelopeId))
})

test('signed file transport rejects incomplete content before the first archive write',async t=>{
 let deliver
 mockProvider(t,{pdfResult:()=>deliver()})
 const archive=storage()
 const base={...identity,persistedEnvelopeId:envelopeId,approvedVersionVerified:true,client:archive.client}
 await assert.rejects(retrieveAndArchiveSignedContract({...base,approvedVersionVerified:false}),/not verified/)
 for(const [factory,pattern] of [
  [()=>new Response('not PDF'),/retrieval failed/],
  [()=>pdfResponse(pdf,{'content-length':'broken'}),/Invalid signed PDF content length/],
  [()=>pdfResponse(pdf,{'content-length':String(15*1024*1024+1)}),/exceeds size limit/],
  [()=>pdfResponse(pdf.slice(0,4)),/too short/],
  [()=>pdfResponse(new TextEncoder().encode('not a PDF')),/Invalid signed PDF header/],
 ]){
  deliver=factory
  await assert.rejects(retrieveAndArchiveSignedContract(base),pattern)
 }
 assert.deepEqual(archive.uploads,[])
})

test('existing signed archive still needs remote completion and an intact stored PDF',async t=>{
 let observation=()=>json({id:envelopeId,status:'PENDING'})
 const providerReads=[]
 mockProvider(t,{httpStatus:()=>observation(),onRead:path=>providerReads.push(path)})
 const existing={...completed,signedPdfPath:pdfPath}
 const archive=storage()
 let localReads=0
 const realFrom=archive.client.storage.from
 archive.client.storage.from=bucket=>{
  const storage=realFrom(bucket)
  const download=storage.download
  storage.download=path=>{localReads++;return download(path)}
  return storage
 }
 async function reject(pattern){
  const source=ledger([existing])
  await assert.rejects(recoverSignedContractArchive({record:existing,ledger:source,client:archive.client,approvedVersionVerified:true}),pattern)
  assert.deepEqual(source.files,[])
  assert.deepEqual(archive.uploads,[])
 }
 await reject(/Remote signature completion not verified/)
 observation=()=>json({id:'another-envelope',status:'COMPLETED'})
 await reject(/Invalid Documenso status/)
 assert.equal(localReads,0)
 observation=()=>json({id:envelopeId,status:'COMPLETED'})
 archive.objects.set(pdfPath,new Blob(['not a PDF']))
 await reject(/Contract archive PDF invalid or incomplete/)
 archive.objects.set(pdfPath,new Blob(['%PDF-1.7\nthis content does not match the stored reference\n%%EOF\n']))
 await reject(/Contract archive integrity check failed/)
 assert.equal(localReads,2)
 assert.deepEqual(providerReads,Array(4).fill('/api/v2/envelope/'+envelopeId))
})

test('a refused signature status closes the unused provider response body',async t=>{
 let provide
 mockProvider(t,{httpStatus:()=>provide()})
 for(const [status,headers,pattern] of [
  [503,{'content-type':'application/json'},/request failed/],
  [200,{'content-type':'application/json-not-json'},/non-JSON/],
  [200,{'content-type':'text/html'},/non-JSON/],
  [200,{'content-type':'APPLICATION/JSON; charset=utf-8','content-length':'unknown'},/length invalid/],
 ]){
  let cancelled=0,reads=0
  provide=()=>new Response(new ReadableStream({
   pull(){reads++},
   cancel(){cancelled++},
  },{highWaterMark:0}),{status,headers})
  await assert.rejects(getContractSigningStatus(envelopeId),pattern)
  assert.equal(cancelled,1)
  assert.equal(reads,0)
 }
 provide=()=>json({id:envelopeId,status:'PENDING'},{headers:{'content-type':'Application/JSON; charset=UTF-8'}})
 assert.deepEqual(await getContractSigningStatus(envelopeId),{id:envelopeId,status:'PENDING'})
})

test('service readiness identifies only a configured safe renderer without authorizing signing dispatch',async t=>{
 mockProvider(t)
 const old=[process.env.CONTRACT_PDF_RENDER_URL,process.env.CONTRACT_PDF_RENDER_TOKEN]
 process.env.CONTRACT_PDF_RENDER_TOKEN='synthetic-renderer-token'
 t.after(()=>['CONTRACT_PDF_RENDER_URL','CONTRACT_PDF_RENDER_TOKEN'].forEach((key,i)=>old[i]===undefined?delete process.env[key]:process.env[key]=old[i]))
 for(const [url,safe] of [['https://renderer.example.test/pdf',true],['not a URL',false],['http://renderer.example.test/pdf',false],['https://renderer.example.test/pdf?mode=1',false]]){
  process.env.CONTRACT_PDF_RENDER_URL=url
  const report=await inspectContractServiceReadiness()
  assert.equal(report.ready,false)
  assert.equal(report.checks.find(c=>c.id==='pdf_renderer_configured').ok,safe)
  assert.equal(report.checks.find(c=>c.id==='dispatch_enabled').ok,false)
  assert.doesNotMatch(JSON.stringify(report),/synthetic-renderer-token|renderer\.example/)
 }
})

test('signed PDF download stops waiting for partial bytes and never archives an incomplete body',async t=>{
 t.mock.timers.enable({apis:['setTimeout']})
 let reading,stopped=0,stream,providerSignal
 const started=new Promise(resolve=>{reading=resolve})
 mockProvider(t,{onRead:(path,init)=>{if(path.includes('/download/'))providerSignal=init.signal},
  pdfResult:()=>pdfResponse(new ReadableStream({
   start(controller){stream=controller;controller.enqueue(pdf.slice(0,8))},
   pull(){reading()},
   cancel(){stopped++},
  },{highWaterMark:0}))})
 const archive=storage()
 const pending=retrieveAndArchiveSignedContract({...identity,persistedEnvelopeId:envelopeId,approvedVersionVerified:true,client:archive.client})
 await started
 t.mock.timers.tick(29_999)
 assert.equal(providerSignal.aborted,false)
 t.mock.timers.tick(1)
 await assert.rejects(pending,{name:'TimeoutError'})
 assert.equal(providerSignal.aborted,true)
 assert.equal(stopped,1)
 assert.throws(()=>stream.enqueue(pdf))
 assert.deepEqual(archive.uploads,[])
})

test('inaccurate signed PDF size is refused before archive and does not continue reading',async t=>{
 let provide
 mockProvider(t,{pdfResult:()=>provide()})
 const archive=storage()
 const input={...identity,persistedEnvelopeId:envelopeId,approvedVersionVerified:true,client:archive.client}
 let cancelled=0,reads=0
 provide=()=>pdfResponse(new ReadableStream({pull(){reads++},cancel(){cancelled++}},{highWaterMark:0}),{'content-length':'unknown'})
 await assert.rejects(retrieveAndArchiveSignedContract(input),/Invalid signed PDF content length/)
 assert.deepEqual({cancelled,reads},{cancelled:1,reads:0})
 provide=()=>pdfResponse(pdf,{'content-length':String(pdf.length+1)})
 await assert.rejects(retrieveAndArchiveSignedContract(input),/Invalid signed PDF content length/)
 assert.deepEqual(archive.uploads,[])
})

test('decoded signed PDF uses its declared encoded length correctly and archives only after validation',async t=>{
 mockProvider(t,{pdfResult:()=>pdfResponse(pdf,{'content-type':'Application/PDF; charset=binary',
  'content-length':String(pdf.length+10),'content-encoding':'gzip'})})
 const archive=storage()
 const receipt=await retrieveAndArchiveSignedContract({...identity,persistedEnvelopeId:envelopeId,approvedVersionVerified:true,client:archive.client})
 assert.equal(receipt.path,pdfPath)
 assert.deepEqual(archive.uploads,[pdfPath])
})

test('signed archive recovery refuses a malformed stored path before checking provider status',async t=>{
 const reads=[]
 mockProvider(t,{onRead:path=>reads.push(path)})
 const client={storage:{from(){assert.fail('an invalid archive path must not access the archive')}}}
 for(const path of [pdfPath.replace(/\.pdf$/,'.json'),pdfPath.replace('signed-','signed-unknown-'),pdfPath.replace('/v3/','/v4/'),pdfPath.replace('/signed-','/signed-/')]){
  const stored={...completed,signedPdfPath:path}
  const fixture=ledger([stored])
  await assert.rejects(recoverSignedContractArchive({record:stored,ledger:fixture,client,approvedVersionVerified:true}),/Signed PDF path does not match approved version/)
  assert.deepEqual(fixture.files,[])
 }
 assert.deepEqual(reads,[])
})
