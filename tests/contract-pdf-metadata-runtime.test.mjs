import test from 'node:test'
import assert from 'node:assert/strict'
import {registerHooks} from 'node:module'

const source=new URL('../lib/administration/contract-pdf-archive.ts',import.meta.url).href
const slot=Symbol.for('upt.contract.pdf.archive.metadata')
const fixture='globalThis[Symbol.for("upt.contract.pdf.archive.metadata")]'
const virtual=code=>({url:'data:text/javascript,'+encodeURIComponent(code),shortCircuit:true})
const hooks=registerHooks({resolve(id,ctx,next){
 if(id==='server-only'&&ctx.parentURL===source)return virtual('export{}')
 if(ctx.parentURL===source&&id==='./contract-archive-server')
  return virtual('export const uploadContractArchive=x=>'+fixture+'.upload(x);export const downloadContractArchive=(...x)=>'+fixture+'.download(...x)')
 if(/^\.\/contract-[a-z-]+$/.test(id)&&ctx.parentURL?.includes('/lib/administration/'))
  return next(id+'.ts',ctx)
 return next(id,ctx)
}})
const {archiveApprovedContractPdf}=await import(source).finally(()=>hooks.deregister())

const id='11111111-2222-4333-8444-555555555555',version=3,documentType='artist'
const document={schemaVersion:1,reference:'artist-'+id+'-v3',title:'Synthetic artist agreement',
 parties:{issuer:{name:'Example promoter',email:'promoter@example.invalid'},recipient:{name:'Example artist',email:'artist@example.invalid'}},
 event:{name:'Example',date:'2034-01-03'},clauses:[],approvedAt:'2034-01-01T10:00:00Z',status:'draft_for_signature'}
const pdf=new TextEncoder().encode('%PDF-1.7\nSynthetic approved agreement\n%%EOF\n')

test('a PDF archive readback cannot claim success when returned approval metadata belongs to another record',async t=>{
 const records=new Map(),reads=[]
 let change
 globalThis[slot]={
  async upload({kind,bytes}){
   const path=kind==='draft'?'approved-draft':'approved-evidence'
   records.set(path,bytes)
   const digest=(await crypto.subtle.digest('SHA-256',bytes))
   return {path,sha256:Buffer.from(digest).toString('hex')}
  },
  async download(path){
   reads.push(path)
   const bytes=records.get(path)
   if(path!=='approved-evidence'||change===undefined)return bytes
   return new TextEncoder().encode(JSON.stringify({...JSON.parse(new TextDecoder().decode(bytes)),...change}))
  },
 }
 t.after(()=>delete globalThis[slot])
 const payload={document,documentType,documentId:id,version,pdf,client:{}}
 assert.deepEqual(Object.keys(await archiveApprovedContractPdf(payload)).sort(),['manifestPath','pdfPath','pdfSha256','sourceSha256'])
 for(const mismatched of [{reference:'some-other-contract'},{approvedAt:'2032-01-01T10:00:00Z'},{pdfSize:1},{schemaVersion:99}]){
  change=mismatched
  await assert.rejects(archiveApprovedContractPdf(payload),/Contract archive read-back verification failed/)
 }
 assert.deepEqual(reads,Array(5).fill(['approved-draft','approved-evidence']).flat())
})
