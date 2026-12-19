import test from 'node:test'
import assert from 'node:assert/strict'
import {registerHooks} from 'node:module'

const context='globalThis.godWorkingReportFixture'
const mocked={
 '@/lib/god-studio-server':`
 export class StudioError extends Error{constructor(message,status=400){super(message);this.status=status}}
 export const authorizeStudio=()=>${context}.authorize()
 export const studioBody=request=>request.json()
 export const studioResponse=(body,status=200)=>Response.json(body,{status,headers:{'Cache-Control':'no-store'}})
 export const studioFailure=error=>studioResponse({error:error instanceof StudioError?error.message:'generic'},error instanceof StudioError?error.status:500)
 export const studioManagedGitHubEnv=()=>({})
 export const studioPublicRepositoryReader=(...args)=>{if(!${context}.makeReader)throw Error('Unexpected provider request');return ${context}.makeReader(...args)}
 `,
 '@/lib/god-managed-github-read':"export async function godEvidenceReadCredential(fallback){return globalThis.godWorkingReportFixture.legacy?{managed:false,credential:await fallback()}:{managed:true,credential:undefined}}",
 '@/lib/god-mode-environments':"export function currentGodEnvironment(){return globalThis.godWorkingReportFixture.unknownEnvironment?null:'main'}",
 '@/lib/god-mode-resolution-evidence':`
 export class IncidentReleaseReadError extends Error{}
 export const evaluateReleaseEvidence=({sha})=>globalThis.godWorkingReportFixture.rejectedRelease??({ok:true,runId:123,environment:'main',sha})
 export const readIncidentDeploymentEvidence=async(environment,read)=>{const fixture=globalThis.godWorkingReportFixture;fixture.onReleaseRead?.();if(fixture.readEvidence)await fixture.readEvidence(environment,read);return {}}
 export const verifiedIncidentNote=note=>note
 `,
}
const hook=registerHooks({resolve(id,s,next){
 if(mocked[id])return {url:'data:text/javascript,'+encodeURIComponent(mocked[id]),shortCircuit:true}
 if(id.startsWith('@/'))return next(new URL('../'+id.slice(2)+'.ts',import.meta.url).href,s)
 return next(id,s)
}})
const {GET,POST}=await import('../app/api/god/error-reports/route.ts').finally(()=>hook.deregister())

const id='10000000-0000-4000-8000-000000000001'
const date='2026-12-01T10:00:00Z'
const confirmed={id,status:'maker_working',route:'/fixture',error_message:'synthetic only',
 created_at:date,last_reported_at:date,reported_count:1}
function fixture(t,input={}){
 const calls=[]
 globalThis.godWorkingReportFixture={authorize:async()=>{
  if(input.denied)throw Error('fixture denial')
  return {token:'signed fixture',client:{rpc:async(name,args)=>{
   calls.push([name,args])
   if(name==='upt_god_error_report_mark_working')return {data:null,error:input.writeError??null}
   if(name==='upt_god_open_error_report')return {data:input.report,error:input.readError??null}
   assert.fail('Unexpected signed RPC '+name)
  }}}
 }}
 t.after(()=>delete globalThis.godWorkingReportFixture)
 return calls
}
const request=()=>new Request('https://fixture.invalid/api/god/error-reports',{
 method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({action:'mark_working',reportId:id})})
const args={p_token:'signed fixture',p_report:id}
const write=['upt_god_error_report_mark_working',args]
const read=['upt_god_open_error_report',args]

