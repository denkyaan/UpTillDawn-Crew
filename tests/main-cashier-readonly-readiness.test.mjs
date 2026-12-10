import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {inspectCashierReadiness} from '../scripts/main-cashier-readonly-readiness.mjs'

const sha='a'.repeat(40)
const options={ref:'refs/heads/main',repo:'denkyaan/UpTillDawn-Crew',sha,event:'workflow_run',
 subject:'[main-audit-standalone-readonly] [main-cashier-readiness] Restrict the Main test register',
 readHead:()=>({local:sha,remote:sha}),
 readCloud:()=>({worker:'uptilldawn-main',versionId:'private',percentage:100,readOnly:true,activeVersionIdentified:true,
  versionMetadataVerified:true,productionTouched:false})}
test('checks current canonical Main twice and emits only a read-only verdict',async()=>{
 let reads=0
 const proof=await inspectCashierReadiness({...options,readHead:()=>{reads++;return options.readHead()}})
 assert.equal(reads,2)
 assert.deepEqual(proof,{sha,mainRollbackTargetVerified:true,versionChanged:false,productionTouched:false,trialActivated:false})
})
test('pull requests, production, other repositories and ordinary deploys never inspect Cloudflare',async()=>{
 for(const option of [{ref:'refs/heads/production'},{repo:'outside/repo'},{event:'pull_request'},{subject:'[main-audit-standalone] Publish'},
  {subject:'[main-audit-standalone-readonly] Unrelated read-only audit'}]){
  await assert.rejects(inspectCashierReadiness({...options,...option,readCloud:()=>assert.fail('wrong workflow')}),/SCOPE/)
 }
})
test('aborts on source drift and noncanonical cloud observations',async()=>{
 let reads=0
 await assert.rejects(inspectCashierReadiness({...options,readHead:()=>({local:sha,remote:++reads===1?sha:'b'.repeat(40)})}),/SOURCE_DRIFT/)
 for(const change of [{worker:'uptilldawn-production'},{percentage:95},{readOnly:false},{versionMetadataVerified:false}]){
  await assert.rejects(inspectCashierReadiness({...options,readCloud:()=>({...options.readCloud(),...change})}),/VERSION/)
 }
})

test('the operational verifier remains in the Main release gate, not a browser or new workflow',()=>{
 const deploy=readFileSync('.github/workflows/deploy-main.yml','utf8')
 const [audit,gate]=deploy.split('  qa-published-standalone-main:')[1].split('  validate-trigger:')
 assert.doesNotMatch(audit,/CLOUDFLARE_API_TOKEN|CLOUDFLARE_MAIN_READ_TOKEN|main-cashier-readonly-readiness/)
 assert.match(gate,/SOURCE_EVENT.*push.*SOURCE_BRANCH.*main/)
 assert.match(gate,/SOURCE_RESULT.*success/)
 assert.match(gate,/\[main-audit-standalone-readonly\] \[main-cashier-readiness\]/)
 assert.match(gate,/steps\.check\.outputs\.cashier_readiness == 'true'/)
 assert.match(gate,/persist-credentials: false/)
 assert.match(gate,/run: node scripts\/main-cashier-readonly-readiness\.mjs/)
 assert.doesNotMatch(gate,/playwright|npm ci|wrangler|apply_migration|SUPABASE.*KEY/)
})
