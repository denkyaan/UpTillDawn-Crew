import assert from 'node:assert/strict'
import {registerHooks} from 'node:module'
import test from 'node:test'
import {GOD_ENVIRONMENTS} from '../lib/god-mode-environments.ts'

const route=new URL('../app/api/god/sql/route.ts',import.meta.url).href
const stub=new URL('data:text/javascript,'+encodeURIComponent(`
export class StudioError extends Error{
 constructor(message,status){super(message);this.status=status}
}
export async function authorizeStudio(){
 const fixture=globalThis.__godSqlNextFixture
 if(!fixture.session)throw new StudioError('Fixture session required',403)
 return {client:fixture.db,token:'fixture-owner-session'}
}
export async function studioBody(request){return request.json()}
export const studioResponse=(data,status=200)=>Response.json(data,{status})
export const studioFailure=error=>studioResponse({error:error.message},error.status||503)
`)).href
const hook=registerHooks({resolve(id,context,next){
 if(context.parentURL===route&&id==='@/lib/god-studio-server')return {url:stub,shortCircuit:true}
 if(context.parentURL===route&&id.startsWith('@/lib/'))return next(new URL('../'+id.slice(2)+'.ts',import.meta.url).href,context)
 return next(id,context)
}})
const {GET,POST}=await import(route).finally(()=>hook.deregister())
const key='fixture-provider-credential-not-for-network'
const noKey={data:null,error:null}
const stored={data:null,error:null}
const broken={data:null,error:{message:'fixture transport error'}}

function fixture(t,{session=true,target='main',rpc={},provider=()=>Response.json([{database:'fixture_database'}])}={}){
 const oldUrl=process.env.NEXT_PUBLIC_SUPABASE_URL
 process.env.NEXT_PUBLIC_SUPABASE_URL=GOD_ENVIRONMENTS[target].supabaseUrl
 const calls=[],requests=[]
 globalThis.__godSqlNextFixture={session,db:{rpc(name,args){
  assert.ok(Object.hasOwn(rpc,name),'unexpected RPC '+name)
  assert.equal(args.p_token,'fixture-owner-session')
  const call={name,args,retry:[],signals:[]}
  calls.push(call)
  return {
   retry(value){call.retry.push(value);return this},
   abortSignal(signal){call.signals.push(signal);return this},
   then(resolve,reject){return Promise.resolve(rpc[name]).then(resolve,reject)},
  }
 }}}
 t.mock.method(globalThis,'fetch',async(input,options)=>{
  const endpoint=new URL(input)
  assert.equal(endpoint.origin,'https://api.supabase.com')
  assert.equal(options.redirect,'manual')
  assert.equal(options.cache,'no-store')
  assert.equal(options.method,'POST')
  assert.equal(options.headers.Authorization,'Bearer '+key)
  const body=JSON.parse(options.body)
  requests.push({endpoint,body,signal:options.signal})
  return provider()
 })
 t.after(()=>{
  delete globalThis.__godSqlNextFixture
  if(oldUrl===undefined)delete process.env.NEXT_PUBLIC_SUPABASE_URL
  else process.env.NEXT_PUBLIC_SUPABASE_URL=oldUrl
 })
 return {calls,requests,
  get:query=>GET(new Request('http://127.0.0.1/api/god/sql'+(query??''))),
  post:(input,signal)=>POST(new Request('http://127.0.0.1/api/god/sql',{method:'POST',signal,
   headers:{'Content-Type':'application/json'},body:JSON.stringify(input)})),
 }
}

test('God SQL requires the active Maker session on both routes before starting IO',async t=>{
 const f=fixture(t,{session:false})
 assert.equal((await f.get()).status,403)
 assert.equal((await f.post({action:'connect',credential:key})).status,403)
 assert.deepEqual(f.calls,[]);assert.deepEqual(f.requests,[])
})

for(const [name,secretResult,expected] of [
 ['absent',noKey,false],['configured',{data:key,error:null},true],
 ['malformed',{data:{secret:key},error:null},null],['failed',broken,null],
]){
 test('God SQL connection shows a verified '+name+' state without exposing a key',async t=>{
  const f=fixture(t,{rpc:{upt_god_database_secret:secretResult}})
  const r=await f.get();const body=await r.json()
  assert.equal(r.status,expected===null?503:200)
  assert.equal(body.connected,expected===null?undefined:expected)
  assert.doesNotMatch(JSON.stringify(body),/fixture-provider/)
  assert.deepEqual(f.calls[0].retry,[false])
  assert.equal(f.calls[0].signals.length,1)
  assert.deepEqual(f.requests,[])
 })
}

test('God SQL rejects unscoped metadata before RPC and validates the local read receipt',async t=>{
 const f=fixture(t,{rpc:{upt_god_sql_diagnostics:{data:{mode:'managed-diagnostics',readOnly:true,ok:true},error:null}}})
 assert.equal((await f.get('?diagnostic=connection&environment=production')).status,403)
 assert.equal((await f.get('?diagnostic=connection&environment=main&environment=production')).status,400)
 assert.equal((await f.get('?diagnostic=unknown&environment=main')).status,400)
 assert.deepEqual(f.calls,[])
 const r=await f.get('?diagnostic=connection&environment=main')
 assert.deepEqual(await r.json(),{environment:'main',diagnostic:{ok:true,mode:'managed-diagnostics',readOnly:true}})
 assert.equal(r.status,200)
 assert.deepEqual(f.calls[0].args,{p_token:'fixture-owner-session',p_check:'connection'})
 assert.deepEqual(f.calls[0].retry,[false])
 assert.deepEqual(f.requests,[])
})