test('Next confirms an exact working status after the void signed mark-working RPC',async t=>{
 const calls=fixture(t,{report:confirmed})
 const result=await POST(request())
 assert.equal(result.status,200)
 assert.deepEqual(await result.json(),{ok:true})
 assert.deepEqual(calls,[write,read])
})
test('Next does not claim success for missing, unchanged, wrong or unavailable working status',async t=>{
 for(const [input,status] of [
  [{report:null},409],[{report:{...confirmed,status:'needs_maker'}},409],
  [{report:{...confirmed,id:'10000000-0000-4000-8000-000000000002'}},503],
  [{readError:{message:'private detail'}},503],[{report:undefined},503],
  [{writeError:{message:'private detail'}},503],
 ]){
  const calls=fixture(t,input)
  const result=await POST(request())
  assert.equal(result.status,status)
  assert.equal(result.headers.get('cache-control'),'no-store')
  assert.doesNotMatch(await result.text(),/private detail/)
  assert.deepEqual(calls,input.writeError?[write]:[write,read])
 }
})

test('cancelled Maker write or confirmation stops waiting without replaying',async t=>{
 t.after(()=>delete globalThis.godWorkingReportFixture)
 for(const pending of ['upt_god_error_report_mark_working','upt_god_open_error_report']){
  const controller=new AbortController()
  let started,signal
  const entered=new Promise(resolve=>{started=resolve})
  const calls=[]
  globalThis.godWorkingReportFixture={authorize:async()=>({token:'signed fixture',client:{
   rpc(name,args){
    calls.push([name,args])
    const result=name===pending?new Promise(()=>{}):Promise.resolve({data:null,error:null})
    return Object.assign(result,{
     retry(enabled){assert.equal(enabled,false);return result},
     abortSignal(inner){if(name===pending){signal=inner;started()}return result},
    })
   },
  }})}
  const response=POST(new Request(request(),{signal:controller.signal}))
  await entered
  controller.abort()
  assert.equal((await response).status,503)
  assert.equal(signal.aborted,true)
  assert.deepEqual(calls,pending===write[0]?[write]:[write,read])
 }
})

test('original Maker closure distinguishes a confirmed write, an explicit conflict and an unknown outcome',async t=>{
 t.after(()=>delete globalThis.godWorkingReportFixture)
 const make=(signal)=>new Request('https://fixture.invalid/api/god/error-reports',{
  method:'POST',headers:{'Content-Type':'application/json'},signal,
  body:JSON.stringify({action:'resolve',reportId:id,note:'Synthetic retest completed in the expected workspace.',sha:'a'.repeat(40)})
 })
 for(const [data,error,status,code] of [
  [true,null,200,undefined],[false,null,409,'maker_report_changed'],[null,null,503,'maker_report_unconfirmed'],
  [true,{message:'private detail'},503,'maker_report_unconfirmed'],['true',null,503,'maker_report_unconfirmed'],
 ]){
  const calls=[]
  globalThis.godWorkingReportFixture={authorize:async()=>({token:'signed fixture',client:{rpc(name,args){
   calls.push(name)
   const result=Promise.resolve(name==='upt_god_open_error_report'?{data:confirmed,error:null}:{data,error})
   if(name!=='upt_god_open_error_report'){
    assert.equal(name,'upt_god_error_report_resolve_verified')
    assert.deepEqual([args.p_report,args.p_expected_last_reported_at,args.p_expected_reported_count],[id,date,1])
   }
   return Object.assign(result,{retry(value){assert.equal(value,false);return result},abortSignal(signal){assert.ok(signal instanceof AbortSignal);return result}})
  }}})}
  const response=await POST(make())
  assert.equal(response.status,status)
  const output=await response.json()
  assert.equal(output.code,code)
  assert.equal(output.ok,status===200?true:undefined)
  assert.doesNotMatch(JSON.stringify(output),/private detail/)
  assert.deepEqual(calls,['upt_god_open_error_report','upt_god_error_report_resolve_verified'])
 }
 const controller=new AbortController(),calls=[]
 let enter,writeSignal
 const started=new Promise(resolve=>{enter=resolve})
 globalThis.godWorkingReportFixture={authorize:async()=>({token:'signed fixture',client:{rpc(name){
  calls.push(name)
  if(name==='upt_god_open_error_report')return Promise.resolve({data:confirmed,error:null})
  const pending=new Promise(()=>{})
  return Object.assign(pending,{retry(value){assert.equal(value,false);return pending},abortSignal(signal){writeSignal=signal;enter();return pending}})
 }}})}
 const result=POST(make(controller.signal))
 await started
 controller.abort()
 assert.equal((await result).status,503)
 assert.equal(writeSignal.aborted,true)
 assert.deepEqual(calls,['upt_god_open_error_report','upt_god_error_report_resolve_verified'])
})

