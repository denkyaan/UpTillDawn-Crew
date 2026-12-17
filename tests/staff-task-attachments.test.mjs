import test from 'node:test'
import assert from 'node:assert/strict'
import {readStaffTaskAttachments} from '../lib/crew/staff-task-attachments.ts'
const row={id:'fixture-attachment',task_id:'fixture-task',storage_path:'fixture/note.png'}
const result=data=>({data,error:null})

test('staff attachment reader accepts true empty and exact verified lists, skipping queries without eligible tasks',async()=>{
 assert.deepEqual(await readStaffTaskAttachments([],()=>assert.fail('unexpected read')),[])
 assert.deepEqual(await readStaffTaskAttachments([row.task_id],async()=>result([])),[])
 assert.deepEqual(await readStaffTaskAttachments([row.task_id],async()=>result([row])),[row])
})

test('staff attachment reader rejects unconfirmed, malformed, duplicate and unrelated rows',async()=>{
 for(const bad of [{data:[row],error:{}},result(null),result({}),result([null]),result([{...row,id:''}]),
  result([{...row,task_id:'other'}]),result([row,row]),result([{...row,storage_path:' '}]),result([{...row,storage_path:1}])]){
  await assert.rejects(readStaffTaskAttachments([row.task_id],async()=>bad),/attachments/)
 }
})

test('staff attachment reader aborts stalled signed fetches and ignores late replies after cancellation',async()=>{
 let localSignal
 await assert.rejects(readStaffTaskAttachments([row.task_id],signal=>{
  localSignal=signal;return new Promise(()=>{})
 },undefined,20),{name:'TimeoutError'})
 assert.equal(localSignal.aborted,true)
 const controller=new AbortController()
 let finish
 const read=readStaffTaskAttachments([row.task_id],()=>new Promise(resolve=>{finish=resolve}),controller.signal)
 await Promise.resolve()
 controller.abort()
 finish(result([row]))
 await assert.rejects(read,{name:'AbortError'})
})
