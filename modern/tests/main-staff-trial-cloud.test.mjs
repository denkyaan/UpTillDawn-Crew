import test from 'node:test'
import assert from 'node:assert/strict'
import {assertScopedTrialRunner,createScopedTrialCloudOps} from '../scripts/main-staff-trial-cloud.mjs'
import {writableMainReleaseProfile} from '../scripts/main-writable-release-profile.mjs'

const sha='a'.repeat(40),etag='b'.repeat(64),version='11111111-2222-4333-8444-000000000001',deployment='11111111-2222-4333-8444-000000000002'
const env={GITHUB_ACTIONS:'true',GITHUB_REPOSITORY:'denkyaan/UpTillDawn-Crew',GITHUB_REF:'refs/heads/main',
 GITHUB_EVENT_NAME:'workflow_dispatch',GITHUB_ACTOR:'denkyaan',GITHUB_SHA:sha,GITHUB_RUN_ID:'123',GITHUB_RUN_ATTEMPT:'1',
 UPT_MAIN_STAFF_TRIAL_STAGE:'1',CLOUDFLARE_ACCOUNT_ID:'0'.repeat(32),CLOUDFLARE_API_TOKEN:'synthetic-unused-test-token'}
test('only protected Main dispatch can construct operational controls',()=>{
 assert.doesNotThrow(()=>assertScopedTrialRunner({env,commit:sha}))
 for(const change of [{GITHUB_EVENT_NAME:'pull_request'},{GITHUB_REPOSITORY:'someone/fork'},
  {GITHUB_REF:'refs/heads/production'},{UPT_MAIN_STAFF_TRIAL_STAGE:''},{GITHUB_SHA:'b'.repeat(40)}])
  assert.throws(()=>assertScopedTrialRunner({env:{...env,...change},commit:sha}),/RUNNER/)
 assert.throws(()=>createScopedTrialCloudOps({env,sourceSha:sha}),/FIXTURE_READER/)
})
const make=(mutate={})=>{
 const reads=[]
 const bindings=Object.entries(writableMainReleaseProfile().config.vars).map(([name,text])=>({name,text,type:'plain_text'}))
 const deploymentResponse={id:deployment,strategy:'percentage',versions:[{version_id:version,percentage:100}]}
 const detail={id:version,resources:{script:{etag,handlers:['fetch']},script_runtime:{compatibility_date:'2026-12-01'},bindings}}
 const response=result=>Response.json({success:true,result})
 const endpoint='https://api.cloudflare.com/client/v4/accounts/'+env.CLOUDFLARE_ACCOUNT_ID+'/workers/scripts/uptilldawn-main'
 const ops=createScopedTrialCloudOps({env,sourceSha:sha,readClosedFixture:()=>({closed:true}),exec:(ex,args)=>{
  assert.ok(ex==='git'||ex==='gh','cloud read never invokes version uploader')
  return mutate.head??sha
 },fetchImpl:async(url,options)=>{
  assert.equal(options.method,'GET')
  assert.equal(options.redirect,'error')
  assert.ok(url.startsWith(endpoint+'/'))
  assert.equal(options.headers.Authorization,'Bearer '+env.CLOUDFLARE_API_TOKEN)
  const path=url.slice(endpoint.length)
  reads.push(path)
  if(path==='/deployments')return response({deployments:[deploymentResponse]})
  if(path==='/deployments/'+deployment)return response(deploymentResponse)
  if(path==='/versions/'+version)return response(mutate.bindings?{...detail,resources:{...detail.resources,bindings:mutate.bindings(bindings)}}:detail)
  if(path==='/subdomain')return response({enabled:true,previews_enabled:mutate.preview??false})
  assert.fail('unexpected cloud path')
 }})
 return {ops,reads}
}
test('checks only canonical Main active deployment, bindings and disabled previews',async()=>{
 const {ops,reads}=make()
 const p=await ops.readCurrent()
 assert.equal(p.versionId,version)
 assert.equal(p.scriptEtag,etag)
 assert.equal(p.head,sha)
 assert.equal(p.target,'main-standalone')
 assert.equal(p.readOnly,true)
 assert.ok(reads.includes('/subdomain'))
 assert.equal(typeof ops.publish,'undefined')
 assert.equal(typeof ops.grant,'undefined')
})
test('unverified head, previews or active pilot stop Cloudflare staging',async()=>{
 const badHead=make({head:'d'.repeat(40)})
 await assert.rejects(badHead.ops.readCurrent(),/SOURCE_DRIFT/)
 assert.deepEqual(badHead.reads,[])
 await assert.rejects(make({preview:true}).ops.readCurrent(),/ACTIVE_SCOPE/)
 await assert.rejects(make({bindings:list=>[...list,{name:'UPT_STAFF_REGISTER_HTTP_ENABLED',type:'plain_text',text:'true'}]}).ops.readCurrent(),/ACTIVE_PILOT/)
})
