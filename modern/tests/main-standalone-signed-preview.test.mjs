import test from 'node:test'
import assert from 'node:assert/strict'
import {makeSignedMainPreviewSessions,mainPreviewQaAccounts} from '../scripts/main-standalone-signed-preview.mjs'
import {MAIN_ORIGIN,MAIN_QA_DATABASE,PRODUCTION_ORIGIN} from '../src/api/runtime-scope.ts'
const uuid=n=>String(n).repeat(8)+'-1111-4111-8111-111111111111'
const version=uuid(9)
const account=n=>({id:uuid(n),role:n<3?'admin':'staff',effectiveRole:n<3?'admin':'staff',owner:false})
const tok=(n,dup=false)=>['eyFakeHeader',Buffer.from(JSON.stringify({sub:uuid(n),session_id:uuid(dup?1:n)})).toString('base64url'),'fakeSignature'].join('.')
const opts={database:MAIN_QA_DATABASE,publishableKey:'sb_publishable_fake',password:'only-a-deterministic-fixture-password'}
function fake({badReference=false,duplicate=false,wrongRole=false,logoutError=false}={}){
 let created=0,reads=0,revocations=0
 const createClient=(url,key,config)=>{
  assert.equal(url,MAIN_QA_DATABASE)
  assert.ok(key.startsWith('sb_publishable_'))
  assert.deepEqual(config,{auth:{persistSession:false,autoRefreshToken:false,detectSessionInUrl:false}})
  const n=++created,f=account(n)
  return {
   auth:{
    async signInWithPassword({email}){assert.equal(email,mainPreviewQaAccounts[n-1]);return {data:{user:{id:f.id},session:{access_token:tok(n,duplicate)}}}},
    async signOut({scope}){assert.equal(scope,'local');revocations++;return logoutError?{error:'not revoked'}:{error:null}}
   },
   rpc(name){
    assert.equal(name,'upt_current_session_context')
    return {abortSignal:async()=>({data:[{id:f.id,role:f.role,effective_role:f.effectiveRole,is_owner:false,
     approved:true,account_blocked:badReference&&n===2}]})}
   }
  }
 }
 const fetchImpl=async(url,input)=>{
  const n=++reads,f=account(n)
  assert.equal(url,MAIN_ORIGIN+'/api/v1/session')
  assert.equal(input.method,'GET')
  assert.equal(input.redirect,'error')
  assert.equal(input.headers.Authorization,'Bearer '+tok(n))
  assert.equal(input.headers['Cloudflare-Workers-Version-Overrides'],'uptilldawn-main="'+version+'"')
  return Response.json(wrongRole?{...f,role:'other'}:f,{headers:{'Cache-Control':'private, no-store'}})
 }
 return {get created(){return created},get reads(){return reads},get revocations(){return revocations},
  sessions:more=>makeSignedMainPreviewSessions({...opts,createClient,fetchImpl,...more})}
}
const target={origin:MAIN_ORIGIN,worker:'uptilldawn-main',version}
test('checks exactly seven signed reference and hosted identities, then revokes all seven sessions',async()=>{
 const x=fake(),s=await x.sessions()
 const result=await s.read(target)
 await s.close()
 assert.deepEqual(result,{hostedSignedAccounts:7,distinctSessions:7,sourceRoleFlagsVerified:true,businessWrites:0,productionTouched:false})
 assert.equal(x.revocations,7)
 assert.ok(!JSON.stringify(result).includes(uuid(1)))
})
test('wrong cloud target is never sent credentials and role mismatches cannot give acceptance',async()=>{
 const x=fake({wrongRole:true}),s=await x.sessions()
 await assert.rejects(s.read({...target,origin:PRODUCTION_ORIGIN}),/CLOUD_TARGET/)
 assert.equal(x.reads,0)
 await assert.rejects(s.read(target),/IDENTITY_DIVERGED/)
 await s.close()
 assert.equal(x.revocations,7)
})
test('failure preparing or revoking a QA session cannot produce a clean report',async()=>{
 for(const bad of [{badReference:true},{duplicate:true}]){
  const x=fake(bad)
  await assert.rejects(x.sessions(),/REFERENCE_SCOPE|DISTINCT_ACCOUNTS/)
  assert.equal(x.revocations,2)
  assert.equal(x.reads,0)
 }
 const x=fake({logoutError:true}),s=await x.sessions()
 await assert.rejects(s.close(),/CLEANUP_INCOMPLETE/)
 assert.equal(x.revocations,7)
})
