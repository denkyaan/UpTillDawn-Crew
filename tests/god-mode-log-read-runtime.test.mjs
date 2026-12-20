import test from 'node:test'
import assert from 'node:assert/strict'
import {registerHooks} from 'node:module'
import {godLogRpc,GodLogReadError,requireGodLogCredential} from '../lib/god-log-snapshot.ts'

const scope='globalThis.godLogRuntimeFixture'
const imports={
 '@/lib/god-studio-server':`
 export class StudioError extends Error{constructor(message,status=400){super(message);this.status=status}}
 export async function authorizeStudio(request){return ${scope}.authorize(request)}
 export function studioResponse(body,status=200){return Response.json(body,{status,headers:{'Cache-Control':'no-store'}})}
 export function studioFailure(error){return error instanceof StudioError?studioResponse({error:error.message},error.status):studioResponse({error:'generic'},500)}
 `,
}
const hook=registerHooks({resolve(id,s,next){
 if(imports[id])return {url:'data:text/javascript,'+encodeURIComponent(imports[id]),shortCircuit:true}
 if(id.startsWith('@/'))return next(new URL('../'+id.slice(2)+'.ts',import.meta.url).href,s)
 return next(id,s)
}})
const {GET}=await import('../app/api/god/logs/route.ts').finally(()=>hook.deregister())

const empty={errors:[],recovery:[],audit:[]}
const ok=data=>({data,error:null})
const base='https://fixture.invalid/api/god/logs'
const response=(rows,status=200)=>Response.json(rows,{status})
const main='https://npbjrtiolqperdgljnhi.supabase.co'
function fixture(t,{snapshot=ok(empty),secret=ok('fixture-management-token'),rows=response([]),authFailure=false}={}){
 const previous={fetch:globalThis.fetch,env:process.env.NEXT_PUBLIC_SUPABASE_URL}
 process.env.NEXT_PUBLIC_SUPABASE_URL=main
 const calls=[],upstream=[]
 globalThis.godLogRuntimeFixture={
  authorize:async()=>{
   if(authFailure)throw Error('fixture outage')
   return {token:'fixture-signed-cookie',client:{
    rpc(name,args){
     calls.push([name,args])
     assert.equal(args.p_token,'fixture-signed-cookie')
     return Promise.resolve(name==='upt_god_database_secret'?secret:snapshot)
    },
   }}
  },
 }
 globalThis.fetch=async (url,options)=>{
  const body=JSON.parse(options.body)
  assert.equal(options.headers.Authorization,'Bearer fixture-management-token')
  assert.equal(options.redirect,'manual')
  assert.equal(options.signal.aborted,false)
  assert.equal(body.read_only,true)
  upstream.push({url,query:body.query})
  return typeof rows==='function'?rows(body.query):rows.clone()
 }
 t.after(()=>{
  globalThis.fetch=previous.fetch
  if(previous.env===undefined)delete process.env.NEXT_PUBLIC_SUPABASE_URL
  else process.env.NEXT_PUBLIC_SUPABASE_URL=previous.env
  delete globalThis.godLogRuntimeFixture
 })
 return {calls,upstream}
}
test('original signed log response preserves explicit empty sources',async t=>{
 const f=fixture(t)
 const r=await GET(new Request(base+'?limit=8'))
 assert.equal(r.status,200)
 assert.equal(r.headers.get('cache-control'),'no-store')
 assert.deepEqual(await r.json(),{logs:empty,environment:'main',source:'authenticated environment'})
 assert.deepEqual(f.calls,[['upt_god_maker_log_snapshot',{p_token:'fixture-signed-cookie',p_limit:8}]])
 assert.deepEqual(f.upstream,[])
})
test('an original signed partial snapshot explicitly separates unavailable and confirmed empty sources',async t=>{
 const f=fixture(t,{snapshot:ok({errors:[],audit:[]})})
 const result=await GET(new Request(base))
 assert.equal(result.status,200)
 assert.deepEqual((await result.json()).logs,{...empty,recovery:null})
 assert.deepEqual(f.upstream,[])
})
test('one external log failure must not hide verified results from other independent read-only sources',async t=>{
 const example={id:'fixture',route:'/events',status:'reported',error_message:'Fixture error',created_at:'2026-01-01T10:00:00Z'}
 const f=fixture(t,{rows:query=>query.includes('upt_audit_logs')?response([],503):
  response(query.includes('user_error_reports')?[example]:[])})
 const result=await GET(new Request(base+'?environment=production&limit=2'))
 assert.equal(result.status,200)
 assert.deepEqual(await result.json(),{logs:{errors:[example],recovery:[],audit:null},environment:'production',source:'management read-only'})
 assert.equal(f.upstream.length,3)
})
test('an original cross-environment log outage never asks to replace the saved key',async t=>{
 const f=fixture(t,{secret:{data:null,error:{message:'fictional credential request failed'}}})
 const result=await GET(new Request(base+'?environment=production&limit=2'))
 assert.equal(result.status,503)
 assert.match((await result.json()).error,/kon niet worden gecontroleerd/)
 assert.deepEqual(f.upstream,[])
 assert.equal(f.calls.length,1)
})
test('original cross-environment log reads reject malformed rows, even when each source reports HTTP success',async t=>{
 const f=fixture(t,{rows:response([{id:'fixture-row',unrelated:true}])})
 const result=await GET(new Request(base+'?environment=production&limit=2'))
 assert.equal(result.status,502)
 assert.equal(f.upstream.length,3)
 for(const {url,query} of f.upstream){
  assert.equal(url,'https://api.supabase.com/v1/projects/eakoavcieossazqzplke/database/query')
  assert.match(query,/^select /)
  assert.match(query,/ limit 2$/)
 }
})
test('read-only signalled log requests stop on deadline or cancellation with no second read',async()=>{
 for(const mode of ['timeout','cancel']){
  const parent=new AbortController()
  let calls=0,networkSignal
  const retry=[]
  const result=godLogRpc(parent.signal,()=>{
   calls++
   const read=new Promise(()=>{})
   read.retry=enabled=>{retry.push(enabled);return read}
   read.abortSignal=signal=>{networkSignal=signal;if(mode==='cancel')queueMicrotask(()=>parent.abort());return read}
   return read
  },10)
  await assert.rejects(result,error=>error instanceof GodLogReadError&&error.status===503)
  assert.equal(calls,1)
  assert.deepEqual(retry,[false])
  assert.equal(networkSignal.aborted,true)
 }
 const controller=new AbortController()
 controller.abort()
 await assert.rejects(godLogRpc(controller.signal,()=>assert.fail('read after cancellation')),GodLogReadError)
 assert.throws(()=>requireGodLogCredential(ok(' ')),error=>error.status===428)
})

