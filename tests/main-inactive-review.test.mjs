import test from 'node:test'
import assert from 'node:assert/strict'
import {redactInactiveReview} from '../scripts/main-inactive-review.mjs'

const version='10000000-0000-4000-8000-000000000001'
const active='10000000-0000-4000-8000-000000000002'
const candidate='10000000-0000-4000-8000-000000000003'
const versionOther='10000000-0000-4000-8000-000000000004'
const activeOther='10000000-0000-4000-8000-000000000005'
const h='a'.repeat(64),scope={validatedSha:'b'.repeat(40),runId:'1000',runAttempt:'1'}
const main={worker:'uptilldawn-main',versionId:version,deploymentId:active,percentage:100,scriptEtag:h,versionMetadataVerified:true}
const temporary={...main,worker:'uptilldawn-modern-main',versionId:versionOther,deploymentId:activeOther}
const baseline={...scope,main,temporary}
const receipt={...scope,worker:main.worker,legacyVersionId:version,activeDeploymentId:active,candidateVersionId:candidate,
 cloudVersionHash:h,versionUploaded:true,publicPreviewEnabled:false,attached:false,trafficChanged:false,
 allowCutover:false,productionTouched:false}
test('exact inactive candidate and retained rollback proof expose no private identifiers',()=>{
 const r=redactInactiveReview(baseline,structuredClone(baseline),receipt)
 assert.equal(r.standaloneReadOnlyCandidateRetained,true)
 assert.equal(r.existingAndTemporaryMainActiveVersionsUnchanged,true)
 assert.equal(r.existingMainRollbackVersionVerified,true)
 for(const k of ['mainRollbackRehearsed','mainCutoverAllowed','physicalDatabaseRestoreVerified','productionTouched','trafficChanged'])
  assert.equal(r[k],false)
 for(const secret of [version,active,candidate,versionOther,activeOther,h])
  assert.equal(JSON.stringify(r).includes(secret),false)
})
test('rejects a stale receipt, preview exposure, attach, traffic flip or changed active version',()=>{
 for(const patch of [{...receipt,runAttempt:'2'},{...receipt,publicPreviewEnabled:true},{...receipt,attached:true},
  {...receipt,trafficChanged:true},{...receipt,candidateVersionId:version},{...receipt,legacyVersionId:versionOther}])
  assert.throws(()=>redactInactiveReview(baseline,baseline,patch),/MAIN_INACTIVE_REVIEW_/)
 for(const after of [{...baseline,main:{...main,deploymentId:activeOther}},{...baseline,temporary:{...temporary,percentage:90}},
  {...baseline,main:{...main,scriptEtag:'b'.repeat(64)}}])
  assert.throws(()=>redactInactiveReview(baseline,after,receipt),/ACTIVE_TARGET_CHANGED/)
})
