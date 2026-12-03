// The real standalone OAuth GET flow uses real signed Administration and
// Supabase vault permissions. Provider token responses are synthetic and
// no provider, payment service, or hosted organization is contacted.
import assert from 'node:assert/strict'
import {randomBytes} from 'node:crypto'
import {openOAuthToken} from '../src/api/provider-oauth.ts'
import {MAIN_ORIGIN} from '../src/api/runtime-scope.ts'

const loopback='http://127.0.0.1:54321'
const cases=[
 {id:'sumup',authorize:'https://api.sumup.com/authorize',token:'https://api.sumup.com/token',
  page:'/portals/administration/modules/banking',prefix:'SUMUP'},
 {id:'peppol',authorize:'https://my.sandbox.billit.be/Account/Logon',token:'https://api.sandbox.billit.be/OAuth2/token',
  page:'/portals/administration/modules/invoices',prefix:'BILLIT'},
]
export async function proveProviderConsent({db,user,sessionCookie,dispatch}){
 assert.equal(process.env.NEXT_PUBLIC_SUPABASE_URL,loopback)
 assert.equal(process.env.BOT_SUPABASE_URL,loopback)
 assert.equal(process.env.BOT_DB_URL,'postgresql://postgres:postgres@127.0.0.1:54322/postgres')
 assert.ok(user?.email?.endsWith('@bots.uptilldawn.test')&&typeof sessionCookie==='string'&&sessionCookie)
 const master=randomBytes(32).toString('base64')
 const env={
  UPT_MIGRATION_ALLOW_WRITES:'true',UPT_MIGRATION_OAUTH_ENABLED:'true',
  UPT_PROVIDER_OAUTH_ORIGIN:MAIN_ORIGIN,UPT_INTEGRATION_ENCRYPTION_KEY:master,
  UPT_SUMUP_OAUTH_CLIENT_ID:'sumup-local-fixture',UPT_SUMUP_OAUTH_CLIENT_SECRET:'fixture-sumup-server-only',
  UPT_BILLIT_OAUTH_CLIENT_ID:'billit-local-fixture',UPT_BILLIT_OAUTH_CLIENT_SECRET:'fixture-billit-server-only',
  UPT_BILLIT_OAUTH_ENV:'sandbox'
 }
 const codes=[]
 for(const {id,authorize,token,page,prefix} of cases){
  let stage='initial-vault',calls=0,touched=false
  const route=MAIN_ORIGIN+'/api/administration/integrations/oauth/'+id
  const access='fixture-access-'+id+'-test-only',refresh='fixture-refresh-'+id+'-test-only'
  const code='fixture-authorized-code-'+id
  const safeOriginFetch=globalThis.fetch
  try{
   const getStored=()=>db.rpc('upt_integration_credentials',{p_action:'read',p_provider:id})
   const before=await getStored()
   assert.equal(!before.error&&before.data?.configured===false,true)
   // Only the two hard-coded token endpoints can receive an in-memory reply.
   // The existing fixture fetch still rejects all other external destinations.
   globalThis.fetch=async (input,init)=>{
    const requestUrl=input instanceof Request?input.url:String(input)
    if(requestUrl!==token)return safeOriginFetch(input,init)
    const req=new Request(input,init)
    calls++
    assert.equal(req.method,'POST')
    const body=id==='sumup'?Object.fromEntries(new URLSearchParams(await req.text())):await req.json()
    assert.equal(body.grant_type,'authorization_code')
    assert.equal(body.redirect_uri,route+'/callback')
    assert.equal(body.code,code)
    assert.equal(body.client_id,id==='sumup'?env.UPT_SUMUP_OAUTH_CLIENT_ID:env.UPT_BILLIT_OAUTH_CLIENT_ID)
    assert.equal(body.client_secret,id==='sumup'?env.UPT_SUMUP_OAUTH_CLIENT_SECRET:env.UPT_BILLIT_OAUTH_CLIENT_SECRET)
    return Response.json({access_token:access,refresh_token:refresh,expires_in:3600})
   }
   stage='consent-start'
   const first=await dispatch(new Request(route+'/start',{headers:{Cookie:sessionCookie},redirect:'manual'}),env)
   assert.equal(first.status,303)
   const destination=new URL(first.headers.get('Location'))
   assert.equal(destination.origin+destination.pathname,authorize)
   assert.equal(destination.searchParams.get('redirect_uri'),route+'/callback')
   assert.equal(destination.searchParams.has('client_secret'),false)
   const state=destination.searchParams.get('state')
   assert.match(state,/^[a-f0-9]{64}$/)
   const cookie=first.headers.getSetCookie().find(s=>s.startsWith('upt_provider_oauth_'+id+'_state='))
   assert.ok(cookie&&cookie.includes('HttpOnly')&&cookie.includes('Secure'))
   const afterConsent=new URL(route+'/callback')
   afterConsent.searchParams.set('code',code)
   afterConsent.searchParams.set('state',state)
   stage='complete-and-protect-vault'
   touched=true
   const response=await dispatch(new Request(afterConsent,{headers:{Cookie:sessionCookie+'; '+cookie.split(';',1)[0]},redirect:'manual'}),env)
   assert.equal(response.status,303)
   assert.equal(response.headers.get('Location'),MAIN_ORIGIN+page+'?'+id+'_oauth=authorized')
   assert.ok(response.headers.getSetCookie().some(s=>s.startsWith('upt_provider_oauth_'+id+'_state=;')&&s.includes('Max-Age=0')))
   assert.equal(calls,1)
   const saved=await getStored()
   assert.equal(!saved.error&&saved.data?.configured===true,true)
   assert.match(saved.data.ciphertext,/^v1:/)
   assert.equal(saved.data.ciphertext.includes(access)||saved.data.ciphertext.includes(refresh),false)
   const fields=await openOAuthToken(id,saved.data.ciphertext,master)
   assert.equal(fields[prefix+'_OAUTH_ACCESS_TOKEN'],access)
   assert.equal(fields[prefix+'_OAUTH_REFRESH_TOKEN'],refresh)
   if(id==='peppol')assert.equal(fields.BILLIT_OAUTH_ENV,'sandbox')
   codes.push({provider:id,signedAdministration:true,encryptedVaultVerified:true,
    mockProviderResponse:true,externalProviderContacted:false})
  }catch{throw Error('LOCAL_PROVIDER_'+id.toUpperCase()+'_'+stage.toUpperCase().replaceAll('-','_'))}
  finally{
   globalThis.fetch=safeOriginFetch
   if(touched){
    const removed=await db.rpc('upt_integration_credentials',{p_action:'disconnect',p_provider:id})
    if(removed.error||removed.data?.configured!==false)throw Error('LOCAL_PROVIDER_FIXTURE_CLEANUP')
   }
  }
 }
 return codes
}
