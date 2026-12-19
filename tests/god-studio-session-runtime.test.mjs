import test from 'node:test'
import assert from 'node:assert/strict'
import {registerHooks} from 'node:module'
import {godSessionState} from '../lib/god-session-check.ts'

const context='globalThis.studioSessionFixture'
const stubs={
 'next/headers':'export const cookies=async()=>globalThis.studioSessionFixture?.readCookies?globalThis.studioSessionFixture.readCookies():({get:()=>({value:"studio-fixture-only"})})',
 '@opennextjs/cloudflare':`export const getCloudflareContext=()=>{
  const read=${context}?.readCloudflareContext
  return read?read():{env:{}}
 }`,
 '@/lib/god-studio':'export const STUDIO_REPOSITORY="fixture/repository"',
 '@/lib/supabase/crew-server':'export const createClient=async()=>'+context+'.createClient?'+context+'.createClient():'+context+'.db',
}
const hook=registerHooks({resolve(id,s,next){
 if(stubs[id])return {url:'data:text/javascript,'+encodeURIComponent(stubs[id]),shortCircuit:true}
 if(id.startsWith('@/'))return next(new URL('../'+id.slice(2)+'.ts',import.meta.url).href,s)
 return next(id,s)
}})
const {authorizeStudio,repositoryCredential,studioBody,studioFailure,github,studioManagedGitHubEnv,studioPublicRepositoryReader}=await import('../lib/god-studio-server.ts').finally(()=>hook.deregister())

test('original God Studio retains authorization on a valid result, distinguishes explicit expiry from unavailable response',async t=>{
 t.after(()=>delete globalThis.studioSessionFixture)
 for(const [data,error,expected] of [[true,null,200],[false,null,401],[true,{message:'Fixture detail'},503],[{},null,503]]){
  const calls=[]
  globalThis.studioSessionFixture={db:{rpc(name,args){
   calls.push([name,args])
   const q={retry(value){assert.equal(value,false);return q},abortSignal(signal){assert.ok(signal instanceof AbortSignal);return Promise.resolve({data,error})}}
   return q
  }}}
  try{
   const result=await authorizeStudio(new Request('https://fixture.invalid/source'))
   assert.equal(expected,200)
   assert.equal(result.token,'studio-fixture-only')
  }catch(failure){
   const response=studioFailure(failure)
   assert.equal(response.status,expected)
   assert.doesNotMatch(await response.text(),/Fixture detail|studio-fixture-only/)
  }
  assert.deepEqual(calls,[['upt_god_session_valid',{p_token:'studio-fixture-only'}]])
 }
})
test('session check cancels without accepting a late positive answer, or starting a pre-aborted read',async()=>{
 const controller=new AbortController()
 const status=godSessionState(()=>new Promise(resolve=>{queueMicrotask(()=>{controller.abort();resolve({data:true,error:null})})}),controller.signal)
 assert.equal(await status,'unavailable')
 let attempts=0
 assert.equal(await godSessionState(()=>{attempts++;return Promise.resolve({data:true,error:null})},controller.signal),'unavailable')
 assert.equal(attempts,0)
})


test('original Maker treats malformed or interrupted GitHub key-store reads as unavailable, not disconnected',async()=>{
 const token='synthetic-studio-session'
 const good='synthetic-repository-credential'
 for(const [reply,status] of [[{data:good,error:null},200],[{data:null,error:null},428],[{data:'',error:null},428],
  [{data:{},error:null},503],[{data:good+'\n',error:null},503],[{data:good,error:{message:'unshareable placeholder'}},503]]){
  let reads=0
  const source={token,signal:new AbortController().signal,client:{rpc(name,args){
   reads++
   assert.equal(name,'upt_god_repository_secret')
   assert.deepEqual(args,{p_token:token})
   const q={retry(value){assert.equal(value,false);return q},abortSignal(signal){assert.ok(signal instanceof AbortSignal);return Promise.resolve(reply)}}
   return q
  }}}
  if(status===200)assert.equal(await repositoryCredential(source),good)
  else {
   const error=await repositoryCredential(source).catch(e=>e)
   const result=studioFailure(error)
   assert.equal(result.status,status)
   assert.equal(result.headers.get('Cache-Control'),'no-store')
   assert.doesNotMatch(await result.text(),/unshareable placeholder|synthetic-studio-session|synthetic-repository-credential/)
  }
  assert.equal(reads,1)
 }
})

