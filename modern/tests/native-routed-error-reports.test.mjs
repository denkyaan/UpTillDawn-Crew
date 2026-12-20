import test from 'node:test'
import assert from 'node:assert/strict'
import app from '../src/api/worker.ts'
import {MAIN_ORIGIN,MAIN_QA_DATABASE} from '../src/api/runtime-scope.ts'

const key=n=>'71000000-0000-4000-8000-'+String(n).padStart(12,'0')
const [actor,id,attempt]=[key(1),key(2),key(3)]
const database=new URL(MAIN_QA_DATABASE)
const env={SUPABASE_URL:database.origin,SUPABASE_ANON_KEY:'sb_publishable_route_fixture',
 UPT_MIGRATION_NATIVE_AUTH_ENABLED:'true',UPT_MIGRATION_RUNTIME_TARGET:'main-standalone',
 UPT_MIGRATION_ALLOW_WRITES:'true'}
const exp=Math.floor(Date.now()/1000)+3600
const encode=value=>Buffer.from(JSON.stringify(value)).toString('base64url')
const token=encode({alg:'HS256',typ:'JWT'})+'.'+encode({sub:actor,exp})+'.synthetic'
const cookie='sb-'+database.hostname.split('.')[0]+'-auth-token=base64-'+encode({
 access_token:token,refresh_token:'fixture-refresh',expires_at:exp,
 user:{id:actor,app_metadata:{},user_metadata:{}}})
const path='/api/error-reports'
const updatedAt='2026-03-16T18:00:00Z'
function fixture(t,{receipt=id,approved=true,alreadyClaimed=false,scheduleFailure=false,lostReceipt=false,sessionCheck,approvalCheck,reportLookup,claimResult=attempt,ai,analysisLookup,finalizeReply=true,message='Synthetic event form failure',detached=false}={}){
 const previous=globalThis.fetch
 const jobs=[], calls=[]
 const finished=Promise.withResolvers()
 let finish, saved=false
 globalThis.fetch=async (input,init)=>{
  const req=new Request(input,init)
  const url=new URL(req.url)
  assert.equal(url.origin,database.origin)
  assert.equal(req.headers.get('authorization'),'Bearer '+token)
  const name=url.pathname.split('/').at(-1)
  calls.push(name)
  if(name==='upt_current_session_context')return sessionCheck?.(req)??Response.json([{id:actor,role:'staff',
   approved:true,account_blocked:false,is_owner:false}])
  if(name==='upt_is_approved')return approvalCheck?.(req)??Response.json(approved)
  if(name==='upt_report_client_error'){
   assert.equal(req.method,'POST')
   assert.equal((await req.json()).p_route,'/events')
   saved=true
   if(lostReceipt)throw new TypeError('fixture connection dropped')
   return Response.json({id:receipt,deduplicated:alreadyClaimed})
  }
  if(name==='upt_claim_error_report_ai'){
   assert.equal((await req.json()).p_report,id)
   return Response.json(alreadyClaimed?null:claimResult)
  }
  if(name==='upt_finish_error_report_ai_attempt'){
   finish=await req.json()
   finished.resolve(finish)
   return Response.json(finalizeReply)
  }
  assert.equal(name,'user_error_reports')
  assert.equal(req.method,'GET')
  assert.equal(url.searchParams.get('id'),'eq.'+id)
  const row={id,route:'/events',error_name:'TypeError',error_message:message,
   source:'manual',reported_count:1}
  if(url.searchParams.get('select').includes('reported_count'))return analysisLookup?.(row)??Response.json(row)
  return reportLookup?.(req)??Response.json(saved?[{id,status:finish?.p_status??'reported',updated_at:updatedAt,resolved_at:null}]:[])
 }
 t.after(()=>{globalThis.fetch=previous})
 const ctx={waitUntil(job){jobs.push(job);if(scheduleFailure)throw Error("fixture scheduler offline")}}
 const call=(method,withCookie=true,signal)=>app.fetch(new Request(MAIN_ORIGIN+path+(method==='GET'?'?id='+id:''),{
  method,signal,headers:{...(withCookie?{Cookie:cookie}:{}),Origin:MAIN_ORIGIN,'Content-Type':'application/json'},
  ...(method==='POST'?{body:JSON.stringify({route:'/events',errorMessage:message})}:{})
 }),ai?{...env,AI:ai}:env,detached?undefined:ctx)
 return {call,calls,jobs,finish:()=>finish,finished:finished.promise}
}
test('signed Main Error AI routes acknowledge a valid receipt and classify without confirming repair',async t=>{
 const f=fixture(t)
 const response=await f.call('POST')
 assert.equal(response.status,202)
 assert.equal((await response.json()).id,id)
 assert.equal(f.jobs.length,1)
 await Promise.all(f.jobs)
 assert.equal(f.finish().p_attempt,attempt)
 assert.equal(f.finish().p_report,id)
 assert.notEqual(f.finish().p_status,'resolved')
 const status=await f.call('GET')
 assert.equal(status.status,200)
 assert.deepEqual((await status.json()).report,{id,status:f.finish().p_status,updated_at:updatedAt,resolved_at:null})
})
test('the signed Main report records one wrapped diagnostic without claiming repair',async t=>{
 let calls=0
 const f=fixture(t,{ai:{run:async()=>{
  calls++
  const summary={category:'configuration',severity:'medium',summary:'The event setup is incomplete.',
   userMessage:'The issue is being investigated.',autoAction:'none',makerActionRequired:false,makerAction:null,godPrompt:null}
  return {response:JSON.stringify({output:JSON.stringify(summary)})}
 }}})
 assert.equal((await f.call('POST')).status,202)
 await Promise.all(f.jobs)
 assert.equal(calls,1)
 assert.equal(f.finish().p_category,'configuration')
 assert.equal(f.finish().p_status,'failed')
 assert.equal(f.finish().p_auto_action,'none')
 assert.equal(f.calls.filter(name=>name==='upt_finish_error_report_ai_attempt').length,1)
})