test('original cross-environment logs release all unfinished response bodies on navigation',async t=>{
 const parent=new AbortController(),start=Promise.withResolvers(),streams=[]
 let reads=0,cancels=0
 const f=fixture(t,{rows:()=>new Response(new ReadableStream({
  start(controller){streams.push(controller)},pull(){if(++reads===3)start.resolve()},cancel(){cancels++},
 },{highWaterMark:0}))})
 const pending=GET(new Request(base+'?environment=production&limit=2',{signal:parent.signal}))
 await start.promise
 parent.abort()
 const result=await pending
 try{
  assert.equal(result.status,503)
  assert.equal((await result.json()).logs,undefined)
  assert.equal(f.upstream.length,3)
  assert.equal(cancels,3,'each started response body must be released')
 }finally{if(cancels===0)for(const stream of streams)stream.close()}
})

test('a Maker session lookup outage does not read logs or a saved cross-environment key',async t=>{
 const f=fixture(t,{authFailure:true})
 const result=await GET(new Request(base+'?environment=production&limit=2'))
 assert.equal(result.status,503)
 assert.equal(result.headers.get('cache-control'),'no-store')
 assert.deepEqual(await result.json(),{error:'De logfunctie van deze omgeving is nog niet beschikbaar.'})
 assert.deepEqual(f.calls,[])
 assert.deepEqual(f.upstream,[])
})

test('impossible log dates invalidate only the affected section while empty and verified sections remain visible',async()=>{
 const {parseGodLogSections,isGodLogSnapshot}=await import('../lib/god-log-snapshot.ts')
 const audit=[{id:'audit',action:'changed',entity_type:'record',created_at:'2028-02-29T10:00:00.123456+01:00'}]
 const accepted={errors:[],recovery:[],audit}
 assert.equal(isGodLogSnapshot(accepted,20),true)
 const invalid={...accepted,recovery:[{id:'check',check_type:'health',status:'okay',checked_at:'2026-02-29T10:00:00Z'}]}
 assert.deepEqual(parseGodLogSections(invalid,20),{errors:[],recovery:null,audit})
 assert.equal(isGodLogSnapshot(invalid,20),false)
})
