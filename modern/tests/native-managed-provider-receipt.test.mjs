import test from 'node:test'
import assert from 'node:assert/strict'
import app from '../src/api/worker.ts'
import {openOAuthToken} from '../src/api/provider-oauth.ts'

const origin='https://crew.fixture.invalid'
const database='https://database.fixture.invalid'
const actor='44111111-2222-4333-8444-555555555555'
const encode=value=>Buffer.from(JSON.stringify(value)).toString('base64url')
const token=encode({alg:'HS256',typ:'JWT'})+'.'+encode({sub:actor,exp:Math.floor(Date.now()/1000)+3600})+'.Zml4dHVyZQ'
const master=Buffer.alloc(32,42).toString('base64')
const env={UPT_MIGRATION_ALLOW_WRITES:'true',UPT_MIGRATION_OAUTH_ENABLED:'true',UPT_PROVIDER_OAUTH_ORIGIN:origin,
 UPT_INTEGRATION_ENCRYPTION_KEY:master, UPT_SUMUP_OAUTH_CLIENT_ID:'test-client',UPT_SUMUP_OAUTH_CLIENT_SECRET:'fixture-secret',
 UPT_BILLIT_OAUTH_CLIENT_ID:'other-fixture-client',UPT_BILLIT_OAUTH_CLIENT_SECRET:'other-fixture-secret',
 SUPABASE_URL:database,SUPABASE_ANON_KEY:'synthetic'}

for(const provider of ['sumup','peppol']){
 test(provider+' reports only a confirmed setup and never retries a pending receipt',async t=>{
  const prior=globalThis.fetch
  t.after(()=>{globalThis.fetch=prior})
  const access='fixture-access-'+provider,refresh='fixture-refresh-'+provider
  const domain=provider==='sumup'?'https://api.sumup.com':'https://api.sandbox.billit.be'
  const authorize=provider==='sumup'?'https://api.sumup.com':'https://my.sandbox.billit.be'
  const code='synthetic-code-only'
  let providerCalls=0, storageCalls=0, receipt='confirmed'
  let ready,finish
  globalThis.fetch=async (input,init)=>{
   const request=new Request(input,init)
   const url=new URL(request.url)
   if(url.origin===domain){
    providerCalls++
    assert.equal(url.pathname,provider==='sumup'?'/token':'/OAuth2/token')
    assert.equal(request.method,'POST')
    const payload=provider==='sumup'?Object.fromEntries(new URLSearchParams(await request.text())):await request.json()
    assert.equal(payload.code,code)
    assert.equal(payload.redirect_uri,origin+'/integrations/oauth/callback/'+provider)
    if(receipt==='exchange-failed')return Response.json({code:'offline'},{status:503})
    return Response.json({access_token:access,refresh_token:refresh,expires_in:3600,token_type:'Bearer'})
   }
   assert.equal(url.origin,database)
   assert.equal(request.headers.get('authorization'),'Bearer '+token)
   const name=url.pathname.split('/').at(-1)
   if(name==='user')return Response.json({id:actor,app_metadata:{},user_metadata:{}})
   if(name==='upt_current_session_context')return Response.json([{id:actor,role:'admin',approved:true,account_blocked:false,is_owner:false}])
   if(name==='upt_can_manage_integrations')return Response.json(true)
   assert.equal(name,'upt_integration_credentials')
   storageCalls++
   const payload=await request.json()
   assert.equal(payload.p_provider,provider)
   assert.equal(payload.p_action,'save')
   assert.doesNotMatch(payload.p_ciphertext,new RegExp(access))
   const fields=await openOAuthToken(provider,payload.p_ciphertext,master)
   const key=provider==='sumup'?'SUMUP':'BILLIT'
   assert.equal(fields[key+'_OAUTH_ACCESS_TOKEN'],access)
   assert.equal(fields[key+'_OAUTH_REFRESH_TOKEN'],refresh)
   if(receipt==='pending')return new Promise(resolve=>{finish=resolve;ready(request.signal)})
   return Response.json({configured:receipt==='confirmed'})
  }
  const route=(path,data,headers,signal)=>app.request(origin+'/api/v1/integrations/oauth/'+path,{
   method:'POST',headers:{Authorization:'Bearer '+token,Origin:origin,'Content-Type':'application/json',...headers},
   body:JSON.stringify({provider,...data}),signal,
  },env)
  const open=async()=>{
   const r=await route('start',{})
   assert.equal(r.status,200)
   const url=new URL((await r.json()).authorizeUrl)
   assert.equal(url.origin,authorize)
   assert.equal(url.searchParams.get('redirect_uri'),origin+'/integrations/oauth/callback/'+provider)
   const cookie=r.headers.get('set-cookie')
   assert.match(cookie,/HttpOnly; Secure; SameSite=Lax/)
   return {data:{state:url.searchParams.get('state'),code},headers:{Cookie:cookie.split(';')[0]}}
  }
  const complete=async(status,value)=>{
   const flow=await open()
   const r=await route('complete',flow.data,flow.headers)
   assert.equal(r.status,status)
   assert.deepEqual(await r.json(),value)
   assert.match(r.headers.get('set-cookie'),/Max-Age=0/)
  }
  await complete(200,{connected:true})
  assert.equal(providerCalls,1);assert.equal(storageCalls,1)
  receipt='unconfirmed'
  await complete(503,{error:'integration_save_unconfirmed'})
  assert.equal(providerCalls,2);assert.equal(storageCalls,2)
  receipt='exchange-failed'
  await complete(502,{error:'provider_token_unavailable'})
  assert.equal(providerCalls,3);assert.equal(storageCalls,2)

  receipt='pending'
  const started=new Promise(resolve=>{ready=resolve})
  const client=new AbortController()
  const flow=await open()
  const pending=route('complete',flow.data,flow.headers,client.signal)
  const writeSignal=await started
  client.abort()
  let timer
  const r=await Promise.race([pending,new Promise(resolve=>{timer=setTimeout(()=>resolve(null),300)})])
  clearTimeout(timer)
  try{
   assert.ok(r,'an interrupted browser must not wait for an unconfirmed setup receipt')
   assert.equal(r.status,503)
   assert.deepEqual(await r.json(),{error:'integration_save_unconfirmed'})
   assert.equal(writeSignal.aborted,true)
  }finally{finish(Response.json({configured:true}));await pending}
  assert.equal(providerCalls,4);assert.equal(storageCalls,3)
 })
}