test('signed Error AI completes each recoverable report once and never repeats a lost write',async t=>{
 const expected={category:'data',severity:'medium',summary:'Input could not be processed.',
  userMessage:'The issue is being investigated.',autoAction:'none',makerActionRequired:false,makerAction:null,godPrompt:null}
 const scenarios=[
  {name:'permission diagnosis needs no provider',message:'Permission denied (42501)',category:'permission',modelCalls:0},
  {name:'hydration diagnosis needs no provider',message:'Hydration failed because the server rendered HTML did not match',category:'client_state',modelCalls:0},
  {name:'network diagnosis needs no provider',message:'Failed to fetch',category:'network',modelCalls:0},
  {name:'fenced model response',result:'Diagnostic follows:\n```json\n'+JSON.stringify(expected)+'\n```',category:'data',modelCalls:1},
  {name:'valid output after non-diagnostic result',result:{result:'not an object',output:JSON.stringify(expected)},category:'data',modelCalls:1},
  {name:'missing report after claim',analysisLookup:()=>Response.json(null),category:'unknown',modelCalls:0},
  {name:'unavailable report after claim',analysisLookup:()=>{throw new TypeError('temporary fixture read failure')},category:'unknown',modelCalls:0},
  {name:'obsolete lease at finish',result:{...expected},finalizeReply:false,category:'data',modelCalls:1},
  {name:'unconfirmed finish response',result:{...expected},finalizeReply:null,category:'data',modelCalls:1},
  {name:'empty provider result',result:{result:[]},category:'unknown',modelCalls:2},
  {name:'temporary provider failure',result:expected,rejectFirst:true,category:'data',modelCalls:2},
 ]
 for(const scenario of scenarios)await t.test(scenario.name,async sub=>{
  let modelCalls=0
  const f=fixture(sub,{...scenario,ai:{run:async()=>{
   modelCalls++
   if(scenario.rejectFirst&&modelCalls===1)throw new Error('Temporary provider fixture failure')
   return {response:scenario.result??expected}
  }}})
  assert.equal((await f.call('POST')).status,202)
  await Promise.all(f.jobs)
  assert.equal(modelCalls,scenario.modelCalls)
  assert.equal(f.finish().p_attempt,attempt)
  assert.equal(f.finish().p_category,scenario.category)
  assert.notEqual(f.finish().p_status,'resolved')
  assert.equal(f.finish().p_auto_action,'none')
  assert.equal(f.finish().p_maker_action_required,false)
  for(const name of ['upt_report_client_error','upt_claim_error_report_ai','upt_finish_error_report_ai_attempt'])
   assert.equal(f.calls.filter(call=>call===name).length,1)
 })
})

