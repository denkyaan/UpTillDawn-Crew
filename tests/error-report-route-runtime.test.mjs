import test from 'node:test'
import assert from 'node:assert/strict'
import {registerHooks} from 'node:module'

const source=new URL('../app/api/error-reports/route.ts',import.meta.url).href
const slot=Symbol.for('upt.error-report.route.fixture')
const state='globalThis[Symbol.for("upt.error-report.route.fixture")]'
const bridge=(script)=>({url:'data:text/javascript,'+encodeURIComponent(script),shortCircuit:true})
const imports=registerHooks({resolve(id,context,next){
 if(context.parentURL===source){
  if(id==='@opennextjs/cloudflare')return bridge('export const getCloudflareContext=()=>'+state+'.context()')
  if(id==='@/lib/supabase/crew-server')return bridge('export const createClient=async()=>'+state+'.db;export const createConfirmedRequestClient=async signal=>{'+state+'.onSessionSignal?.(signal);return {supabase:'+state+'.db,confirm:()=>'+state+'.confirmed()}}')
  if(id==='@/lib/error-report-ai')return bridge('export const processErrorReport=(...args)=>'+state+'.process(...args)')
  if(['@/lib/strict-json-body','@/lib/error-ai-diagnostic-context','@/lib/god-session-check','@/lib/qr-entry-read','@/lib/request-deadline'].includes(id))return next(new URL('../../../lib/'+id.split('/').at(-1)+'.ts',source).href,context)
 }
 return next(id,context)
}})
const {GET,POST}=await import(source).finally(()=>imports.deregister())

const actor={id:'11111111-2222-4333-8444-555555555555'}
const report='22222222-3333-4444-8555-666666666666'
const unsought='33333333-4444-4555-8666-777777777777'
const origin='https://crew.fixture.invalid'
const valid={route:'/personnel?private=fixture',errorMessage:'Synthetic report error'}
function request(method,body,options={}){
 return new Request(origin+'/api/error-reports'+(options.query??''),{
  method,headers:{origin:options.origin??origin,'content-type':'application/json'},
  signal:options.signal,...(method==='POST'?{body:typeof body==='string'?body:JSON.stringify(body)}:{}),
 })
}
function fixture(t,opts={}){
 const calls=[],jobs=[],scheduled=[],sessionReceipts=[]
 const db={
  auth:{getUser:async()=>{
   if(opts.auth instanceof Error)throw opts.auth
   return opts.auth??{data:{user:actor},error:null}
  }},
  rpc:async(name,args)=>{
   calls.push([name,args])
   if(name==='upt_is_approved')return opts.approval??{data:true,error:null}
   return opts.saved??{data:{id:report,deduplicated:true},error:null}
  },
  from(table){
   calls.push(['from',table])
   return {select:()=>({eq:(key,id)=>{calls.push(['filter',key,id]);return {
    retry(value){assert.equal(value,false);return this},
    abortSignal(signal){opts.onReadSignal?.(signal);return this},
    maybeSingle:async()=>opts.read??{data:{id:report,status:'reported',updated_at:'2026-03-16T18:00:00Z'},error:null},
   }}})}
  },
 }
 const ai={fixture:true}
 globalThis[slot]={db,onSessionSignal:opts.onSessionSignal,confirmed:()=>sessionReceipts.push('confirmed'),context:()=>{
  if(opts.noContext)throw Error('Local runtime')
  return {env:{AI:ai},ctx:{waitUntil:promise=>{scheduled.push(promise);if(opts.scheduleFailure)throw Error('fixture scheduler offline')}}}
 },process:async (...args)=>{jobs.push(args)}}
 t.after(()=>delete globalThis[slot])
 return {calls,jobs,scheduled,db,ai,sessionReceipts}
}
for(const [title,options,status,calls] of [
 ['a missing signed account',{auth:{data:{user:null},error:null}},401,0],
 ['a failed session check',{auth:{data:{user:actor},error:{message:'unavailable'}}},503,0],
 ['a definitive absent session',{auth:{data:{user:null},error:{name:'AuthSessionMissingError'}}},401,0],
 ['an unavailable auth server',{auth:{data:{user:null},error:{status:503}}},503,0],
 ['a failed approval check',{approval:{data:true,error:{message:'fixture outage'}}},503,1],
 ['a missing approval receipt',{approval:{data:null,error:null}},503,1],
 ['a thrown account read',{auth:new Error('fixture outage')},503,0],
 ['a denied approval',{approval:{data:false,error:null}},401,1],
]){
 test('error report intake handles '+title+' before loading or storing reports',async t=>{
  const f=fixture(t,options)
  const response=await POST(request('POST',valid))
  assert.equal(response.status,status)
  if(status===503){
   assert.match(response.headers.get('cache-control'),/no-store/)
   const {error}=await response.json()
   assert.match(error,/tijdelijk/)
   assert.doesNotMatch(error,/fixture/)
  }
  assert.equal(f.calls.length,calls)
  assert.deepEqual(f.jobs,[])
 })
}