test('repository key retrieval gives up on a stalled read and never accepts its late reply',async t=>{
 t.mock.timers.enable({apis:['setTimeout']})
 const {godRepositoryCredential}=await import('../lib/god-repository-credential.ts')
 let release,reads=0,signal
 const pending=godRepositoryCredential(s=>{signal=s;reads++;return new Promise(ok=>{release=ok})})
 await Promise.resolve()
 t.mock.timers.tick(4500)
 assert.deepEqual(await pending,{status:'unavailable'})
 assert.equal(signal.aborted,true)
 release({data:'synthetic-repository-credential',error:null})
 const parent=new AbortController()
 parent.abort()
 assert.deepEqual(await godRepositoryCredential(()=>{reads++;assert.fail('pre-cancelled')},parent.signal),{status:'unavailable'})
 assert.equal(reads,1)
})


test('the original Maker distinguishes incomplete uploads, invalid JSON and unsupported size',async t=>{
 t.mock.timers.enable({apis:['setTimeout']})
 const utf=new TextEncoder().encode('{"title":"Événement"}')
 const byChunk=new ReadableStream({start(c){c.enqueue(utf.slice(0,11));c.enqueue(utf.slice(11));c.close()}})
 const req=(body,extra={})=>new Request('https://fixture.invalid/automation',{method:'POST',duplex:'half',body,...extra})
 assert.deepEqual(await studioBody(req(byChunk)),{title:'Événement'})
 for(const [request,status] of [
  [req('not JSON'),400],[req('{"data":true}',{headers:{'content-length':'2000001'}}),413],
  [req(new ReadableStream({start(c){c.error(Error('PRIVATE partial stream'))}})),408],
 ]){
  const response=studioFailure(await studioBody(request).catch(e=>e))
  assert.equal(response.status,status)
  assert.equal(response.headers.get('cache-control'),'no-store')
  assert.doesNotMatch(await response.text(),/PRIVATE partial stream/)
 }
 let cancelled=0
 const incomplete=new ReadableStream({start(c){c.enqueue(utf.slice(0,11))},cancel(){cancelled++;return new Promise(()=>{})}})
 const result=studioBody(req(incomplete)).catch(e=>e)
 await Promise.resolve()
 t.mock.timers.tick(8000)
 assert.equal(studioFailure(await result).status,408)
 assert.equal(cancelled,1)
})


test('original God Studio reads the intended repository and never treats throttling as a public fallback',async t=>{
 const calls=[]
 let stage='ok'
 t.mock.method(globalThis,'fetch',async (url,options)=>{
  assert.equal(url,'https://api.github.com/repos/fixture/repository/contents/release.txt')
  assert.equal(options.cache,'no-store')
  assert.equal(options.redirect,'manual')
  assert.equal(options.method,'GET')
  const key=options.headers.Authorization
  calls.push([stage,Boolean(key)])
  if(stage==='permission'&&key)return Response.json({message:'fixture unusable credential'},{status:401})
  if(stage==='limit')return Response.json({message:'private editor detail'},{status:429,headers:{'retry-after':'60'}})
  if(stage==='empty')return new Response(null,{status:204})
  return Response.json({path:'release.txt'})
 })
 assert.deepEqual(studioManagedGitHubEnv(),{})
 const file='/contents/release.txt'
 assert.deepEqual(await github(file),{path:'release.txt'})
 stage='empty'
 assert.equal(await github(file,'fixture-empty'),undefined)
 stage='permission'
 const publicReader=studioPublicRepositoryReader('fixture-rejected')
 assert.deepEqual(await publicReader.read(file),{path:'release.txt'})
 assert.equal(publicReader.degraded,true)
 assert.equal(publicReader.retryAt,null)
 stage='limit'
 const rateReader=studioPublicRepositoryReader('fixture-rate-limited')
 const response=studioFailure(await rateReader.read(file).catch(e=>e))
 assert.equal(response.status,429)
 assert.ok(Number(response.headers.get('Retry-After'))>0)
 assert.doesNotMatch(await response.text(),/private editor detail|fixture-rate-limited/)
 assert.equal(rateReader.degraded,false)
 const callsAfterLimit=calls.length
 assert.equal(studioFailure(await rateReader.read(file).catch(e=>e)).status,429)
 assert.equal(calls.length,callsAfterLimit)
 assert.deepEqual(calls,[['ok',false],['empty',true],['permission',true],['permission',false],['limit',true]])
})

