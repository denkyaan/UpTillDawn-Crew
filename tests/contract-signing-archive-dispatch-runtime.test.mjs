import assert from 'node:assert/strict'
import test from 'node:test'
import {registerHooks} from 'node:module'
import {createHash} from 'node:crypto'

const base=new URL('../lib/administration/',import.meta.url)
const route=new URL('contract-signing-archive-dispatch.ts',base).href
const manifestModule=new URL('contract-pdf-manifest.ts',base).href
const inline=source=>'data:text/javascript,'+encodeURIComponent(source)
const hook=registerHooks({resolve(id,ctx,next){
 if(ctx.parentURL?.startsWith(base.href)){
  if(id==='server-only')return {shortCircuit:true,url:inline('export {}')}
  if(id==='./contract-archive-server')return {shortCircuit:true,url:inline('export const downloadContractArchive=(path,client)=>client.download(path)')}
  if(ctx.parentURL===route&&id==='./contract-signing-dispatch')return {shortCircuit:true,url:inline('export const dispatchApprovedSigningEnvelope=input=>globalThis.__fixtureArchiveDispatch(input)')}
  if(id.startsWith('.')&&!id.endsWith('.ts'))return next(new URL(id+'.ts',ctx.parentURL).href,ctx)
 }
 return next(id,ctx)
}})
const {dispatchArchivedApprovedContract:dispatch}=await import(route)
const {buildContractPdfManifest,encodeContractPdfManifest}=await import(manifestModule)
hook.deregister()
const documentId='01234567-89ab-4cde-89ab-0123456789ab'
const prefix='artist/'+documentId+'/v2/'
const document={
 schemaVersion:1,reference:'artist-'+documentId+'-v2',title:'Synthetic agreement',
 parties:{issuer:{name:'Fixture organiser',email:'organiser@example.test'},recipient:{name:'Fixture artist',email:'artist@example.test'}},
 event:{name:'Synthetic event',date:'2026-01-01'},clauses:[{heading:'Tests',body:'No deliverable is sent.'}],
 approvedAt:'2025-01-01T00:00:00.000Z',status:'draft_for_signature',
}
const verifiedPdf=new TextEncoder().encode('%PDF-1.7\nFixture version\n%%EOF\n')
const replacement=new TextEncoder().encode('%PDF-1.7\nOther version\n%%EOF\n')
const manifest=await buildContractPdfManifest(document,verifiedPdf)
const evidence=encodeContractPdfManifest(manifest)
const sha=bytes=>createHash('sha256').update(bytes).digest('hex')
const pdfPath=prefix+'draft-'+manifest.pdfSha256+'.pdf'
const manifestPath=prefix+'evidence-'+sha(evidence)+'.json'
const record={documentType:'artist',documentId,version:2,sourceSha256:manifest.sourceSha256,state:'draft'}

function fixture(t,{latest=record,pdf=verifiedPdf,evidenceBytes=evidence}={}){
 const calls=[], handoff=[]
 t.mock.method(globalThis,'fetch',()=>{throw Error('Network forbidden in this fixture')})
 globalThis.__fixtureArchiveDispatch=input=>{handoff.push(input);return 'sent'}
 t.after(()=>delete globalThis.__fixtureArchiveDispatch)
 const ledger={async load(key){calls.push(['ledger',key]);return latest}}
 let pdfDownloads=0
 const client={async download(path){
  calls.push(['download',path])
  if(path===pdfPath)return ++pdfDownloads===1?pdf:replacement
  assert.equal(path,manifestPath);return evidenceBytes
 }}
 return {calls,handoff,run:overrides=>dispatch({
  document,documentType:'artist',documentId,version:2,pdfPath,manifestPath,
  recipientEmail:'artist@example.test',client,ledger,approvalVerified:true,confirmedByOperator:true,...overrides
 })}
}

test('archived contract uses only the exact PDF whose digest was verified; no second storage read',async t=>{
 const f=fixture(t)
 assert.equal(await f.run(),'sent')
 assert.deepEqual(f.calls,[['ledger',{documentType:'artist',documentId,version:2}],['download',pdfPath],['download',manifestPath]])
 assert.equal(f.handoff.length,1)
 assert.equal(f.handoff[0].pdf,verifiedPdf)
 assert.equal(f.handoff[0].record,record)
})

test('archived contract rejects non-boolean approval and mismatched version before storage',async t=>{
 const f=fixture(t)
 await assert.rejects(f.run({approvalVerified:'true'}),/Database approval required/)
 await assert.rejects(f.run({confirmedByOperator:1}),/Explicit operator confirmation required/)
 await assert.rejects(f.run({version:3}),/Approved contract identity mismatch/)
 assert.deepEqual(f.calls,[]);assert.deepEqual(f.handoff,[])
})

for(const [label,options,message] of [
 ['missing signing record',{latest:null},/Signing ledger entry missing/],
 ['different source digest',{latest:{...record,sourceSha256:'a'.repeat(64)}},/Approved contract digest mismatch/],
 ['changed archived PDF',{pdf:replacement},/Archived PDF digest does not match/],
 ['changed archive evidence',{evidenceBytes:encodeContractPdfManifest({...manifest,approvedAt:'2025-01-02T00:00:00.000Z'})},/Archived evidence digest mismatch/],
 ['unreadable archive evidence',{evidenceBytes:new Uint8Array([255])},/Invalid contract archive manifest/],
]){
 test('archived contract stops at '+label+' without a handoff',async t=>{
  const f=fixture(t,options)
  await assert.rejects(f.run(),message)
  assert.deepEqual(f.handoff,[])
 })
}
