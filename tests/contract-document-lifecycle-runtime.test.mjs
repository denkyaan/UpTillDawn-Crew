import test from 'node:test'
import assert from 'node:assert/strict'
import {createHash} from 'node:crypto'
import {registerHooks} from 'node:module'

const tsImports=registerHooks({resolve(specifier,context,next){
 if(specifier==='server-only'&&context.parentURL?.includes('/lib/administration/'))return {url:'data:text/javascript,export {}',shortCircuit:true}
 if(specifier.startsWith('./contract-')&&!specifier.endsWith('.ts')&&context.parentURL?.includes('/lib/administration/')){
  return next(specifier+'.ts',context)
 }
 return next(specifier,context)
}})
const {buildContractDocument}=await import('../lib/administration/contract-document.ts')
const {canonicalContractBytes,contractSha256}=await import('../lib/administration/contract-integrity.ts')
const {buildContractPdfManifest,encodeContractPdfManifest}=await import('../lib/administration/contract-pdf-manifest.ts')
const {contractArchivePath,isContractArchivePath}=await import('../lib/administration/contract-archive.ts')
const {checkContractDispatchReadiness}=await import('../lib/administration/contract-dispatch-readiness.ts')
const {generateAndArchiveContract}=await import('../lib/administration/contract-generation-pipeline.ts')
const {createApprovedArtistVersionVerifier,generateAndArchiveApprovedArtistContract}=await import('../lib/administration/contract-approval-verifier.ts')
const {verifyArchivedContractPdf}=await import('../lib/administration/contract-archive-verify.ts')
const {downloadContractArchive,uploadContractArchive}=await import('../lib/administration/contract-archive-server.ts')
const {ContractArchiveReadUnavailable}=await import('../lib/administration/contract-archive.ts')
tsImports.deregister()

const id='11111111-2222-4333-8444-555555555555'
const pdf=new TextEncoder().encode('%PDF-1.7\nSynthetic fixture\n%%EOF\n')
const hash=bytes=>createHash('sha256').update(bytes).digest('hex')
const input={
 documentId:id,documentType:'artist',version:3,eventName:'  Test   avond ',eventDate:'2026-01-03',
 issuer:{name:' Test   Crew ',email:'CREW@EXAMPLE.TEST',country:' BE '},
 recipient:{name:' Test artiest ',email:'ARTIST@EXAMPLE.TEST'},
 terms:{Timing:' Start   22.00 ',Fee:' 500 EUR '},approvedAt:'2026-01-01T10:00:00Z',
}

test('approved contract yields an immutable manifest and a version-matched private archive name',async()=>{
 for(const type of ['artist','staff']){
  const document=buildContractDocument({...input,documentType:type})
  const same=buildContractDocument({...input,documentType:type,terms:{Fee:'500 EUR',Timing:'Start 22.00'}})
  assert.equal(document.reference,`${type}-${id}-v3`)
  assert.equal(document.title,type==='artist'?'Artist performance agreement':'Staff engagement agreement')
  assert.deepEqual(document.event,{name:'Test avond',date:'2026-01-03'})
  assert.deepEqual(document.parties,{
   issuer:{name:'Test Crew',email:'crew@example.test',country:'BE'},
   recipient:{name:'Test artiest',email:'artist@example.test',country:null},
  })
  assert.deepEqual(document.clauses,[{heading:'Fee',body:'500 EUR'},{heading:'Timing',body:'Start 22.00'}])
  const sourceSha256=await contractSha256(document)
  const pdfSha256=hash(pdf)
  assert.equal(sourceSha256,hash(canonicalContractBytes(document)))
  assert.equal(await contractSha256(same),sourceSha256)
  assert.notEqual(await contractSha256({...document,event:{...document.event,date:'2026-01-04'}}),sourceSha256)
  const manifest=await buildContractPdfManifest(document,pdf)
  assert.deepEqual(manifest,{schemaVersion:1,reference:document.reference,sourceSha256,pdfSha256,pdfSize:pdf.length,approvedAt:input.approvedAt})
  assert.deepEqual(JSON.parse(new TextDecoder().decode(encodeContractPdfManifest(manifest))),manifest)
  const version={documentType:type,documentId:id,version:3}
  for(const [kind,digest,extension] of [['draft',pdfSha256,'pdf'],['signed',pdfSha256,'pdf'],['evidence',sourceSha256,'json']]){
   const path=contractArchivePath({...version,kind,sha256:digest})
   assert.equal(path,`${type}/${id}/v3/${kind}-${digest}.${extension}`)
   assert.ok(isContractArchivePath(path))
   assert.equal(isContractArchivePath(path+'.tmp'),false)
  }
  const record={...version,state:'draft',signedPdfPath:null,sourceSha256,envelopeId:'existing-envelope'}
  assert.deepEqual(await checkContractDispatchReadiness({document,record,pdf,recipientEmail:' ARTIST@Example.Test '}),{ready:true,blockers:[]})
 }
})

