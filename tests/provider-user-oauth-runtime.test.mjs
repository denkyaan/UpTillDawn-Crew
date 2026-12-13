import assert from 'node:assert/strict'
import {registerHooks} from 'node:module'
import test from 'node:test'
const hook=registerHooks({resolve(specifier,context,nextResolve){
 if(specifier==='server-only')return {url:'data:text/javascript,export%20%7B%7D',shortCircuit:true}
 return nextResolve(specifier,context)
}})
const oauth=await import('../lib/administration/provider-user-oauth.ts')
hook.deregister()

const sumup={UPT_SUMUP_OAUTH_CLIENT_ID:'test-client',UPT_SUMUP_OAUTH_CLIENT_SECRET:'fixture-not-a-secret'}
const billit={UPT_BILLIT_OAUTH_CLIENT_ID:'test-billit',UPT_BILLIT_OAUTH_CLIENT_SECRET:'fixture-not-a-secret'}
const cb='/api/administration/integrations/oauth/'
const destination='https://crew.example.invalid'+cb+'sumup/callback'
const token={access_token:'fixture-access-value',refresh_token:'fixture-refresh-value',expires_in:3600,token_type:'Bearer'}
function fixture(t,...replies){
 const calls=[]
 t.mock.method(globalThis,'fetch',async(address,options)=>{
  assert.ok(replies.length,'unexpected provider call')
  assert.equal(options.method,'POST')
  assert.equal(options.redirect,'error')
  assert.equal(options.cache,'no-store')
  assert.ok(options.signal instanceof AbortSignal)
  calls.push({address,type:options.headers['Content-Type'],body:options.body})
  const reply=replies.shift()
  if(reply instanceof Error)throw reply
  return reply
 })
 return calls
}

test('OAuth setup requires both app settings and a supported Billit environment',()=>{
 assert.equal(oauth.userOAuthReady('sumup',sumup),true)
 assert.equal(oauth.userOAuthReady('sumup',{...sumup,UPT_SUMUP_OAUTH_CLIENT_SECRET:' '}),false)
 assert.equal(oauth.userOAuthReady('peppol',{...billit,UPT_BILLIT_OAUTH_ENV:'other'}),false)
 assert.throws(()=>oauth.userOAuthConsentUrl('peppol',destination,'fixture-state',{}),/oauth_app_not_configured/)
})
test('callback URL stays tied to the configured app origin and callback path',()=>{
 const request=host=>new Request('https://crew.example.invalid',{headers:{host}})
 assert.equal(oauth.userOAuthCallbackUrl(request('uptilldawn-main.uptilldawn.workers.dev'),'sumup',{}),
  'https://uptilldawn-main.uptilldawn.workers.dev'+cb+'sumup/callback')
 assert.equal(oauth.userOAuthCallbackUrl(request('crew.example.invalid'),'peppol',{UPT_PROVIDER_OAUTH_ORIGIN:'https://crew.example.invalid'}),
  'https://crew.example.invalid'+cb+'peppol/callback')
 assert.equal(oauth.userOAuthCallbackUrl(request('localhost:8080'),'sumup',{NODE_ENV:'development'}),
  'http://localhost:8080'+cb+'sumup/callback')
 assert.throws(()=>oauth.userOAuthCallbackUrl(request('crew.example.invalid'),'sumup',{NODE_ENV:'production'}),/oauth_origin_not_configured/)
})

test('SumUp consent requests read-only scopes; Billit selects the configured account environment',()=>{
 const state=oauth.oauthRandomState()
 assert.match(state,/^[a-f0-9]{64}$/)
 assert.equal(oauth.verifyOAuthState(state,state),true)
 assert.equal(oauth.verifyOAuthState(state,'short'),false)
 assert.equal(oauth.verifyOAuthState(state,(state[0]==='0'?'1':'0')+state.slice(1)),false)
 assert.equal(oauth.userOAuthCookie('sumup'),'upt_provider_oauth_sumup_state')
 const consent=new URL(oauth.userOAuthConsentUrl('sumup',destination,state,sumup))
 assert.equal(consent.origin,'https://api.sumup.com')
 assert.equal(consent.searchParams.get('redirect_uri'),destination)
 assert.equal(consent.searchParams.get('state'),state)
 assert.equal(consent.searchParams.get('scope'),'transactions.history user.profile_readonly')
 assert.equal(consent.searchParams.get('client_secret'),null)
 const testConsent=new URL(oauth.userOAuthConsentUrl('peppol',destination,state,billit))
 const liveConsent=new URL(oauth.userOAuthConsentUrl('peppol',destination,state,{...billit,UPT_BILLIT_OAUTH_ENV:'production'}))
 assert.equal(testConsent.origin,'https://my.sandbox.billit.be')
 assert.equal(liveConsent.origin,'https://my.billit.be')
})

