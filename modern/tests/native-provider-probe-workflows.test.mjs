import test from 'node:test'
import assert from 'node:assert/strict'
import {checkProviderConnection,pontoAccessToken,pontoReadOnlyJson} from '../src/api/native-provider-probes.ts'

const key='fixture-ponto-client'
const secret='fixture-ponto-password'
const account='71000000-0000-4000-8000-000000000022'
const env={PONTO_CLIENT_ID:key,PONTO_CLIENT_SECRET:secret}
const token='fixture-access-token-1234567'
const endpoint='https://api.myponto.com/oauth2/token'
const accounts='https://api.myponto.com/accounts?page%5Blimit%5D=1'

test('bank diagnostics distinguish missing settings, insufficient consent, provider rejection and valid consent',async t=>{
 let response='consent'
 const network=t.mock.method(globalThis,'fetch',async(url,settings)=>{
  assert.equal(settings.cache,'no-store')
  assert.equal(settings.redirect,'error')
  assert.equal(settings.signal.aborted,false)
  if(url===endpoint){
   assert.equal(settings.method,'POST')
   assert.equal(settings.body,'grant_type=client_credentials')
   assert.equal(settings.headers.Authorization,'Basic '+btoa(key+':'+secret))
   if(response==='rejected')return new Response(null,{status:401})
   if(response==='unreachable')throw Error('fixture connection unavailable')
   return Response.json({access_token:token,scope:response==='wrong scope'?'pi':'ai'})
  }
  assert.equal(url,accounts)
  assert.equal(settings.method,'GET')
  assert.equal(settings.headers.Authorization,'Bearer '+token)
  if(response==='no accounts')return Response.json({data:[]})
  return Response.json({data:[{type:'account',id:account,attributes:{name:'not returned'}}]})
 })
 assert.equal(await checkProviderConnection('banking',{}),'not_configured')
 assert.equal(network.mock.callCount(),0)
 for(const [fixture,expected] of [
  ['consent','connected'],['no accounts','needs_account_access'],['wrong scope','unavailable'],
  ['rejected','unauthorized'],['unreachable','unavailable'],
 ]){
  response=fixture
  assert.equal(await checkProviderConnection('banking',env),expected)
 }
})

test('read-only provider responses that cannot be parsed or exceed the response budget stay unconfirmed',async t=>{
 let response
 t.mock.method(globalThis,'fetch',async(url,init)=>{
  assert.equal(url,accounts)
  assert.equal(init.method,'GET')
  return response
 })
 response=Response.json({data:[{type:'account',id:account}]})
 assert.deepEqual(await pontoReadOnlyJson('/accounts?page%5Blimit%5D=1',token,1024),{data:[{type:'account',id:account}]})
 for(const value of [
  new Response('temporarily unavailable',{status:503}),
  new Response('<html>maintenance</html>'),
  new Response('x'.repeat(1025),{headers:{'Content-Type':'application/json'}}),
 ]){
  response=value
  await assert.rejects(pontoReadOnlyJson('/accounts?page%5Blimit%5D=1',token,1024),{message:'ponto_read_unavailable'})
 }
})

test('Billit sandbox and consent checks perform the exact read-only requests without returning provider data',async t=>{
 let status=200
 const requests=[]
 t.mock.method(globalThis,'fetch',async(url,init)=>{
  requests.push([url,init.method,init.headers])
  return status===200?Response.json({fixtureName:'not returned'}):new Response(null,{status})
 })
 const sandbox={BILLIT_SANDBOX_PARTY_ID:'123456789',BILLIT_SANDBOX_API_KEY:'synthetic-sandbox-key'}
 assert.equal(await checkProviderConnection('peppol',{}),'not_configured')
 assert.equal(await checkProviderConnection('peppol',sandbox),'connected')
 status=403
 const oauth={BILLIT_OAUTH_ACCESS_TOKEN:'synthetic-oauth-token'}
 assert.equal(await checkProviderConnection('peppol',oauth),'unauthorized')
 assert.deepEqual(requests,[
  ['https://api.sandbox.billit.be/v1/orders','GET',{ApiKey:sandbox.BILLIT_SANDBOX_API_KEY,PartyID:sandbox.BILLIT_SANDBOX_PARTY_ID,Accept:'application/json'}],
  ['https://api.sandbox.billit.be/v1/account/accountInformation','GET',{Authorization:'Bearer '+oauth.BILLIT_OAUTH_ACCESS_TOKEN,Accept:'application/json'}],
 ])
})

test('signing health stays unconfigured for a local development address or an unavailable connector',async t=>{
 const network=t.mock.method(globalThis,'fetch',async()=>assert.fail('Unconfigured services must not make a network request'))
 const local={DOCUMENSO_BASE_URL:'https://192.168.10.11',DOCUMENSO_API_KEY:'synthetic-fixture-key'}
 assert.equal(await checkProviderConnection('documenso',local),'not_configured')
 assert.equal(await checkProviderConnection('unlisted-fixture-service',local),'not_configured')
 assert.equal(network.mock.callCount(),0)
})