for(const [label,overrides,pattern] of [
 ['ID',{documentId:'bad'},/Invalid contract ID/],
 ['version',{version:0},/Invalid contract version/],
 ['approval date',{approvedAt:''},/Invalid contract dates/],
 ['event date',{eventDate:'yesterday'},/Invalid contract dates/],
 ['future approval',{approvedAt:'2099-01-01'},/approval cannot be in the future/],
 ['party email',{recipient:{...input.recipient,email:'invalid'}},/Invalid contract party email/],
 ['empty clauses',{terms:{}},/Contract clauses required/],
 ['blank event',{eventName:'  '},/Invalid contract field/],
 ['oversized event',{eventName:'a'.repeat(241)},/Invalid contract field/],
])test('contract document rejects '+label,()=>assert.throws(()=>buildContractDocument({...input,...overrides}),pattern))

test('dispatch readiness rejects each incompatible proof without sending anything',async()=>{
 const document=buildContractDocument(input)
 const record={documentType:'artist',documentId:id,version:3,state:'draft',signedPdfPath:null,
  sourceSha256:await contractSha256(document),envelopeId:'existing-envelope'}
 const base={document,record,pdf,recipientEmail:'artist@example.test'}
 for(const [changes,blockers] of [
  [{record:{...record,version:2}},['identity']],
  [{document:{...document,approvedAt:'2099-01-01'}},['approval','digest']],
  [{document:{...document,approvedAt:'invalid'}},['approval','digest']],
  [{record:{...record,sourceSha256:'0'.repeat(64)}},['digest']],
  [{recipientEmail:'other@example.test'},['recipient']],
  [{recipientEmail:'not-an-email'},['recipient']],
  [{record:{...record,envelopeId:'invalid id'}},['envelope']],
  [{record:{...record,state:'completed'}},['state']],
  [{record:{...record,signedPdfPath:'already recorded'}},['state']],
  [{pdf:null},['pdf']],
  [{pdf:new Uint8Array(4)},['pdf']],
  [{pdf:new Uint8Array(15*1024*1024+1)},['pdf']],
  [{pdf:new Uint8Array(5)},['pdf']],
  [{record:null},['identity','digest','envelope','state']],
 ])assert.deepEqual(await checkContractDispatchReadiness({...base,...changes}),{ready:false,blockers})
})

test('incomplete or inconsistent archive artifacts cannot produce a validation manifest',async()=>{
 const document=buildContractDocument(input)
 for(const [bytes,pattern] of [
  [new Uint8Array(),/Invalid contract PDF size/],
  [new Uint8Array(15*1024*1024+1),/Invalid contract PDF size/],
  [new TextEncoder().encode('HTML\n%%EOF'),/Invalid contract PDF header/],
  [pdf.slice(0,-6),/Incomplete contract PDF/],
 ])await assert.rejects(buildContractPdfManifest(document,bytes),pattern)
 await assert.rejects(buildContractPdfManifest({...document,status:'sent'},pdf),/approval invalid/)
 await assert.rejects(buildContractPdfManifest({...document,approvedAt:'invalid'},pdf),/approval invalid/)
 const base={documentType:'artist',documentId:id,version:3,kind:'draft',sha256:hash(pdf)}
 for(const [change,pattern] of [
  [{documentId:'bad'},/document ID/], [{version:0},/version/],
  [{sha256:'bad'},/digest/], [{kind:'other'},/category/], [{documentType:'other'},/category/],
 ])assert.throws(()=>contractArchivePath({...base,...change}),pattern)
 for(const path of [id,`other/${id}/v3/draft-${hash(pdf)}.pdf`,`artist/${id}/v0/draft-${hash(pdf)}.pdf`,
  `artist/${id}/v9007199254740992/draft-${hash(pdf)}.pdf`,`artist/bad/v3/draft-${hash(pdf)}.pdf`]){
  assert.equal(isContractArchivePath(path),false)
 }
})

