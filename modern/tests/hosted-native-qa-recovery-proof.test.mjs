import {test} from 'node:test'
import assert from 'node:assert/strict'
import {MAIN_ORIGIN,MAIN_QA_DATABASE} from '../src/api/runtime-scope.ts'
import {inspectHostedQaRecovery} from './hosted-native-qa-recovery-proof.mjs'
import {hostedStaffFixtureEmail} from './hosted-native-staff-proof.mjs'
const run='18',attempt='2',id='11111111-2222-4333-8444-555555555555'
const password='Test-old-only-1234567890-abcdefghijklmn',newPassword='Test-new-only-1234567890-abcdefghijklmn'
const recoverySecret='no-real-secret-test-1234567890'
const authCookie='sb-'+new URL(MAIN_QA_DATABASE).hostname.split('.')[0]+'-auth-token.0'
const authHeaders={'x-uptilldawn-auth-runtime':'native-original-source','cache-control':'private, no-store'}
function scenario({wrongActor=false,replayAccepted=false}={}){
 let visits=0,updates=0
 const binding={fetch:async r=>{
  const u=new URL(r.url);assert.equal(u.origin,MAIN_ORIGIN);assert.equal(r.redirect,'manual')
  const respond=(body,headers=authHeaders,status=200)=>Response.json(body,{status,headers})
  if(u.pathname==='/auth/callback'){
   assert.equal(u.searchParams.get('type'),'recovery');assert.equal(u.searchParams.get('next'),'/auth/reset-password')
   assert.equal(u.searchParams.get('token_hash'),recoverySecret)
   const first=++visits===1||replayAccepted
   return new Response(null,{status:307,headers:{...authHeaders,
    Location:MAIN_ORIGIN+(first?'/auth/reset-password':'/forgot-password?error=invalid_or_expired'),
    ...(first?{'Set-Cookie':authCookie+'=recover; Path=/; Secure'}:{})}})
  }
  if(u.pathname==='/api/v1/session'){
   const authorization=r.headers.get('authorization')
   if(!authorization)return respond({},authHeaders,401)
   return respond({id:wrongActor?'other':id,role:'staff',effectiveRole:'staff',owner:false})
  }
  if(u.pathname==='/api/migration/view-data')return respond({value:{lastPortal:null}})
  const form=Object.fromEntries(await r.formData())
  if(u.pathname==='/api/auth/account-action'){
   if(form._action==='signOut')return respond({success:true})
   assert.equal(form._action,'updatePassword');assert.equal(form.password,newPassword)
   assert.equal(r.headers.get('cookie'),authCookie+'=recover');updates++
   return respond({success:true},{...authHeaders,'set-cookie':authCookie+'=; Path=/; Max-Age=0'})
  }
  assert.equal(u.pathname,'/api/auth/portal-login');assert.equal(form.email,hostedStaffFixtureEmail(run,attempt))
  if(form.password===password)return respond({code:'invalid_credentials'})
  assert.equal(form.password,newPassword);assert.equal(updates,1)
  return respond({success:true,redirectTo:'/'},{...authHeaders,'set-cookie':authCookie+'=new; Path=/; Secure'})
 }}
 return {run:()=>inspectHostedQaRecovery({binding,run,attempt,id,password,recoverySecret,newPassword,
  readIssuedToken:async()=> 'synthetic.jwt.Value'}),updates:()=>updates}
}
test('exact canonical recovery is single-use, clears session, verifies old and new credentials',async()=>{
 const x=scenario(),p=await x.run()
 assert.equal(p.canonicalRecoveryCallback&&p.tokenOneUse&&p.passwordChanged&&p.resetSessionCleared&&p.oldPasswordRejected&&p.newPasswordSignedIn,true)
 assert.equal(x.updates(),1)
})
test('unexpected identity or replay acknowledgment prevents mutation',async()=>{
 for(const [options,code] of [[{wrongActor:true},/EXACT_RESET_ACTOR/],[{replayAccepted:true},/CALLBACK_REDIRECT/]]){
  const x=scenario(options);await assert.rejects(x.run(),code);assert.equal(x.updates(),0)
 }
})
