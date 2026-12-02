import test from 'node:test'
import assert from 'node:assert/strict'
import {inspectMainRollbackTarget} from '../scripts/main-rollback-target.mjs'

const account='a'.repeat(32)
const token='synthetic-key'
const id='11111111-1111-4111-8111-111111111111'
const version='22222222-2222-4222-8222-222222222222'
const other='33333333-3333-4333-8333-333333333333'
const deploy=(v=version,percentage=100)=>({id,strategy:'percentage',versions:[{version_id:v,percentage}],author_email:'ignored@example.invalid'})
function fixture({start=deploy(),detail=start,end=start}={}){
 const calls=[]
 const fetchImpl=async(url,params)=>{
  const path='/client/v4/accounts/'+account+'/workers/scripts/uptilldawn-main/deployments'
  const target=new URL(url)
  assert.equal(target.origin,'https://api.cloudflare.com')
  assert.equal(target.pathname,calls.length===1?path+'/'+id:path)
  assert.equal(params.method,'GET')
  assert.equal(params.redirect,'error')
  assert.equal(params.headers.Authorization,'Bearer '+token)
  const step=calls.push(target.pathname)
  return Response.json({success:true,result:[{deployments:[start]},detail,{deployments:[end]}][step-1]})
 }
 return {calls,run:expectedVersion=>inspectMainRollbackTarget({account,token,expectedVersion,fetchImpl})}
}

test('reads only exact Main and records an active immutable rollback target without executing rollback',async()=>{
 const x=fixture()
 const result=await x.run(version)
 assert.equal(x.calls.length,3)
 assert.equal(result.versionId,version);assert.equal(result.deploymentId,id)
 assert.equal(result.rollbackRehearsed,false);assert.equal(result.cutoverAuthorized,false)
 assert.ok(!JSON.stringify(result).includes(token))
 assert.ok(!JSON.stringify(result).includes('@'))
})
test('rejects split traffic, stale expected version and deployment drift',async()=>{
 await assert.rejects(fixture({start:{...deploy(),versions:[...deploy(version,50).versions,...deploy(other,50).versions]}}).run(),/SINGLE_ACTIVE_VERSION/)
 await assert.rejects(fixture().run(other),/EXPECTED_VERSION_CHANGED/)
 await assert.rejects(fixture({end:deploy(other)}).run(),/CHANGED_DURING_READ/)
})
