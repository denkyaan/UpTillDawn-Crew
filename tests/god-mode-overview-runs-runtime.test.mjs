import test from 'node:test'
import assert from 'node:assert/strict'
import {registerHooks} from 'node:module'
import {nativeMakerOverviewResponse} from '../modern/src/api/native-maker-overview.ts'
import {GOD_ENVIRONMENTS} from '../lib/god-mode-environments.ts'
import {godOverviewProductionReportQuery} from '../lib/god-overview-report-evidence.ts'
import {GOD_SCHEMA_BASELINE,godSchemaBaselineQuery} from '../lib/god-schema-baseline.ts'

const source=new URL('../app/api/god/overview/route.ts',import.meta.url).href
const optional=new URL('../lib/god-overview-optional-reads.ts',import.meta.url).href
const hook=registerHooks({resolve(id,context,next){
 if(context.parentURL===source){
  if(id==='@/lib/god-studio-server')return {url:'data:text/javascript,'+encodeURIComponent(`
   export const authorizeStudio=async()=>globalThis.makerOverviewStub.context
   export const studioManagedGitHubEnv=()=>({})
   export const studioPublicRepositoryReader=(key,allowFallback,failure)=>failure?{read:async()=>{throw failure}}:globalThis.makerOverviewStub.reader
   export const studioResponse=body=>Response.json(body,{headers:{'cache-control':'no-store'}})
   export const studioFailure=()=>Response.json({error:'fixture unavailable'},{status:503})
   `),shortCircuit:true}
  if(id.startsWith('@/'))return next(new URL('../'+id.slice(2)+'.ts',import.meta.url).href,context)
 }
 if(context.parentURL===optional&&id==='./request-deadline')
  return next(new URL('../lib/request-deadline.ts',import.meta.url).href,context)
 return next(id,context)
}})
const {GET}=await import(source).finally(()=>hook.deregister())

const stamp='2030-01-01T10:00:00Z',head='a'.repeat(40)
const base={name:'Fixture workflow',head_sha:head,head_branch:'main',status:'completed',conclusion:'success',
 html_url:'https://github.com/denkyaan/UpTillDawn-Crew/actions/runs/99',created_at:stamp}
const ci={...base,id:99,event:'push'}
const deploy={...base,id:100,event:'workflow_run'}

async function overview({ciRows=[ci],deployRows=[deploy],reports=[],target='main',job=true,native=false,ref={object:{sha:head}},reportError=null,readFailure=null}={}){
 const calls=[]
 globalThis.makerOverviewStub={
  context:{token:'fixture-maker',client:{async rpc(name,args){
   calls.push([name,args])
   if(name==='upt_god_error_reports')return {data:reports,error:reportError}
   return {data:null,error:null}
  }}},
  reader:{async read(path){
   calls.push(path)
   if(readFailure&&path.includes(readFailure))throw Error('Synthetic overview source unavailable')
   if(path==='/git/ref/heads/main')return ref
   if(path.includes('/actions/workflows/fast-change-validation.yml/'))return {workflow_runs:ciRows}
   if(path.includes('/actions/workflows/deploy-main.yml/'))return {workflow_runs:deployRows}
   if(path==='/actions/runs/100/jobs?per_page=30')return job?
    {jobs:[{run_id:100,name:'Publiceer Main',status:'completed',conclusion:'success'}]}:{jobs:[]}
   throw Error('unexpected fixture path')
  }}
 }
 const previousFetch=globalThis.fetch
 globalThis.fetch=async (url,options)=>{
  if(!native)assert.fail('External reads are not part of this fixture')
  const parsed=new URL(url)
  assert.equal(parsed.origin,'https://api.github.com')
  assert.ok(parsed.pathname.startsWith('/repos/denkyaan/UpTillDawn-Crew/'))
  assert.ok(!options?.method||options.method==='GET')
  return Response.json(await globalThis.makerOverviewStub.reader.read(parsed.pathname.slice('/repos/denkyaan/UpTillDawn-Crew'.length)+parsed.search))
 }
 try{
  const request=new Request('https://fixture.invalid/api/god/overview?environment='+target)
  const result=native?await nativeMakerOverviewResponse(globalThis.makerOverviewStub.context.client,'fixture-maker',request,{
   SUPABASE_URL:GOD_ENVIRONMENTS.main.supabaseUrl
  }):await GET(request)
  assert.equal(result.status,200)
  assert.equal(result.headers.get('cache-control'),'no-store')
  return {data:await result.json(),calls}
 }finally{globalThis.fetch=previousFetch;delete globalThis.makerOverviewStub}
}
test('Original Maker overview confirms exact Main CI and publication separately',async()=>{
 const {data,calls}=await overview()
 assert.deepEqual(data.checks,{code:true,ci:true,deploy:true,reports:true})
 assert.equal(data.ci.id,99)
 assert.equal(data.deploy.id,100)
 assert.equal(data.deployedSha,head)
 assert.equal(data.productionReleaseShaVerified,false)
 assert.ok(calls.includes('/actions/runs/100/jobs?per_page=30'))
 assert.deepEqual(data.reports,{checked:0,open:0,needsMaker:0,failed:0})
})
test('Original Maker overview preserves confirmed panels when one CI response is malformed',async()=>{
 for(const ciRows of [null,[null],[{...ci,created_at:undefined}],Array.from({length:41},()=>ci)]){
  const {data}=await overview({ciRows})
  assert.deepEqual(data.checks,{code:true,ci:false,deploy:true,reports:true})
  assert.equal(data.ci,null)
  assert.equal(data.deployedSha,head)
 }
})
test('Original Maker overview never paints a malformed or unconfirmed deployment green',async()=>{
 for(const options of [{deployRows:[{}]},{deployRows:[null]},{job:false}]){
  const {data}=await overview(options)
  assert.deepEqual(data.checks,{code:true,ci:true,deploy:false,reports:true})
  assert.equal(data.deploy,null)
  assert.equal(data.deployedSha,null)
 }
 const {data}=await overview({ciRows:[],deployRows:[]})
 assert.deepEqual(data.checks,{code:true,ci:true,deploy:true,reports:true})
 assert.equal(data.ci,null)
 assert.equal(data.deploy,null)
})


