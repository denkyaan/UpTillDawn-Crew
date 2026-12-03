import test from 'node:test'
import assert from 'node:assert/strict'
import {MAIN_ORIGIN,MAIN_QA_DATABASE} from '../src/api/runtime-scope.ts'
import {headProofReadOnlyEnv,inspectHeadFixture,inspectHostedNativeHead} from './hosted-native-head-proof.mjs'

const id='40000000-0000-4000-8000-000000000091'
const qa='e2e-head-admin@uptilldawn.test'
const token='only.issued.synthetic'
const key='sb-'+new URL(MAIN_QA_DATABASE).hostname.split('.')[0]+'-auth-token'
const env={SUPABASE_URL:MAIN_QA_DATABASE,UPT_MIGRATION_NATIVE_AUTH_ENABLED:'true',
 UPT_MIGRATION_RUNTIME_TARGET:'main-standalone',UPT_MIGRATION_ALLOW_WRITES:'false',
 UPT_MIGRATION_SCANNING_ENABLED:'false',UPT_MIGRATION_OAUTH_ENABLED:'false',
 UPT_MIGRATION_EMAIL_CALLBACK_READY:'false'}

test('private signed Head proof requires a standalone exact QA runtime with public writes off',()=>{
 assert.equal(headProofReadOnlyEnv(env),true)
 for(const diff of [{SUPABASE_URL:'https://example.invalid'},{UPT_MIGRATION_ALLOW_WRITES:'true'},
  {UPT_MIGRATION_NATIVE_AUTH_ENABLED:'false'},{MAIN_AUTH_RUNTIME:{}}])
  assert.equal(headProofReadOnlyEnv({...env,...diff}),false)
})

function service({email=qa,mode='admin',role='admin'}={}){
 const data={upt_organization_leadership:{user_id:id},profiles:{role,approved:true,account_blocked:false},admin_role_modes:{active_role:mode}}
 return {auth:{admin:{getUserById:async(userId)=>({data:{user:{id:userId,email}}})}},
  from(table){return {select:()=>({eq:()=>({maybeSingle:async()=>({data:data[table]})})})}}}
}
test('read-only fixture check refuses a non-QA seat, role, or changed preview mode',async()=>{
 assert.equal(await inspectHeadFixture(service()),id)
 for(const patch of [{email:'other@example.invalid'},{mode:'staff'},{role:'staff'}])
  await assert.rejects(inspectHeadFixture(service(patch)),/QA_IDENTITY/)
})

function setup({owner=false,readStatus=200}={}){
 const requests=[],ended=[]
 const options={expectedId:id,password:'synthetic QA password 24++',binding:{async fetch(req){
  assert.equal(req.redirect,'manual')
  const u=new URL(req.url)
  assert.equal(u.origin,MAIN_ORIGIN)
  requests.push(u.pathname)
  if(u.pathname==='/api/auth/admin-login'){
   const body=new URLSearchParams(await req.text())
   assert.equal(body.get('email'),qa)
   return new Response(null,{status:303,headers:{Location:MAIN_ORIGIN+'/admin','x-uptilldawn-auth-runtime':'native-original-source',
    'Cache-Control':'private, no-store','Set-Cookie':key+'=exact; Path=/; Secure'}})
  }
  if(u.pathname==='/api/v1/session'){
   assert.equal(req.headers.get('authorization'),'Bearer '+token)
   return Response.json({id,role:'admin',effectiveRole:'admin',owner})
  }
  assert.equal(u.pathname,'/api/migration/view-data')
  assert.equal(req.headers.get('cookie'),key+'=exact')
  assert.deepEqual(await req.json(),{id:'portal-preference',args:[]})
  return Response.json({value:{lastPortal:null}},{status:readStatus})
 }},readIssuedToken:async(cookie)=>{assert.equal(cookie,key+'=exact');return token},
 endOnlyThisSession:async t=>{ended.push(t);return true},verifyHeadUnchanged:async()=>true}
 return {options,requests,ended}
}
test('validates exact native Admin session and ends only that session',async()=>{
 const x=setup()
 assert.equal((await inspectHostedNativeHead(x.options)).separateFromMaker,true)
 assert.deepEqual(x.requests,['/api/auth/admin-login','/api/v1/session','/api/migration/view-data'])
 assert.deepEqual(x.ended,[token])
 const failedRead=setup({readStatus:503})
 await assert.rejects(inspectHostedNativeHead(failedRead.options),/SIGNED_COOKIE_READ/)
 assert.deepEqual(failedRead.ended,[token])
 const maker=setup({owner:true})
 await assert.rejects(inspectHostedNativeHead(maker.options),/EXACT_SIGNED_ADMIN/)
 assert.deepEqual(maker.ended,[])
})
