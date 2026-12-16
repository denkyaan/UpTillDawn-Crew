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
