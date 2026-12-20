import test from 'node:test'
import assert from 'node:assert/strict'
import {registerHooks} from 'node:module'
import NextServer from 'next/server.js'

const {NextRequest}=NextServer
const moduleUrl=new URL('../lib/supabase/middleware.ts',import.meta.url).href
const slot=Symbol.for('upt.proxy.route.fixture')
const hooks=registerHooks({resolve(id,context,next){
 if(context.parentURL!==moduleUrl)return next(id,context)
 if(id==='next/server')return next('next/server.js',context)
 if(id==='@/lib/locale-preferences')return next(new URL('../lib/locale-preferences.ts',import.meta.url).href,context)
 if(id==='@supabase/ssr')return {url:'data:text/javascript,'+encodeURIComponent('export const createServerClient=(...args)=>globalThis[Symbol.for("upt.proxy.route.fixture")](...args)'),shortCircuit:true}
 return next(id,context)
}})
const {updateSession}=await import(moduleUrl).finally(()=>hooks.deregister())

const origin='https://crew.fixture.invalid'
const cookie='sb-fixture-auth-token.0'
const actor='10000000-0000-4000-8000-000000000001'
const signed={data:{claims:{sub:actor}},error:null}
function request(path,{method='GET',session=true,locale,language}={}){
 const headers=new Headers()
 if(session)headers.set('cookie',cookie+'=only-a-local-fixture'+(locale?'; uptilldawn-language='+locale:''))
 if(language)headers.set('accept-language',language)
 return new NextRequest(origin+path,{method,headers})
}
function fixture(t,options={}){
 const log=[]
 globalThis[slot]=(_url,_key,{cookies})=>{
  log.push('client')
  return {
   auth:{async getClaims(){
    log.push('claims')
    if(options.refresh)cookies.setAll([{name:cookie,value:'refreshed-local-fixture',options:{httpOnly:true,path:'/'}}])
    if(options.claims instanceof Error)throw options.claims
    return options.claims??signed
   }},
   rpc(name){
    log.push(name)
    return {
     retry(value){assert.equal(value,false);return this},
     abortSignal(signal){
      assert.ok(signal instanceof AbortSignal)
      return options.permission instanceof Error
       ? Promise.reject(options.permission)
       : Promise.resolve(options.permission??{data:true,error:null})
     },
    }
   },
  }
 }
 t.after(()=>delete globalThis[slot])
 return log
}
test('public URLs and anonymous onboarding never invoke Supabase',async t=>{
 const log=fixture(t)
 for(const target of ['/login/admin','/api/health','/signup','/forgot-password'])
  assert.equal((await updateSession(request(target,{session:false}))).status,200)
 const response=await updateSession(request('/admin/dashboard?draft=private',{session:false}))
 assert.equal(response.status,307);assert.equal(response.headers.get('location'),origin+'/login')
 assert.deepEqual(log,[])
})
test('ordinary reads defer to the verified layout but forms retain middleware verification',async t=>{
 const log=fixture(t)
 assert.equal((await updateSession(request('/events'))).status,200)
 assert.deepEqual(log,[])
 assert.equal((await updateSession(request('/events',{method:'POST'}))).status,200)
 assert.deepEqual(log,['client','claims'])
})
test('invalid verified session redirects to login without losing refreshed cookie instructions',async t=>{
 const log=fixture(t,{claims:{data:null,error:{code:'invalid_claims'}},refresh:true})
 const response=await updateSession(request('/god-mode'))
 assert.equal(response.headers.get('location'),origin+'/login')
 assert.match(response.headers.get('set-cookie'),/refreshed-local-fixture/)
 assert.deepEqual(log,['client','claims'])
})
test('temporary verification outage stays unavailable rather than an unhandled server error',async t=>{
 const log=fixture(t,{claims:Error('fixture connection lost'),refresh:true})
 const response=await updateSession(request('/god-mode'))
 assert.equal(response.status,503)
 assert.equal(response.headers.get('location'),null)
 assert.equal(response.headers.get('cache-control'),'no-store')
 assert.match(response.headers.get('set-cookie'),/refreshed-local-fixture/)
 assert.deepEqual(log,['client','claims'])
})
for(const [path,rpc,denied] of [['/god-mode','upt_current_is_owner','/unauthorized'],['/admin','upt_current_effective_role','/'],['/portals/administration/finance','upt_can_manage_administration','/portals']]){
 test(path+' separates transport failure from a verified role denial',async t=>{
  const log=fixture(t,{permission:Error('fixture network unavailable'),refresh:true})
  const response=await updateSession(request(path))
  assert.equal(response.status,503)
  assert.equal(response.headers.get('location'),null)
  assert.equal(response.headers.get('cache-control'),'no-store')
  assert.match(response.headers.get('set-cookie'),/refreshed-local-fixture/)
  assert.deepEqual(log,['client','claims',rpc])
 })
 test(path+' keeps actual role denial distinct from backend failure',async t=>{
  const log=fixture(t,{permission:{data:false,error:null}})
  const response=await updateSession(request(path))
  assert.equal(response.headers.get('location'),origin+denied)
  assert.deepEqual(log,['client','claims',rpc])
 })
}

test('an authorization outage sends localized, uncached help without redirecting the chosen portal',async t=>{
 fixture(t,{permission:{data:true,error:{code:'unavailable'}}})
 for(const [locale,phrase] of Object.entries({
  nl:'Laad deze pagina opnieuw.',fr:'Rechargez cette page.',en:'Reload this page.',de:'Lade diese Seite neu.',
 })){
  const response=await updateSession(request('/god-mode',{locale,language:'it'}))
  assert.equal(response.status,503)
  assert.equal(response.headers.get('location'),null)
  assert.equal(response.headers.get('content-language'),locale)
  assert.match(await response.text(),new RegExp(phrase))
 }
 const response=await updateSession(request('/god-mode',{language:'it;q=1, fr-BE;q=0.8'}))
 assert.equal(response.headers.get('content-language'),'fr')
})

test('anonymous QR scans keep a short QR-only preference without changing the login page or signed gate',async t=>{
 const log=fixture(t)
 const response=await updateSession(request('/q/crew-fixture-inventory?removed=1',{session:false}))
 assert.equal(response.status,307)
 assert.equal(response.headers.get('location'),origin+'/login')
 const preference=response.cookies.get('uptilldawn-qr-return')
 assert.match(preference.value,/^\d+:\/q\/crew-fixture-inventory$/)
 assert.equal(preference.path,'/')
 assert.equal(preference.maxAge,300)
 assert.equal(preference.secure,true)
 const unrelated=await updateSession(request('/events?return=/q/crew-fixture-inventory',{session:false}))
 assert.equal(unrelated.cookies.get('uptilldawn-qr-return'),undefined)
 assert.deepEqual(log,[])
})
