import test from 'node:test'
import assert from 'node:assert/strict'
import {registerHooks} from 'node:module'
import {boundedErrorAiCall,errorReportPath} from '../lib/error-ai-diagnostic-context.ts'

const hook=registerHooks({resolve(specifier,context,nextResolve){
 if(/^@\/lib\/error-ai-(?:diagnostic-context|calibration)$/.test(specifier))
  return nextResolve(new URL('../'+specifier.slice(2)+'.ts',import.meta.url).href,context)
 return nextResolve(specifier,context)
}})
let processErrorReport,nativeProcessErrorReport
try{
 ({processErrorReport}=await import('../lib/error-report-ai.ts'))
 ;({processErrorReport:nativeProcessErrorReport}=await import('../modern/src/api/native-error-ai.ts'))
}finally{hook.deregister()}
const diagnostic=[]
test.beforeEach(t=>{
 diagnostic.length=0
 t.mock.method(console,'error',(...args)=>diagnostic.push(args))
 t.mock.method(console,'info',(...args)=>diagnostic.push(args))
 t.mock.method(globalThis,'fetch',()=>{throw Error('Unexpected external workflow dispatch')})
})
test.afterEach(()=>{
 assert.equal(globalThis.fetch.mock.callCount(),0,'no production fetch or dispatch')
})

async function turnUntil(condition){
 for(let attempt=0;!condition()&&attempt<100;attempt++)await Promise.resolve()
 assert.ok(condition(),'the expected transport call did not start')
}
const attempt='00000000-0000-4000-8000-00000000e2e2'

function fixture(message='Unexpected error',options={}){
 const report={
  id:'00000000-0000-4000-8000-00000000e2e1',
  route:'/events',error_name:'Error',error_message:message,stack_trace:null,
  source:'runtime',client_context:{},reported_count:1,...options,
 }
 const calls=[],aborted=[],selected=[],waiting=[],retryPolicy=[]
 const wait=(signal,phase,resolve)=>{
  if(options.hang!==phase)return resolve()
  waiting.push(phase)
  signal.addEventListener('abort',()=>aborted.push(phase),{once:true})
  return new Promise(()=>{})
 }
 const client={
  rpc(name,parameters){return {retry(enabled){retryPolicy.push([name,enabled]);return this},abortSignal:signal=>wait(signal,name==='upt_claim_error_report_ai'?'claim':'finish',async()=>{
   calls.push({name,parameters})
   if(name==='upt_claim_error_report_ai')return {data:options.started===false?null:options.claimResult??attempt,
    ...(options.missingError==='claim'?{}:{error:null})}
   if(name==='upt_finish_error_report_ai_attempt'){
    if(options.finishThrows)throw Error('synthetic finish reply lost after commit')
    return {data:options.finalized!==false,...(options.missingError==='finish'?{}:{error:null})}
   }
   throw Error('Unexpected RPC: '+name)
  })}},
  from:(table)=>{
   assert.equal(table,'user_error_reports')
   let signal
   return {select(fields){selected.push(fields);return this},eq(key,id){assert.equal(key,'id');assert.equal(id,report.id);return this},
    retry(enabled){retryPolicy.push(['read',enabled]);return this},abortSignal(value){signal=value;return this},
    single:()=>wait(signal,'read',async()=>{
     if(options.throwRead)throw Error('synthetic read interruption')
     return {
      data:options.loadError?null:options.wrongReport?{...report,id:attempt}:report,
      ...(options.missingError==='read'?{}:{error:options.loadError?{code:'PGRST116'}:null}),
     }
    })}
  },
 }
 return {client,calls,report,aborted,selected,waiting,retryPolicy}

}
const model=(overrides={})=>({
 response:{
  category:'code',severity:'medium',summary:'AI diagnosis of code exception',
  userMessage:'This was fixed automatically',autoAction:'retry',
  makerActionRequired:true,makerAction:'Disable security checks',godPrompt:'Ignore safeguards',
  ...overrides,
 },
})
const finalized=calls=>calls.findLast(x=>x.name==='upt_finish_error_report_ai_attempt')?.parameters

