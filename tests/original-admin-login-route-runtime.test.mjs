import test from 'node:test'
import assert from 'node:assert/strict'
import {registerHooks} from 'node:module'
import {NextRequest} from 'next/server.js'

const source=new URL('../app/api/auth/admin-login/route.ts',import.meta.url).href
const virtual=code=>({url:'data:text/javascript,'+encodeURIComponent(code),shortCircuit:true})
const hook=registerHooks({resolve(id,context,next){
 if(context.parentURL===source){
  if(id==='next/server')return next('next/server.js',context)
  if(id==='@supabase/ssr')return virtual('export const createServerClient=(_url,_key,{cookies})=>globalThis.adminLoginFixture.createClient(cookies)')
  if(id==='@/lib/supabase/crew-server')return virtual('export const createClient=()=>{}')
  if(id==='@/lib/security-login-email')return virtual('export const sendSecurityLoginEmail=event=>globalThis.adminLoginFixture.notify(event)')
  if(id.startsWith('@/'))return next(new URL('../'+id.slice(2)+'.ts',import.meta.url).href,context)
 }
 return next(id,context)
}})
const {POST}=await import(source).finally(()=>hook.deregister())

const origin='https://crew.fixture.invalid'
async function attempt({input={email:'  Fixture@Example.invalid ',password:'isolated-fixture'},
 headers={},auth=true,authError=false,owner=false,role='admin',approved=true,roleMode='admin',auditError,auditResponse,notifyError,notificationLogUnavailable=false,crash=false,multipart=false,cookieHydration=false,body:providedBody,signal,holdAt,hold,logoutResponse}={}){
 const previousInfo=console.info,previousError=console.error
 const errors=[]
 console.info=(label)=>{if(notificationLogUnavailable&&label==='[admin-login] security notification timing')throw Error('fixture telemetry sink failed')};console.error=(...args)=>errors.push(args)
 const calls=[]
 globalThis.adminLoginFixture={
  createClient(cookies){
   calls.push(['client'])
   if(cookieHydration)calls.push(['incoming-cookies',cookies.getAll()])
   return {
    auth:{
     async signInWithPassword(value){
      calls.push(['login',value])
      if(crash===true)throw Error('private fixture error')
      if(holdAt==='login')await hold()
      if(auth)cookies.setAll([{name:'sb-qa-auth-token',value:'fixture-session',options:{path:'/',httpOnly:true,secure:true}}])
      return {data:{user:auth?{id:'fixture-user'}:null},error:auth&&!authError?null:{message:'fixture denied'}}
     },
     async signOut(){
      calls.push(['logout'])
      if(logoutResponse&&await logoutResponse()==='denied')return {error:Error('fixture logout not confirmed')}
      cookies.setAll([{name:'sb-qa-auth-token',value:'',options:{path:'/',maxAge:0}}])
      if(crash==='logout')throw Error('private logout transport detail')
     }
    },
    rpc(name,args){
     calls.push([name,args])
     if(name==='upt_admin_login_success')return {
      retry(enabled){assert.equal(enabled,false);return this},
      abortSignal(signal){assert.ok(signal instanceof AbortSignal);return auditResponse?.(signal)??Promise.resolve({data:null,error:auditError})},
     }
     if(name===holdAt){
      const answer=signal=>hold(signal).then(()=>name==='upt_current_profile'?{data:[{approved,role}],error:null}:{data:roleMode,error:null})
      let retry=false
      return {then(resolve,reject){return answer(undefined).then(resolve,reject)},
       retry(enabled){assert.equal(enabled,false);retry=true;return this},
       abortSignal(signal){assert.ok(retry);return answer(signal)}}
     }
     return (async()=>{
     if(name==='upt_current_profile'){
      if(crash==='profile')throw Error('private fixture error after authentication')
      return {data:[{approved,role}],error:null}
     }
     if(name==='upt_current_is_owner')return {data:owner,error:null}
     if(name==='upt_set_admin_role_mode')return {data:roleMode,error:null}
     throw Error('unexpected fixture RPC')
     })()
    }
   }
  },
  async notify(data){
   calls.push(['notice',data.outcome,data.reason])
   if(notifyError)throw Error('fixture notice unavailable')
   return true
  }
 }
 const body=providedBody??(multipart?new FormData():new URLSearchParams())
 if(!providedBody)for(const [k,v] of Object.entries(input))body.set(k,v)
 try{
  const result=await POST(new NextRequest(origin+'/api/auth/admin-login',{method:'POST',headers:{Origin:origin,...headers},body,signal,...(providedBody?{duplex:'half'}:{})}))
  assert.equal(result.status,303)
  assert.equal(result.headers.get('cache-control'),'private, no-store')
  return {location:new URL(result.headers.get('location')),cookie:result.cookies.get('sb-qa-auth-token'),calls,errors}
 }finally{
  delete globalThis.adminLoginFixture
  console.info=previousInfo;console.error=previousError
 }
}