for(const method of ['GET','POST'])for(const end of ['deadline','disconnect']){
 test(method+' error reports recover safely from a held session lookup on '+end,async t=>{
  t.mock.timers.enable({apis:['setTimeout']})
  const controller=new AbortController()
  let signal,release,started
  const ready=new Promise(resolve=>started=resolve)
  const held=new Promise(resolve=>release=resolve)
  const f=fixture(t,{auth:held,onSessionSignal:value=>{signal=value;started()}})
  const pending=(method==='GET'?GET:POST)(request(method,valid,{query:'?id='+report,signal:controller.signal}))
  await Promise.race([ready,new Promise(resolve=>setImmediate(resolve))])
  if(end==='deadline')t.mock.timers.tick(4500)
  else controller.abort()
  const response=await Promise.race([pending,new Promise(resolve=>setImmediate(()=>resolve(null)))])
  release({data:{user:actor},error:null})
  await new Promise(resolve=>setImmediate(resolve))
  assert.ok(response,'the handler did not return after the session check stopped')
  assert.equal(response.status,503)
  assert.equal(signal?.aborted,true)
  assert.deepEqual(f.calls,[])
  assert.deepEqual(f.jobs,[])
  assert.deepEqual(f.sessionReceipts,[])
 })
}

test('error report intake does not proceed across an unrelated origin',async t=>{
 const f=fixture(t)
 assert.equal((await POST(request('POST',valid,{origin:'https://other.fixture.invalid'}))).status,403)
 assert.deepEqual(f.calls,[])
})

for(const [title,input,status] of [
 ['malformed JSON','{not json',400],
 ['malformed report fields',{route:'/',errorMessage:''},400],
 ['a report above the byte limit',JSON.stringify({...valid,errorMessage:'x'.repeat(32768)}),413],
]){
 test('error report intake refuses '+title+' without saving or starting analysis',async t=>{
  const f=fixture(t)
  assert.equal((await POST(request('POST',input))).status,status)
  assert.equal(f.calls.length,1)
  assert.deepEqual(f.jobs,[])
 })
}

test('a valid report is scoped, strips query details and schedules once after exact acknowledgement',async t=>{
 const f=fixture(t)
 const response=await POST(request('POST',valid))
 assert.equal(response.status,202)
 assert.equal(response.headers.get('cache-control'),'no-store')
 assert.deepEqual(f.calls[1],['upt_report_client_error',{
  p_route:'/personnel',p_error_name:'',p_error_message:valid.errorMessage,p_stack_trace:undefined,p_source:'manual',p_client_context:{},
 }])
 assert.equal((await response.json()).id,report)
 assert.deepEqual(f.jobs,[[f.db,report,f.ai]])
 assert.deepEqual(f.sessionReceipts,['confirmed'])
 assert.equal(f.scheduled.length,1)
 await f.scheduled[0]
})

