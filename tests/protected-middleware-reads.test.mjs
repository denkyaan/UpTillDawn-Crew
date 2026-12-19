import test from 'node:test'
import assert from 'node:assert/strict'
import {registerHooks} from 'node:module'
import {NextRequest} from 'next/server.js'

const source=new URL('../lib/supabase/middleware.ts',import.meta.url)
const key=Symbol.for('upt.protected-middleware.test')
const hook=registerHooks({resolve(id,context,next){
 if(context.parentURL!==source.href)return next(id,context)
 if(id==='@supabase/ssr')return {url:'data:text/javascript,'+encodeURIComponent('export const createServerClient=(_url,_key,options)=>globalThis[Symbol.for("upt.protected-middleware.test")](options)'),shortCircuit:true}
 if(id==='next/server')return next('next/server.js',context)
 if(id==='@/lib/locale-preferences')return next(new URL('../lib/locale-preferences.ts',import.meta.url).href,context)
 return next(id,context)
}})
const {updateSession}=await import(source.href).finally(()=>hook.deregister())

const claims={data:{claims:{sub:'synthetic-fixture-member'}},error:null}
function route(path,signal,options={}){
 return new NextRequest('https://crew.fixture.invalid'+path,{
  method:options.method??'GET',signal,
  headers:{cookie:options.cookie??'sb-fixture-auth-token.0=synthetic', 'accept-language':options.language??'fr-BE,fr;q=0.8'},
 })
}
function fakeDb(t,{authorize=()=>claims,permission=()=>({data:true,error:null}),refresh=false}={}){
 const calls=[]
 globalThis[key]=(options)=>({
  auth:{getClaims:async()=>{
   calls.push(['claims',options.cookies.getAll().map(cookie=>cookie.name)])
   if(refresh)options.cookies.setAll([{name:'sb-fixture-auth-token.0',value:'refreshed',options:{path:'/',httpOnly:true}}])
   return authorize(options.cookies,options.global?.fetch)
  }},
  rpc(name){
   calls.push(['permission',name])
   let signal
   return {
    retry(value){calls.push(['retry',value]);return this},
    abortSignal(value){signal=value;return this},
    then(resolve,reject){return Promise.resolve(permission(name,signal)).then(resolve,reject)},
   }
  },
 })
 t.after(()=>delete globalThis[key])
 return calls
}

for(const suffix of ['/signup?source=fixture','/forgot-password/reset?next=ignored'])test('verified public-account navigation redirects without forwarding query data: '+suffix,async t=>{
 const calls=fakeDb(t,{refresh:true})
 const response=await updateSession(route(suffix))
 assert.equal(response.status,307)
 assert.equal(response.headers.get('location'),'https://crew.fixture.invalid/')
 assert.match(response.headers.get('set-cookie'),/sb-fixture-auth-token.0=refreshed/)
 assert.deepEqual(calls,[['claims',['sb-fixture-auth-token.0']]])
})

for(const [path,name,allow,deniedPath] of [
 ['/god-mode/logs','upt_current_is_owner',true,'/unauthorized'],
 ['/admin/events','upt_current_effective_role','admin','/'],
 ['/portals/administration/finance/invoices','upt_can_manage_administration',true,'/portals'],
])test('protected navigation preserves the private route only after exact permission: '+path,async t=>{
 for(const [data,error,status,location] of [
  [allow,null,200,null],
  [false,null,307,'https://crew.fixture.invalid'+deniedPath],
  [allow,{message:'private fixture detail'},503,null],
 ]){
  const calls=fakeDb(t,{permission:()=>({data,error})})
  const response=await updateSession(route(path+'?fixture=input'))
  assert.equal(response.status,status)
  assert.equal(response.headers.get('location'),location)
  assert.deepEqual(calls,[['claims',['sb-fixture-auth-token.0']],['permission',name],['retry',false]])
  if(status===503){
   assert.equal(response.headers.get('content-language'),'fr')
   assert.equal(response.headers.get('cache-control'),'no-store')
   assert.doesNotMatch(await response.text(),/private fixture detail/)
  }
 }
})