for(const stage of ['session cookie','database client']){
 test('original God Studio stops before the session RPC when the '+stage+' stalls',async t=>{
  t.after(()=>delete globalThis.studioSessionFixture)
  t.mock.timers.enable({apis:['setTimeout']})
  const controller=new AbortController()
  let release,created=0,rpcs=0
  const deferred=new Promise(resolve=>{release=resolve})
  const db={rpc(){rpcs++;throw Error('A stopped request must not query a session')}}
  globalThis.studioSessionFixture={
   readCookies:()=>stage==='session cookie'?deferred:{get:()=>({value:'studio-fixture-only'})},
   createClient:()=>{created++;return stage==='database client'?deferred:db},
  }
  let settled=false
  const pending=authorizeStudio(new Request('https://fixture.invalid/source',{signal:controller.signal})).catch(studioFailure)
   .then(response=>{settled=true;return response})
  await new Promise(setImmediate)
  assert.equal(created,stage==='database client'?1:0)
  if(stage==='session cookie')t.mock.timers.tick(3500)
  else controller.abort()
  await new Promise(setImmediate)
  const stoppedBeforeRelease=settled
  release(stage==='session cookie'?{get:()=>({value:'studio-fixture-only'})}:db)
  const response=await pending
  assert.equal(stoppedBeforeRelease,true,'the route must stop without waiting for the pending dependency')
  assert.equal(response.status,503)
  assert.equal(response.headers.get('cache-control'),'no-store')
  assert.equal(created,stage==='database client'?1:0)
  assert.equal(rpcs,0)
 })
}

test('Maker runtime uses the configured local server bindings only if Cloudflare context is unavailable',t=>{
 const keys=['MAKER_GITHUB_APP_ID','MAKER_GITHUB_INSTALLATION_ID','MAKER_GITHUB_PRIVATE_KEY','MAKER_GITHUB_ENVIRONMENT']
 const original=Object.fromEntries(keys.map(key=>[key,process.env[key]]))
 const local={
  MAKER_GITHUB_APP_ID:'123',MAKER_GITHUB_INSTALLATION_ID:'456',
  MAKER_GITHUB_PRIVATE_KEY:'fixture-placeholder-not-a-key',MAKER_GITHUB_ENVIRONMENT:'main',
 }
 t.after(()=>{
  delete globalThis.studioSessionFixture
  for(const key of keys)if(original[key]===undefined)delete process.env[key];else process.env[key]=original[key]
 })
 Object.assign(process.env,local)
 const cloud={MAKER_GITHUB_APP_ID:'999',MAKER_GITHUB_ENVIRONMENT:'main'}
 globalThis.studioSessionFixture={readCloudflareContext:()=>({env:cloud})}
 assert.equal(studioManagedGitHubEnv(),cloud,'do not merge restricted local settings into an available Worker context')
 globalThis.studioSessionFixture={readCloudflareContext:()=>{throw new Error('No available Cloudflare context')}}
 assert.deepEqual(studioManagedGitHubEnv(),local)
})

test('Maker stops on an absent session before creating a database client',async t=>{
 let openings=0
 t.after(()=>delete globalThis.studioSessionFixture)
 globalThis.studioSessionFixture={
  readCookies:()=>({get:()=>undefined}),
  createClient:()=>{openings++;throw Error('must not open an unavailable session')},
 }
 const result=await authorizeStudio(new Request('https://fixture.invalid/source')).catch(studioFailure)
 assert.equal(result.status,401)
 assert.equal(openings,0)
})

test('original Maker refuses another portal origin before opening its session and keeps unexpected failures private',async t=>{
 let cookieReads=0
 globalThis.studioSessionFixture={readCookies(){cookieReads++;assert.fail('Unrelated origin must not reach the Maker session')}}
 t.after(()=>delete globalThis.studioSessionFixture)
 for(const headers of [{Origin:'https://another.fixture.invalid'},{'Sec-Fetch-Site':'cross-site'}]){
  const response=await authorizeStudio(new Request('https://fixture.invalid/source',{headers})).catch(studioFailure)
  assert.equal(response.status,403)
  assert.equal(response.headers.get('Cache-Control'),'no-store')
  assert.deepEqual(await response.json(),{error:'Ongeldige oorsprong.'})
 }
 assert.equal(cookieReads,0)
 const unknown=studioFailure(new Error('PRIVATE fixture diagnostic'))
 assert.equal(unknown.status,500)
 assert.equal(unknown.headers.get('Cache-Control'),'no-store')
 assert.doesNotMatch(await unknown.text(),/PRIVATE fixture diagnostic/)
})
