import test from 'node:test'
import assert from 'node:assert/strict'
import {registerHooks} from 'node:module'

const context='globalThis.signingRecoveryBoundaryFixture'
const imports={
 './contract-archive-server':'export const downloadContractArchive=(path,client)=>'+context+'.read(path,client)',
 './documenso-envelope':'export const getContractSigningStatus=id=>'+context+'.status(id)',
}
const hook=registerHooks({resolve(id,s,next){
 if(id==='server-only')return {url:'data:text/javascript,export {}',shortCircuit:true}
 if(s.parentURL?.endsWith('/contract-signing-recovery.ts')&&imports[id])
  return {url:'data:text/javascript,'+encodeURIComponent(imports[id]),shortCircuit:true}
 if(s.parentURL?.includes('/lib/administration/')&&/^\.\/(contract-|documenso)/.test(id)&&!id.endsWith('.ts'))
  return next(id+'.ts',s)
 return next(id,s)
}})
const {recoverSignedContractArchive}=await import('../lib/administration/contract-signing-recovery.ts').finally(()=>hook.deregister())

test('signed archive recovery refuses non-PDF bytes returned by its storage adapter',async t=>{
 const id='11111111-2222-4333-8444-555555555555',envelopeId='confirmed-fixture'
 const record={documentType:'artist',documentId:id,version:3,state:'completed',envelopeId,
  sourceSha256:'c'.repeat(64),signedPdfPath:'artist/'+id+'/v3/signed-'+'d'.repeat(64)+'.pdf'}
 const client={storage:{from(){assert.fail('recovery must not mutate storage')}}}
 const reads=[]
 const ledger={async load(key){
  assert.deepEqual(key,{documentType:'artist',documentId:id,version:3})
  reads.push('ledger')
  return {...record}
 },async recordSignedPdf(){assert.fail('invalid archive must not advance the ledger')}}
 globalThis.signingRecoveryBoundaryFixture={
  async status(requested){
   assert.equal(requested,envelopeId)
   reads.push('status')
   return {id:envelopeId,status:'COMPLETED'}
  },
  async read(path,actualClient){
   assert.equal(path,record.signedPdfPath)
   assert.equal(actualClient,client)
   reads.push('archive')
   return new TextEncoder().encode('<html>Temporary storage failure</html>')
  },
 }
 t.after(()=>delete globalThis.signingRecoveryBoundaryFixture)
 await assert.rejects(recoverSignedContractArchive({record,ledger,client,approvedVersionVerified:true}),
  {message:'Stored signed contract is not a valid PDF'})
 assert.deepEqual(reads,['ledger','status','archive'])
})