test('interrupted permission lookup fails closed, disables replay and cannot issue a late redirect',async t=>{
 let begin,setResult,signal
 const started=new Promise(resolve=>{begin=resolve}), late=new Promise(resolve=>{setResult=resolve})
 const calls=fakeDb(t,{permission(_name,value){signal=value;begin();return late}})
 const controller=new AbortController()
 const pending=updateSession(route('/admin/projects',controller.signal))
 await started
 controller.abort()
 let timer
 const response=await Promise.race([pending,new Promise(resolve=>{timer=setTimeout(()=>resolve(null),60)})])
 clearTimeout(timer)
 setResult({data:'admin',error:null})
 assert.ok(response,'interrupted permission lookup still awaited the database')
 assert.equal(response.status,503)
 assert.equal(signal.aborted,true)
 assert.equal(response.headers.get('location'),null)
 assert.deepEqual(calls,[['claims',['sb-fixture-auth-token.0']],['permission','upt_current_effective_role'],['retry',false]])
})

test('late Auth result cannot change cookies or begin a role read after an interruption',async t=>{
 let begin,complete
 const started=new Promise(resolve=>{begin=resolve})
 const calls=fakeDb(t,{authorize(cookies){
  begin()
  return new Promise(resolve=>{complete=()=>{
   cookies.setAll([{name:'sb-fixture-auth-token.0',value:'late-cookie',options:{path:'/'}}])
   resolve(claims)
  }})
 }})
 const controller=new AbortController()
 const request=route('/god-mode',controller.signal)
 const pending=updateSession(request)
 await started
 controller.abort()
 let timer
 const response=await Promise.race([pending,new Promise(resolve=>{timer=setTimeout(()=>resolve(null),60)})])
 clearTimeout(timer)
 complete()
 await pending
 assert.ok(response,'interrupted identity lookup still awaited Auth')
 assert.equal(response.status,503)
 assert.equal(response.headers.get('set-cookie'),null)
 assert.equal(request.cookies.get('sb-fixture-auth-token.0').value,'synthetic')
 assert.deepEqual(calls,[['claims',['sb-fixture-auth-token.0']]])
})

test('stalled identity fetch respects the deadline and retains no late session cookie',async t=>{
 t.mock.timers.enable({apis:['setTimeout']})
 let begin,complete,transportSignal
 const started=new Promise(resolve=>{begin=resolve})
 t.mock.method(globalThis,'fetch',(input,options)=>{
  assert.equal(String(input),'https://identity.fixture.invalid/claims')
  transportSignal=options.signal
  begin()
  return new Promise(resolve=>{complete=resolve})
 })
 const calls=fakeDb(t,{authorize:async(cookies,fetch)=> {
  await fetch('https://identity.fixture.invalid/claims')
  cookies.setAll([{name:'sb-fixture-auth-token.0',value:'late-cookie',options:{path:'/'}}])
  return claims
 }})
 const req=route('/god-mode',undefined,{language:'de-DE'})
 const pending=updateSession(req)
 await started
 t.mock.timers.tick(4500)
 const response=await pending
 assert.equal(response.status,503)
 assert.equal(response.headers.get('content-language'),'de')
 assert.equal(response.headers.get('cache-control'),'no-store')
 assert.equal(transportSignal.aborted,true)
 complete(new Response())
 await Promise.resolve()
 await Promise.resolve()
 assert.equal(req.cookies.get('sb-fixture-auth-token.0').value,'synthetic')
 assert.equal(response.headers.get('set-cookie'),null)
 assert.deepEqual(calls,[['claims',['sb-fixture-auth-token.0']]])
})

test('elapsed finance permission deadline does not send the visitor to another portal',async t=>{
 t.mock.timers.enable({apis:['setTimeout']})
 let begin,transportSignal
 const started=new Promise(resolve=>{begin=resolve})
 const calls=fakeDb(t,{permission(_name,signal){transportSignal=signal;begin();return new Promise(()=>{})}})
 const pending=updateSession(route('/portals/administration/finance/ledger',undefined,{language:'en-GB'}))
 await started
 t.mock.timers.tick(4500)
 const response=await pending
 assert.equal(response.status,503)
 assert.equal(response.headers.get('content-language'),'en')
 assert.equal(response.headers.get('location'),null)
 assert.equal(transportSignal.aborted,true)
 assert.deepEqual(calls,[['claims',['sb-fixture-auth-token.0']],['permission','upt_can_manage_administration'],['retry',false]])
})