test('Original Maker keeps the report open when the legacy connection read outlives its deadline',async t=>{
 t.mock.timers.enable({apis:['setTimeout']})
 const calls=[]
 let entered,finish,usedSignal,retryUsed,releaseReads=0
 const started=new Promise(resolve=>{entered=resolve}), late=new Promise(resolve=>{finish=resolve})
 globalThis.godWorkingReportFixture={legacy:true,onReleaseRead:()=>releaseReads++,authorize:async()=>({token:'synthetic',client:{
  rpc(name){
   calls.push(name)
   if(name==='upt_god_open_error_report')return Promise.resolve({data:confirmed,error:null})
   if(name!=='upt_god_repository_secret')return Promise.resolve({data:true,error:null})
   return {retry(flag){retryUsed=flag;return this},abortSignal(signal){usedSignal=signal;return this},
    then(resolve,reject){entered();return late.then(resolve,reject)}}
  },
 }})}
 t.after(()=>delete globalThis.godWorkingReportFixture)
 const pending=POST(new Request('https://fixture.invalid/api/god/error-reports',{
  method:'POST',headers:{'Content-Type':'application/json'},
  body:JSON.stringify({action:'resolve',reportId:id,note:'Synthetic documented verification note, no data changed.',sha:'a'.repeat(40)})
 }))
 await started
 t.mock.timers.tick(4500)
 finish({data:null,error:null})
 const response=await pending
 assert.equal(response.status,503)
 assert.equal(usedSignal?.aborted,true)
 assert.equal(retryUsed,false)
 assert.equal(releaseReads,0)
 assert.deepEqual(calls,['upt_god_open_error_report','upt_god_repository_secret'])
})

for(const [title,options,status,expectedRead,expectedProof] of [
 ['unknown environment',{unknownEnvironment:true},503,0,0],
 ['missing incident',{report:null},409,1,0],
 ['mismatched incident',{report:{...confirmed,id:'10000000-0000-4000-8000-000000000033'}},503,1,0],
 ['rejected release evidence',{report:confirmed,rejectedRelease:{ok:false,reason:'Uitrol niet bevestigd.'}},409,1,1],
])test('Maker never closes an incident with '+title,async t=>{
 const calls=[]
 let proof=0
 globalThis.godWorkingReportFixture={...options,onReleaseRead:()=>proof++,authorize:async()=>({token:'signed fixture',client:{
  rpc(name){
   calls.push(name)
   if(name!=='upt_god_open_error_report')assert.fail('Unconfirmed closure attempted '+name)
   return Promise.resolve({data:options.report,error:null})
  },
 }})}
 t.after(()=>delete globalThis.godWorkingReportFixture)
 const response=await POST(new Request('https://fixture.invalid/api/god/error-reports',{
  method:'POST',headers:{'Content-Type':'application/json'},
  body:JSON.stringify({action:'resolve',reportId:id,note:'Synthetic documented verification note, no data changed.',sha:'a'.repeat(40)})
 }))
 assert.equal(response.status,status)
 assert.equal(response.headers.get('cache-control'),'no-store')
 assert.equal((await response.json()).ok,undefined)
 assert.deepEqual(calls,expectedRead?['upt_god_open_error_report']:[])
 assert.equal(proof,expectedProof)
})

