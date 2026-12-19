import test from 'node:test'
import assert from 'node:assert/strict'
import {AsyncLocalStorage} from 'node:async_hooks'
import {registerHooks} from 'node:module'

const source=new URL('../lib/supabase/crew-server.ts',import.meta.url).href
const slot=Symbol.for('upt.crew-server-cookie-adapter.fixture')
const state='globalThis[Symbol.for("upt.crew-server-cookie-adapter.fixture")]'
const aliases={
 'next/headers':'export const cookies=()=>'+state+'.cookies()',
 '@supabase/ssr':'export const createServerClient=(...args)=>'+state+'.create(...args)',
}
const hook=registerHooks({resolve(id,context,next){
 if(context.parentURL===source&&Object.hasOwn(aliases,id))
  return {shortCircuit:true,url:'data:text/javascript,'+encodeURIComponent(aliases[id])}
 return next(id,context)
}})
const {createClient,createCallbackClient,createLogoutClient}=await import(source).finally(()=>hook.deregister())

function fixture(t){
 const stores=new AsyncLocalStorage(),creates=[]
 const env={NEXT_PUBLIC_SUPABASE_URL:'https://session.fixture.invalid',NEXT_PUBLIC_SUPABASE_ANON_KEY:'test-only-publishable'}
 const previous=Object.fromEntries(Object.keys(env).map(key=>[key,process.env[key]]))
 Object.assign(process.env,env)
 globalThis[slot]={
  cookies:async()=>{
   await Promise.resolve()
   const store=stores.getStore()
   assert.ok(store,'every client must read a request cookie store')
   return store
  },
  create:(url,key,options)=>{
   assert.equal(url,env.NEXT_PUBLIC_SUPABASE_URL)
   assert.equal(key,env.NEXT_PUBLIC_SUPABASE_ANON_KEY)
   const result={options}
   creates.push(result)
   return result
  },
 }
 const fetch=t.mock.method(globalThis,'fetch',()=>assert.fail('never access a real network in a cookie-adapter test'))
 t.after(()=>{
  delete globalThis[slot]
  for(const [key,value] of Object.entries(previous)){
   if(value===undefined)delete process.env[key]
   else process.env[key]=value
  }
 })
 return {stores,creates,fetch}
}

function cookieStore(value,{readOnly=false}={}){
 const changes=[]
 const cookies=[{name:'fixture-session',value},{name:'uptilldawn-language',value:'en'}]
 return {changes,cookies,getAll:()=>cookies.map(row=>({...row})),set:(...args)=>{
  if(readOnly)throw Error('Cookies may only be changed inside a Server Action or Route Handler')
  changes.push(args)
 }}
}

test('overlapping original server callers keep read and write cookies with their own request',async t=>{
 const {stores,creates}=fixture(t),a=cookieStore('fixture-a'),b=cookieStore('fixture-b')
 const [first,second]=await Promise.all([stores.run(a,createClient),stores.run(b,createClient)])
 assert.notEqual(first,second)
 assert.equal(creates.length,2)
 const left=first.options.cookies,right=second.options.cookies
 assert.deepEqual(left.getAll(),a.cookies)
 assert.deepEqual(right.getAll(),b.cookies)
 const options={httpOnly:true,secure:true,path:'/',sameSite:'lax',maxAge:120}
 left.setAll([{name:'fixture-session',value:'refresh-a',options},{name:'fixture-verifier',value:'',options:{path:'/',maxAge:0}}])
 right.setAll([{name:'fixture-session',value:'refresh-b',options}])
 assert.deepEqual(a.changes,[['fixture-session','refresh-a',options],['fixture-verifier','',{path:'/',maxAge:0}]])
 assert.deepEqual(b.changes,[['fixture-session','refresh-b',options]])
})

test('read-only server render can read original cookies without failing on library write attempts',async t=>{
 const {stores,fetch}=fixture(t),store=cookieStore('read-only',{readOnly:true})
 const {options:{cookies}}=await stores.run(store,createClient)
 assert.doesNotThrow(()=>cookies.setAll([{name:'fixture-session',value:'ignored',options:{path:'/'}}]))
 assert.deepEqual(store.changes,[])
 assert.deepEqual(cookies.getAll(),store.cookies)
 assert.equal(fetch.mock.callCount(),0)
})

