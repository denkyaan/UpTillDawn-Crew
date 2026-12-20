import test from 'node:test'
import assert from 'node:assert/strict'
import {confirmedErrorReportRead} from '../lib/error-report-storage-read.ts'

test('error report observation distinguishes confirmed absence from unavailable storage',async()=>{
 assert.deepEqual(await confirmedErrorReportRead(async()=>({data:null,error:null})),{data:null})
 assert.deepEqual(await confirmedErrorReportRead(async()=>({data:{status:'reported'},error:null})),{data:{status:'reported'}})
 for(const value of [undefined,null,{data:undefined,error:null},{data:null,error:{message:'fixture'}},
  {data:null},{data:{status:'reported'}},{data:null,error:false},{data:null,error:''}])
  assert.equal(await confirmedErrorReportRead(async()=>value),null)
 assert.equal(await confirmedErrorReportRead(async()=>{throw Error('fixture')}),null)
})

test('error report observation enforces its deadline even when storage ignores the signal',async t=>{
 t.mock.timers.enable({apis:['setTimeout']})
 let signal, suffix
 const stalled=new Promise(resolve=>{suffix=resolve})
 const value=confirmedErrorReportRead(s=>{signal=s;return stalled})
 await Promise.resolve()
 assert.equal(signal.aborted,false)
 t.mock.timers.tick(3500)
 assert.equal(await value,null)
 assert.equal(signal.aborted,true)
 suffix({data:{status:'reported'},error:null})
})
