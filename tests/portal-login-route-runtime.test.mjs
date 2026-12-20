import test from 'node:test'
import assert from 'node:assert/strict'
import {registerHooks} from 'node:module'

const source=new URL('../app/api/auth/portal-login/route.ts',import.meta.url).href
const hook=registerHooks({resolve(id,context,next){
 if(context.parentURL===source){
  if(id==='next/server')return next('next/server.js',context)
  if(id==='@/lib/actions/auth')return {url:'data:text/javascript,'+
   encodeURIComponent('export const signIn=form=>globalThis.portalLoginFixture(form)'),shortCircuit:true}
  if(id.startsWith('@/'))return next(new URL('../'+id.slice(2)+'.ts',import.meta.url).href,context)
 }
 return next(id,context)
}})
const {POST}=await import(source).finally(()=>hook.deregister())
const origin='https://crew.fixture.invalid'
const portalPaths={staff:'/events',responsible:'/operations',promotion:'/portals/promotion',
 administration:'/portals/administration',admin:'/admin'}
async function attempt({headers={},portal='staff',fields={},body,decision,signal}={}){
 const calls=[]
 globalThis.portalLoginFixture=async form=>{
  calls.push(Object.fromEntries(form))
  if(decision==='offline')throw new Error('private fixture detail')
  return decision??{success:true,redirectTo:portalPaths[portal]}
 }
 if(body===undefined){
  body=new FormData()
  for(const [key,value] of Object.entries({portal,email:'fixture@example.invalid',password:'isolated-fixture',...fields}))body.set(key,value)
 }
 try{
  const result=await POST(new Request(origin+'/api/auth/portal-login',{method:'POST',headers:{Origin:origin,...headers},body,signal,...(body instanceof ReadableStream?{duplex:'half'}:{})}))
  assert.equal(result.headers.get('cache-control'),'private, no-store')
  return {status:result.status,data:await result.json(),calls}
 }finally{delete globalThis.portalLoginFixture}
}
test('Original portal sign-in preserves the selected portal and its normal server decision',async()=>{
 for(const [portal,redirectTo] of Object.entries(portalPaths)){
  const r=await attempt({portal})
  assert.equal(r.status,200)
  assert.deepEqual(r.data,{success:true,redirectTo})
  assert.deepEqual(r.calls,[{portal,email:'fixture@example.invalid',password:'isolated-fixture'}])
 }
 const decision={success:false,code:'wrong_portal'}
 const r=await attempt({portal:'administration',decision})
 assert.equal(r.status,200)
 assert.deepEqual(r.data,decision)
 assert.equal(r.calls.length,1)
})
test('Original portal sign-in handles unsubmitted, incomplete and oversized forms without signing in',async()=>{
 for(const [args,status,code] of [
  [{headers:{Origin:''}},403,'invalid_origin'],
  [{body:'not a multipart form'},415,'invalid_content_type'],
  [{body:'incomplete form',headers:{'Content-Type':'multipart/form-data; boundary=fixture'}},400,'invalid_form'],
  [{portal:''},403,'invalid_portal'],
  [{headers:{'Content-Length':'16385'}},413,'form_too_large'],
  [{fields:{email:'a'.repeat(321)}},413,'form_too_large'],
  [{fields:{password:'a'.repeat(1025)}},413,'form_too_large']
 ]){
  const r=await attempt(args)
  assert.equal(r.status,status)
  assert.equal(r.data.code,code)
  assert.deepEqual(r.calls,[])
 }
})
test('Original portal sign-in reports temporary unavailability and does not retry the sign-in',async()=>{
 const r=await attempt({decision:'offline'})
 assert.equal(r.status,503)
 assert.deepEqual(r.data,{error:'Aanmelden kon niet worden verwerkt.',code:'login_temporarily_unavailable'})
 assert.equal(r.calls.length,1)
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
   assert.equal(result.status,503)
   assert.equal(result.data.code,'login_temporarily_unavailable')
  }finally{
   try{controller.close()}catch{}
   await request
   t.mock.timers.reset()
  }
 }
})
