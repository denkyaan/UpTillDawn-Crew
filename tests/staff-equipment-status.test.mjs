import assert from 'node:assert/strict'
import test from 'node:test'
import {loadStaffEquipmentStatus} from '../lib/staff-equipment-status.ts'

const user='staff-1',item={id:'issue-1',user_id:user},report={id:'report-1',user_id:user}
const ok=data=>async()=>({data,error:null})

test('verified material state keeps issue and report results distinct',async()=>{
 assert.deepEqual(await loadStaffEquipmentStatus(user,ok([item]),ok([report])),[[item],[report]])
})
test('explicit empty lists are valid; missing results are not silently treated as empty',async()=>{
 assert.deepEqual(await loadStaffEquipmentStatus(user,ok([]),ok([])),[[],[]])
 await assert.rejects(loadStaffEquipmentStatus(user,ok([item]),ok(null)),/status unavailable/)
 await assert.rejects(loadStaffEquipmentStatus(user,ok(null),ok([report])),/status unavailable/)
})
for(const [name,read] of [
 ['a database error',async()=>({data:[report],error:new Error('failed')} )],
 ['unexpected response object',ok({id:'invalid'})],
 ['missing row',ok([null])],
 ['another person’s row',ok([{...report,user_id:'other'}])],
 ['an anonymous row',ok([{...report,id:''}])],
 ['a repeated row',ok([report,report])],
]){
 test('material state is not confirmed given '+name,async()=>{
  await assert.rejects(loadStaffEquipmentStatus(user,ok([item]),read),/status unavailable/)
 })
}
test('a stalled request expires without treating prior or late results as confirmed',async()=>{
 let release,observed
 const run=loadStaffEquipmentStatus(user,ok([item]),signal=>{
  observed=signal
  return new Promise(resolve=>{release=resolve})
 },undefined,20)
 await assert.rejects(run,{name:'TimeoutError'})
 assert.equal(observed.aborted,true)
 release({data:[report],error:null})
})
test('a changed scope cancels both in-flight material reads',async()=>{
 const cancel=new AbortController(),signals=[]
 const run=loadStaffEquipmentStatus(user,
  async signal=>{signals.push(signal);return {data:[item],error:null}},
  signal=>{signals.push(signal);return new Promise(()=>{})},cancel.signal)
 await Promise.resolve()
 cancel.abort()
 await assert.rejects(run,{name:'AbortError'})
 assert.equal(signals.length,2)
 assert.ok(signals.every(signal=>signal.aborted))
})
