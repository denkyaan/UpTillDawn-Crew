import test from 'node:test'
import assert from 'node:assert/strict'
import {registerHooks} from 'node:module'

const source=new URL('../app/auth/callback/route.ts',import.meta.url).href
const hook=registerHooks({resolve(id,ctx,next){
 if(ctx.parentURL===source){
  if(id==='next/server')return next('next/server.js',ctx)
  if(id==='@/lib/supabase/crew-server')return {url:'data:text/javascript,'+encodeURIComponent(`
   export const createClient=async()=>{
    if(globalThis.__callbackOffline)throw Error("fixture server client unavailable")
    return globalThis.__callbackFixture
   }
   export const createCallbackClient=async signal=>{
    globalThis.__callbackSignal=signal
    return {supabase:await createClient(),confirm(){globalThis.__callbackConfirmed=true}}
   }
  `),shortCircuit:true}
  if(id.startsWith('@/lib/'))return next(new URL('../'+id.slice(2)+'.ts',import.meta.url).href,ctx)
 }
 return next(id,ctx)
}})
const {GET}=await import(source).finally(()=>hook.deregister())

const origin='http://127.0.0.1:55323'
const uid='bf1d866c-44c3-4f69-89ef-f960cee3f305'
const signed={id:uid}
const normal=[{id:uid,approved:true,account_blocked:false}]
const error={message:'Synthetic connection error'}
const confirmation='token_hash=fixture-confirmation&type=signup&next=%2Fportals%2Fstaff'
const recovery='token_hash=fixture-recovery&type=recovery'

async function request(query,{verifyError=null,session={access_token:'fixture'},user=signed,userError=null,rows=normal,profileError=null}={}){
 const calls=[]
 const record=(name,args)=>{
  calls.push([name,args])
 }
 globalThis.__callbackFixture={auth:{
  async verifyOtp(args){record('verify',args);return {data:{session},error:verifyError}},
  async exchangeCodeForSession(code){record('exchange',code);return {data:{session},error:verifyError}},
  async getUser(){record('user');return {data:{user},error:userError}},
 },async rpc(name){record(name);assert.equal(name,'upt_current_profile');return {data:rows,error:profileError}}}
 try{
  const res=await GET({nextUrl:new URL('/auth/callback?'+query,origin),signal:new AbortController().signal})
  assert.equal(res.status,307)
  const target=new URL(res.headers.get('location'))
  assert.equal(target.origin,origin)
  return {target,calls}
 }finally{
  for(const key of ['__callbackFixture','__callbackSignal','__callbackConfirmed'])delete globalThis[key]
 }
}

test('expired sign-up confirmation shows its own retry screen without reading the session',async()=>{
 const {target,calls}=await request(confirmation,{verifyError:error})
 assert.equal(target.pathname,'/verify-email')
 assert.ok(target.searchParams.get('error'))
 assert.deepEqual(calls,[['verify',{token_hash:'fixture-confirmation',type:'signup'}]])
})

test('verified password recovery reaches the reset form without waiting on the profile',async()=>{
 const {target,calls}=await request(recovery)
 assert.equal(target.pathname,'/auth/reset-password')
 assert.deepEqual(calls,[['verify',{token_hash:'fixture-recovery',type:'recovery'}]])
})

test('expired password recovery asks for a fresh link',async()=>{
 const {target,calls}=await request(recovery,{verifyError:error})
 assert.equal(target.pathname,'/forgot-password')
 assert.equal(target.searchParams.get('error'),'invalid_or_expired')
 assert.deepEqual(calls.map(c=>c[0]),['verify'])
})

test('verified approved profile retains the correct requested portal',async()=>{
 const {target,calls}=await request('code=local-fixture-code&next=%2Fportals%2Fstaff')
 assert.equal(target.pathname,'/portals/staff')
 assert.deepEqual(calls,[['exchange','local-fixture-code'],['user',undefined],['upt_current_profile',undefined]])
})

test('pending, blocked and unavailable sessions preserve their existing destinations',async()=>{
 for(const [fixture,path] of [
  [{rows:[{id:uid,approved:false,account_blocked:false}]},'/pending-approval'],
  [{rows:[{id:uid,approved:true,account_blocked:true}]},'/disabled'],
  [{rows:[],profileError:error},'/pending-approval'],
  [{user:null,userError:error},'/verify-email'],
 ]){
  const {target,calls}=await request(confirmation,fixture)
  assert.equal(target.pathname,path)
  if(fixture.userError)assert.equal(calls.length,2)
 }
})