test('normal local execution reports only the exact stored ID even without a Cloudflare context',async t=>{
 const f=fixture(t,{noContext:true})
 assert.equal((await POST(request('POST',valid))).status,202)
 assert.equal(f.jobs[0][1],report)
 assert.equal(f.scheduled.length,0)
})

for(const [title,saved,status] of [
 ['a rejected write',{data:null,error:{code:'P0001',message:'fixture'}},400],
 ['a missing write receipt',{data:null,error:null},500],
 ['an invalid write receipt',{data:{id:'unknown'},error:null},500],
]){
 test('report intake never analyzes '+title,async t=>{
  const f=fixture(t,{saved})
  assert.equal((await POST(request('POST',valid))).status,status)
  assert.equal(f.calls.length,2)
  assert.deepEqual(f.jobs,[])
 })
}

test('a report write with a lost transport reply is unconfirmed, not a confirmed rejection',async t=>{
 const f=fixture(t,{saved:{data:null,error:{code:'',message:'fixture connection dropped'}}})
 const response=await POST(request('POST',valid))
 assert.equal(response.status,503)
 assert.equal(response.headers.get('cache-control'),'no-store')
 assert.equal(f.calls.filter(([name])=>name==='upt_report_client_error').length,1)
 assert.deepEqual(f.jobs,[])
 assert.doesNotMatch(JSON.stringify(await response.json()),/fixture connection/)
})
test('unavailable scheduling does not undo a confirmed report or start it a second time',async t=>{
 const f=fixture(t,{scheduleFailure:true})
 const response=await POST(request('POST',valid))
 assert.equal(response.status,202)
 assert.equal((await response.json()).id,report)
 assert.equal(f.jobs.length,1)
 assert.equal(f.scheduled.length,1)
 await f.scheduled[0]
})

for(const [title,options,query,status] of [
 ['invalid ID',{},'?id=wrong',400],
 ['a missing selection',{},'',400],
 ['an unset UUID',{},'?id=00000000-0000-0000-0000-000000000000',400],
 ['two matching selections',{},'?id='+report+'&id='+report,400],
 ['two different selections',{},'?id='+report+'&id='+unsought,400],
 ['an unavailable read',{read:{data:null,error:{message:'fixture error'}}},'?id='+report,503],
 ['a missing record',{read:{data:null,error:null}},'?id='+report,404],
 ['a different record',{read:{data:{id:unsought,status:'reported',updated_at:'2026-03-16T18:00:00Z'},error:null}},'?id='+report,503],
 ['a resolved record without closure evidence',{read:{data:{id:report,status:'resolved',updated_at:'2026-03-16T18:00:00Z'},error:null}},'?id='+report,503],
 ['an array instead of a status record',{read:{data:[],error:null}},'?id='+report,503],
 ['the requested record',{},'?id='+report,200],
]){
 test('the status lookup handles '+title+' without another write or analysis',async t=>{
  const f=fixture(t,options)
  const result=await GET(request('GET',null,{query}))
  assert.equal(result.status,status)
  if(status===200)assert.equal((await result.json()).report.id,report)
  if(status!==400)assert.deepEqual(f.calls.at(-1),['filter','id',report])
  else{
   assert.equal(result.headers.get('cache-control'),'no-store')
   assert.deepEqual(f.calls,[['upt_is_approved',undefined]])
   assert.deepEqual(f.scheduled,[])
  }
  assert.deepEqual(f.jobs,[])
 })
}

