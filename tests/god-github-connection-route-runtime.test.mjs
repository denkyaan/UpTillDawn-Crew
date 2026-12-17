import assert from 'node:assert/strict'
import {registerHooks} from 'node:module'
import test from 'node:test'

const route=new URL('../app/api/god/connection/route.ts',import.meta.url).href
const fixtureModule='data:text/javascript,'+encodeURIComponent(`
const fixture=()=>globalThis.__studioConnectionRouteFixture
export class StudioError extends Error{
 constructor(message,status=400){super(message);this.status=status}
}
export const studioResponse=(body,status=200)=>Response.json(body,{status})
export const studioFailure=err=>err instanceof StudioError
 ?studioResponse({error:err.message},err.status):studioResponse({error:'Temporarily unavailable'},503)
export async function authorizeStudio(){
 const f=fixture();f.steps.push('session')
 if(!f.session)throw new StudioError('Maker session missing',401)
 return {token:'synthetic-owner-session',client:f.client}
}
export async function studioBody(request){fixture().steps.push('body');return request.json()}
export async function github(path,key,method,body,signal){
 const f=fixture();f.steps.push('repository')
 f.githubReads.push({path,key,method,body,signal})
 return f.read(signal)
}
`)
const hook=registerHooks({resolve(id,context,next){
 if(context.parentURL===route&&id==='@/lib/god-studio-server')return {url:fixtureModule,shortCircuit:true}
 if(context.parentURL===route&&id.startsWith('@/lib/'))return next(new URL('../'+id.slice(2)+'.ts',import.meta.url).href,context)
 return next(id,context)
}})
const {POST,DELETE}=await import(route).finally(()=>hook.deregister())
const repository='denkyaan/UpTillDawn-Crew'
const credential='synthetic-inert-github-key-not-valid'
const acceptedRepo={full_name:repository,permissions:{push:true}}

function fixture(t,{session=true,read=async()=>acceptedRepo,save=async()=>({data:null,error:null})}={}){
 const steps=[], githubReads=[], writes=[]
 const f={session,steps,githubReads,read,client:{rpc(name,args){
  steps.push('receipt')
  const call={name,args};writes.push(call)
  return {retry(retry){
   call.retry=retry
   return {abortSignal(signal){call.signal=signal;return save(signal)}}
  }}
 }}}
 globalThis.__studioConnectionRouteFixture=f
 t.mock.method(globalThis,'fetch',()=>{throw new Error('Public network disabled for this test')})
 t.after(()=>delete globalThis.__studioConnectionRouteFixture)
 function request(method,body,signal){
  return new Request('http://127.0.0.1/api/god/connection',{method,
   ...(body===undefined?{}:{body:JSON.stringify(body)}),signal})
 }
 return {steps,githubReads,writes,post:(body={credential},signal)=>POST(request('POST',body,signal)),
  remove:(signal)=>DELETE(request('DELETE',undefined,signal))}
}

test('connection route gates both settings actions before reading the body or contacting a provider',async t=>{
 const f=fixture(t,{session:false})
 assert.equal((await f.post()).status,401)
 assert.equal((await f.remove()).status,401)
 assert.deepEqual(f.steps,['session','session'])
 assert.deepEqual(f.githubReads,[])
 assert.deepEqual(f.writes,[])
})

test('connection route rejects an invalid or unexpected settings payload before repository lookup',async t=>{
 const f=fixture(t)
 for(const body of [{credential:'too short'},{credential,other:'field'},null]){
  const r=await f.post(body)
  assert.equal(r.status,400)
  assert.ok(!(await r.text()).includes(credential))
 }
 assert.deepEqual(f.steps,['session','body','session','body','session','body'])
 assert.deepEqual(f.writes,[])
})

test('connection route grants no save for missing, mismatched and read-only repository metadata',async t=>{
 let value
 const f=fixture(t,{read:async()=>value})
 for(value of [null,{full_name:'fixture/other',permissions:{push:true}},
  {full_name:repository},{full_name:repository,permissions:{push:'true'}}]){
  const r=await f.post()
  assert.equal(r.status,403)
  assert.ok(!(await r.text()).includes(credential))
 }
 assert.equal(f.githubReads.length,4)
 assert.deepEqual(f.writes,[])
})

test('request interruption during repository verification never starts credential storage',async t=>{
 let enter
 const started=new Promise(resolve=>{enter=resolve})
 const f=fixture(t,{read:async()=>{enter();return new Promise(()=>{})}})
 const controller=new AbortController()
 const pending=f.post({credential},controller.signal)
 await started
 controller.abort()
 assert.equal((await pending).status,503)
 assert.equal(f.githubReads[0].signal.aborted,true)
 assert.deepEqual(f.writes,[])
})

test('exact verified GitHub repository permits one scoped settings write, without echoing the secret',async t=>{
 const f=fixture(t)
 const r=await f.post({credential:' '+credential+' '})
 assert.deepEqual(await r.json(),{ok:true})
 assert.deepEqual(f.steps,['session','body','repository','receipt'])
 const [{path,key,method,body,signal}]=f.githubReads
 assert.deepEqual({path,key,method,body},{path:'',key:credential,method:'GET',body:undefined})
 assert.ok(signal instanceof AbortSignal)
 const [write]=f.writes
 assert.equal(f.writes.length,1)
 assert.equal(write.name,'upt_god_repository_connect')
 assert.deepEqual(write.args,{p_token:'synthetic-owner-session',p_secret:credential})
 assert.equal(write.retry,false)
})

test('silent or malformed connection and disconnect receipts are unconfirmed and never retried',async t=>{
 const f=fixture(t,{save:async()=>({data:false,error:null})})
 for(const run of [f.post,f.remove]){
  const r=await run()
  assert.equal(r.status,503)
  const body=await r.json()
  assert.equal(body.code,'github_connection_unconfirmed')
  assert.equal(body.ok,undefined)
  assert.ok(!JSON.stringify(body).includes(credential))
 }
 assert.equal(f.githubReads.length,1)
 assert.deepEqual(f.writes.map(w=>[w.name,w.retry]),[
  ['upt_god_repository_connect',false],['upt_god_repository_disconnect',false],
 ])
 assert.deepEqual(f.writes[1].args,{p_token:'synthetic-owner-session'})
})

test('verified disconnect performs only its own scoped database operation',async t=>{
 const f=fixture(t)
 const r=await f.remove()
 assert.equal(r.status,200)
 assert.deepEqual(await r.json(),{ok:true})
 assert.deepEqual(f.steps,['session','receipt'])
 assert.deepEqual(f.githubReads,[])
 assert.equal(f.writes.length,1)
 assert.equal(f.writes[0].name,'upt_god_repository_disconnect')
})
