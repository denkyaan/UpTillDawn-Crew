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
 export const studioManagedGitHubEnv=()=>{throw Error('Unexpected config')}
 export const studioPublicRepositoryReader=()=>{throw Error('Unexpected provider request')}
 `,
 '@/lib/god-managed-github-read':"export function godEvidenceReadCredential(){throw Error('Unexpected credential read')}",
 '@/lib/god-mode-environments':"export function currentGodEnvironment(){throw Error('Unexpected environment')}",
 '@/lib/god-mode-resolution-evidence':`
 export class IncidentReleaseReadError extends Error{}
 export const evaluateReleaseEvidence=()=>{throw Error('Unexpected evidence check')}
 export const readIncidentDeploymentEvidence=evaluateReleaseEvidence
 export const verifiedIncidentNote=evaluateReleaseEvidence
 `,
}
const hook=registerHooks({resolve(id,s,next){
 if(mocked[id])return {url:'data:text/javascript,'+encodeURIComponent(mocked[id]),shortCircuit:true}
 if(id.startsWith('@/'))return next(new URL('../'+id.slice(2)+'.ts',import.meta.url).href,s)
 return next(id,s)
}})
const {POST}=await import('../app/api/god/error-reports/route.ts').finally(()=>hook.deregister())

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