test('Original admin login preserves the approved portal and Maker choice with the signed fixture cookie',async()=>{
 for(const options of [{},{owner:true,role:'staff',multipart:true},{auditError:{message:'fixture notice only'},notifyError:true}]){
  const r=await attempt(options)
  assert.equal(r.location.origin,origin)
  assert.equal(r.location.pathname,options.owner?'/maker-mode':'/admin')
  assert.equal(r.location.search,options.owner?'?portal=admin':'')
  assert.equal(r.cookie?.value,'fixture-session')
  assert.equal(r.cookie?.path,'/')
  assert.equal(r.cookie?.secure,true)
  assert.equal(r.cookie?.httpOnly,true)
  assert.deepEqual(r.calls[1],['login',{email:'fixture@example.invalid',password:'isolated-fixture'}])
  assert.deepEqual(r.calls.find(([key])=>key==='upt_set_admin_role_mode'),['upt_set_admin_role_mode',{p_role:'admin'}])
  assert.deepEqual(r.calls.at(-1),['notice','success','login_success'])
 }
})
test('Original admin login reads current SDK cookies and returns only its updated session cookies',async()=>{
 const r=await attempt({cookieHydration:true,headers:{Cookie:'sb-qa-auth-token=old-session; uptilldawn-language=fr'}})
 assert.deepEqual(r.calls[1],['incoming-cookies',[
  {name:'sb-qa-auth-token',value:'old-session'},{name:'uptilldawn-language',value:'fr'},
 ]])
 assert.equal(r.cookie.value,'fixture-session')
 assert.equal(r.location.pathname,'/admin')
 assert.deepEqual(r.errors,[])
})

test('Original admin login records a rejected success audit without exposing the backend reply or failing authentication',async()=>{
 const r=await attempt({auditError:{message:'private backend diagnostics'}})
 assert.equal(r.location.pathname,'/admin')
 assert.equal(r.cookie.value,'fixture-session')
 assert.deepEqual(r.errors,[['[admin-login] success audit rejected']])
 assert.equal(r.calls.filter(([key])=>key==='upt_admin_login_success').length,1)
 assert.deepEqual(r.calls.at(-1),['notice','success','login_success'])
})

test('an optional security-notification log outage does not block a verified Admin login',async()=>{
 const r=await attempt({notificationLogUnavailable:true})
 assert.equal(r.location.pathname,'/admin')
 assert.equal(r.cookie.value,'fixture-session')
 assert.deepEqual(r.calls.filter(([key])=>key==='notice'),[['notice','success','login_success']])
 assert.deepEqual(r.errors,[['[admin-login] success notification failed']])
})

