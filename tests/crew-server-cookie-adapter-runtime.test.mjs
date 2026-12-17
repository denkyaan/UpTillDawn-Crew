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
const {createClient,createLogoutClient}=await import(source).finally(()=>hook.deregister())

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