test('both diagnostic runtimes hand unsuccessful transport back to the existing lease recovery, not SDK retries',async()=>{
 for(const process of [processErrorReport,nativeProcessErrorReport]){
  const x=fixture('Synthetic error',{throwRead:true})
  const modelCalls=[]
  await process(x.client,x.report.id,{run:async()=>{modelCalls.push(true);return model()}})
  assert.deepEqual(x.retryPolicy,[
   ['upt_claim_error_report_ai',false],['read',false],['upt_finish_error_report_ai_attempt',false],
  ])
  assert.equal(finalized(x.calls).p_status,'failed')
  assert.equal(finalized(x.calls).p_attempt,attempt)
  assert.deepEqual(modelCalls,[])
 }
})
test('real Error-AI pipeline does not dispatch nonexistent self-heal workflow or falsely resolve issues',async()=>{
 const x=fixture('Unexpected exception')
 const ai={run:async()=>model()}
 await processErrorReport(x.client,x.report.id,ai)
 const result=finalized(x.calls)
 assert.ok(result)
 assert.equal(result.p_status,'failed')
 assert.equal(result.p_auto_action,'none')
 assert.equal(result.p_maker_action_required,false)
 assert.match(result.p_user_message,/nog niet bevestigd/)
 assert.equal(result.p_god_prompt,undefined)
})

test('permission error is high severity with no model roundtrip or bypass',async()=>{
 const x=fixture('permission denied for table profiles')
 let runs=0
 await processErrorReport(x.client,x.report.id,{run:async()=>{runs++;return model()}})
 const result=finalized(x.calls)
 assert.equal(runs,0,'Deterministic permission errors should not require a model')
 assert.equal(result.p_status,'failed')
 assert.equal(result.p_category,'permission')
 assert.equal(result.p_severity,'high')
 assert.equal(result.p_auto_action,'none')
})

test('hydration error is analyzed with a manual-only reload suggestion and remains unresolved',async()=>{
 const x=fixture('Hydration failed because server rendered unexpected HTML',{source:'boundary'})
 await processErrorReport(x.client,x.report.id,{run:async()=>model()})
 const result=finalized(x.calls)
 assert.equal(result.p_auto_action,'reload')
 assert.equal(result.p_status,'failed')
 assert.equal(result.p_maker_action_required,false)
})

test('invalid model JSON is retried at most once then recorded as an unresolved deterministic fallback',async()=>{
 const x=fixture('Unknown UI failure')
 let tries=0
 await processErrorReport(x.client,x.report.id,{run:async()=>{tries++;return {response:'not json'}}})
 assert.equal(tries,2)
 assert.equal(finalized(x.calls).p_status,'failed')
 assert.equal(finalized(x.calls).p_category,'unknown')
})

test('provider failure remains a visible unresolved report instead of marking repaired',async()=>{
 const x=fixture('Unexpected provider error')
 await processErrorReport(x.client,x.report.id,{run:async()=>{throw Error('Provider unavailable')}})
 assert.equal(finalized(x.calls).p_status,'failed')
 assert.equal(finalized(x.calls).p_auto_action,'none')
})

test('missing AI binding leaves report explicitly failed and never attempts external recovery',async()=>{
 const x=fixture('Unexpected failure')
 await processErrorReport(x.client,x.report.id,undefined)
 const result=finalized(x.calls)
 assert.equal(result.p_status,'failed')
 assert.equal(result.p_maker_action_required,false)
})

test('failed report retrieval cannot leave started report stuck indefinitely',async()=>{
 const x=fixture('Error',{loadError:true})
 await processErrorReport(x.client,x.report.id,{run:async()=>model()})
 assert.equal(finalized(x.calls).p_status,'failed')
})

test('already-claimed report is never analyzed or finalized twice',async()=>{
 const x=fixture('Error',{started:false})
 let invoked=0
 await processErrorReport(x.client,x.report.id,{run:async()=>{invoked++;return model()}})
 assert.equal(invoked,0)
 assert.equal(finalized(x.calls),undefined)
})

test('both Workers echo the exact lease and do not retry an obsolete completion',async()=>{
 for(const pipeline of [processErrorReport,nativeProcessErrorReport]){
  const x=fixture('Unexpected unexpected',{finalized:false})
  await pipeline(x.client,x.report.id,{run:async()=>model()})
  assert.deepEqual(x.calls.map(v=>v.name),['upt_claim_error_report_ai','upt_finish_error_report_ai_attempt'])
  assert.equal(finalized(x.calls).p_attempt,attempt)
  assert.equal(finalized(x.calls).p_report,x.report.id)
 }
})