test('Worker Maker overview keeps independent panels when an upstream workflow list has unusable records',async()=>{
 for(const bad of [{ciRows:[null]},{deployRows:[{}]}]){
  const {data}=await overview({...bad,native:true})
  const ciValid=!bad.ciRows,deployValid=!bad.deployRows
  assert.deepEqual(data.checks,{code:true,ci:ciValid,deploy:deployValid,reports:true})
  assert.equal(data.ci?.id??null,ciValid?ci.id:null)
  assert.equal(data.deployedSha,deployValid?head:null)
 }
})


const readySchema=GOD_SCHEMA_BASELINE.map(entry=>{
 const [tab,col]=entry.split(':')
 return {tab,col,present:true}
})
const fixtureProductionCounts=[{checked:9,open:5,needs_maker:2,failed:1}]
const officialManagementPath='/v1/projects/'+GOD_ENVIRONMENTS.production.supabaseProject+'/database/query'
const mainRef='b'.repeat(40)
const ciRef='c'.repeat(40)
const publishRef='d'.repeat(40)
async function productionOverview(runtime,{credential='inert-fixture-credential',reports=fixtureProductionCounts,schema=readySchema,ciRows,deployRows}={}){
 const http=[],calls=[],fixtureFailures=[]
 const reader={async read(path){
  calls.push(path)
  if(path==='/git/ref/heads/main')return {object:{sha:mainRef}}
  if(path==='/actions/workflows/ci.yml/runs?branch=main&per_page=40')
   return {workflow_runs:ciRows??[{...ci,head_sha:ciRef,event:'workflow_dispatch'}]}
  if(path==='/actions/workflows/deploy-cloudflare.yml/runs?branch=main&per_page=40')
   return {workflow_runs:deployRows??[{...deploy,head_sha:publishRef,event:'workflow_dispatch'}]}
  throw Error('Unexpected GitHub evidence path')
 }}
 const context={token:'fixture-maker',client:{async rpc(name,args){
  calls.push([name,args])
  if(name==='upt_god_database_secret')return {data:credential,error:null}
  if(name==='upt_god_repository_secret')return {data:null,error:null}
  throw Error('Production must not read Main user reports')
 }}}
 globalThis.makerOverviewStub={context,reader}
 const previousFetch=globalThis.fetch
 const fetchFixture=async (input,options)=>{
  const url=new URL(input)
  if(url.origin==='https://api.github.com'&&runtime==='worker'){
   assert.ok(url.pathname.startsWith('/repos/denkyaan/UpTillDawn-Crew/'))
   assert.ok(!options?.method||options.method==='GET')
   return Response.json(await reader.read(url.pathname.slice('/repos/denkyaan/UpTillDawn-Crew'.length)+url.search))
  }
  assert.equal(url.origin,'https://api.supabase.com')
  assert.equal(url.pathname,officialManagementPath)
  assert.equal(options?.method,'POST')
  assert.equal(options.redirect,'manual')
  assert.equal(options.cache,'no-store')
  assert.ok(options.signal instanceof AbortSignal)
  assert.equal(new Headers(options.headers).get('authorization'),'Bearer '+credential)
  const payload=JSON.parse(options.body)
  assert.deepEqual(Object.keys(payload).sort(),['query','read_only'])
  assert.equal(payload.read_only,true)
  const query=payload.query
  assert.ok([godOverviewProductionReportQuery,godSchemaBaselineQuery].includes(query))
  http.push(query)
  const data=query===godOverviewProductionReportQuery?reports:schema
  return data instanceof Response?data:Response.json(data)
 }
 globalThis.fetch=async (...args)=>{
  try{return await fetchFixture(...args)}catch(error){fixtureFailures.push(error);throw error}
 }
 try{
  const req=new Request('https://fixture.invalid/api/god/overview?environment=production&project=should-be-ignored')
  const response=runtime==='worker'?await nativeMakerOverviewResponse(context.client,context.token,req,{SUPABASE_URL:GOD_ENVIRONMENTS.main.supabaseUrl}):await GET(req)
  if(fixtureFailures.length)throw fixtureFailures[0]
  assert.equal(response.status,200)
  assert.equal(response.headers.get('cache-control'),'no-store')
  const packet=await response.json()
  assert.equal(packet.environment,'production')
  assert.equal(packet.mainHead,mainRef)
  assert.equal(packet.ci?.sha,ciRows?.length===0?undefined:ciRef)
  assert.equal(packet.deploy?.sha,deployRows?.length===0?undefined:publishRef)
  assert.equal(packet.deployedSha,null,'dispatch SHA is not verified production evidence')
  assert.equal(packet.productionReleaseShaVerified,false)
  assert.ok(!JSON.stringify(packet).includes('inert-fixture-credential'))
  assert.ok(!calls.some(call=>Array.isArray(call)&&call[0]==='upt_god_error_reports'))
  return {packet,http}
 }finally{globalThis.fetch=previousFetch;delete globalThis.makerOverviewStub}
}
for(const runtime of ['original','worker']){
 test(runtime+' Production overview reads independent report/schema evidence and does not infer a live revision',async()=>{
  const {packet,http}=await productionOverview(runtime)
  assert.deepEqual(new Set(http),new Set([godOverviewProductionReportQuery,godSchemaBaselineQuery]))
  assert.equal(http.length,2)
  assert.equal(packet.databaseConnected,true)
  assert.deepEqual(packet.reports,{checked:9,open:5,needsMaker:2,failed:1})
  assert.deepEqual(packet.productionSchema,{ready:true,missing:[],checked:GOD_SCHEMA_BASELINE.length})
 })
 test(runtime+' Production overview preserves only confirmed information after a provider failure',async()=>{
  const a=await productionOverview(runtime,{reports:new Response(null,{status:503})})
  assert.equal(a.packet.reports,null)
  assert.equal(a.packet.checks.reports,false)
  assert.equal(a.packet.productionSchema.ready,true)
  const b=await productionOverview(runtime,{schema:new Response(null,{status:429})})
  assert.equal(b.packet.productionSchema,null)
  assert.equal(b.packet.checks.reports,true)
  assert.equal(b.packet.reports.checked,9)
 })
 test(runtime+' Production overview makes no database request without a credential',async()=>{
  const {packet,http}=await productionOverview(runtime,{credential:null})
  assert.deepEqual(http,[])
  assert.deepEqual(packet.checks,{code:true,ci:true,deploy:true,reports:false})
  assert.equal(packet.databaseConnected,false)
  assert.equal(packet.productionSchema,null)
  assert.equal(packet.reports,null)
 })
}

