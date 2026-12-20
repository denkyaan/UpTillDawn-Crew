import test from 'node:test'
import assert from 'node:assert/strict'
import {confirmPlatformRow,knowledgeArticleEvent,platformOperationReceipt,platformOperationFailure,PlatformOperationFailure} from '../lib/administration/platform-operation-receipts.ts'

const zero='00000000-0000-0000-0000-000000000000'
const event='aa19f316-9231-4d24-a9b9-37e586a1d9bf'
const entry='b2f3cb00-1595-4efa-b453-10bfc3cfb6af'

test('Event templates, planning decisions and snapshots never confirm a placeholder identifier',async()=>{
 for(const rpc of ['upt_capture_event_template','upt_apply_event_template','upt_snapshot_platform_configuration','upt_apply_planning_recommendation']){
  let writes=0
  for(const data of [zero,{},null,'pending']){
   await assert.rejects(platformOperationReceipt(rpc,event,async()=>{writes++;return {data,error:null}}),{cause:'platform_operation_unknown'})
  }
  assert.equal(await platformOperationReceipt(rpc,event,async()=>{writes++;return {data:entry,error:null}}),entry)
  assert.equal(writes,5)
 }
 for(const id of [zero,'pending']){
  await assert.rejects(confirmPlatformRow(id,async()=>{assert.fail('write with no selected row')}),{cause:'platform_operation_rejected'})
 }
 assert.equal(await confirmPlatformRow(entry,async id=>({data:{id},error:null})),entry)
})

test('Knowledge articles use only a confirmed workplace event and never an absent placeholder scope',async()=>{
 const lookup=(data,error=null)=>async id=>{
  assert.equal(id,entry)
  return {data,error}
 }
 assert.equal(await knowledgeArticleEvent(event,null,async()=>assert.fail('unexpected lookup')),event)
 assert.equal(await knowledgeArticleEvent(null,entry,lookup({id:entry,event_id:event})),event)
 assert.equal(await knowledgeArticleEvent(event.toUpperCase(),entry,lookup({id:entry.toUpperCase(),event_id:event})),event)
 for(const result of [null,{id:entry,event_id:zero},{id:entry,event_id:'missing'},{id:event,event_id:event}]){
  await assert.rejects(knowledgeArticleEvent(null,entry,lookup(result)),{cause:'platform_operation_rejected'})
 }
 await assert.rejects(knowledgeArticleEvent(event,entry,lookup({id:entry,event_id:entry})),{cause:'platform_operation_rejected'})
 const aborted=new AbortController()
 aborted.abort()
 await assert.rejects(knowledgeArticleEvent(null,entry,async()=>assert.fail('cancelled workplace read'),aborted.signal),{cause:'platform_operation_rejected'})
})

test('Event report must match the event and accounting totals; legitimate zero counts remain visible',async()=>{
 const valid={eventId:event,generatedAt:'2026-12-20T14:00:02.173925+00:00',costEstimateOnly:true,
  plannedCrew:20,attendedCrew:18,noShows:2,incidents:0,completedTasks:3,incompleteTasks:1,missingItems:0,damagedItems:0,
  plannedMinutes:425,workedMinutes:475,breakMinutes:30,netWorkedMinutes:445,varianceMinutes:20,
  missingValueCents:0,damagedValueCents:0,estimatedStaffCostCents:78500}
 for(const [selected,data] of [
  [null,valid],[zero,{...valid,eventId:zero}],[event,null],[event,[valid]],[entry,valid],
  [event,{...valid,generatedAt:'2026-02-31T14:00:02Z'}],[event,{...valid,costEstimateOnly:false}],
  [event,{...valid,incidents:'0'}],[event,{...valid,incidents:-1}],[event,{...valid,workedMinutes:NaN}],
  [event,{...valid,damagedValueCents:Number.MAX_SAFE_INTEGER+1}],
  [event,{...valid,netWorkedMinutes:400}],[event,{...valid,varianceMinutes:21}],
 ]){
  await assert.rejects(platformOperationReceipt('upt_generate_event_report',selected,async()=>({data,error:null})),
   {cause:'platform_operation_unknown'})
 }
 assert.deepEqual(await platformOperationReceipt('upt_generate_event_report',event,async()=>({data:valid,error:null})),valid)
 assert.equal(await platformOperationReceipt('upt_generate_planning_recommendations',event,async()=>({data:0,error:null})),0)
})

test('Unsupported actions never write; locale-specific failures keep rejected settings separate from uncertain results',async()=>{
 await assert.rejects(platformOperationReceipt('not_a_platform_operation',event,async()=>assert.fail('unsupported action requested')),
  {cause:'platform_operation_rejected'})
 for(const [lang,word] of [['fr','paramètre'],['de','Einstellung'],['en','setting'],['nl','instelling']]){
  const request=new Request('https://fixture.invalid/admin/platform',{headers:{cookie:'uptilldawn-language='+lang}})
  const setting=platformOperationFailure(request,new PlatformOperationFailure('rejected',true))
  assert.equal(setting.status,422)
  assert.ok((await setting.json()).error.includes(word))
  const unknown=platformOperationFailure(request,new PlatformOperationFailure('unknown',true))
  assert.equal(unknown.status,409)
  assert.equal((await unknown.json()).code,'platform_operation_unknown')
 }
})
