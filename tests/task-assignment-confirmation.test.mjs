import test from 'node:test'
import assert from 'node:assert/strict'
import {confirmTaskAssignmentRemoval,saveTaskAssignments,TaskSaveUnconfirmed} from '../lib/crew/task-assignment-confirmation.ts'

const key=n=>'10000000-0000-4000-8000-'+String(n).padStart(12,'0')
const [task,second,third,assignment]=[1,2,3,4].map(key)
const ok=data=>({data,error:null})
const sql={error:{code:'P0001'}}
const offline={error:{code:'FETCH_ERROR'}}
const row={id:assignment,task_id:task,user_id:second}
const hung=()=>new Promise(()=>{})
function fixture(overrides={}){
 const calls=[]
 const defaults={
  create:async()=>ok(task),
  assign:async()=>ok(assignment),
  read:async()=>ok(row),
  remove:async()=>ok({id:task}),
  attach:async()=>{},
  retainOnAttachmentError:()=>false,
 }
 const io=Object.fromEntries(Object.entries({...defaults,...overrides}).map(([name,fn])=>[name,(...args)=>{
  calls.push([name,...args.filter(arg=>!(arg instanceof AbortSignal))])
  return fn(...args)
 }]))
 return {calls,run:(recipients=[second,third])=>saveTaskAssignments(recipients,io,12,12)}
}
const assigned=['assign',task,second]
const read=['read',task,second]

test('task save uses exact receipts without reading when every response is valid',async()=>{
 const f=fixture()
 await f.run()
 assert.deepEqual(f.calls,[['create'],assigned,['assign',task,third],['attach',task]])
})

test('task save recovers a timeout or unknown response with one exact read and no replay',async()=>{
 for(const bad of [hung,async()=>offline,async()=>ok(null),async()=>ok('not an id'),async()=>{throw Error('offline')}]){
  const f=fixture({assign:(id,user)=>user===second?bad():ok(assignment)})
  await f.run()
  assert.deepEqual(f.calls,[['create'],assigned,read,['assign',task,third],['attach',task]])
 }
})

test('task save keeps uncertain data intact and does not continue a partially confirmed batch',async()=>{
 for(const load of [hung,async()=>offline,async()=>ok(null),async()=>ok({...row,id:0}),
  async()=>ok({...row,task_id:third}),async()=>ok({...row,user_id:third}),async()=>{throw Error('offline')}]){
  const f=fixture({assign:async()=>offline,read:load})
  await assert.rejects(f.run(),TaskSaveUnconfirmed)
  assert.deepEqual(f.calls,[['create'],assigned,read])
 }
})

test('task save refuses an ambiguous creation ID without assigning or deleting',async()=>{
 for(const reply of [null,ok('not an id'),offline]){
  const f=fixture({create:async()=>reply})
  await assert.rejects(f.run(),TaskSaveUnconfirmed)
  assert.deepEqual(f.calls,[['create']])
 }
 const f=fixture({create:async()=>sql})
 await assert.rejects(f.run(),/Taak kon niet worden aangemaakt/)
 assert.deepEqual(f.calls,[['create']])
})

test('only a definite assignment rejection permits exact compensation of the new task',async()=>{
 for(const [remove,expected] of [[async()=>ok({id:task}),/Opslaan mislukt/],[async()=>ok({id:third}),TaskSaveUnconfirmed],
  [async()=>ok(null),TaskSaveUnconfirmed],[async()=>offline,TaskSaveUnconfirmed],[hung,TaskSaveUnconfirmed]]){
  const f=fixture({assign:async()=>sql,remove})
  await assert.rejects(f.run(),expected)
  assert.deepEqual(f.calls,[['create'],assigned,['remove',task]])
 }
})

test('attachment uncertainty still preserves the new task and confirmed assignments',async()=>{
 const lost=Error('fixture upload error')
 for(const keep of [true,false]){
  const f=fixture({attach:async()=>{throw lost},retainOnAttachmentError:error=>keep&&error===lost})
  await assert.rejects(f.run([second]),error=>error===lost)
  assert.deepEqual(f.calls,[['create'],assigned,['attach',task],['retainOnAttachmentError',lost],...(keep?[]:[['remove',task]])])
 }
})

test('task assignment removal waits once and distinguishes rejection from an unknown result',async()=>{
 let writes=0
 await assert.rejects(confirmTaskAssignmentRemoval(()=>{
  writes++
  return new Promise(()=>{})
 },15),{cause:'task_removal_unconfirmed'})
 assert.equal(writes,1)
 assert.equal(await confirmTaskAssignmentRemoval(async()=>({data:null,error:{code:'P0001'}})),false)
 assert.equal(await confirmTaskAssignmentRemoval(async()=>({data:null,error:null})),true)
})
