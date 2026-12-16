import test from 'node:test'
import assert from 'node:assert/strict'
import {registerHooks} from 'node:module'
import {godSessionState} from '../lib/god-session-check.ts'

const context='globalThis.studioSessionFixture'
const stubs={
 'next/headers':'export const cookies=async()=>({get:()=>({value:"studio-fixture-only"})})',
 '@opennextjs/cloudflare':'export const getCloudflareContext=()=>({env:{}})',
 '@/lib/god-studio':'export const STUDIO_REPOSITORY="fixture/repository"',
 '@/lib/supabase/crew-server':'export const createClient=async()=>'+context+'.db',
}
const hook=registerHooks({resolve(id,s,next){
 if(stubs[id])return {url:'data:text/javascript,'+encodeURIComponent(stubs[id]),shortCircuit:true}
 if(id.startsWith('@/'))return next(new URL('../'+id.slice(2)+'.ts',import.meta.url).href,s)
 return next(id,s)
}})
const {authorizeStudio,repositoryCredential,studioFailure}=await import('../lib/god-studio-server.ts').finally(()=>hook.deregister())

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
