import test from 'node:test'
import assert from 'node:assert/strict'
import {confirmedErrorReportWrite,startErrorReportAnalysis} from '../lib/error-report-ingest-receipt.ts'

const receipt='40f46f8d-fa4f-4cab-bd35-ddc611a1d942'
test('a report is stored once with a bounded non-retrying request',async()=>{
 const parent=new AbortController()
 let written=0,disabled=false,signal
 const q={
  retry(enabled){assert.equal(enabled,false);disabled=true;return q},
  abortSignal(value){signal=value;return q},
  then(resolve,reject){
   assert.equal(disabled,true)
   assert.ok(signal instanceof AbortSignal)
   assert.notEqual(signal,parent.signal)
   return Promise.resolve({data:{id:receipt,deduplicated:'yes'},error:null}).then(resolve,reject)
  },
 }
 assert.deepEqual(await confirmedErrorReportWrite(()=>{written++;return q},parent.signal),{id:receipt,deduplicated:false})
 assert.equal(written,1)
})
test('input cancellation does not allow a late report receipt to start analysis',async()=>{
 const parent=new AbortController()
 let writes=0,release,signal
 const request=new Promise(resolve=>{release=resolve})
 const pending=confirmedErrorReportWrite(()=>{
  writes++
  return Object.assign(request,{abortSignal(value){signal=value;return request}})
 },parent.signal)
 await Promise.resolve()
 parent.abort()
 const result=await pending
 assert.equal(result.failure.status,503)
 assert.equal(signal.aborted,true)
 release({data:{id:receipt,deduplicated:true},error:null})
 assert.equal(writes,1)
 assert.equal('id' in result,false)
})
test('late execution rejection is handled asynchronously after the receipt',async t=>{
 const errors=t.mock.method(console,'error',()=>{})
 let start=0, registered
 assert.doesNotThrow(()=>startErrorReportAnalysis(async()=>{start++;throw Error('PRIVATE')},job=>{
  registered=job;throw Error('PRIVATE scheduler')
 }))
 await registered
 assert.equal(start,1)
 assert.equal(errors.mock.callCount(),2)
 assert.doesNotMatch(JSON.stringify(errors.mock.calls.map(x=>x.arguments)),/PRIVATE/)
})
test('empty UUID and malformed database response do not count as stored',async()=>{
 for(const data of [{id:'00000000-0000-0000-0000-000000000000'},{id:null},[],null]){
  const result=await confirmedErrorReportWrite(()=>Promise.resolve({data,error:null}),new AbortController().signal)
  assert.equal(result.failure.status,500)
 }
})

test('a report id alone is not evidence that the store explicitly completed',async()=>{
 for(const error of [undefined,false,0,'']){
  let calls=0
  const result=await confirmedErrorReportWrite(()=>{
   calls++
   return Promise.resolve({data:{id:receipt,deduplicated:false},error})
  },new AbortController().signal)
  assert.equal(result.failure.status,503)
  assert.equal('id' in result,false)
  assert.equal(calls,1)
 }
})
