import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {validateUnchangedCutoverTargets as validate} from '../scripts/main-cutover-cloud-preflight.mjs'

const binding={validatedSha:'a'.repeat(40),runId:'514237777888',attempt:'1'}
const one=worker=>({worker,percentage:100,versionId:'v',deploymentId:'d',scriptEtag:'f'.repeat(64)})
const baseline={...binding,main:one('uptilldawn-main'),temporary:one('uptilldawn-modern-main')}
const drill={scope:'private-unrouted-inert-cloudflare-worker',runId:binding.runId,attempt:'1',
 privateExposureVerified:true,fixtureRemoved:true,versionRollbackVerified:true,traffic100PercentPriorVersion:true,
 mainRollbackRehearsed:false}

test('retained rollback versions and isolated cloud drill do not authorize a live cutover',()=>{
 const report=validate(baseline,structuredClone(baseline),drill)
 assert.equal(report.bothActiveWorkerVersionsUnchanged,true)
 assert.equal(report.privateFixtureRollbackVerified,true)
 assert.equal(report.mainRollbackRehearsed,false)
 assert.equal(report.mainCutoverAllowed,false)
 assert.equal(report.productionTouched,false)
})
test('fail closed on changed traffic or version, wrong scope, or missing cleanup',()=>{
 for(const patch of [{main:{...baseline.main,percentage:50}},
  {temporary:{...baseline.temporary,versionId:'moved'}},{runId:'another'}])
  assert.throws(()=>validate(baseline,{...baseline,...patch},drill),/TARGET_CHANGED/)
 assert.throws(()=>validate(baseline,baseline,{...drill,fixtureRemoved:false}),/DRILL_MISSING/)
 assert.throws(()=>validate(baseline,baseline,{...drill,attempt:'2'}),/DRILL_MISSING/)
})
test('cloud preflight marker exits before either publishing job is eligible',()=>{
 const workflow=readFileSync(new URL('../.github/workflows/deploy-main.yml',import.meta.url),'utf8')
 const marker=workflow.slice(workflow.indexOf("if [[ \"$commit_subject\" == '[main-cutover-cloud-preflight]'"))
 assert.ok(marker.indexOf("'eligible=false'")>=0&&marker.indexOf("'eligible=false'")<marker.indexOf('exit 0'))
 assert.ok(marker.indexOf('exit 0')<marker.indexOf("'eligible=true'"))
 const job=workflow.slice(workflow.indexOf('  qa-main-cutover-cloud-preflight:'),workflow.indexOf('\n  validate-trigger:'))
 assert.doesNotMatch(job,/needs: \[?deploy|wrangler deploy|workflow_dispatch/)
 assert.match(job,/private_cutover_cloud_preflight == 'true'/)
 assert.ok(!job.includes('before.json')&&!job.includes('preflight/*.json'))
})
