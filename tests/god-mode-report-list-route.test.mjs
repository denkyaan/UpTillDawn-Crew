import test from 'node:test'
import assert from 'node:assert/strict'
import {registerHooks} from 'node:module'
import {makerReadResponse} from '../modern/src/api/native-maker-reads.ts'

const source=new URL('../app/api/god/error-reports/route.ts',import.meta.url).href
const hooks=registerHooks({resolve(id,context,next){
 if(context.parentURL===source){
  if(id==='@/lib/god-studio-server')return {url:'data:text/javascript,'+encodeURIComponent(`
   export const authorizeStudio=async()=>globalThis.makerReportListFixture
   export const studioResponse=(body,status=200)=>Response.json(body,{status,headers:{'cache-control':'no-store'}})
   export const studioFailure=()=>studioResponse({error:'fixture unavailable'},503)
   export const StudioError=Error
   export const studioBody=()=>{throw Error('no write')}
   export const studioManagedGitHubEnv=()=>{throw Error('no GitHub read')}
   export const studioPublicRepositoryReader=()=>{throw Error('no GitHub read')}
  `),shortCircuit:true}
  if(id.startsWith('@/'))return next(new URL('../'+id.slice(2)+'.ts',import.meta.url).href,context)
 }
 return next(id,context)
}})
const {GET}=await import(source).finally(()=>hooks.deregister())
const report={id:'a0000000-0000-4000-8000-000000000001',status:'needs_maker',route:'/fixture',
 error_message:'Synthetic report',created_at:'2026-03-16T18:00:00Z',reported_count:1}
const path='/api/god/error-reports'
async function list(runtime,data,error,limit='3.9'){
 const calls=[]
 const db={async rpc(name,args){
  if(name==='upt_god_session_valid')return {data:true,error:null}
  calls.push([name,args])
  assert.equal(name,'upt_god_error_reports')
  return {data,error}
 }}
 const token='synthetic-maker-session'
 const request=new Request('https://fixture.invalid'+path+'?limit='+encodeURIComponent(limit))
 try{
  globalThis.makerReportListFixture={client:db,token}
  const response=runtime==='Main'?await makerReadResponse(db,request,'uptilldawn-god-session='+token,path):await GET(request)
  assert.equal(response.headers.get('cache-control'),'no-store')
  assert.deepEqual(calls,[[ 'upt_god_error_reports',{p_token:token,p_limit:3}]])
  return {status:response.status,body:await response.json()}
 }finally{delete globalThis.makerReportListFixture}
}

for(const runtime of ['Next','Main']){
 test(runtime+' Maker recent list confirms valid reports and a truly empty list',async()=>{
  for(const rows of [[],[report],[{...report,status:'dismissed'}]]){
   assert.deepEqual(await list(runtime,rows,null),{status:200,body:{reports:rows}})
  }
 })
 test(runtime+' Maker recent list does not turn malformed or unavailable records into confirmed results',async()=>{
  for(const [data,error] of [[null,null],[[null],null],[[report,report],null],[[{...report,ai_summary:{}}],null],[[report],{code:'fixture'}]]){
   assert.deepEqual(await list(runtime,data,error),{status:503,body:{error:'Foutrapporten zijn tijdelijk niet controleerbaar.'}})
  }
 })
}

for(const runtime of ['Next','Main']){
 const token='synthetic-maker-session'
 const detail={...report,last_reported_at:report.created_at}
 async function route(db,query,signal){
  const request=new Request('https://fixture.invalid'+path+query,{signal})
  try{
   globalThis.makerReportListFixture={client:db,token}
   return runtime==='Main'
    ?await makerReadResponse(db,request,'uptilldawn-god-session='+token,path)
    :await GET(request)
  }finally{delete globalThis.makerReportListFixture}
 }

 test(runtime+' rejects an impossible created date and reversed microsecond order without a refresh',async()=>{
  for(const [query,data] of [
   ['?limit=3',[{...report,created_at:'2026-02-30T00:00:00Z'}]],
   ['?id='+detail.id,{...detail,created_at:'2026-03-16T18:00:00.001671Z',last_reported_at:'2026-03-16T19:00:00.001670+01:00'}],
  ]){
   const response=await route({rpc(name){
    return Promise.resolve({data:name==='upt_god_session_valid'?true:data,error:null})
   }},query)
   assert.equal(response.status,503)
   assert.match(response.headers.get('cache-control')??'',/no-store/)
  }
 })
 for(const [query,name] of [['?limit=3','upt_god_error_reports'],['?id='+detail.id,'upt_god_open_error_report']]){
  test(runtime+' times out '+name+' rather than returning false data or retrying',async t=>{
   t.mock.timers.enable({apis:['setTimeout']})
   let ready, transport, count=0
   const started=new Promise(resolve=>{ready=resolve})
   const db={rpc(fn,args){
    if(fn==='upt_god_session_valid')return Promise.resolve({data:true,error:null})
    count++
    assert.equal(fn,name)
    assert.equal(args.p_token,token)
    return {
     retry(enabled){assert.equal(enabled,false);return this},
     abortSignal(signal){transport=signal;ready();return new Promise(()=>{})},
    }
   }}
   const pending=route(db,query)
   await started
   t.mock.timers.tick(4500)
   const response=await pending
   assert.equal(response.status,503)
   assert.equal(response.headers.get('cache-control'),'no-store')
   assert.ok(transport.aborted)
   assert.equal(transport.reason.name,'TimeoutError')
   assert.equal(count,1)
   const body=await response.json()
   assert.deepEqual(Object.keys(body),['error'])
  })
 }
 test(runtime+' keeps exact confirmed detail, absence, and an interrupted read distinct',async()=>{
  let ready
  const started=new Promise(resolve=>{ready=resolve})
  let payload=detail,complete=true
  const db={rpc(fn,args){
   if(fn==='upt_god_session_valid')return Promise.resolve({data:true,error:null})
   assert.equal(fn,'upt_god_open_error_report')
   assert.equal(args.p_report,detail.id)
   if(payload===undefined){ready();return new Promise(()=>{})}
   return Promise.resolve(complete?{data:payload,error:null}:{data:payload})
  }}
  const q='?id='+detail.id
  assert.deepEqual(await (await route(db,q)).json(),{report:detail})
  payload=null
  assert.deepEqual(await (await route(db,q)).json(),{report:null})
  complete=false
  for(const partial of [null,detail]){
   payload=partial
   const response=await route(db,q)
   assert.equal(response.status,503)
   assert.equal(response.headers.get('cache-control'),'no-store')
   assert.deepEqual(Object.keys(await response.json()),['error'])
  }
  complete=true
  payload=undefined
  const controller=new AbortController()
  const pending=route(db,q,controller.signal)
  await started
  controller.abort()
  assert.equal((await pending).status,503)
 })
}