test('Original Maker overview shows confirmed Error AI results despite a stalled GitHub database lookup',async t=>{
 t.mock.timers.enable({apis:['setTimeout']})
 let signal,attempts=0,providerReads=0
 globalThis.makerOverviewStub={
  context:{token:'fixture-maker',client:{rpc(name){
   if(name==='upt_god_error_reports')return Promise.resolve({data:[{status:'failed',maker_action_required:true}],error:null})
   if(name==='upt_god_database_secret')return Promise.resolve({data:null,error:null})
   assert.equal(name,'upt_god_repository_secret')
   attempts++
   const q={retry(allow){assert.equal(allow,false);return q},abortSignal(value){signal=value;return new Promise(()=>{})},then(){}}
   return q
  }}},
  reader:{async read(){providerReads++;throw Error('unexpected provider read')}}
 }
 t.after(()=>delete globalThis.makerOverviewStub)
 const pending=GET(new Request('https://fixture.invalid/api/god/overview'))
 for(let i=0;i<32&&attempts===0;i++)await Promise.resolve()
 assert.equal(attempts,1)
 t.mock.timers.tick(3950)
 const r=await pending
 assert.equal(r.status,200)
 assert.equal(signal.aborted,true)
 const body=await r.json()
 assert.deepEqual(body.checks,{code:false,ci:false,deploy:false,reports:true})
 assert.deepEqual(body.reports,{checked:1,open:1,needsMaker:1,failed:1})
 assert.equal(providerReads,0)
})

