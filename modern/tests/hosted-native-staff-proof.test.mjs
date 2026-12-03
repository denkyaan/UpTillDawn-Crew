import {test} from 'node:test'
import assert from 'node:assert/strict'
import {MAIN_ORIGIN,MAIN_QA_DATABASE} from '../src/api/runtime-scope.ts'
import {hostedStaffFixtureEmail,inspectHostedNativeStaff} from './hosted-native-staff-proof.mjs'

const run='1209',attempt='2',email=hostedStaffFixtureEmail(run,attempt),password='local-test-value-1234567890-abcdef'
const id='abcde123-aaaa-bbbb-cccc-aaaaaaaaaaaa'
const issued='local-fake-session.local-fake-payload.local-fake-signature'
const readIssuedToken=async value=>{assert.equal(value,cookie+'=test-only');return issued}
const cookie='sb-'+new URL(MAIN_QA_DATABASE).hostname.split('.')[0]+'-auth-token.0'
function fixture({wrong=false,domain=false,portal='staff',dbRole='staff',destination='/',effectiveRole='staff'}={}){
 const visited=[]
 return {visited,fetch:async r=>{
  const url=new URL(r.url);visited.push(url.pathname);assert.equal(url.origin,MAIN_ORIGIN)
  assert.equal(r.redirect,'manual')
  const respond=(payload,init={})=>Response.json(payload,init)
  const headers={'cache-control':'private, no-store'}
  if(url.pathname==='/api/auth/portal-login'){
   const form=await r.formData()
   assert.deepEqual(Object.fromEntries(form),{email:hostedStaffFixtureEmail(run,attempt,portal),password,portal})
   return respond({success:true,redirectTo:destination},{headers:{...headers,'x-uptilldawn-auth-runtime':'native-original-source',
    'set-cookie':cookie+'=test-only; Path=/; Secure; SameSite=Lax'+(domain?'; Domain=example.com':'')}})
  }
  if(url.pathname==='/api/v1/session'){
   if(!r.headers.has('authorization'))return respond({},{status:401,headers})
   assert.equal(r.headers.get('authorization'),'Bearer '+issued)
   return respond({id:wrong?'bad':id,role:dbRole,effectiveRole,owner:false},{headers})
  }
  assert.equal(r.headers.get('cookie'),cookie+'=test-only')
  if(url.pathname==='/api/migration/view-data')return respond({value:{lastPortal:null}},{headers})
  assert.equal(url.pathname,'/api/auth/account-action')
  assert.equal((await r.formData()).get('_action'),'signOut')
  return respond({success:true,redirectTo:'/login'},{headers})
 }}
}

test('exact Staff QA identity can carry the real form, session cookie and logout contracts',async()=>{
 const binding=fixture()
 assert.deepEqual(await inspectHostedNativeStaff({binding,run,attempt,email,password,id,readIssuedToken}),
  {directForm:true,canonicalPortalRedirect:true,hostOnlySessionCookie:true,expectedPortalRead:true,nativeLogout:true})
 assert.deepEqual(binding.visited,['/api/v1/session','/api/auth/portal-login','/api/v1/session','/api/migration/view-data','/api/auth/account-action'])
})

test('not even a logout for an unexpected identity, foreign cookie or shared account address',async()=>{
 for(const [options,code] of [[{wrong:true},/EXPECTED_OPERATIONAL_IDENTITY/],[{domain:true},/COOKIE_SHAPE/]]){
  const binding=fixture(options)
  await assert.rejects(inspectHostedNativeStaff({binding,run,attempt,email,password,id,readIssuedToken}),code)
  assert.ok(!binding.visited.includes('/api/auth/account-action'))
 }
 const binding=fixture()
 await assert.rejects(inspectHostedNativeStaff({binding,run,attempt,email:'e2e-staff@uptilldawn.test',password,id,readIssuedToken}),/FIXTURE/)
 assert.equal(binding.visited.length,0)
})

test('all operational portals use the correct form and destination without temporary admin or Maker accounts',async()=>{
 for(const [portal,dbRole,destination] of [['responsible','responsible_lead','/'],['promotion','staff','/portals/promotion'],
  ['administration','staff','/portals/administration']]){
  const binding=fixture({portal,dbRole,destination})
  const proof=await inspectHostedNativeStaff({binding,run,attempt,email:hostedStaffFixtureEmail(run,attempt,portal),password,id,readIssuedToken,portal})
  assert.equal(proof.canonicalPortalRedirect&&proof.expectedPortalRead,true)
 }
 const binding=fixture()
 await assert.rejects(inspectHostedNativeStaff({binding,run,attempt,email,password,id,readIssuedToken,portal:'admin'}),/ROLE_SCOPE/)
 assert.equal(binding.visited.length,0)
})

test('an unassigned Responsible retains the canonical role but must not be elevated',async()=>{
 const portal='responsible',binding=fixture({portal,dbRole:'responsible_lead',effectiveRole:'responsible_lead'})
 await assert.rejects(inspectHostedNativeStaff({binding,run,attempt,email:hostedStaffFixtureEmail(run,attempt,portal),
  password,id,readIssuedToken,portal}),/EXPECTED_UNASSIGNED_EFFECTIVE_STAFF/)
 assert.ok(!binding.visited.includes('/api/auth/account-action'))
})