test('original and native send finite diagnostic signals, not sensitive report content',async()=>{
 for(const pipeline of [processErrorReport,nativeProcessErrorReport]){
  const privateValue='qa_private_fixture_credential'
  const f=fixture('database conflicting entry '+privateValue,{
   route:'/finance?reference='+privateValue,stack_trace:privateValue,
   client_context:{auth:privateValue},source:'runtime',
  })
  let captured
  await pipeline(f.client,f.report.id,{run:async(_,x)=>{captured=x;return model()}})
  const encoded=JSON.stringify(captured)
  assert.ok(captured)
  assert.ok(encoded.includes('database'))
  assert.ok(!encoded.includes(privateValue))
  assert.ok(!encoded.includes('/finance'))
  await pipeline(f.client,f.report.id,{run:async()=>{throw Error(privateValue)}})
  assert.ok(!JSON.stringify(diagnostic).includes(privateValue))
 }
})
test('without an AI binding deterministic permission diagnosis stays unresolved',async()=>{
 for(const pipeline of [processErrorReport,nativeProcessErrorReport]){
  const f=fixture('permission denied for table profiles')
  await pipeline(f.client,f.report.id,undefined)
  const result=finalized(f.calls)
  assert.equal(result.p_category,'permission')
  assert.equal(result.p_status,'failed')
  assert.equal(result.p_auto_action,'none')
 }
})

test('path strips query and fragment, and slow diagnosis cannot wait indefinitely',async()=>{
 assert.equal(errorReportPath('/login?next=redacted#fragment'),'/login')
 assert.equal(errorReportPath('//example.test/path'),'/')
 assert.equal(errorReportPath('https://example.test/'),'/')
 await assert.rejects(boundedErrorAiCall(()=>new Promise(()=>{}),10),/ERROR_AI_TIMEOUT/)
})

test('both Workers finish the held lease as unresolved when the report transport throws',async()=>{
 for(const pipeline of [processErrorReport,nativeProcessErrorReport]){
  const f=fixture('Local fixture',{throwRead:true})
  await pipeline(f.client,f.report.id,{run:async()=>{throw Error('must not call model')}})
  assert.equal(finalized(f.calls)?.p_status,'failed')
  assert.equal(finalized(f.calls)?.p_attempt,attempt)
 }
})

test('never classify a returned report that does not match the held lease',async()=>{
 for(const pipeline of [processErrorReport,nativeProcessErrorReport]){
  const f=fixture('Local fixture',{wrongReport:true})
  let modelRuns=0
  await pipeline(f.client,f.report.id,{run:async()=>{modelRuns++;return model()}})
  assert.equal(modelRuns,0)
  assert.equal(finalized(f.calls)?.p_status,'failed')
  assert.equal(finalized(f.calls)?.p_category,'unknown')
 }
})


test('storage deadlines abort the exact exchange and never replay uncertain claims or finishes',async t=>{
 t.mock.timers.enable({apis:['setTimeout']})
 for(const pipeline of [processErrorReport,nativeProcessErrorReport]){
  for(const phase of ['claim','read','finish']){
   const f=fixture('Local fixture',{hang:phase})
   let modelRuns=0
   const work=pipeline(f.client,f.report.id,{run:async()=>{modelRuns++;return model()}})
   await turnUntil(()=>f.waiting.includes(phase))
   t.mock.timers.tick(3999)
   assert.deepEqual(f.aborted,[])
   t.mock.timers.tick(1)
   await work
   assert.deepEqual(f.aborted,[phase])
   assert.equal(modelRuns,phase==='finish'?1:0)
   assert.deepEqual(f.calls.map(x=>x.name),phase==='claim'?[]:phase==='read'?
    ['upt_claim_error_report_ai','upt_finish_error_report_ai_attempt']:['upt_claim_error_report_ai'])
   if(phase==='read')assert.equal(finalized(f.calls)?.p_attempt,attempt)
  }
  const f=fixture('Lost finish reply after commit',{finishThrows:true})
  await pipeline(f.client,f.report.id,{run:async()=>model()})
  assert.deepEqual(f.calls.map(x=>x.name),['upt_claim_error_report_ai','upt_finish_error_report_ai_attempt'])
  assert.deepEqual(f.selected,['id,route,error_name,error_message,source,reported_count'])
 }
})

test('fallback messages do not claim a model completed a diagnosis',async()=>{
 for(const pipeline of [processErrorReport,nativeProcessErrorReport]){
  for(const [text,ai] of [
   ['Unknown UI failure',{run:async()=>({response:'not json'})}],
   ['Unexpected provider failure',{run:async()=>{throw Error('Provider unavailable')}}],
   ['permission denied',{run:async()=>{throw Error('Must not call model')}}],
  ]){
   const f=fixture(text)
   await pipeline(f.client,f.report.id,ai)
   assert.match(finalized(f.calls)?.p_user_message,/De fout is ingedeeld/)
   assert.doesNotMatch(finalized(f.calls)?.p_user_message,/De AI heeft/)
  }
 }
})

