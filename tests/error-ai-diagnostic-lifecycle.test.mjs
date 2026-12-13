import test from 'node:test'
import assert from 'node:assert/strict'
import {boundedErrorAiCall,boundedErrorAiStore,errorAiClaimedReport,errorAiDiagnosticContext} from '../lib/error-ai-diagnostic-context.ts'

const id='ABCDEF01-0000-4000-8000-000000000001'
const saved={id,route:'/events',error_name:null,error_message:'Offline',source:'runtime',reported_count:1}
test('error diagnosis emits only bounded categories, not notes or identifiers',()=>{
 const result=errorAiDiagnosticContext({source:'promise',error_name:'TypeError',error_message:'PostgREST invalid environment; socket timed out, rate limit. Personal note.',reported_count:4000})
 assert.deepEqual(result,{source:'promise',signals:['timeout','database','validation','runtime','connectivity','configuration','rate_limit'],repeated:1000})
 assert.deepEqual(errorAiDiagnosticContext({source:'unknown input',error_name:null,error_message:'x'.repeat(4300)+' timeout',reported_count:0}),{source:'unknown',signals:[],repeated:1})
 assert.equal(JSON.stringify(result).includes('Personal note'),false)
})
test('follow-up accepts the claimed report only, with normalized identifier and finite repeat count',()=>{
 assert.deepEqual(errorAiClaimedReport({...saved,internalNote:'not returned'},id.toLowerCase()),saved)
 for(const value of [null,[],{...saved,id:'unassigned'},{...saved,id:id.replace(/1$/,'2')},{...saved,route:null},
  {...saved,error_name:5},{...saved,error_message:null},{...saved,source:null},
  {...saved,reported_count:0},{...saved,reported_count:1.9},{...saved,reported_count:Number.MAX_SAFE_INTEGER+1},
 ])assert.equal(errorAiClaimedReport(value,id),null)
})
test('bounded diagnostic calls preserve a completed result or a specific provider failure',async()=>{
 assert.deepEqual(await boundedErrorAiCall(async()=>({state:'ready'}),1000),{state:'ready'})
 const providerError=Error('Provider not configured')
 await assert.rejects(boundedErrorAiCall(async()=>{throw providerError},1000),error=>error===providerError)
})
test('a stalled error report save aborts once and never submits a second write',async()=>{
 let signal,calls=0
 const pending=boundedErrorAiStore(input=>{
  signal=input;calls++
  return new Promise(()=>{})
 },5)
 await assert.rejects(pending,/ERROR_AI_STORE_TIMEOUT/)
 assert.equal(signal.aborted,true)
 assert.equal(calls,1)
 const complete=await boundedErrorAiStore(async input=>{assert.equal(input.aborted,false);return 'saved'},1000)
 assert.equal(complete,'saved')
 const storeError=Error('Store unavailable')
 await assert.rejects(boundedErrorAiStore(async()=>{throw storeError},1000),error=>error===storeError)
})
