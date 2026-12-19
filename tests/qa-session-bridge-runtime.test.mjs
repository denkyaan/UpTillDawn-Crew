import test from 'node:test'
import assert from 'node:assert/strict'
import {registerHooks} from 'node:module'
import {NextRequest} from 'next/server.js'

const url=new URL('../app/api/test-auth-session/route.ts',import.meta.url)
const aliases=registerHooks({resolve(id,ctx,next){
 if(ctx.parentURL===url.href){
  if(id==='next/server')return next('next/server.js',ctx)
  if(id==='@supabase/ssr')return {url:'data:text/javascript,export const createServerClient=(...args)=>globalThis.__qaSessionFixture(...args)',shortCircuit:true}
  if(id==='@/lib/strict-json-body')return next(new URL('../lib/strict-json-body.ts',import.meta.url).href,ctx)
 }
 return next(id,ctx)
}})
const {POST}=await import(url.href).finally(()=>aliases.deregister())
const app='https://uptilldawn-main.uptilldawn.workers.dev'
const database='https://npbjrtiolqperdgljnhi.supabase.co'
const payload={access_token:'fixture-access',refresh_token:'fixture-refresh'}
function setup(t, overrides={}){
 const env={UPT_E2E_SESSION_BRIDGE:'1',NEXT_PUBLIC_SUPABASE_URL:database,NEXT_PUBLIC_APP_URL:app,
  NEXT_PUBLIC_SUPABASE_ANON_KEY:'synthetic-qa-publishable',...overrides}
 for(const [key,value] of Object.entries(env)){
  const old=process.env[key]
  process.env[key]=value
  t.after(()=>old===undefined?delete process.env[key]:process.env[key]=old)
 }
 const calls=[]
 let sessionResult={data:{session:{}},error:null}
 globalThis.__qaSessionFixture=(url,key,{cookies})=>{
  assert.equal(url,database)
  assert.equal(key,env.NEXT_PUBLIC_SUPABASE_ANON_KEY)
  return {auth:{setSession:async input=>{
   calls.push(input)
   if(sessionResult.data?.session)cookies.setAll([{name:'sb-qa-fixture',value:'synthetic',options:{path:'/',httpOnly:true,secure:true}}])
   return sessionResult
  }}}
 }
 t.after(()=>delete globalThis.__qaSessionFixture)
 const request=(body=JSON.stringify(payload),headers={})=>new NextRequest(app+'/api/test-auth-session',{
  method:'POST',headers:{Origin:app,'sec-fetch-site':'same-origin','content-type':'application/json',...headers},body,
  ...(typeof body==='object'?{duplex:'half'}:{}),
 })
 return {request,calls,result:value=>{sessionResult=value}}
}

for(const [key,value] of [['UPT_E2E_SESSION_BRIDGE','0'],['NEXT_PUBLIC_SUPABASE_URL','https://db.example.invalid'],
 ['NEXT_PUBLIC_APP_URL','https://app.example.invalid']]){
 test('QA session bridge refuses to run outside its exact configuration: '+key,async t=>{
  const x=setup(t,{[key]:value})
  const request=x.request()
  assert.equal((await POST(request)).status,404)
  assert.equal(request.bodyUsed,false)
  assert.deepEqual(x.calls,[])
 })
}

test('QA session bridge validates origin, media type and bounded JSON before asking the session service',async t=>{
 const x=setup(t)
 const cases=[
  [x.request(undefined,{Origin:'https://other.example.invalid'}),403],
  [x.request(undefined,{'content-type':'text/plain'}),415],
  [x.request('broken json'),400],
  [x.request(JSON.stringify({...payload,unknown:true})),400],
  [x.request(JSON.stringify({...payload,refresh_token:''})),400],
  [x.request(JSON.stringify(payload),{'content-length':'16385'}),413],
 ]
 for(const [request,status] of cases){
  const result=await POST(request)
  assert.equal(result.status,status)
  assert.equal(result.headers.get('set-cookie'),null)
 }
 assert.deepEqual(x.calls,[])
})

test('QA bridge forwards a verified fixture session with cookie options but never confirms a missing session',async t=>{
 const x=setup(t)
 const response=await POST(x.request())
 assert.equal(response.status,200)
 assert.deepEqual(await response.json(),{ok:true})
 assert.match(response.headers.get('set-cookie'),/sb-qa-fixture=synthetic/)
 assert.match(response.headers.get('set-cookie'),/HttpOnly/)
 for(const invalid of [{data:{session:null},error:null},{data:{session:null},error:{message:'unverified'}}]){
  x.result(invalid)
  const rejected=await POST(x.request())
  assert.equal(rejected.status,401)
  assert.equal(rejected.headers.get('set-cookie'),null)
 }
 assert.deepEqual(x.calls,[payload,payload,payload])
})
