import test from 'node:test'
import assert from 'node:assert/strict'
import {registerHooks} from 'node:module'
import {nativeMakerOverviewResponse} from '../modern/src/api/native-maker-overview.ts'
import {GOD_ENVIRONMENTS} from '../lib/god-mode-environments.ts'

const source=new URL('../app/api/god/overview/route.ts',import.meta.url).href
const optional=new URL('../lib/god-overview-optional-reads.ts',import.meta.url).href
const hook=registerHooks({resolve(id,context,next){
 if(context.parentURL===source){
  if(id==='@/lib/god-studio-server')return {url:'data:text/javascript,'+encodeURIComponent(`
   export const authorizeStudio=async()=>globalThis.makerOverviewStub.context
   export const studioManagedGitHubEnv=()=>({})
   export const studioPublicRepositoryReader=()=>globalThis.makerOverviewStub.reader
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

async function overview({ciRows=[ci],deployRows=[deploy],reports=[],target='main',job=true,native=false}={}){
 const calls=[]
 globalThis.makerOverviewStub={
  context:{token:'fixture-maker',client:{async rpc(name,args){
   calls.push([name,args])
   if(name==='upt_god_error_reports')return {data:reports,error:null}
   return {data:null,error:null}
  }}},
  reader:{async read(path){
   calls.push(path)
   if(path==='/git/ref/heads/main')return {object:{sha:head}}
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
