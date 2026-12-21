import test from 'node:test'
import assert from 'node:assert/strict'
import {readChecklistItemPages} from '../lib/crew/checklist-item-pages.ts'

test('reads past row limits, with an inclusive range and smaller ID batches',async()=>{
 const ids=Array.from({length:51},(_,i)=>'checklist-'+i)
 const rows=Array.from({length:201},(_,i)=>({id:String(i),checklist_id:ids[0]}))
 const newest={id:'last batch',checklist_id:ids[50]}
 const calls=[]
 const result=await readChecklistItemPages([...ids,ids[0]],async(batch,from,to)=>{
  calls.push([batch,from,to])
  return {data:batch.includes(ids[0])?rows.slice(from,to+1):[newest],count:batch.includes(ids[0])?rows.length:1,error:null}
 })
 assert.deepEqual(result,[...rows,newest])
 assert.deepEqual(calls,[[ids.slice(0,50),0,99],[ids.slice(0,50),100,199],[ids.slice(0,50),200,299],[[ids[50]],0,99]])
})

test('empty scope has no reads; exact page size does not need another read',async()=>{
 assert.deepEqual(await readChecklistItemPages([],()=>assert.fail('unexpected read')),[])
 const full=Array.from({length:100},(_,i)=>({id:String(i),checklist_id:'one'}))
 const offsets=[]
 assert.deepEqual(await readChecklistItemPages(['one'],async(_ids,offset)=>{
  offsets.push(offset)
  return {data:offset?[]:full,count:100,error:null}
 }),full)
 assert.deepEqual(offsets,[0])
})

test('does not return partial, duplicate or wrong-checklist results',async()=>{
 const full=Array.from({length:100},(_,i)=>({id:String(i),checklist_id:'one'}))
 for(const response of [
  {data:[],count:101,error:new Error('failed subsequent page')},
  {data:null,count:101,error:null},
  {data:[full[0]],count:101,error:null},
  {data:[{id:'foreign',checklist_id:'other'}],count:101,error:null},
  {data:[...full,{id:'oversize',checklist_id:'one'}],count:101,error:null},
  {data:[{id:'new',checklist_id:'one'}],count:102,error:null},
  {data:[{id:'new',checklist_id:'one'}],count:101},
  {data:[{id:'new',checklist_id:'one'}],error:null},
  {data:[],count:101,error:null},
 ]){
  await assert.rejects(readChecklistItemPages(['one'],async(_ids,offset)=>offset?response:{data:full,count:101,error:null}),/Checklist items unavailable/)
 }
})

test('a cancel after the first page cannot launch a later page',async()=>{
 const controller=new AbortController()
 const full=Array.from({length:100},(_,i)=>({id:String(i),checklist_id:'one'}))
 const offsets=[]
 await assert.rejects(readChecklistItemPages(['one'],async(_ids,offset)=>{
  offsets.push(offset)
  controller.abort()
  return {data:full,count:102,error:null}
 },controller.signal),/Checklist items unavailable/)
 assert.deepEqual(offsets,[0])
})