test('Main only treats confirmed absence as missing and sends no other report or unconfirmed resolution',async t=>{
 let row
 const f=fixture(t,{reportLookup:()=>Response.json(row)})
 for(const [fixtureRow,expected] of [
  [[],404],
  [[{id:key(4),status:'reported',updated_at:updatedAt}],503],
  [[{id,status:'auto_resolved',updated_at:updatedAt,resolved_at:'2026-03-16T18:01:00Z'}],503],
  [[{id,status:'resolved',updated_at:updatedAt,resolved_at:updatedAt,maker_action_required:'true'}],503],
  [[{id,status:'resolved',updated_at:updatedAt,resolved_at:updatedAt,maker_action_required:false}],200],
  [[{id,status:'needs_maker',updated_at:updatedAt}],200],
 ]){
  row=fixtureRow
  const response=await f.call('GET')
  assert.equal(response.status,expected)
  assert.match(response.headers.get('cache-control'),/no-store/)
  const body=await response.json()
  if(expected===200)assert.deepEqual(body.report,row[0])
  else assert.equal(body.report,undefined)
 }
 assert.deepEqual(f.calls,Array.from({length:6},()=>['upt_current_session_context','upt_is_approved','user_error_reports']).flat())
 assert.deepEqual(f.jobs,[])
})

test('a report already claimed by another job is not classified or finished again',async t=>{
 const f=fixture(t,{alreadyClaimed:true})
 const response=await f.call('POST')
 assert.equal(response.status,202)
 assert.equal((await response.json()).deduplicated,true)
 await Promise.all(f.jobs)
 assert.equal(f.calls.filter(name=>name==='upt_claim_error_report_ai').length,1)
 assert.equal(f.finish(),undefined)
})
test('signed Main Error AI routes never acknowledge an unusable report receipt',async t=>{
 const f=fixture(t,{receipt:'not-a-report-id'})
 const response=await f.call('POST')
 assert.equal(response.status,500)
 assert.equal((await response.json()).id,undefined)
 assert.equal(f.jobs.length,0)
})
test('unapproved and unsigned reports never reach simulated report persistence',async t=>{
 const f=fixture(t,{approved:false})
 for(const signed of [true,false]){
  const response=await f.call('POST',signed)
  assert.equal(response.status,401)
 }
 assert.equal(f.calls.includes('upt_report_client_error'),false)
 assert.equal(f.jobs.length,0)
})

test('signed Main reception distinguishes a lost write reply from a known rejection',async t=>{
 const f=fixture(t,{lostReceipt:true})
 const response=await f.call('POST')
 assert.equal(response.status,503)
 assert.equal(response.headers.get('cache-control'),'private, no-store')
 assert.equal(f.calls.filter(name=>name==='upt_report_client_error').length,1)
 assert.equal(f.jobs.length,0)
 assert.doesNotMatch(JSON.stringify(await response.json()),/fixture connection/)
})
test('signed Main acknowledgement survives an unavailable background scheduler',async t=>{
 const f=fixture(t,{scheduleFailure:true})
 const response=await f.call('POST')
 assert.equal(response.status,202)
 assert.equal((await response.json()).id,id)
 assert.deepEqual(f.calls.filter(name=>name==='upt_report_client_error'),['upt_report_client_error'])
 await Promise.all(f.jobs)
 assert.deepEqual(f.calls.filter(name=>name==='upt_claim_error_report_ai'),['upt_claim_error_report_ai'])
})