test('Maker report readers do not turn a malformed signed result into an empty mailbox',async t=>{
 t.after(()=>delete globalThis.godWorkingReportFixture)
 for(const [query,data,status,expectedRead,body] of [
  ['?id='+id+'&id='+id,null,400,undefined,undefined],
  ['?id='+id,{...confirmed,reported_count:0},503,'upt_god_open_error_report',undefined],
  ['?limit=1',[confirmed,{...confirmed}],503,'upt_god_error_reports',undefined],
  ['?limit=4',[],200,'upt_god_error_reports',{reports:[]}],
 ]){
  const calls=[]
  globalThis.godWorkingReportFixture={authorize:async()=>({token:'signed fixture',client:{
   rpc(name,args){calls.push([name,args]);return Promise.resolve({data,error:null})},
  }})}
  const response=await GET(new Request('https://fixture.invalid/api/god/error-reports'+query))
  assert.equal(response.status,status)
  assert.equal(response.headers.get('cache-control'),'no-store')
  assert.deepEqual(calls.map(([name])=>name),expectedRead?[expectedRead]:[])
  if(body)assert.deepEqual(await response.json(),body)
  if(expectedRead==='upt_god_error_reports')assert.equal(calls[0][1].p_limit,Number(query.split('=')[1]))
 }
})

test('Original incident closure uses one scoped reader and never writes when the connection receipt is malformed',async t=>{
 t.after(()=>delete globalThis.godWorkingReportFixture)
 const make=()=>new Request('https://fixture.invalid/api/god/error-reports',{
  method:'POST',headers:{'Content-Type':'application/json'},
  body:JSON.stringify({action:'resolve',reportId:id,note:'Synthetic documented verification note, no data changed.',sha:'a'.repeat(40)})
 })
 for(const credential of [17,'fixture-repo-read']){
  const reads=[]
  const calls=[]
  let readers=0
  globalThis.godWorkingReportFixture={legacy:true,
   makeReader(secret,legacy,repositories,signal){
    assert.deepEqual([secret,legacy,repositories],[credential,true,null])
    assert.ok(signal instanceof AbortSignal)
    readers++
    return {read(path){reads.push(path);return {fixture:true}}}
   },
   async readEvidence(environment,read){
    assert.equal(environment,'main')
    const signal=new AbortController().signal
    for(const path of ['/commits/fixture','/actions/runs/fixture'])assert.deepEqual(await read(path,signal),{fixture:true})
   },
   authorize:async()=>({token:'synthetic',client:{rpc(name,args){
    calls.push(name)
    if(name==='upt_god_open_error_report')return Promise.resolve({data:confirmed,error:null})
    if(name==='upt_god_repository_secret')return Promise.resolve({data:credential,error:null})
    assert.equal(name,'upt_god_error_report_resolve_verified')
    assert.equal(args.p_expected_last_reported_at,confirmed.last_reported_at)
    assert.equal(args.p_expected_reported_count,confirmed.reported_count)
    return Promise.resolve({data:true,error:null})
   }}}),
  }
  const reply=await POST(make())
  const valid=typeof credential==='string'
  assert.equal(reply.status,valid?200:503)
  assert.equal(readers,valid?1:0)
  assert.deepEqual(reads,valid?['/commits/fixture','/actions/runs/fixture']:[])
  assert.deepEqual(calls,['upt_god_open_error_report','upt_god_repository_secret',...(valid?['upt_god_error_report_resolve_verified']:[])])
 }
})

test('Original incident list with unavailable session reports a private failure without a list',async t=>{
 t.after(()=>delete globalThis.godWorkingReportFixture)
 globalThis.godWorkingReportFixture={authorize:async()=>{throw Error('synthetic private detail')}}
 const response=await GET(new Request('https://fixture.invalid/api/god/error-reports'))
 assert.equal(response.status,500)
 assert.equal(response.headers.get('cache-control'),'no-store')
 assert.deepEqual(await response.json(),{error:'generic'})
})
