import test from 'node:test'
import assert from 'node:assert/strict'
import {registerHooks} from 'node:module'

const extensions=new Set(['./ponto-import','./documenso'])
const hook=registerHooks({resolve(specifier,context,nextResolve){
 if(specifier==='server-only')return {url:'data:text/javascript,export%20%7B%7D',shortCircuit:true}
 return nextResolve(extensions.has(specifier)?specifier+'.ts':specifier,context)
}})
const ponto=await import('../lib/administration/ponto-readonly.ts')
const docs=await import('../lib/administration/documenso-envelope.ts')
hook.deregister()

const account='123e4567-e89b-42d3-a456-426614174000'
const booked='323e4567-e89b-42d3-a456-426614174000'
const token='only-fixture-token'
const config={PONTO_CLIENT_ID:'fixture-client',PONTO_CLIENT_SECRET:'fixture-not-a-secret'}
const providerEnv={DOCUMENSO_BASE_URL:'https://sign.example.invalid',DOCUMENSO_API_KEY:'fixture-signing-key'}
const json=data=>Response.json(data)

function localFetch(t,...queue){
 const calls=[]
 t.mock.method(globalThis,'fetch',async(url,request)=>{
  assert.ok(queue.length,'all fetch activity is stubbed; no request outside the fixture')
  assert.equal(request.redirect,'error')
  assert.equal(request.cache,'no-store')
  assert.ok(request.signal instanceof AbortSignal)
  calls.push({url:new URL(url),...request})
  const next=queue.shift()
  if(next instanceof Error)throw next
  return next
 })
 return calls
}
function useFixtureSigning(t){
 const previous=Object.fromEntries(Object.keys(providerEnv).map(k=>[k,process.env[k]]))
 for(const [key,val] of Object.entries(providerEnv))process.env[key]=val
 t.after(()=>{for(const [key,val] of Object.entries(previous)){
  if(val===undefined)delete process.env[key]
  else process.env[key]=val
 }})
}

test('booked Ponto reads only the selected account and joins its next page without inventing a booking',async t=>{
 const response={data:[{type:'transaction',id:booked,
  relationships:{account:{data:{type:'account',id:account}}},
  attributes:{amount:4.20,currency:'EUR',description:'Synthetic statement row',
   remittanceInformation:'FIXTURE-REF',executionDate:'2026-12-01T10:00:00Z'}}],
  links:{next:'page-two'}}
 const calls=localFetch(t,json({access_token:token,scope:'openid ai'}),json({data:[{type:'account',id:account,description:'not returned'}]}),
  json(response),json({data:[],links:{next:null}}))
 assert.equal(await ponto.pontoAccessToken(config),token)
 assert.deepEqual(await ponto.pontoAuthorizedAccounts(token),[account])
 const first=await ponto.pontoBookedPage(token,account,null)
 assert.equal(first.nextCursor,booked)
 assert.deepEqual(first.rows.map(t=>[t.direction,t.amountCents,t.paymentReference]),[['credit',420,'FIXTURE-REF']])
 assert.deepEqual(await ponto.pontoBookedPage(token,account,first.nextCursor),{rows:[],nextCursor:null})
 assert.ok(calls.every(call=>call.url.origin==='https://api.myponto.com'))
 assert.deepEqual(calls.map(call=>[call.method,call.url.pathname]),[
  ['POST','/oauth2/token'],['GET','/accounts'],['GET','/accounts/'+account+'/transactions'],['GET','/accounts/'+account+'/transactions'],
 ])
 assert.equal(calls[0].body,'grant_type=client_credentials')
 assert.equal(calls[2].url.searchParams.get('page[after]'),null)
 assert.equal(calls[3].url.searchParams.get('page[after]'),booked)
 assert.ok(calls.slice(1).every(call=>call.headers.Authorization==='Bearer '+token))
})

