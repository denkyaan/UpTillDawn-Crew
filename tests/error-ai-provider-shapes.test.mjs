import test from 'node:test'
import assert from 'node:assert/strict'
import {boundedErrorAiCall,normalizeErrorAiPayload} from '../lib/error-ai-diagnostic-context.ts'

const confidence={confidence:0.91,summary:'Printed briefing did not become ready'}
const normalized=JSON.stringify(confidence)
test('diagnostic parsing unwraps confirmed JSON from the supported response forms',()=>{
 for(const envelope of [
  confidence,{response:confidence},{response:{result:confidence}},{response:{output:confidence}},
  {response:{result:normalized}},{response:{output:normalized}},
  {response:'```json\n'+normalized+'\n```'},
  {response:'Brief result: '+normalized+' Review before saving.'},
  {response:{result:'[1,2]',output:'```\n'+normalized+'\n```'}},
 ])assert.deepEqual(normalizeErrorAiPayload(envelope),confidence)
})
test('unreadable diagnostics never gain a fabricated recommendation or confidence',()=>{
 for(const response of ['Temporary upstream error','```json\n{\n```','Summary: {incomplete} end','x'.repeat(24577)]){
  assert.equal(normalizeErrorAiPayload({response}),null)
 }
 assert.deepEqual(normalizeErrorAiPayload({response:'[]'}),[])
 assert.equal(normalizeErrorAiPayload({response:'null'}),null)
 const invalid={result:'No diagnosis available',output:[]}
 assert.deepEqual(normalizeErrorAiPayload({response:invalid}),invalid)
})
test('a late diagnostic is not substituted after the allotted wait; a fresh call can complete',async t=>{
 const started=Promise.withResolvers(),reply=Promise.withResolvers()
 let calls=0
 t.mock.timers.enable({apis:['setTimeout']})
 try{
  const waiting=boundedErrorAiCall(()=>{calls++;started.resolve();return reply.promise},50)
  await started.promise
  t.mock.timers.tick(50)
  await assert.rejects(waiting,/ERROR_AI_TIMEOUT/)
  reply.resolve(confidence)
  await reply.promise
  assert.equal(calls,1)
  assert.deepEqual(await boundedErrorAiCall(async()=>{calls++;return confidence},50),confidence)
  assert.equal(calls,2)
 }finally{reply.resolve(null);t.mock.timers.reset()}
})
