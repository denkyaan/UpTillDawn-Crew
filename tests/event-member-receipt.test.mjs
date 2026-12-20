import test from 'node:test'
import assert from 'node:assert/strict'
import {confirmEventMemberWrite} from '../lib/crew/event-member-receipt.ts'

const event='daaaaaaa-0000-4000-8000-000000000001'
const ids=['daaaaaaa-0000-4000-8000-000000000002','daaaaaaa-0000-4000-8000-000000000003']
const rows=ids.map((user_id,i)=>({event_id:event,user_id,event_role:i?'employee':'responsible_lead'}))
const uncertain={cause:'platform_operation_unknown'}
test('membership confirmation is complete over an unordered, case-normalized receipt',async()=>{
 const data=rows.map(row=>({...row,event_id:event.toUpperCase(),user_id:row.user_id.toUpperCase()})).reverse()
 await confirmEventMemberWrite(rows,async()=>({data,error:null}))
 for(const invalid of [[rows[0]], [rows[0],rows[0]], [rows[0],null], [rows[0],{...rows[1],user_id:123}], [rows[0],{...rows[1],event_id:123}]]){
  await assert.rejects(confirmEventMemberWrite(rows,async()=>({data:invalid,error:null})),uncertain)
 }
})
test('membership observes known rejection and bounds transport without replay',async()=>{
 await assert.rejects(confirmEventMemberWrite(rows,async()=>({error:{code:'23514'}})),{cause:'platform_operation_rejected'})
 await assert.rejects(confirmEventMemberWrite(rows,async()=>({error:{code:'57014'}})),uncertain)
 let dispatched=0
 let captured
 await assert.rejects(confirmEventMemberWrite(rows,signal=>{captured=signal;dispatched++;return new Promise(()=>{})},undefined,10),uncertain)
 assert.equal(captured.aborted,true)
 await assert.rejects(confirmEventMemberWrite(rows,async()=>{dispatched++;return {data:rows,error:null}},AbortSignal.abort()),uncertain)
 assert.equal(dispatched,1)
})