test('an incomplete profile response does not break the post-confirmation screen',async()=>{
 for(const rows of [[null],[{}],[null,normal[0]],{length:1},null]){
  const {target,calls}=await request(confirmation,{rows})
  assert.equal(target.pathname,'/pending-approval')
  assert.deepEqual(calls.map(c=>c[0]),['verify','user','upt_current_profile'])
 }
})

test('invalid or incomplete email links give a usable retry destination even when authentication is unavailable',async()=>{
 globalThis.__callbackOffline=true
 try{
  for(const [query,path] of [
   ['','/verify-email'],
   ['token_hash=fixture&type=unknown','/verify-email'],
   ['error=access_denied&type=recovery','/forgot-password'],
   ['error=&code=fictional-recovery-code&next=%2Fauth%2Freset-password','/forgot-password'],
  ]){
   const {target,calls}=await request(query)
   assert.equal(target.pathname,path)
   assert.ok(target.searchParams.get('error'))
   assert.deepEqual(calls,[])
  }
 }finally{delete globalThis.__callbackOffline}
})

test('a stalled one-time exchange returns a usable recovery destination without retrying or committing a late session',async t=>{
 t.mock.timers.enable({apis:['setTimeout']})
 globalThis.__callbackConfirmed=false
 const hits=[]
 let finish
 globalThis.__callbackFixture={auth:{exchangeCodeForSession(code){
  hits.push(code)
  return new Promise(resolve=>{finish=resolve})
 }}}
 t.after(()=>{
  t.mock.timers.reset()
  for(const key of ['__callbackFixture','__callbackSignal','__callbackConfirmed'])delete globalThis[key]
 })
 const path='/auth/callback?code=local-fixture-code&next=%2Fauth%2Freset-password'
 const request=GET({nextUrl:new URL(path,origin),signal:new AbortController().signal})
 await new Promise(resolve=>setImmediate(resolve))
 assert.equal(typeof finish,'function')
 t.mock.timers.tick(12_000)
 const result=await Promise.race([request,new Promise(resolve=>setImmediate(()=>resolve(null)))])
 assert.ok(result,'callback must not wait for a stuck authentication transport')
 const target=new URL(result.headers.get('location'))
 assert.equal(target.pathname,'/forgot-password')
 assert.equal(target.searchParams.get('error'),'temporarily_unavailable')
 assert.equal(globalThis.__callbackSignal.aborted,true)
 finish({data:{session:{access_token:'fixture'}},error:null})
 await new Promise(resolve=>setImmediate(resolve))
 assert.deepEqual(hits,['local-fixture-code'])
 assert.notEqual(globalThis.__callbackConfirmed,true)
})

test('a provider outage or an apparently successful response with no session does not label the link expired',async()=>{
 for(const fixture of [{verifyError:{status:503}},{verifyError:{status:429}},{verifyError:{name:'AuthRetryableFetchError'}},{session:null}]){
  const {target,calls}=await request(recovery,fixture)
  assert.equal(target.pathname,'/forgot-password')
  assert.equal(target.searchParams.get('error'),'temporarily_unavailable')
  assert.equal(calls.length,1)
 }
})

test('a late profile cannot route to a protected portal and the confirmed session is retained',async t=>{
 t.mock.timers.enable({apis:['setTimeout']})
 const hits=[]
 let finish,requestSignal
 globalThis.__callbackFixture={auth:{
  async verifyOtp(){hits.push('verify');return {data:{session:{access_token:'fixture'}},error:null}},
  async getUser(){hits.push('user');return {data:{user:signed},error:null}},
 },rpc(name){
  hits.push(name)
  return {
   retry(enabled){assert.equal(enabled,false);return this},
   abortSignal(signal){
    requestSignal=signal
    return new Promise(resolve=>{finish=resolve})
   },
  }
 }}
 t.after(()=>{
  t.mock.timers.reset()
  for(const key of ['__callbackFixture','__callbackSignal','__callbackConfirmed'])delete globalThis[key]
 })
 const path='/auth/callback?'+confirmation
 const pending=GET({nextUrl:new URL(path,origin),signal:new AbortController().signal})
 await new Promise(resolve=>setImmediate(resolve))
 assert.equal(typeof finish,'function')
 assert.equal(globalThis.__callbackConfirmed,true)
 t.mock.timers.tick(12_000)
 const response=await pending
 const target=new URL(response.headers.get('location'))
 assert.equal(target.pathname,'/verify-email')
 assert.match(target.searchParams.get('error'),/tijdelijk/)
 assert.equal(requestSignal.aborted,true)
 finish({data:normal,error:null})
 await new Promise(resolve=>setImmediate(resolve))
 assert.deepEqual(hits,['verify','user','upt_current_profile'])
})
