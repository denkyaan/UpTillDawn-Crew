import test from 'node:test'
import assert from 'node:assert/strict'
import {nativeOriginalAuth} from '../src/api/native-auth.ts'
import {mainAuthRuntimeConfiguration,MAIN_QA_PROJECT} from '../../lib/migration/main-auth-runtime-config.ts'

const key='sb_publishable_account-local-fixture'
const app='https://uptilldawn-main.uptilldawn.workers.dev'
const binding={runtimeConfiguration:async()=>mainAuthRuntimeConfiguration({})}
const email='regular.member@example.test'
const language=['nl','fr','en','de']
const recovery='De herstelmail kon niet worden verstuurd. Probeer het later opnieuw.'
const verification='De verificatiemail kon niet worden verstuurd. Probeer opnieuw.'
const actions=[
 ['forgotPassword','/auth/v1/recover',recovery,'/auth/callback?next=/auth/reset-password',
  {success:true,message:'Als dit account bestaat, is een herstel-link naar het e-mailadres verstuurd.'}],
 ['resendVerificationEmail','/auth/v1/resend',verification,'/auth/callback',
  {success:true,message:'Verificatiemail opnieuw verstuurd.'}],
]
function request(action,locale){
 const body=new FormData()
 body.set('_action',action)
 body.set('email',email)
 return new Request(app+'/api/auth/account-action',{method:'POST',
  headers:{Origin:app,'Sec-Fetch-Site':'same-origin','Accept-Language':locale,
   Cookie:'uptilldawn-language='+locale},
  body,
 })
}
for(const [action,path,error,callback,success] of actions)test('Main '+action+' handles a temporary provider failure and the next explicit attempt',async t=>{
 let calls=[]
 t.mock.method(globalThis,'fetch',async(input,init)=>{
  const req=new Request(input,init)
  const url=new URL(req.url)
  assert.equal(url.origin,MAIN_QA_PROJECT)
  assert.equal(url.pathname,path)
  assert.equal(req.method,'POST')
  const body=await req.json()
  assert.equal(body.email,email)
  assert.equal(url.searchParams.get('redirect_to'),app+callback)
  if(action==='resendVerificationEmail')assert.equal(body.type,'signup')
  const first=calls.length%2===0
  calls.push(path)
  return first?Response.json({message:'fixture unavailable'},{status:503}):Response.json({})
 })
 for(const locale of language){
  const before=calls.length
  const failed=await nativeOriginalAuth(request(action,locale),binding,key)
  assert.equal(failed.headers.get('cache-control'),'private, no-store')
  assert.deepEqual(await failed.json(),{error})
  assert.equal(calls.length,before+1,'never replay an unconfirmed email request')
  const recovered=await nativeOriginalAuth(request(action,locale),binding,key)
  assert.deepEqual(await recovered.json(),success)
  assert.equal(calls.length,before+2)
 }
})

test('Main ordinary logout expires only this project cookies even if remote logout is unconfirmed',async t=>{
 const project=new URL(MAIN_QA_PROJECT).hostname.split('.')[0]
 const sessionKey='sb-'+project+'-auth-token'
 const session='base64-'+Buffer.from(JSON.stringify({
  access_token:'synthetic.access.marker',refresh_token:'synthetic-refresh-marker',
  expires_at:Math.floor(Date.now()/1000)+3600,user:{id:'synthetic-local-user'},
 })).toString('base64url')
 let calls=0
 t.mock.method(globalThis,'fetch',async(input,init)=>{
  const req=new Request(input,init)
  const url=new URL(req.url)
  assert.equal(url.origin,MAIN_QA_PROJECT)
  assert.equal(url.pathname,'/auth/v1/logout')
  assert.equal(url.searchParams.get('scope'),'global')
  assert.equal(req.method,'POST')
  calls+=1
  return Response.json({message:'fixture rejected revocation'},{status:400})
 })
 for(const locale of language){
  const original=request('signOut',locale)
  original.headers.set('Cookie',[
   sessionKey+'.0='+session.slice(0,75),sessionKey+'.1='+session.slice(75),
   sessionKey+'-code-verifier=synthetic',sessionKey+'-lookalike=leave-alone',
   'sb-other-auth-token=leave-alone','uptilldawn-language='+locale,
  ].join('; '))
  const response=await nativeOriginalAuth(original,binding,key)
  assert.equal(response.headers.get('cache-control'),'private, no-store')
  assert.deepEqual(await response.json(),{success:true,redirectTo:'/login'})
  const written=response.headers.getSetCookie()
  for(const suffix of ['.0','.1','-code-verifier']){
   const expired=written.find(line=>line.startsWith(sessionKey+suffix+'='))
   assert.match(expired??'',/Max-Age=0/)
  }
  assert.ok(written.every(line=>!line.includes('leave-alone')&&!line.startsWith('uptilldawn-language=')))
 }
 assert.equal(calls,language.length)
})