test('valid token data keeps a safety margin; prior refresh token is reused only when supplied',()=>{
 const now=67_000
 assert.deepEqual(oauth.oauthTokenResponse(token,now),{access:token.access_token,refresh:token.refresh_token,expires:'3637'})
 const {refresh_token,...withoutRefresh}=token
 assert.equal(oauth.oauthTokenResponse(withoutRefresh,now),null)
 assert.equal(oauth.oauthTokenResponse(withoutRefresh,now,refresh_token)?.refresh,refresh_token)
 for(const bad of [null,[],{...token,expires_in:59},{...token,token_type:'unknown'},{...token,access_token:'short'}])
  assert.equal(oauth.oauthTokenResponse(bad,now),null)
})
test('unconfigured or incomplete exchanges do not make a network request',async t=>{
 const calls=fixture(t)
 assert.equal(await oauth.exchangeUserOAuthCode('sumup','short',destination,sumup),null)
 assert.equal(await oauth.exchangeUserOAuthCode('sumup','fixture-code',destination,{}),null)
 assert.equal(await oauth.refreshUserOAuthToken('sumup','short',sumup),null)
 assert.deepEqual(calls,[])
})
test('authorization exchange uses only the intended provider and encoding',async t=>{
 const calls=fixture(t,Response.json(token),Response.json(token))
 const result=await oauth.exchangeUserOAuthCode('sumup','fixture-code',destination,sumup)
 assert.equal(result?.access,token.access_token)
 assert.equal(calls[0].address,'https://api.sumup.com/token')
 assert.equal(calls[0].type,'application/x-www-form-urlencoded')
 assert.equal(new URLSearchParams(calls[0].body).get('grant_type'),'authorization_code')
 assert.equal(new URLSearchParams(calls[0].body).get('redirect_uri'),destination)
 const billitToken=await oauth.exchangeUserOAuthCode('peppol','fixture-code',destination,billit)
 assert.equal(calls[1].address,'https://api.sandbox.billit.be/OAuth2/token')
 assert.equal(calls[1].type,'application/json')
 assert.equal(JSON.parse(calls[1].body).client_id,'test-billit')
 assert.equal(oauth.oauthStoredConfiguration('sumup',result).SUMUP_OAUTH_REFRESH_TOKEN,token.refresh_token)
 assert.equal(oauth.oauthStoredConfiguration('peppol',billitToken).BILLIT_OAUTH_ENV,'sandbox')
})
test('refresh preserves the previous token if the provider rotates the access token only',async t=>{
 const {refresh_token,...withoutRefresh}=token
 const calls=fixture(t,Response.json(withoutRefresh))
 const result=await oauth.refreshUserOAuthToken('peppol',refresh_token,{...billit,UPT_BILLIT_OAUTH_ENV:'production'})
 assert.equal(result?.refresh,refresh_token)
 assert.equal(calls[0].address,'https://api.billit.be/OAuth2/token')
 assert.equal(JSON.parse(calls[0].body).grant_type,'refresh_token')
 assert.equal(oauth.oauthStoredConfiguration('peppol',result,{UPT_BILLIT_OAUTH_ENV:'production'}).BILLIT_OAUTH_ENV,'production')
})
test('a provider outage, refusal or unparseable result is not successful consent',async t=>{
 fixture(t,new Error('fixture outage'),new Response(null,{status:403}),new Response('not json'),
  new Response('{}',{headers:{'content-length':'16001'}}),new Response('x'.repeat(16001)))
 for(let i=0;i<5;i++)assert.equal(await oauth.exchangeUserOAuthCode('sumup','fixture-code',destination,sumup),null)
})