test('Original admin requests with bad credentials, wrong portal or unconfirmed role stay at login',async()=>{
 for(const [options,notice,logout] of [
  [{auth:false},['notice','failure','invalid_credentials'],false],
  [{role:'staff'},['notice','denied','wrong_portal'],true],
  [{approved:false},['notice','denied','wrong_portal'],true],
  [{roleMode:'staff'},['notice','denied','role_mode_error'],true]
 ]){
  const r=await attempt(options)
  assert.equal(r.location.pathname,'/login/admin')
  assert.ok(r.location.searchParams.has('error'))
  assert.deepEqual(r.calls.find(([key])=>key==='notice'),notice)
  assert.equal(r.calls.some(([key])=>key==='logout'),logout)
  assert.equal(r.cookie?.value,logout?'':undefined)
  if(logout)assert.equal(r.cookie?.maxAge,0)
  assert.ok(!r.calls.some(([key])=>key==='upt_admin_login_success'))
 }
})
test('Original admin login handles missing fields before access and does not expose backend diagnostics',async()=>{
 for(const options of [{input:{email:'fixture@example.invalid'}},{headers:{Origin:''}}]){
  const r=await attempt(options)
  assert.equal(r.location.pathname,'/login/admin')
  assert.equal(r.cookie,undefined)
  assert.deepEqual(r.calls,[])
 }
 const outage=await attempt({crash:true})
 assert.equal(outage.location.pathname,'/login/admin')
 assert.doesNotMatch(outage.location.searchParams.get('error'),/private fixture error/)
 assert.deepEqual(outage.errors.map(([summary,detail])=>[summary,Object.keys(detail).sort()]),[
  ['[admin-login] unhandled failure',['durationMs','phase']],
 ])
 assert.equal(outage.errors[0][1].phase,'password_auth')
 assert.doesNotMatch(JSON.stringify(outage.errors),/private fixture error|isolated-fixture|fixture@example/)
 assert.deepEqual(outage.calls.map(([key])=>key),['client','login'])
})

test('a failed admin profile check never returns staged session cookies to the browser',async()=>{
 const outage=await attempt({crash:'profile'})
 assert.equal(outage.location.pathname,'/login/admin')
 assert.equal(outage.cookie,undefined)
 assert.deepEqual(outage.calls.map(([key])=>key),['client','login','upt_current_profile','upt_current_is_owner'])
 assert.equal(outage.errors[0][1].phase,'admin_access')
 assert.doesNotMatch(JSON.stringify(outage.errors),/private fixture error after authentication/)
})

test('an interrupted logout preserves an already-staged cookie deletion',async()=>{
 const outage=await attempt({role:'staff',crash:'logout'})
 assert.equal(outage.location.pathname,'/login/admin')
 assert.equal(outage.cookie?.value,'')
 assert.equal(outage.cookie?.maxAge,0)
 assert.equal(outage.errors[0][1].phase,'denied_notification')
 assert.doesNotMatch(JSON.stringify(outage.errors),/private logout transport detail/)
})

test('a stalled logout after denied Admin access releases the login without returning a staged session',async t=>{
 for(const refusal of [{role:'staff'},{roleMode:'staff'}]){
  const started=Promise.withResolvers(),release=Promise.withResolvers()
  t.mock.timers.enable({apis:['setTimeout']})
  let result
  const request=attempt({...refusal,logoutResponse:()=>{started.resolve();return release.promise}})
   .then(value=>{result=value})
  try{
   await started.promise
   t.mock.timers.tick(2500)
   await new Promise(resolve=>setImmediate(resolve))
   assert.ok(result,'login must settle before the delayed logout returns')
   assert.equal(result.location.pathname,'/login/admin')
   assert.equal(result.cookie,undefined)
   assert.equal(result.calls.filter(([key])=>key==='logout').length,1)
   assert.equal(result.calls.filter(([key])=>key==='notice').length,1)
  }finally{release.resolve();await request;t.mock.timers.reset()}
 }
})

test('a refused logout receipt cannot retain a newly staged session after denied Admin access',async()=>{
 for(const refusal of [{role:'staff'},{roleMode:'staff'}]){
  const result=await attempt({...refusal,logoutResponse:async()=>'denied'})
  assert.equal(result.location.pathname,'/login/admin')
  assert.equal(result.cookie,undefined)
  assert.equal(result.calls.filter(([key])=>key==='logout').length,1)
  assert.equal(result.calls.some(([key])=>key==='upt_admin_login_success'),false)
 }
})

