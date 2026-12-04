import test from 'node:test'
import assert from 'node:assert/strict'
import {liveVerdict} from '../modern/scripts/qa-live-verdict.mjs'
const keys=['QA_TRANSPORT_OUTCOME','QA_LOGIN_OUTCOME','QA_ROLES_OUTCOME','QA_SESSIONS_OUTCOME','QA_DEEP_OUTCOME','QA_ACTIONS_OUTCOME']
const good=Object.fromEntries([['QA_VALIDATED_SHA','a'.repeat(40)],...keys.map(key=>[key,'success'])])
test('only a valid exact SHA and six successful live QA stages can pass selected read-only checks',()=>{
 const report=liveVerdict(good)
 assert.equal(report.allReadOnlyStagesPassed,true)
 for(const key of keys)for(const outcome of ['failure','cancelled','skipped','',undefined,'bogus']){
  const bad=liveVerdict({...good,[key]:outcome})
  assert.equal(bad.allReadOnlyStagesPassed,false,key+' '+outcome)
 }
 assert.equal(liveVerdict({...good,QA_VALIDATED_SHA:'wrong'}).allReadOnlyStagesPassed,false)
 assert.equal(report.mainCutoverAllowed,false)
 assert.equal(report.productionReady,false)
 assert.equal(report.providerParityVerified,false)
 assert.equal(report.offlineReplayVerified,false)
 assert.equal(report.makerPositiveFlowVerified,false)
 assert.equal(report.businessWriteParityVerified,false)
})