function fixtureArchive(){
 const blobs=new Map(), operations=[]
 const client={storage:{from(bucket){
  assert.equal(bucket,'administration-contracts')
  return {
   async upload(path,bytes,options){
    assert.equal(options.upsert,false)
    assert.equal(options.cacheControl,'0')
    assert.equal(options.contentType,path.endsWith('.json')?'application/json':'application/pdf')
    operations.push(['upload',path])
    if(blobs.has(path))return {error:'already archived'}
    blobs.set(path,new Blob([bytes]))
    return {error:null}
   },
   async download(path){
    operations.push(['download',path])
    return {data:blobs.get(path)??null,error:null}
   },
  }
 }}}
 return {client,blobs,operations}
}

test('PDF generation checks approval again after rendering and before the first write',async()=>{
 const document=buildContractDocument(input)
 const {client,operations}=fixtureArchive()
 const base={document,client,documentType:'artist',documentId:id,version:3}
 let approvals=0,renders=0
 const render=async()=>{renders++;return pdf}
 await assert.rejects(generateAndArchiveContract({...base,renderer:render}),/Trusted approval verification required/)
 await assert.rejects(generateAndArchiveContract({...base,renderer:render,assertApprovedVersion:async()=>false}),/not verified/)
 assert.equal(renders,0)
 await assert.rejects(generateAndArchiveContract({...base,assertApprovedVersion:async()=>true,renderer:async()=>'<html>'}),/invalid output/)
 await assert.rejects(generateAndArchiveContract({...base,renderer:render,assertApprovedVersion:async()=>++approvals===1}),/changed during rendering/)
 assert.equal(approvals,2)
 assert.equal(renders,1)
 assert.deepEqual(operations,[])
})

test('verified archive round-trip is idempotent and rejects a missing or corrupted PDF',async()=>{
 const document=buildContractDocument(input)
 const {client,operations,blobs}=fixtureArchive()
 const order=[]
 const base={document,client,documentType:'artist',documentId:id,version:3,
  assertApprovedVersion:async identity=>{
   assert.deepEqual(identity,{documentType:'artist',documentId:id,version:3,approvedAt:input.approvedAt})
   order.push('approved')
   return true
  },
  renderer:async html=>{
   assert.ok(html.includes(document.title))
   assert.ok(html.includes('Not yet signed.'))
   order.push('render')
   return pdf
  },
 }
 const archived=await generateAndArchiveContract(base)
 assert.deepEqual(order,['approved','render','approved'])
 assert.deepEqual(operations.filter(([op])=>op==='upload').map(([,path])=>path),[archived.pdfPath,archived.manifestPath])
 assert.equal(archived.pdfSha256,hash(pdf))
 assert.equal(blobs.size,2)
 assert.deepEqual(await generateAndArchiveContract(base),archived)
 assert.equal(blobs.size,2)
 const verify=(changes={})=>verifyArchivedContractPdf({document,client,...archived,...changes})
 await assert.rejects(verify({manifestPath:archived.pdfPath}),/Invalid archive file types/)
 await assert.rejects(verify({document:{...document,reference:document.reference.replace('v3','v4')}}),/version mismatch/)
 blobs.delete(archived.pdfPath)
 await assert.rejects(verify(),/download failed/)
 blobs.set(archived.pdfPath,new Blob([new TextEncoder().encode('%PDF-1.7\nIncorrect fixture\n%%EOF\n')]))
 await assert.rejects(verify(),/integrity check failed/)
 blobs.set(archived.pdfPath,new Blob([pdf.slice(0,-6)]))
 await assert.rejects(verify(),/PDF invalid or incomplete/)
 // Storage can return a complete record with a manifest for another
 // contract; verification must still bind the metadata to this draft.
 blobs.set(archived.pdfPath,new Blob([pdf]))
 const parsed=JSON.parse(await blobs.get(archived.manifestPath).text())
 const wrongManifest=new TextEncoder().encode(JSON.stringify({...parsed,reference:parsed.reference.replace('v3','v4')}))
 const manifestPath=archived.manifestPath.replace(/evidence-[0-9a-f]{64}\.json$/,'evidence-'+hash(wrongManifest)+'.json')
 assert.notEqual(manifestPath,archived.manifestPath)
 blobs.set(manifestPath,new Blob([wrongManifest]))
 await assert.rejects(verify({manifestPath}),/manifest mismatch/)
 assert.deepEqual((await verify()).pdf,pdf)

})