test('native read-only Maker overview keeps independent signals when revisions, run lists or reports are unavailable',async()=>{
 const items=[
  {status:'resolved',maker_action_required:true},
  {status:'needs_maker',maker_action_required:false},
  {status:'processing',maker_action_required:false},
  {status:'failed',maker_action_required:true},
 ]
 for(const [options,checks] of [
  [{ref:{object:{sha:'revision not yet available'}}},{code:false,ci:true,deploy:true,reports:true}],
  [{readFailure:'/git/ref/heads/main'},{code:false,ci:true,deploy:true,reports:true}],
  [{readFailure:'/actions/workflows/fast-change-validation.yml/'},{code:true,ci:false,deploy:true,reports:true}],
  [{readFailure:'/actions/workflows/deploy-main.yml/'},{code:true,ci:true,deploy:false,reports:true}],
  [{reportError:{message:'Database report read failed'}},{code:true,ci:true,deploy:true,reports:false}],
  [{reports:[{status:'processing'}]},{code:true,ci:true,deploy:true,reports:false}],
 ]){
  const {data}=await overview({native:true,reports:items,...options})
  assert.deepEqual(data.checks,checks)
  assert.equal(data.head,checks.code?head:null)
  if(data.ci)assert.equal(data.ci.current,checks.code)
  assert.equal(data.deployedSha,checks.deploy?head:null)
  assert.deepEqual(data.reports,checks.reports?{checked:4,open:3,needsMaker:2,failed:1}:null)
  assert.equal(data.githubConnected,false,'public evidence is not an authenticated connection')
  assert.equal(data.databaseConnected,false)
 }
})

test('native overview production display falls back to known deployment evidence without claiming a verified production code revision',async()=>{
 const {packet}=await productionOverview('worker',{ciRows:[],credential:null})
 assert.equal(packet.head,publishRef)
 assert.equal(packet.deploy.current,true)
 assert.equal(packet.ci,null)
 assert.equal(packet.deployedSha,null)
 assert.equal(packet.productionReleaseShaVerified,false)
 const missing=await productionOverview('worker',{ciRows:[],deployRows:[],credential:null})
 assert.equal(missing.packet.head,null)
 assert.equal(missing.packet.deploy,null)
 assert.equal(missing.packet.deployedSha,null)
})

test('closing a native Maker overview before it opens avoids every read and returns no-store recovery',async t=>{
 const close=new AbortController()
 close.abort()
 const external=t.mock.method(globalThis,'fetch',()=>assert.fail('Closed overview must not read any provider'))
 let reads=0
 const db={rpc(){reads++;throw Error('Closed overview dispatched a read')}}
 const response=await nativeMakerOverviewResponse(db,'fixture-only',
  new Request('https://fixture.invalid/api/god/overview',{signal:close.signal}),
  {SUPABASE_URL:GOD_ENVIRONMENTS.main.supabaseUrl})
 assert.equal(response.status,503)
 assert.equal(response.headers.get('cache-control'),'no-store')
 assert.deepEqual(await response.json(),{error:'Overzicht tijdelijk niet beschikbaar.'})
 assert.equal(reads,0)
 assert.equal(external.mock.callCount(),0)
})