test('Ponto does not report accounts as available after denied consent or a stale service response',async t=>{
 const calls=localFetch(t,new Response(null,{status:403}),new Error('fixture upstream unavailable'),
  json({data:[{type:'account',id:account},{type:'account',id:account}]}),json({access_token:token,scope:'openid'}))
 await assert.rejects(ponto.pontoAccessToken({}),/ponto_not_configured/)
 await assert.rejects(ponto.pontoAuthorizedAccounts(token),/ponto_unauthorized/)
 await assert.rejects(ponto.pontoBookedPage(token,account,null),/ponto_unavailable/)
 await assert.rejects(ponto.pontoAuthorizedAccounts(token),/ponto_invalid_accounts/)
 await assert.rejects(ponto.pontoAccessToken(config),/ponto_unauthorized/)
 assert.equal(calls.length,4)
})

test('Documenso prepares a draft and checks status, without dispatching signatures',async t=>{
 useFixtureSigning(t)
 const calls=localFetch(t,json({id:'draft-fixture'}),json({id:'draft-fixture',status:'DRAFT'}),json({id:'draft-fixture',status:'COMPLETED'}))
 const ref='artist-'+account+'-v1'
 const input={pdf:new TextEncoder().encode('%PDF-fixture'),reference:ref,title:'Fixture only',
  recipient:{name:'Fictional signer',email:'signer@example.invalid'},signaturePage:1}
 assert.deepEqual(await docs.createContractSigningDraft(input),{envelopeId:'draft-fixture'})
 const form=calls[0].body
 assert.ok(form instanceof FormData)
 const payload=JSON.parse(form.get('payload'))
 assert.equal(payload.externalId,ref)
 assert.equal(payload.recipients[0].fields[0].page,1)
 assert.equal(form.get('files').type,'application/pdf')
 assert.deepEqual(await docs.getContractSigningStatus('draft-fixture'),{id:'draft-fixture',status:'DRAFT'})
 assert.deepEqual(await docs.getContractSigningStatus('draft-fixture'),{id:'draft-fixture',status:'COMPLETED'})
 await assert.rejects(docs.distributeContractSigningDraft({envelopeId:'draft-fixture',dispatchApproved:false}),/approval required/)
 await assert.rejects(docs.distributeContractSigningDraft({envelopeId:'draft-fixture',dispatchApproved:true}),/distribution is disabled/)
 assert.deepEqual(calls.map(c=>[c.method??'GET',c.url.pathname]),[
  ['POST','/api/v2/envelope/create'],['GET','/api/v2/envelope/draft-fixture'],['GET','/api/v2/envelope/draft-fixture'],
 ])
})

test('Documenso never treats a different envelope or an unavailable provider as a verified status',async t=>{
 useFixtureSigning(t)
 const calls=localFetch(t,json({id:'different-draft',status:'COMPLETED'}),new Response(null,{status:503}),new Response('temporarily unavailable'))
 await assert.rejects(docs.getContractSigningStatus('draft-fixture'),/Invalid Documenso status/)
 await assert.rejects(docs.getContractSigningStatus('draft-fixture'),/request failed \(503\)/)
 await assert.rejects(docs.getContractSigningStatus('draft-fixture'),/non-JSON response/)
 assert.ok(calls.every(call=>call.url.origin==='https://sign.example.invalid'&&call.method===undefined))
})

test('contract status reads keep the selected envelope and reject an unrecognized status',async t=>{
 useFixtureSigning(t)
 const selected='draft-fixture'
 const calls=localFetch(t,json({id:selected,status:'PENDING'}),json({id:selected,status:'REJECTED'}),
  json({id:selected,status:'CANCELLED'}),json({id:'another-envelope',status:'COMPLETED'}),
  json({id:selected,status:'UNKNOWN'}))
 for(const status of ['PENDING','REJECTED','CANCELLED']){
  assert.deepEqual(await docs.getContractSigningStatus(selected),{id:selected,status})
 }
 for(let index=0;index<2;index++){
  await assert.rejects(docs.getContractSigningStatus(selected),/Invalid Documenso status/)
 }
 await assert.rejects(docs.getContractSigningStatus(''),/Invalid envelope ID/)
 assert.equal(calls.length,5)
 assert.ok(calls.every(call=>!call.method&&call.url.pathname==='/api/v2/envelope/'+selected&&!call.body))
})