function fixtureArtistApproval(calls,replies){
 return {from(table){
  assert.equal(table,'admin_artist_agreement_versions')
  const query={
   select(columns){assert.equal(columns,'id,version_number,approved_at');return query},
   eq(key,value){calls.push([key,value]);return query},
   async maybeSingle(){return replies.shift()},
  }
  return query
 }}
}

test('artist archive entry checks persisted approval twice and verifies both stored files',async()=>{
 const document=buildContractDocument(input)
 const {client,operations}=fixtureArchive()
 const calls=[]
 const approval={data:{id,version_number:3,approved_at:input.approvedAt},error:null}
 const result=await generateAndArchiveApprovedArtistContract({
  document,documentId:id,version:3,renderer:async()=>pdf,storageClient:client,
  approvalClient:fixtureArtistApproval(calls,[approval,approval]),
 })
 assert.deepEqual(calls,[['id',id],['version_number',3],['id',id],['version_number',3]])
 assert.deepEqual(operations,[
  ['upload',result.pdfPath],['upload',result.manifestPath],
  ['download',result.pdfPath],['download',result.manifestPath],
 ])
})

test('artist archive entry never renders on a mismatched persisted version',async()=>{
 const {client,operations}=fixtureArchive()
 let renders=0
 const approval={data:{id,version_number:4,approved_at:input.approvedAt},error:null}
 await assert.rejects(generateAndArchiveApprovedArtistContract({
  document:buildContractDocument(input),documentId:id,version:3,renderer:async()=>{renders++;return pdf},
  storageClient:client,approvalClient:fixtureArtistApproval([],[approval]),
 }),/Approved contract version not verified/)
 assert.equal(renders,0)
 assert.deepEqual(operations,[])
})

test('artist archive entry leaves storage untouched when persisted approval changes during rendering',async()=>{
 const {client,operations}=fixtureArchive()
 const approval={data:{id,version_number:3,approved_at:input.approvedAt},error:null}
 const removed={data:{...approval.data,approved_at:null},error:null}
 await assert.rejects(generateAndArchiveApprovedArtistContract({
  document:buildContractDocument(input),documentId:id,version:3,renderer:async()=>pdf,
  storageClient:client,approvalClient:fixtureArtistApproval([],[approval,removed]),
 }),/Contract approval changed during rendering/)
 assert.deepEqual(operations,[])
})

test('artist archive entry never confirms an upload that cannot be read back',async()=>{
 const document=buildContractDocument(input)
 const uploads=[]
 const storageClient={storage:{from(){return {
  async upload(path){uploads.push(path);return {error:null}},
  async download(){return {data:null,error:null}},
 }}}}
 const approval={data:{id,version_number:3,approved_at:input.approvedAt},error:null}
 await assert.rejects(generateAndArchiveApprovedArtistContract({
  document,documentId:id,version:3,renderer:async()=>pdf,storageClient,
  approvalClient:fixtureArtistApproval([],[approval,approval]),
 }),/Contract archive download failed/)
 assert.equal(uploads.length,2)
})

test('an incomplete draft-upload receipt blocks the evidence write unless the draft is verified',async()=>{
 const document=buildContractDocument(input)
 const draftPath=contractArchivePath({documentType:'artist',documentId:id,version:3,kind:'draft',sha256:hash(pdf)})
 for(const draftReceipt of [{data:{path:draftPath}},{error:false},{error:0},{error:''},null]){
  const operations=[],blobs=new Map()
  const client={storage:{from(){return {
   async upload(path,bytes){
    operations.push(['upload',path])
    if(path===draftPath)return draftReceipt
    blobs.set(path,new Blob([bytes]))
    return {error:null}
   },
   async download(path){operations.push(['download',path]);return {data:blobs.get(path)??null,error:null}},
  }}}}
  const generate=()=>generateAndArchiveContract({document,client,documentType:'artist',documentId:id,version:3,
   renderer:async()=>pdf,assertApprovedVersion:async()=>true})
  await assert.rejects(generate(),/Contract archive upload failed/)
  assert.deepEqual(operations,[['upload',draftPath],['download',draftPath]])
  operations.length=0
  blobs.set(draftPath,new Blob([pdf]))
  const archived=await generate()
  assert.deepEqual(operations,[['upload',draftPath],['download',draftPath],['upload',archived.manifestPath],
   ['download',draftPath],['download',archived.manifestPath]])
 }
})