for(const [label,body,backendStatus,status] of [
 ['gateway unavailable',{message:'private fixture detail'},502,503],
 ['backend busy without replay',{message:'private fixture detail'},503,503],
 ['missing response shape',null,200,503],
 ['invalid session row',[{id:actor}],200,503],
 ['multiple session rows',Array(2).fill({id:actor,role:'staff',approved:true,account_blocked:false,is_owner:false}),200,503],
 ['no session rows',[],200,401],
 ['explicit unauthenticated response',{message:'fixture session expired'},401,401],
])test('Main Error AI does not proceed when the session check returns '+label,async t=>{
 const f=fixture(t,{sessionCheck:()=>Response.json(body,{status:backendStatus})})
 for(const method of ['GET','POST']){
  const response=await f.call(method)
  assert.equal(response.status,status)
  const error=(await response.json()).error
  if(status===503)assert.match(error,/tijdelijk/)
  else assert.equal(error,'Aanmelden vereist.')
  assert.doesNotMatch(error,/fixture/)
 }
 assert.deepEqual(f.calls,['upt_current_session_context','upt_current_session_context'])
 assert.deepEqual(f.jobs,[])
})

test('interrupted Main session check does not read or write an Error AI report',async t=>{
 const parent=new AbortController()
 let ready,release
 const started=new Promise(resolve=>{ready=resolve})
 const pending=new Promise(resolve=>{release=resolve})
 const f=fixture(t,{sessionCheck(req){ready(req.signal);return pending}})
 const response=f.call('GET',true,parent.signal)
 const signal=await started
 parent.abort()
 const late=setTimeout(()=>release(Response.json([])),30)
 try{
  assert.equal((await response).status,503)
  assert.equal(signal.aborted,true)
  assert.deepEqual(f.calls,['upt_current_session_context'])
 }finally{clearTimeout(late);release(Response.json([]))}
})

for(const [label,body,backendStatus] of [
 ['temporary refusal to respond',{message:'confidential fixture'},503],
 ['unconfirmed approval',null,200],
 ['invalid approval result',{approved:true},200],
])test('Main Error AI does not write or schedule when approval is '+label,async t=>{
 const f=fixture(t,{approvalCheck:()=>Response.json(body,{status:backendStatus})})
 const response=await f.call('POST')
 assert.equal(response.status,503)
 assert.match(response.headers.get('cache-control'),/no-store/)
 const {error}=await response.json()
 assert.match(error,/tijdelijk/)
 assert.doesNotMatch(error,/fixture/)
 assert.deepEqual(f.calls,['upt_current_session_context','upt_is_approved'])
 assert.deepEqual(f.jobs,[])
})

test('Main Error AI cancels a stalled approval without retry or persistence',async t=>{
 const parent=new AbortController()
 let start,release
 const started=new Promise(resolve=>{start=resolve})
 const approval=new Promise(resolve=>{release=resolve})
 const f=fixture(t,{approvalCheck(req){start(req.signal);return approval}})
 const pending=f.call('POST',true,parent.signal)
 const sent=await started
 try{
  parent.abort()
  assert.equal((await pending).status,503)
  assert.equal(sent.aborted,true)
  assert.deepEqual(f.calls,['upt_current_session_context','upt_is_approved'])
  assert.deepEqual(f.jobs,[])
 }finally{release(Response.json(true))}
})


test('Main Error AI status reports a temporary storage failure, without retry or persistence',async t=>{
 const f=fixture(t,{reportLookup:()=>Response.json({message:'confidential fixture'},{status:503})})
 const response=await f.call('GET')
 assert.equal(response.status,503)
 assert.match(response.headers.get('cache-control'),/no-store/)
 const {error}=await response.json()
 assert.match(error,/tijdelijk/)
 assert.doesNotMatch(error,/fixture/)
 assert.deepEqual(f.calls,['upt_current_session_context','upt_is_approved','user_error_reports'])
 assert.deepEqual(f.jobs,[])
})

test('Main Error AI abandons a cancelled status read even if the storage transport never settles',async t=>{
 const parent=new AbortController()
 let start, release
 const started=new Promise(resolve=>{start=resolve})
 const storage=new Promise(resolve=>{release=resolve})
 const f=fixture(t,{reportLookup(req){start(req.signal);return storage}})
 const pending=f.call('GET',true,parent.signal)
 const signal=await started
 try{
  parent.abort()
  const guard=new Promise(resolve=>setTimeout(()=>resolve(null),150))
  const result=await Promise.race([pending,guard])
  assert.ok(result,'status must return even if the storage transport ignores abort')
  assert.equal(result.status,503)
  assert.equal(signal.aborted,true)
  assert.deepEqual(f.calls,['upt_current_session_context','upt_is_approved','user_error_reports'])
  assert.deepEqual(f.jobs,[])
 }finally{release(Response.json([]));await pending.catch(()=>{})}
})

