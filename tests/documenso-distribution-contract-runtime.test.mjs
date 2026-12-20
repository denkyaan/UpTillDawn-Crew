import test from 'node:test'
import assert from 'node:assert/strict'
import {registerHooks} from 'node:module'

const source=new URL('../lib/administration/documenso-envelope.ts',import.meta.url).href
const deps={
 'server-only':'export {}',
 './documenso':`export const signingDispatchEnabled=()=>globalThis.documensoDistributionFixture.enabled;
 export const getDocumensoConfig=()=>({baseUrl:'https://contracts.example.invalid',apiKey:'synthetic-fixture'})`,
}
const loader=registerHooks({resolve(id,context,next){
 if(context.parentURL===source&&Object.hasOwn(deps,id))
  return {shortCircuit:true,url:'data:text/javascript,'+encodeURIComponent(deps[id])}
 return next(id,context)
}})
const {distributeContractSigningDraft}=await import(source).finally(()=>loader.deregister())

test('isolated distribution performs one explicit POST and never retries an unconfirmed response',async t=>{
 const fixture={enabled:false}
 globalThis.documensoDistributionFixture=fixture
 t.after(()=>delete globalThis.documensoDistributionFixture)
 let status=503
 const requests=[]
 t.mock.method(globalThis,'fetch',(url,options)=>{
  requests.push([url,options])
  assert.equal(url,'https://contracts.example.invalid/api/v2/envelope/distribute')
  assert.equal(options.method,'POST')
  assert.equal(options.headers.Authorization,'synthetic-fixture')
  assert.equal(options.headers['Content-Type'],'application/json')
  assert.equal(options.redirect,'error')
  assert.ok(options.signal instanceof AbortSignal)
  assert.deepEqual(JSON.parse(options.body),{envelopeId:'fixture-envelope'})
  return Promise.resolve(Response.json({acceptance:'fixture'},{status}))
 })
 const request={envelopeId:'fixture-envelope',dispatchApproved:true}
 await assert.rejects(distributeContractSigningDraft({...request,dispatchApproved:false}),/approval required/)
 await assert.rejects(distributeContractSigningDraft(request),/distribution is disabled/)
 fixture.enabled=true
 await assert.rejects(distributeContractSigningDraft({...request,envelopeId:'not a valid identity'}),/Invalid envelope ID/)
 assert.equal(requests.length,0)
 await assert.rejects(distributeContractSigningDraft(request),/request failed \(503\)/)
 assert.equal(requests.length,1)
 status=200
 assert.equal(await distributeContractSigningDraft(request),undefined)
 assert.equal(requests.length,2)
})