test('contract downloads require explicit confirmation before consuming the body',async()=>{
 const path=contractArchivePath({documentType:'artist',documentId:id,version:3,kind:'draft',sha256:hash(pdf)})
 let bodies=0
 const data={size:pdf.byteLength,async arrayBuffer(){bodies++;return pdf.buffer}}
 for(const receipt of [{data},{data,error:false},{data,error:0},{data,error:''}]){
  const client={storage:{from(){return {async download(){return receipt}}}}}
  await assert.rejects(downloadContractArchive(path,client),ContractArchiveReadUnavailable)
 }
 assert.equal(bodies,0)
 const client={storage:{from(){return {async download(){return {data,error:null}}}}}}
 assert.deepEqual(await downloadContractArchive(path,client),pdf)
 assert.equal(bodies,1)
})

test('signed artist-version confirmation uses the provided cancellation signal without retry',async()=>{
 const documentId='00000000-0000-4000-8000-000000000221'
 const identity={documentId,documentType:'artist',version:2,approvedAt:'2026-03-02T11:00:00Z'}
 const signal=new AbortController()
 const started=Promise.withResolvers(),receipt=Promise.withResolvers()
 let fallback=0
 const client={from(table){
  assert.equal(table,'admin_artist_agreement_versions')
  const q={select:()=>q,eq:()=>q,maybeSingle(){fallback++;assert.fail('Unbounded read used')},retry(enabled){
   assert.equal(enabled,false)
   return {abortSignal:actual=>{
    assert.equal(actual,signal.signal)
    return {maybeSingle(){started.resolve();return receipt.promise}}
   }}
  }}
  return q
 }}
 const work=createApprovedArtistVersionVerifier(client,signal.signal)(identity)
 const observation=assert.rejects(work,{name:'AbortError'})
 await started.promise
 signal.abort()
 receipt.resolve({data:{id:documentId,version_number:identity.version,approved_at:identity.approvedAt},error:null})
 await observation
 assert.equal(fallback,0)
 const unknown={from:()=>({select:()=>({eq:()=>({eq:()=>({maybeSingle:()=>assert.fail('Unexpected fallback')})})})})}
 assert.equal(await createApprovedArtistVersionVerifier(unknown,new AbortController().signal)(identity),false)
})

test('artist approval comparison preserves PostgreSQL microseconds and normalizes equivalent time zones',async()=>{
 const input={documentId:id,documentType:'artist',version:3,approvedAt:'2026-01-01T10:00:00.123456Z'}
 const fixture=stored=>({from:()=>({select:()=>({eq:()=>({eq:()=>({
  maybeSingle:async()=>({data:{id,version_number:3,approved_at:stored},error:null}),
 })})})})})
 assert.equal(await createApprovedArtistVersionVerifier(fixture('2026-01-01T11:00:00.123456+01:00'))(input),true)
 assert.equal(await createApprovedArtistVersionVerifier(fixture('2026-01-01T11:00:00.123457+01:00'))(input),false)
 for(const value of ['2026-02-31T12:15:00Z','2026-01-01T24:00:00Z','2026-01-03']){
  assert.equal(await createApprovedArtistVersionVerifier(fixture(value))({...input,approvedAt:value}),false)
 }
})