test('Next cancels an interrupted error report before storing or scheduling it',async t=>{
 const f=fixture(t), end=new AbortController()
 let ready,stream,cancellations=0
 const started=new Promise(resolve=>{ready=resolve})
 const body=new ReadableStream({
  start(controller){stream=controller},
  pull(){ready()},
  cancel(){cancellations++},
 },{highWaterMark:0})
 const pending=POST(new Request(origin+'/api/error-reports',{
  method:'POST',headers:{origin,'content-type':'application/json'},body,duplex:'half',signal:end.signal,
 }))
 await started
 end.abort()
 const late=setTimeout(()=>{
  if(!cancellations){stream.enqueue(new TextEncoder().encode(JSON.stringify(valid)));stream.close()}
 },30)
 try{
  const result=await pending
  assert.equal(result.status,408)
  assert.equal(result.headers.get('cache-control'),'no-store')
  assert.equal(cancellations,1)
  assert.deepEqual(f.calls.map(([name])=>name),['upt_is_approved'])
  assert.deepEqual(f.scheduled,[])
 }finally{clearTimeout(late)}
})

for(const [label,approval,status] of [
 ['explicit refusal',{data:false,error:null},401],
 ['missing confirmation',{data:null,error:null},503],
 ['temporary outage',{data:true,error:{message:'fixture outage'}},503],
])test('Next error report status stops before reading on '+label,async t=>{
 const f=fixture(t,{approval})
 const result=await GET(request('GET',null,{query:'?id='+report}))
 assert.equal(result.status,status)
 assert.match(result.headers.get('cache-control'),/no-store/)
 assert.deepEqual(f.calls,[['upt_is_approved',undefined]])
 assert.deepEqual(f.jobs,[])
})

test('Next error report status safely reports an interrupted signed account read',async t=>{
 const f=fixture(t,{auth:new Error('fixture authentication transport')})
 const result=await GET(request('GET',null,{query:'?id='+report}))
 assert.equal(result.status,503)
 assert.match(result.headers.get('cache-control'),/no-store/)
 assert.doesNotMatch(JSON.stringify(await result.json()),/fixture authentication transport/)
 assert.deepEqual(f.calls,[])
})

test('error report intake abandons an interrupted approval without retry or persistence',async t=>{
 const parent=new AbortController()
 let start, release
 const started=new Promise(resolve=>{start=resolve})
 const approval=new Promise(resolve=>{release=resolve})
 const f=fixture(t,{approval})
 const original=f.db.rpc
 f.db.rpc=(name,args)=>{if(name==='upt_is_approved')start();return original(name,args)}
 const pending=POST(new Request(origin+'/api/error-reports',{
  method:'POST',headers:{origin,'content-type':'application/json'},body:JSON.stringify(valid),signal:parent.signal,
 }))
 await started
 try{
  parent.abort()
  assert.equal((await pending).status,503)
  assert.deepEqual(f.calls,[['upt_is_approved',undefined]])
  assert.deepEqual(f.jobs,[])
 }finally{release({data:true,error:null})}
})


test('error report status lookup stops when the request is cancelled; never claims absence or saves again',async t=>{
 const parent=new AbortController()
 let start, release
 const started=new Promise(resolve=>{start=resolve})
 const read=new Promise(resolve=>{release=resolve})
 const f=fixture(t,{read,onReadSignal:start})
 const pending=GET(new Request(origin+'/api/error-reports?id='+report,{signal:parent.signal}))
 const guard=setTimeout(()=>parent.abort(),150)
 try{
  const signal=await Promise.race([started,new Promise(resolve=>parent.signal.addEventListener('abort',()=>resolve(null),{once:true}))])
  parent.abort()
  assert.ok(signal,'status read must receive a cancellation signal')
  const result=await pending
  assert.equal(result.status,503)
  assert.equal(signal.aborted,true)
  assert.match(result.headers.get('cache-control'),/no-store/)
  assert.match((await result.json()).error,/tijdelijk/)
  assert.deepEqual(f.calls,[['upt_is_approved',undefined],['from','user_error_reports'],['filter','id',report]])
  assert.deepEqual(f.jobs,[])
 }finally{clearTimeout(guard);release({data:{id:report,status:'reported',updated_at:'2026-03-16T18:00:00Z'},error:null});await pending.catch(()=>{})}
})
