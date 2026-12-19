import {test} from 'node:test'
import assert from 'node:assert/strict'
import {batchWriteOutcome,inspectInventoryBatch,inventoryBatchRowRequest} from '../lib/administration/inventory-batch-outcome.ts'

const id=n=>`11111111-1111-4111-8111-${String(n).padStart(12,'0')}`
const [request,doc,actor,other]=[1,2,3,4].map(id)
const rows=[{line:id(5),item:id(6),quantity:2},{line:id(7),item:id(8),quantity:3}]
const lineRows=rows.map(row=>({id:row.line,document_id:doc}))
const records=rows.map(row=>({request_id:inventoryBatchRowRequest(request,row.line,row.item),line_id:row.line,item_id:row.item,quantity:row.quantity,received_by:actor}))
const ok=data=>({data,error:null})

test('inventory batch never labels a missing or incomplete success response as transactional rollback',()=>{
 assert.deepEqual(batchWriteOutcome(2,null,2),{ok:true,count:2,code:null})
 for(const [data,error]of [[null,null],[1,null],[2,{code:'504'}],[2,{message:'network'}],['2',null],[0,null],[2,{code:'40003'}]]){
  assert.deepEqual(batchWriteOutcome(data,error,2),{ok:false,count:0,code:'unknown'})
 }
 assert.equal(batchWriteOutcome(null,{code:'23505'},2).code,'rejected')
 assert.equal(batchWriteOutcome(null,{code:'42501'},2).code,'denied')
})

test('bulk receipt proof must match all original lines, actor, quantities and exact request IDs',async()=>{
 const scan=(lines,receipts)=>inspectInventoryBatch(request,doc,rows,actor,
  (ids,d)=>{assert.deepEqual(ids,rows.map(r=>r.line));assert.equal(d,doc);return Promise.resolve(lines)},
  (ids,u)=>{assert.deepEqual(ids,records.map(r=>r.request_id));assert.equal(u,actor);return Promise.resolve(receipts)})
 const good=await scan(ok(lineRows),ok([...records].reverse()))
 assert.deepEqual(good,{ok:true,count:2,code:null})
 assert.equal((await scan(ok(lineRows),ok([]))).code,'not_found')
 for(const [lines,receipts] of [
  [lineRows,[records[0]]],[lineRows,[records[0],records[0]]],[lineRows,[records[0],{...records[1],received_by:other}]],
  [lineRows,[records[0],{...records[1],quantity:7}]],[lineRows,[records[0],{...records[1],request_id:other}]],
  [[lineRows[0],{...lineRows[1],document_id:other}],records],[[lineRows[0]],[]],
 ]){
  assert.equal((await scan(ok(lines),ok(receipts))).code,'unknown')
 }
 assert.equal((await scan(ok(lineRows),{data:records,error:{code:'timeout'}})).code,'unknown')
 assert.equal((await inspectInventoryBatch(request,doc,rows,actor,()=>{throw Error('offline')},async()=>ok(records))).code,'unknown')
 assert.equal(inventoryBatchRowRequest(request,rows[0].line,rows[0].item),'cd8dec7c-6357-83ab-e78c-99d6dabcc1b4')
})

test('interrupted inventory proof cannot report a missing or confirmed booking after the user leaves',async ()=>{
 const controller=new AbortController()
 let release,readSignal
 const pending=inspectInventoryBatch(request,doc,rows,actor,
  (ids,d,signal)=>{
   readSignal=signal
   assert.deepEqual(ids,rows.map(r=>r.line));assert.equal(d,doc)
   return new Promise(resolve=>{release=resolve;queueMicrotask(()=>controller.abort())})
  },
  async(ids,u)=>{assert.deepEqual(ids,records.map(r=>r.request_id));assert.equal(u,actor);return ok(records)},
  controller.signal)
 const result=await Promise.race([pending,new Promise(resolve=>setTimeout(()=>resolve(null),60))])
 assert.ok(release)
 release(ok(lineRows))
 await pending
 assert.deepEqual(result,{ok:false,count:0,code:'unknown'})
 assert.equal(readSignal?.aborted,true)
})