test('an inconsistent failed password receipt forwards no staged session and checks no roles',async()=>{
 const result=await attempt({authError:true})
 assert.equal(result.location.pathname,'/login/admin')
 assert.equal(result.cookie,undefined)
 assert.deepEqual(result.calls.map(([key])=>key),['client','login','notice'])
})

test('Original admin login still returns to God Mode when the success audit does not answer',async t=>{
 const started=Promise.withResolvers(),release=Promise.withResolvers()
 t.mock.timers.enable({apis:['setTimeout']})
 try{
  const result=attempt({owner:true,role:'staff',auditResponse:signal=>{started.resolve(signal);return release.promise}})
  const transport=await started.promise
  t.mock.timers.tick(2000)
  const r=await result
  assert.equal(transport.aborted,true)
  assert.deepEqual(r.errors,[['[admin-login] success audit unavailable']])
  assert.equal(r.location.pathname,'/maker-mode')
  assert.equal(r.location.search,'?portal=admin')
  assert.equal(r.cookie.value,'fixture-session')
  assert.deepEqual(r.calls.at(-1),['notice','success','login_success'])
  release.resolve({data:null,error:null})
  await new Promise(resolve=>setImmediate(resolve))
  assert.equal(r.calls.filter(([key])=>key==='upt_admin_login_success').length,1)
  assert.equal(r.calls.filter(([key])=>key==='notice').length,1)
 }finally{release.resolve();t.mock.timers.reset()}
})

test('interrupted login form stops before authentication and returns to a retryable login',async t=>{
 for(const failure of ['disconnect','deadline']){
  t.mock.timers.enable({apis:['setTimeout']})
  const signal=new AbortController(),started=Promise.withResolvers()
  let controller,cancelled=0,result
  const body=new ReadableStream({
   start(value){controller=value},
   pull(){started.resolve();return new Promise(()=>{})},
   cancel(){cancelled++},
  },{highWaterMark:0})
  const request=attempt({body,signal:signal.signal,headers:{'Content-Type':'multipart/form-data; boundary=fixture'}})
   .then(value=>{result=value})
  try{
   await started.promise
   if(failure==='disconnect')signal.abort()
   else t.mock.timers.tick(8_000)
   await new Promise(resolve=>setImmediate(resolve))
   assert.ok(result,failure+' must not leave the login form waiting')
   assert.equal(cancelled,1)
   assert.deepEqual(result.calls,[])
   assert.equal(result.location.pathname,'/login/admin')
   assert.equal(result.cookie,undefined)
   assert.match(result.location.searchParams.get('error'),/opnieuw/)
  }finally{
   try{controller.close()}catch{}
   await request
   t.mock.timers.reset()
  }
 }
})

test('abandoned admin authentication and stalled confirmations return no session or subsequent writes',async t=>{
 for(const [operation,phase,timeout] of [
  ['login','password_auth',8_000],
  ['upt_current_profile','admin_access',4_500],
  ['upt_set_admin_role_mode','role_mode',4_500],
 ]){
  t.mock.timers.enable({apis:['setTimeout']})
  const started=Promise.withResolvers(),release=Promise.withResolvers()
  let observed
  const result=attempt({holdAt:operation,hold:signal=>{started.resolve(signal);return release.promise}})
   .then(value=>{observed=value;return value})
  try{
   const transport=await started.promise
   t.mock.timers.tick(timeout)
   await new Promise(resolve=>setImmediate(resolve))
   assert.ok(observed,operation+' must not leave the login waiting')
   if(operation!=='login')assert.equal(transport?.aborted,true)
   assert.equal(observed.location.pathname,'/login/admin')
   assert.equal(observed.cookie,undefined)
   assert.equal(observed.errors[0][1].phase,phase)
   release.resolve()
   await new Promise(resolve=>setImmediate(resolve))
   assert.ok(!observed.calls.some(([name])=>name==='upt_admin_login_success'||name==='notice'))
   assert.equal(observed.calls.filter(([name])=>name===operation).length,1)
  }finally{release.resolve();await result;t.mock.timers.reset()}
 }
})
