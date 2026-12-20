import {test} from 'node:test'
import assert from 'node:assert/strict'
import {readSalesExportPages} from '../lib/venue/sales-export-pages.ts'
const liveSignal=new AbortController().signal

test('signed export uses bounded pages, completes exact multiples and accepts genuine empty',async()=>{
 for(const size of [0,1,500,501,1001,15000]){
  const rows=Array.from({length:size},(_,i)=>({id:String(i),amount:200}))
  let calls=0
  assert.deepEqual(await readSalesExportPages(async(from,to)=>{
   assert.equal(from,500*calls++);assert.equal(to,from+499)
   return {data:rows.slice(from,to+1),error:null,count:size}
  },row=>row?.id,liveSignal),rows)
  assert.equal(calls,Math.max(1,Math.ceil(size/500)))
 }
})
test('unproven completeness, over-limit, duplicate identities and failed reads do not return data',async()=>{
 for(const count of [null,-1,1.5,NaN,15001])await assert.rejects(readSalesExportPages(async()=>({data:[],error:null,count}),row=>row?.id,liveSignal),/sales_export_unavailable/)
 for(const data of [null,[],[{id:""}],[{id:"a"},{id:"a"}]])await assert.rejects(readSalesExportPages(async()=>({data,error:null,count:2}),row=>row?.id,liveSignal),/sales_export_unavailable/)
 await assert.rejects(readSalesExportPages(async()=>({data:[],error:{code:'timeout'},count:0}),row=>row?.id,liveSignal),/sales_export_unavailable/)
})

test('sales pagination does not start when the export was already cancelled',async()=>{
 await assert.rejects(readSalesExportPages(
  async()=>assert.fail('cancelled exports cannot fetch a page'),
  row=>row?.id,
  AbortSignal.abort(),
 ),/sales_export_unavailable/)
})