test('Main stores the report but never analyzes an unconfirmed zero lease',async t=>{
 const f=fixture(t,{claimResult:'00000000-0000-0000-0000-000000000000'})
 const response=await f.call('POST')
 assert.equal(response.status,202)
 assert.equal((await response.json()).id,id)
 await Promise.all(f.jobs)
 assert.equal(f.calls.filter(name=>name==='upt_claim_error_report_ai').length,1)
 assert.equal(f.calls.includes('user_error_reports'),false)
 assert.equal(f.calls.includes('upt_finish_error_report_ai_attempt'),false)
 assert.equal(f.finish(),undefined)
})

test('a late Error AI result never replaces the local decision or starts a parallel model retry',async t=>{
 const started=Promise.withResolvers(),reply=Promise.withResolvers()
 let modelCalls=0
 const f=fixture(t,{ai:{run(_model,{messages}){
  assert.deepEqual(JSON.parse(messages[1].content),{source:'manual',signals:['runtime'],repeated:1})
  modelCalls++
  started.resolve()
  return reply.promise
 }}})
 t.mock.timers.enable({apis:['setTimeout']})
 try{
  assert.equal((await f.call('POST')).status,202)
  await started.promise
  t.mock.timers.tick(8000)
  await Promise.all(f.jobs)
  assert.equal(modelCalls,1)
  const saved=f.finish()
  assert.equal(saved.p_category,'unknown')
  assert.equal(saved.p_status,'failed')
  assert.equal(saved.p_auto_action,'none')
  reply.resolve({response:{category:'data',severity:'medium',summary:'Late diagnosis',userMessage:'Pending',autoAction:'none',makerActionRequired:false,makerAction:null,godPrompt:null}})
  await new Promise(setImmediate)
  assert.deepEqual(f.finish(),saved)
  assert.equal(f.calls.filter(name=>name==='upt_finish_error_report_ai_attempt').length,1)
 }finally{reply.resolve(null)}
})

test('Error AI rejects a second unavailable result and records one local outcome rather than a solution',async t=>{
 let models=0
 const f=fixture(t,{ai:{run(){
  models++
  if(models===1)return Promise.resolve({response:'The report is unclear, without structured evidence.'})
  return Promise.reject(Error('temporary fixture model unavailability'))
 }}})
 assert.equal((await f.call('POST')).status,202)
 await Promise.all(f.jobs)
 assert.equal(models,2)
 assert.equal(f.finish().p_category,'unknown')
 assert.equal(f.finish().p_status,'failed')
 assert.equal(f.finish().p_auto_action,'none')
 assert.equal(f.calls.filter(name=>name==='upt_finish_error_report_ai_attempt').length,1)
})

test('Error AI keeps an incompletely recorded diagnosis pending without a second lease or write',async t=>{
 for(const kind of ['claim','analysis','finish'])await t.test(kind,async sub=>{
  const started=Promise.withResolvers(),late=Promise.withResolvers()
  let models=0
  const opts={ai:{run(){models++;return {response:{}}}}}
  if(kind==='analysis')opts.analysisLookup=()=>{started.resolve();return late.promise}
  const f=fixture(sub,opts)
  if(kind!=='analysis'){
   const seam=globalThis.fetch
   sub.mock.method(globalThis,'fetch',async(input,init)=>{
    const target=new URL(typeof input==='string'?input:input.url??input)
    const result=await seam(input,init)
    if(target.pathname.endsWith(kind==='claim'?'upt_claim_error_report_ai':'upt_finish_error_report_ai_attempt')){
     started.resolve();return late.promise
    }
    return result
   })
  }
  sub.mock.timers.enable({apis:['setTimeout']})
  try{
   assert.equal((await f.call('POST')).status,202)
   await started.promise
   sub.mock.timers.tick(4000)
   await Promise.all(f.jobs)
   assert.equal(f.calls.filter(name=>name==='upt_claim_error_report_ai').length,1)
   assert.equal(f.calls.filter(name=>name==='upt_finish_error_report_ai_attempt').length,kind==='claim'?0:1)
   assert.equal(models,kind==='finish'?2:0)
   if(kind==='claim')assert.equal(f.finish(),undefined)
   else assert.equal(f.finish().p_status,'failed')
  }finally{late.resolve(Response.json(true))}
 })
})

