import test from 'node:test'
import assert from 'node:assert/strict'
import {inspectMainRollbackTarget} from '../scripts/main-rollback-target.mjs'

const account='a'.repeat(32)
const token='synthetic-key'
const id='11111111-1111-4111-8111-111111111111'
const version='22222222-2222-4222-8222-222222222222'
const other='33333333-3333-4333-8333-333333333333'
const deploy=(v=version,percentage=100)=>({id,strategy:'percentage',versions:[{version_id:v,percentage}],author_email:'ignored@example.invalid'})
const hash='8'.repeat(64)
const content={id:version,resources:{script:{etag:hash,handlers:['fetch']},script_runtime:{compatibility_date:'2026-11-19'},
 bindings:[{type:'secret_text',name:'PRIVATE',text:'not-a-real-secret'}]},metadata:{author_email:'ignored@example.invalid'}}
function fixture({start=deploy(),detail=start,remoteVersion=content,end=start}={}){
 const calls=[]
 const fetchImpl=async(url,params)=>{
  const path='/client/v4/accounts/'+account+'/workers/scripts/uptilldawn-main'
  const expected=[path+'/deployments',path+'/deployments/'+id,path+'/versions/'+version,path+'/deployments']
  const target=new URL(url)
  assert.equal(target.origin,'https://api.cloudflare.com')
  assert.equal(target.pathname,expected[calls.length])
  assert.equal(params.method,'GET')
  assert.equal(params.redirect,'error')
  assert.equal(params.headers.Authorization,'Bearer '+token)
  const step=calls.push(target.pathname)
  return Response.json({success:true,result:[{deployments:[start]},detail,remoteVersion,{deployments:[end]}][step-1]})
 }
 return {calls,run:expectedVersion=>inspectMainRollbackTarget({account,token,expectedVersion,fetchImpl})}
}

test('reads only exact Main and records an active immutable rollback target without executing rollback',async()=>{
 const x=fixture()
 const result=await x.run(version)
 assert.equal(x.calls.length,4)
 assert.equal(result.versionId,version);assert.equal(result.deploymentId,id)
 assert.equal(result.scriptEtag,hash);assert.equal(result.compatibilityDate,'2026-11-19')
 assert.equal(result.versionMetadataVerified,true)
 assert.ok(!JSON.stringify(result).includes('not-a-real-secret'))
 assert.equal(result.rollbackRehearsed,false);assert.equal(result.cutoverAuthorized,false)
 assert.ok(!JSON.stringify(result).includes(token))
 assert.ok(!JSON.stringify(result).includes('@'))
})
test('rejects split traffic, stale expected version and deployment drift',async()=>{
 await assert.rejects(fixture({start:{...deploy(),versions:[...deploy(version,50).versions,...deploy(other,50).versions]}}).run(),/SINGLE_ACTIVE_VERSION/)
 await assert.rejects(fixture().run(other),/EXPECTED_VERSION_CHANGED/)
 await assert.rejects(fixture({end:deploy(other)}).run(),/CHANGED_DURING_READ/)
})

test('requires a retrievable exact prior version and verifies code and runtime identity',async()=>{
 await assert.rejects(fixture({remoteVersion:{...content,id:other}}).run(),/VERSION_MISMATCH/)
 await assert.rejects(fixture({remoteVersion:{...content,resources:{...content.resources,script:{etag:hash,handlers:['scheduled']}}}}).run(),/VERSION_CONTENT_UNVERIFIED/)
 await assert.rejects(fixture({remoteVersion:{...content,resources:{...content.resources,script_runtime:{compatibility_date:'wrong'}}}}).run(),/VERSION_RUNTIME_UNVERIFIED/)
})
