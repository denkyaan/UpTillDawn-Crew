import test from 'node:test'
import assert from 'node:assert/strict'
import {registerHooks} from 'node:module'

const source=new URL('../app/api/auth/account-action/route.ts',import.meta.url).href
const names=['signUp','forgotPassword','updatePassword','resendVerificationEmail','signOut']
const mock=names.map(name=>'export const '+name+'=form=>globalThis.accountRouteFixture('+JSON.stringify(name)+',form)').join('\n')
const hook=registerHooks({resolve(id,context,next){
 if(context.parentURL===source){
  if(id==='next/server'||id==='next/dist/client/components/redirect-error')return next(id+'.js',context)
  if(id==='@/lib/actions/auth')return {url:'data:text/javascript,'+encodeURIComponent(mock),shortCircuit:true}
  if(id.startsWith('@/'))return next(new URL('../'+id.slice(2)+'.ts',import.meta.url).href,context)
 }
 return next(id,context)
}})
const {POST}=await import(source).finally(()=>hook.deregister())
const origin='https://crew.fixture.invalid'
const callback='https://uptilldawn-modern-main.uptilldawn.workers.dev'
async function attempt({action='forgotPassword',headers={},body,fields={},response={success:true},error,ready=false,signal}={}){
 const previous=process.env.UPT_MIGRATION_EMAIL_CALLBACK_READY
 process.env.UPT_MIGRATION_EMAIL_CALLBACK_READY=ready?'true':'false'
 const calls=[]
 globalThis.accountRouteFixture=async(name,form)=>{
  calls.push([name,form?Object.fromEntries(form):undefined])
  if(error)throw error
  return response
 }
 if(body===undefined){
  body=new FormData()
  for(const [key,value] of Object.entries({_action:action,email:'fixture@example.invalid',...fields}))body.set(key,value)
 }
 try{
  const result=await POST(new Request(origin+'/api/auth/account-action',{method:'POST',headers:{Origin:origin,...headers},body,signal,...(body instanceof ReadableStream?{duplex:'half'}:{})}))
  assert.equal(result.headers.get('cache-control'),'private, no-store')
  return {status:result.status,data:await result.json(),calls}
 }finally{
  delete globalThis.accountRouteFixture
  if(previous===undefined)delete process.env.UPT_MIGRATION_EMAIL_CALLBACK_READY
  else process.env.UPT_MIGRATION_EMAIL_CALLBACK_READY=previous
 }
}

test('Original account actions preserve normal auth outcomes using isolated fixtures',async()=>{
 for(const method of names.slice(0,-1)){
  const fields={email:'fixture@example.invalid',locale:'fr'}
  const result={success:method!=='updatePassword',fixtureAction:method}
  assert.deepEqual(await attempt({action:method,fields,response:result}),{
   status:200,data:result,calls:[[method,{_action:method,...fields}]]
  })
 }
})
test('Original account actions do not call mail handlers for an unverified environment callback',async()=>{
 for(const method of ['signUp','forgotPassword','resendVerificationEmail']){
  const fields={_callback_origin:callback}
  const blocked=await attempt({action:method,fields})
  assert.equal(blocked.status,503)
  assert.equal(blocked.data.code,'email_callback_not_verified')
  assert.deepEqual(blocked.calls,[])
  const allowed=await attempt({action:method,fields,ready:true})
  assert.equal(allowed.status,200)
  assert.equal(allowed.calls[0][1]._callback_origin,callback)
 }
})
test('Original account transport handles incomplete or oversized forms before running any action',async()=>{
 for(const [options,status,code] of [
  [{headers:{Origin:''}},403,'invalid_origin'],
  [{body:'not a multipart form'},415,'invalid_content_type'],
  [{body:'incomplete form',headers:{'Content-Type':'multipart/form-data; boundary=fixture'}},400,'invalid_form'],
  [{action:''},400,'invalid_action'],
  [{headers:{'Content-Length':'16385'}},413,'invalid_form'],
  [{fields:{email:'a'.repeat(2049)}},413,'invalid_form'],
  [{fields:{extra:new File(['fixture'],'draft.txt')}},413,'invalid_form']
 ]){
  const r=await attempt(options)
  assert.equal(r.status,status)
  assert.equal(r.data.code,code)
  assert.deepEqual(r.calls,[])
 }
})
test('Original sign-out distinguishes an expected app redirect from an unverified transport failure',async()=>{
 const redirected=new Error('NEXT_REDIRECT')
 redirected.digest='NEXT_REDIRECT;replace;/login;307;'
 for(const options of [{},{error:redirected}]){
  const r=await attempt({action:'signOut',...options})
  assert.deepEqual(r,{status:200,data:{success:true,redirectTo:'/login'},calls:[['signOut',undefined]]})
 }
 for(const action of ['signOut','forgotPassword']){
  const r=await attempt({action,error:new Error('private fixture error')})
  assert.equal(r.status,503)
  assert.equal(r.data.code,'auth_temporarily_unavailable')
  assert.equal(r.calls.length,1)
  assert.doesNotMatch(JSON.stringify(r.data),/private/)
 }
})

test('Original account actions cancel interrupted submission before account or mail operations',{timeout:3000},async t=>{
 t.mock.timers.enable({apis:['setTimeout']})
 for(const disconnect of [false,true]){
  const started=Promise.withResolvers()
  const controller=new AbortController()
  let cancelled=0
  const body=new ReadableStream({pull(){started.resolve();return new Promise(()=>{})},cancel(){cancelled++}},{highWaterMark:0})
  const pending=attempt({headers:{'Content-Type':'multipart/form-data; boundary=fixture'},body,signal:controller.signal})
  await started.promise
  if(disconnect)controller.abort()
  else t.mock.timers.tick(8_000)
  const result=await pending
  assert.equal(cancelled,1)
  assert.equal(result.status,503)
  assert.equal(result.data.code,'auth_temporarily_unavailable')
  assert.deepEqual(result.calls,[])
 }
})