test('Main reports locally classified errors once when the execution context has no background scheduler',async t=>{
 for(const [message,category] of [['Failed to fetch','network'],
  ['Hydration failed because the server rendered HTML did not match','client_state']]){
  await t.test(category,{timeout:1000},async sub=>{
   const f=fixture(sub,{message,detached:true})
   const response=await f.call('POST')
   assert.equal(response.status,202)
   assert.equal((await response.json()).id,id)
   const result=await f.finished
   assert.equal(result.p_category,category)
   assert.equal(result.p_report,id)
   assert.notEqual(result.p_status,'resolved')
   await new Promise(resolve=>setImmediate(resolve))
   assert.deepEqual(f.jobs,[])
   assert.deepEqual(f.calls,['upt_current_session_context','upt_is_approved','upt_report_client_error',
    'upt_claim_error_report_ai','user_error_reports','upt_finish_error_report_ai_attempt'])
  })
 }
})

test('signed Error AI calibrates repeated local faults and keeps any recovery suggestion manual',async t=>{
 for(const [name,message,source,count,category,severity,action] of [
  ['fresh network','Failed to fetch','runtime',4,'network','low','none'],
  ['repeated network','Failed to fetch','runtime',5,'network','high','none'],
  ['French offline','Tu es hors ligne','manual',6,'network','high','none'],
  ['German offline','Du bist offline','runtime',6,'network','high','none'],
  ['Dutch offline','Je bent momenteel offline','manual',1,'network','low','none'],
  ['boundary hydration','Hydration failed','boundary',1,'client_state','medium','reload'],
  ['ordinary hydration','Hydration failed','runtime',1,'client_state','medium','none'],
 ])await t.test(name,async sub=>{
  const f=fixture(sub,{message,analysisLookup:row=>Response.json({...row,source,reported_count:count})})
  const response=await f.call('POST')
  assert.equal(response.status,202)
  await Promise.all(f.jobs)
  const report=f.finish()
  assert.equal(report.p_status,'failed')
  assert.equal(report.p_category,category)
  assert.equal(report.p_severity,severity)
  assert.equal(report.p_auto_action,action)
  assert.equal(report.p_maker_action_required,false)
  assert.match(report.p_user_message,action==='reload'?/handmatig herladen/:/geen automatische actie/)
  assert.equal((await (await f.call('GET')).json()).report.resolved_at,null)
  for(const name of ['upt_report_client_error','upt_claim_error_report_ai','upt_finish_error_report_ai_attempt'])
   assert.equal(f.calls.filter(call=>call===name).length,1)
 })
})

test('signed Error AI does not repeat an unverified claim that a business fault was repaired in another locale',async t=>{
 for(const [locale,summary] of [
  ['en','The fault was fixed.'],['nl','Het probleem is gefixt.'],
  ['fr','Erreur re\u0301solue.'],['de','Der Fehler wurde behoben.'],
  ['unresolved diagnostic','The report remains unresolved; a configuration check is needed.'],
 ])await t.test(locale,async sub=>{
  let localFixtureCalls=0
  const f=fixture(sub,{ai:{run:async()=>{
   localFixtureCalls++
   return {response:{
    category:'configuration',severity:'critical',summary,userMessage:'Review the settings.',
    autoAction:'none',makerActionRequired:false,makerAction:null,godPrompt:null,
   }}
  }}})
  assert.equal((await f.call('POST')).status,202)
  await Promise.all(f.jobs)
  const report=f.finish()
  assert.equal(localFixtureCalls,1)
  assert.equal(report.p_status,'failed')
  assert.equal(report.p_severity,'critical')
  assert.equal(report.p_maker_action_required,false)
  assert.equal(report.p_auto_action,'none')
  if(locale==='unresolved diagnostic')assert.equal(report.p_summary,summary)
  else assert.match(report.p_summary,/niet onafhankelijk geverifieerd/)
 })
})
