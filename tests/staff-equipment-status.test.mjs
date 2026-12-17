import assert from 'node:assert/strict'
import test from 'node:test'
import {loadStaffEquipmentStatus} from '../lib/staff-equipment-status.ts'

const user='staff-1'
const item={id:'issue-1',user_id:user,item_id:'stock-1',quantity:4,outstanding_quantity:1,issued_at:'2026-01-01T10:00:00Z',notes:null}
const report={id:'report-1',user_id:user,issue_id:item.id,status:'pending',condition:'returned',quantity:1,notes:null,decision_note:null}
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

test('optional equipment snapshots distinguish empty information from unconfirmed responses',async()=>{
 const {staffEquipmentNames,staffEquipmentMovements}=await import('../lib/staff-equipment-status.ts')
 const article={id:'fixture-stock',name:'Walkie'}
 const movement={id:'fixture-move',item_id:article.id,movement_type:'issued',notes:null,created_at:'2026-01-01T10:00:00Z',quantity:1}
 for(const [read,row] of [[staffEquipmentNames,article],[staffEquipmentMovements,movement]]){
  assert.deepEqual(read({data:[],error:null}),[])
  assert.deepEqual(read({data:[row],error:null}),[row])
  for(const receipt of [null,{error:null,data:null},{error:null,data:[null]},{error:null,data:[row,row]},
   {error:{code:'PGRST000'},data:[row]},{data:[row]},{error:null,data:[{...row,id:''}]}])assert.equal(read(receipt),null)
 }
 assert.equal(staffEquipmentNames({error:null,data:[{...article,name:' '}]}),null)
 for(const patch of [{item_id:''},{movement_type:5},{notes:{}},{created_at:'invalid'},{quantity:0.5}]){
  assert.equal(staffEquipmentMovements({error:null,data:[{...movement,...patch}]}),null)
 }
})

test('malformed write-relevant fields in material rows require readback',async()=>{
 for(const patch of [{item_id:''},{quantity:0},{quantity:'4'},{outstanding_quantity:-1},
  {outstanding_quantity:4.5},{outstanding_quantity:5},{notes:{}}]){
  await assert.rejects(loadStaffEquipmentStatus(user,ok([{...item,...patch}]),ok([report])),/status unavailable/)
 }
 for(const patch of [{issue_id:null},{issue_id:''},{status:'unknown'},{condition:'unknown'},
  {quantity:'1'},{quantity:0}]) {
  await assert.rejects(loadStaffEquipmentStatus(user,ok([item]),ok([{...report,...patch}])),/status unavailable/)
 }
 await assert.rejects(loadStaffEquipmentStatus(user,ok([item]),ok([report,{...report,id:'second'}])),/status unavailable/)
 // Independent bounded lists can legitimately contain a historical request for an issue outside the current issue window.
 const historical={...report,id:'historical',issue_id:'another',status:'cancelled'}
 assert.deepEqual(await loadStaffEquipmentStatus(user,ok([item]),ok([report,historical])),[[item],[report,historical]])
})