test('God SQL rejects a malformed receipt for the requested metadata check',async t=>{
 const f=fixture(t,{rpc:{upt_god_sql_diagnostics:{data:{mode:'managed-diagnostics',readOnly:false,ok:true},error:null}}})
 const r=await f.get('?diagnostic=connection&environment=main')
 assert.equal(r.status,503)
 assert.deepEqual(f.requests,[])
})

for(const [name,status,provider,save] of [
 ['missing database row',503,()=>Response.json([]),null],
 ['unreadable probe',502,()=>new Response('not JSON'),null],
 ['provider denial',400,()=>Response.json({}, {status:401}),null],
 ['temporary probe fault',503,()=>Response.json({}, {status:503}),null],
 ['invalid persistence receipt',503,undefined,{data:false,error:null}],
 ['exact persistence receipt',200,undefined,stored],
]){
 test('God SQL credential link requires a fixed read-only probe and an exact save: '+name,async t=>{
  const f=fixture(t,{rpc:save===null?{}:{upt_god_database_connect:save},provider})
  const r=await f.post({action:'connect',credential:key})
  const output=await r.json()
  assert.equal(r.status,status,JSON.stringify(output))
  assert.equal(f.requests.length,1)
  assert.equal(f.requests[0].endpoint.pathname,'/v1/projects/'+GOD_ENVIRONMENTS.main.supabaseProject+'/database/query')
  assert.deepEqual(f.requests[0].body,{query:'select current_database() as database',read_only:true})
  assert.ok(f.requests[0].signal instanceof AbortSignal)
  assert.equal(f.calls.length,save===null?0:1)
  if(save!==null){
   assert.equal(f.calls[0].args.p_secret,key)
   assert.deepEqual(f.calls[0].retry,[false])
  }
  if(save!==null&&status!==200)assert.equal(output.code,'sql_credential_unconfirmed')
  assert.doesNotMatch(JSON.stringify(output),/fixture-provider/)
 })
}

test('God SQL distinguishes exact disconnect from an unconfirmed removal without provider lookup',async t=>{
 const rpc={upt_god_database_disconnect:broken}
 const f=fixture(t,{rpc})
 const rejected=await f.post({action:'disconnect'})
 assert.equal(rejected.status,503)
 assert.equal((await rejected.json()).code,'sql_credential_unconfirmed')
 rpc.upt_god_database_disconnect=stored
 assert.deepEqual(await (await f.post({action:'disconnect'})).json(),{ok:true,environment:'main'})
 assert.deepEqual(f.calls.map(call=>call.retry),[[false],[false]])
 assert.deepEqual(f.requests,[])
})

test('God SQL refuses wrong-environment or unconfirmed writes before reading any credential',async t=>{
 const f=fixture(t,{target:'production'})
 for(const environment of ['main','production']){
  const r=await f.post({action:'query',environment,write:true,query:'select 1'})
  assert.equal(r.status,403)
 }
 const invalid=await f.post({action:'connect',credential:'x',unexpected:true})
 assert.equal(invalid.status,400)
 assert.deepEqual(f.calls,[]);assert.deepEqual(f.requests,[])
})

test('God SQL does not send a read when no managed credential is configured',async t=>{
 const f=fixture(t,{rpc:{upt_god_database_secret:noKey}})
 assert.equal((await f.post({action:'query',query:'select 1',write:false})).status,428)
 assert.deepEqual(f.requests,[])
})

test('God SQL passes an ordinary read to the selected local environment as read-only',async t=>{
 const f=fixture(t,{rpc:{upt_god_database_secret:{data:key,error:null}},provider:()=>Response.json([{total:1}])})
 const r=await f.post({action:'query',query:'select 1 as total',write:false})
 assert.equal(r.status,200)
 assert.deepEqual(await r.json(),{environment:'main',data:[{total:1}]})
 assert.deepEqual(f.requests.map(request=>request.body),[{query:'select 1 as total',read_only:true}])
})

test('God SQL read with a revoked credential reports permission loss without showing the private reply',async t=>{
 const fixtureError='synthetic confidential provider diagnostic'
 const f=fixture(t,{
  rpc:{upt_god_database_secret:{data:key,error:null}},
  provider:()=>Response.json({message:fixtureError,credential:key},{status:403}),
 })
 const r=await f.post({action:'query',query:'select 1 as total',write:false})
 assert.equal(r.status,400)
 const body=await r.json()
 assert.match(body.error,/geen databasebevoegdheid/)
 assert.doesNotMatch(JSON.stringify(body),/synthetic confidential|fixture-provider-credential/)
 assert.deepEqual(f.calls.map(call=>call.name),['upt_god_database_secret'])
 assert.deepEqual(f.requests.map(({body})=>body),[{query:'select 1 as total',read_only:true}])
})