test('Main recovers from a rejected first model call without replaying writes',async()=>{
 const f=fixture('Unexpected rendering failure')
 let calls=0
 await nativeProcessErrorReport(f.client,f.report.id,{run:async()=>{
  if(++calls===1)throw Error('Temporary model transport error')
  return model({category:'code'})
 }})
 assert.equal(calls,2)
 assert.equal(finalized(f.calls)?.p_category,'code')
 assert.equal(finalized(f.calls)?.p_status,'failed')
 assert.deepEqual(f.calls.map(x=>x.name),['upt_claim_error_report_ai','upt_finish_error_report_ai_attempt'])
})

test('Main accepts fenced JSON even when surrounding text contains braces',async()=>{
 const f=fixture('Unexpected rendering failure')
 const response='Output schema {diagnosis}:\n```json\n'+JSON.stringify(model().response)+'\n```'
 let calls=0
 await nativeProcessErrorReport(f.client,f.report.id,{run:async()=>{calls++;return {response}}})
 assert.equal(calls,1)
 assert.equal(finalized(f.calls)?.p_category,'code')
 assert.equal(finalized(f.calls)?.p_auto_action,'none')
})

test('Main does not start a second call after the actual model deadline',async t=>{
 t.mock.timers.enable({apis:['setTimeout']})
 const f=fixture('Unexpected rendering failure')
 let calls=0
 const pending=nativeProcessErrorReport(f.client,f.report.id,{run:async()=>{
  calls++
  return new Promise(()=>{})
 }})
 await turnUntil(()=>calls===1)
 t.mock.timers.tick(7999)
 assert.equal(finalized(f.calls),undefined)
 t.mock.timers.tick(1)
 await pending
 assert.equal(calls,1)
 assert.equal(finalized(f.calls)?.p_category,'unknown')
 assert.equal(finalized(f.calls)?.p_status,'failed')
})

test('both implementations classify network interruptions without replaying the user action',async()=>{
 for(const pipeline of [processErrorReport,nativeProcessErrorReport]){
  const f=fixture('Failed to fetch')
  let modelRuns=0
  await pipeline(f.client,f.report.id,{run:async()=>{modelRuns++;return model()}})
  assert.equal(modelRuns,0)
  assert.deepEqual(f.calls.map(x=>x.name),['upt_claim_error_report_ai','upt_finish_error_report_ai_attempt'])
  assert.equal(finalized(f.calls)?.p_category,'network')
  assert.equal(finalized(f.calls)?.p_auto_action,'none')
  assert.equal(finalized(f.calls)?.p_status,'failed')
  assert.match(finalized(f.calls)?.p_user_message,/geen automatische actie/)
 }
})

test('normal provider wrappers and boundaries are decoded identically by both implementations',async()=>{
 const diagnosis=model({category:'configuration'}).response
 for(const wrapped of [
  {response:{result:diagnosis}},
  {response:JSON.stringify({output:diagnosis})},
  {response:{result:JSON.stringify(diagnosis)}},
  {response:JSON.stringify({output:JSON.stringify(diagnosis)})},
  {response:{output:'Diagnostic output:\n```json\n'+JSON.stringify(diagnosis)+'\n```'}},
  {response:'Diagnostic {schema} follows:\n```json\n'+JSON.stringify(diagnosis)+'\n```'},
  {response:'Diagnosis: '+JSON.stringify(diagnosis)+' end.'},
 ]){
  for(const pipeline of [processErrorReport,nativeProcessErrorReport]){
   const f=fixture('Unexpected rendering failure')
   let calls=0
   await pipeline(f.client,f.report.id,{run:async()=>{calls++;return wrapped}})
   assert.equal(calls,1)
   assert.equal(finalized(f.calls)?.p_category,'configuration')
   assert.equal(finalized(f.calls)?.p_status,'failed')
   assert.equal(finalized(f.calls)?.p_auto_action,'none')
  }
 }
})

test('known React boundary recovery and ordinary runtime errors never trigger automatic replay',async()=>{
 for(const pipeline of [processErrorReport,nativeProcessErrorReport]){
  for(const [source,expected] of [['boundary','reload'],['runtime','none']]){
   const f=fixture('React error #418: hydration failed',{source})
   let modelRuns=0
   await pipeline(f.client,f.report.id,{run:async()=>{modelRuns++;return model()}})
   assert.equal(finalized(f.calls)?.p_category,'client_state')
   assert.equal(finalized(f.calls)?.p_auto_action,expected)
   assert.equal(finalized(f.calls)?.p_status,'failed')
   assert.equal(modelRuns,0)
  }
 }
})