test('archive verification stops after a stalled download and never starts the evidence read',async t=>{
 t.mock.timers.enable({apis:['setTimeout']})
 const document=buildContractDocument(input)
 const proof=await buildContractPdfManifest(document,pdf)
 const manifest=encodeContractPdfManifest(proof)
 const scope={documentType:'artist',documentId:id,version:3}
 const pdfPath=contractArchivePath({...scope,kind:'draft',sha256:hash(pdf)})
 const manifestPath=contractArchivePath({...scope,kind:'evidence',sha256:hash(manifest)})
 const wait=Promise.withResolvers(),started=Promise.withResolvers(),reads=[]
 const client={storage:{from(){return {download(path,_options,parameters){
  reads.push(path);started.resolve(parameters?.signal);return wait.promise
 }}}}}
 const verification=verifyArchivedContractPdf({document,pdfPath,manifestPath,client})
 const outcome=verification.then(()=>null,error=>error)
 const signal=await started.promise
 t.mock.timers.tick(20_000)
 const result=await Promise.race([outcome,new Promise(resolve=>setImmediate(()=>resolve('still waiting')))])
 assert.ok(result instanceof ContractArchiveReadUnavailable)
 assert.equal(signal.aborted,true)
 wait.resolve({data:new Blob([pdf]),error:null})
 await new Promise(resolve=>setImmediate(resolve))
 assert.deepEqual(reads,[pdfPath])
})

test('leaving the contract archive cancels its pending body read and does not report a corrupt document',async()=>{
 const path=contractArchivePath({documentType:'artist',documentId:id,version:3,kind:'draft',sha256:hash(pdf)})
 const parent=new AbortController()
 const started=Promise.withResolvers(),body=Promise.withResolvers()
 let signal
 const client={storage:{from(){return {download(_path,_options,parameters){
  signal=parameters?.signal
  return Promise.resolve({data:{size:pdf.byteLength,arrayBuffer(){started.resolve();return body.promise}},error:null})
 }}}}}
 const download=downloadContractArchive(path,client,parent.signal)
 const outcome=download.then(()=>null,error=>error)
 await started.promise
 parent.abort()
 const result=await Promise.race([outcome,new Promise(resolve=>setImmediate(()=>resolve('still waiting')))])
 assert.ok(result instanceof ContractArchiveReadUnavailable)
 assert.equal(signal.aborted,true)
 body.resolve(pdf.buffer)
})

test('an unconfirmed archive upload stops waiting without overwriting or attempting a late read-back',async t=>{
 t.mock.timers.enable({apis:['setTimeout']})
 const held=Promise.withResolvers(),started=Promise.withResolvers(),calls=[]
 const client={storage:{from(){return {
  upload(path,_bytes,options){calls.push(['upload',path,options.upsert]);started.resolve();return held.promise},
  download(path){calls.push(['download',path]);return Promise.resolve({data:new Blob([pdf]),error:null})},
 }}}}
 const upload=uploadContractArchive({documentType:'artist',documentId:id,version:3,kind:'draft',bytes:pdf,client})
 const outcome=upload.then(()=>null,error=>error)
 await started.promise
 t.mock.timers.tick(30_000)
 const result=await Promise.race([outcome,new Promise(resolve=>setImmediate(()=>resolve('still waiting')))])
 assert.match(result.message??String(result),/archive upload failed/)
 held.resolve({error:{message:'unconfirmed fixture'}})
 await new Promise(resolve=>setImmediate(resolve))
 assert.deepEqual(calls,[['upload',contractArchivePath({documentType:'artist',documentId:id,version:3,kind:'draft',sha256:hash(pdf)}),false]])
})

test('contract archive rejects an empty or oversized object before making a second byte copy',async()=>{
 const path=contractArchivePath({documentType:'artist',documentId:id,version:3,kind:'draft',sha256:hash(pdf)})
 for(const size of [0,15*1024*1024+1]){
  let bodyReads=0
  const client={storage:{from(){return {async download(){
   return {data:{size,async arrayBuffer(){bodyReads++;return pdf.buffer}},error:null}
  }}}}}
  await assert.rejects(downloadContractArchive(path,client),/Contract archive file size invalid/)
  assert.equal(bodyReads,0)
 }
})

test('contract archive refuses a truncated read even if the remaining bytes still look like the valid PDF',async()=>{
 const path=contractArchivePath({documentType:'artist',documentId:id,version:3,kind:'draft',sha256:hash(pdf)})
 const client={storage:{from(){return {async download(){
  return {data:{size:pdf.byteLength+1,async arrayBuffer(){return pdf.buffer}},error:null}
 }}}}}
 await assert.rejects(downloadContractArchive(path,client),/Contract archive file size invalid/)
})