test('isolated logout forwards cancellation without letting a late refresh restore cookies',async t=>{
 const {stores,fetch}=fixture(t),store=cookieStore('signing-out'),controller=new AbortController()
 const {options}=await stores.run(store,()=>createLogoutClient(controller.signal))
 assert.deepEqual(options.cookies.getAll(),store.cookies)
 fetch.mock.mockImplementation(async (input,init)=>{
  assert.equal(input,'https://session.fixture.invalid/auth/v1/logout')
  assert.equal(init?.method,'POST')
  assert.equal(init.signal,controller.signal)
  return new Promise((_,reject)=>init.signal.addEventListener('abort',()=>reject(init.signal.reason),{once:true}))
 })
 const request=options.global.fetch('https://session.fixture.invalid/auth/v1/logout',{method:'POST'})
 controller.abort(new DOMException('Synthetic logout deadline','TimeoutError'))
 await assert.rejects(request,{name:'TimeoutError'})
 options.cookies.setAll([{name:'fixture-session',value:'late-refresh',options:{httpOnly:true}}])
 assert.deepEqual(store.changes,[])
 assert.equal(fetch.mock.callCount(),1)
})

test('callback session updates stay in their own request and only confirmed cookies are written once',async t=>{
 const {stores,fetch}=fixture(t),a=cookieStore('before-confirm'),b=cookieStore('before-outage')
 const valid=new AbortController(),cancel=new AbortController()
 const [accepted,lost]=await Promise.all([
  stores.run(a,()=>createCallbackClient(valid.signal)),
  stores.run(b,()=>createCallbackClient(cancel.signal)),
 ])
 const options={httpOnly:true,secure:true,path:'/',sameSite:'lax',maxAge:120}
 const scoped={...options,path:'/auth'}
 const callback=accepted.supabase.options.cookies,discard=lost.supabase.options.cookies
 assert.deepEqual(callback.getAll(),a.cookies)
 assert.deepEqual(discard.getAll(),b.cookies)
 callback.setAll([{name:'fixture-session',value:'intermediate',options},{name:'fixture-session',value:'path-specific',options:scoped}])
 callback.setAll([{name:'fixture-session',value:'confirmed',options}])
 discard.setAll([{name:'fixture-session',value:'unconfirmed',options}])
 assert.deepEqual(a.changes,[])
 assert.deepEqual(b.changes,[])
 cancel.abort(new DOMException('Synthetic outage','TimeoutError'))
 discard.setAll([{name:'fixture-session',value:'late',options}])
 assert.throws(()=>lost.confirm(),{name:'TimeoutError'})
 accepted.confirm()
 accepted.confirm()
 assert.deepEqual(a.changes,[['fixture-session','confirmed',options],['fixture-session','path-specific',scoped]])
 assert.deepEqual(b.changes,[])
 assert.equal(fetch.mock.callCount(),0)
})

test('callback transport respects either cancellation signal without sending another exchange',async t=>{
 const {stores,fetch,creates}=fixture(t),store=cookieStore('scoped-callback')
 const route=new AbortController(),upstream=new AbortController()
 const {supabase:{options}}=await stores.run(store,()=>createCallbackClient(route.signal))
 fetch.mock.mockImplementation(async (input,init)=>{
  const url=typeof input==='string'?new URL(input):new URL(input.url)
  assert.equal(url.href,'https://session.fixture.invalid/auth/v1/verify')
  assert.equal(init?.method??input.method,'POST')
  return new Promise((_,reject)=>init.signal.addEventListener('abort',()=>reject(init.signal.reason),{once:true}))
 })
 const path='https://session.fixture.invalid/auth/v1/verify'
 const signedRequest=new Request(path,{method:'POST',signal:upstream.signal})
 const wire=options.global.fetch(signedRequest)
 upstream.abort(new DOMException('Local upstream cancelled','AbortError'))
 await assert.rejects(wire,{name:'AbortError'})
 const last=options.global.fetch(path,{method:'POST'})
 route.abort(new DOMException('Synthetic route deadline','TimeoutError'))
 await assert.rejects(last,{name:'TimeoutError'})
 assert.throws(()=>options.global.fetch(path,{method:'POST'}),{name:'TimeoutError'})
 await assert.rejects(stores.run(store,()=>createCallbackClient(route.signal)),{name:'TimeoutError'})
 assert.equal(fetch.mock.callCount(),2)
 assert.equal(creates.length,1)
 assert.deepEqual(store.changes,[])
})