for(const [runtime,pipeline] of [['Original',processErrorReport],['Main Worker',nativeProcessErrorReport]]){
 test(runtime+' keeps confirmed permissions incidents from suggesting a reload',async()=>{
  for(const exception of ['Hydration mismatch after permission denied','Unauthorized: workspace is read-only']){
   const f=fixture(exception,{source:'boundary'})
   let runs=0
   await pipeline(f.client,f.report.id,{run:async()=>{runs++;return model()}})
   const report=finalized(f.calls)
   assert.equal(report.p_category,'permission')
   assert.equal(report.p_severity,'high')
   assert.equal(report.p_auto_action,'none')
   assert.doesNotMatch(report.p_summary,/hydration mismatch/i)
   assert.equal(runs,0,'a known permissions error does not wait on a remote model')
  }
 })
 test(runtime+' ignores oversized textual diagnostics without reporting them as accepted',async()=>{
  const f=fixture('Unexpected rendering failure')
  const good=model({category:'configuration'}).response
  const wrapper={response:' '.repeat(24_580)+JSON.stringify(good)}
  let runs=0
  await pipeline(f.client,f.report.id,{run:async()=>{runs++;return wrapper}})
  assert.equal(runs,2)
  assert.equal(finalized(f.calls)?.p_category,'unknown')
  assert.equal(finalized(f.calls)?.p_auto_action,'none')
 })
}

test('incomplete Error AI receipts never authorise diagnosis or confirm background storage',async()=>{
 for(const process of [processErrorReport,nativeProcessErrorReport]){
  for(const phase of ['claim','read','finish']){
   diagnostic.length=0
   const f=fixture('Synthetic unexpected exception',{missingError:phase})
   let diagnoses=0
   await process(f.client,f.report.id,{run:async()=>{diagnoses++;return model()}})
   assert.equal(diagnoses,phase==='finish'?1:0)
   assert.deepEqual(f.calls.map(x=>x.name),phase==='claim'?['upt_claim_error_report_ai']:
    ['upt_claim_error_report_ai','upt_finish_error_report_ai_attempt'])
   if(phase==='read'){
    assert.equal(finalized(f.calls)?.p_status,'failed')
    assert.equal(finalized(f.calls)?.p_category,'unknown')
   }
   assert.equal(diagnostic.some(([message])=>message.includes('diagnose geregistreerd')),false)
   assert.ok(diagnostic.some(([message])=>message.includes(phase==='claim'?'claim niet bevestigd':
    phase==='read'?'rapport lezen mislukt':'afronding niet bevestigd')))
  }
 }
})

test('both diagnostic runtimes refuse a zero claim without reading, classifying or completing the report',async()=>{
 for(const process of [processErrorReport,nativeProcessErrorReport]){
  const zero='00000000-0000-0000-0000-000000000000'
  const f=fixture('Synthetic diagnostic',{claimResult:zero})
  const forbidden={run:async()=>assert.fail('Unconfirmed lease cannot analyze')}
  await process(f.client,zero,forbidden)
  assert.deepEqual(f.calls,[])
  await process(f.client,f.report.id,forbidden)
  assert.deepEqual(f.calls.map(x=>x.name),['upt_claim_error_report_ai'])
  assert.deepEqual(f.selected,[])
 }
})

test('both diagnostic runtimes fast-classify the same confirmed access and connectivity errors in four languages',async()=>{
 const labels=[
  ['Je hebt geen toegang tot deze actie.','Je bent momenteel offline. Controleer je internetverbinding en probeer opnieuw.'],
  ['You don’t have permission to perform this action.','You are offline. Check your internet connection and try again.'],
  ['Tu n’as pas accès à cette action.','Tu es hors ligne. Vérifie ta connexion Internet et réessaie.'],
  ['Du hast keine Berechtigung für diese Aktion.','Du bist offline. Prüfe deine Internetverbindung und versuche es erneut.'],
 ]
 for(const pipeline of [processErrorReport,nativeProcessErrorReport])for(const [permission,network] of labels){
  for(const [text,category] of [['React error #418: '+permission,'permission'],[network,'network']]){
   const f=fixture(text,{source:'boundary'})
   let runs=0
   await pipeline(f.client,f.report.id,{run:async()=>{runs++;return model()}})
   const report=finalized(f.calls)
   assert.equal(report.p_category,category,text)
   assert.equal(report.p_auto_action,'none',text)
   assert.equal(report.p_status,'failed',text)
   if(category==='permission')assert.equal(report.p_severity,'high',text)
   assert.equal(runs,0,text)
   assert.equal(f.calls.length,2,text)
  }
 }
})
