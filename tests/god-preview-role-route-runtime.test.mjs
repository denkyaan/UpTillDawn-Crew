import assert from 'node:assert/strict'
import {registerHooks} from 'node:module'
import test from 'node:test'
import {makerReadResponse} from '../modern/src/api/native-maker-reads.ts'
import {nativeGodPreviewRolePost} from '../modern/src/api/native-maker-writes.ts'

const endpoint=new URL('../app/api/god/preview-role/route.ts',import.meta.url).href
const slot=Symbol.for('upt.god-preview.fixture')
const fake='data:text/javascript,'+encodeURIComponent(`
 export const authorizeStudio=request=>globalThis[Symbol.for('upt.god-preview.fixture')](request)
 export const studioResponse=(data,status=200)=>Response.json(data,{status,headers:{'cache-control':'no-store'}})
 export const studioFailure=()=>studioResponse({error:'fixture cannot read session'},503)
`)
const hook=registerHooks({resolve(id,ctx,next){
 if(ctx.parentURL===endpoint&&id==='@/lib/god-studio-server')return {url:fake,shortCircuit:true}
 if(ctx.parentURL===endpoint&&id.startsWith('@/'))return next(new URL('../'+id.slice(2)+'.ts',import.meta.url).href,ctx)
 return next(id,ctx)
}})
const route=await import(endpoint).finally(()=>hook.deregister())

const url='https://crew.fixture.invalid/api/god/preview-role'
const cookie='uptilldawn-god-session=synthetic-preview-fixture'
const readId='upt_current_effective_role',writeId='upt_set_admin_role_mode'
const get=signal=>new Request(url,{signal})
const post=(body,options={})=>new Request(url,{...options,method:'POST',
 body:typeof body==='string'||body instanceof ReadableStream?body:JSON.stringify(body)})
function fixture(t,{owner=true,ownerError=null,value='staff',error=null,suspend=false,authorize=true}={}){
 const calls=[]
 let started
 const reading=new Promise(resolve=>{started=resolve})
 const db={rpc(name,args){
  calls.push([name,args])
  if(name==='upt_god_session_valid')return Promise.resolve({data:true,error:null})
  if(name==='upt_current_is_owner')return Promise.resolve({data:owner,error:ownerError})
  assert.ok([readId,writeId].includes(name))
  return {
   retry(enabled){assert.equal(enabled,false);return this},
   abortSignal(signal){assert.ok(signal instanceof AbortSignal);started(signal)
    return suspend?new Promise(()=>{}):Promise.resolve({data:value,error})
   }
  }
 }}
 globalThis[slot]=()=>{
  if(!authorize)throw new Error('fixture session unavailable')
  return {client:db}
 }
 t.after(()=>delete globalThis[slot])
 t.mock.method(globalThis,'fetch',()=>assert.fail('preview fixtures must not touch the network'))
 return {db,reading,roleCalls:()=>calls.filter(([name])=>name===readId||name===writeId)}
}

const runtimes=[
 ['original',(_,request)=>route.GET(request),(_,request)=>route.POST(request)],
 ['Main Worker',(db,request)=>makerReadResponse(db,request,cookie,'/api/god/preview-role'),
  (db,request)=>nativeGodPreviewRolePost(db,request,cookie)],
]
for(const [runtime,read,write] of runtimes){
 for(const role of ['staff','responsible_lead','admin']){
  test(runtime+' reads the exact '+role+' preview role and confirms one explicit write',async t=>{
   const f=fixture(t,{value:role})
   const response=await read(f.db,get())
   assert.equal(response.status,200)
   assert.equal(response.headers.get('cache-control'),'no-store')
   assert.deepEqual(await response.json(),{role})
   const written=await write(f.db,post({role}))
   assert.equal(written.status,200)
   assert.deepEqual(await written.json(),{ok:true,role})
   assert.deepEqual(f.roleCalls(),[[readId,undefined],[writeId,{p_role:role}]])
  })
 }
 for(const [label,options] of [
  ['a list in place of the exact role',{value:['staff']}],
  ['missing role',{value:null}],
  ['a temporary storage error',{error:{message:'unavailable'}}],
 ])test(runtime+' returns unavailable for '+label,async t=>{
  const f=fixture(t,options)
  assert.equal((await read(f.db,get())).status,503)
  assert.equal((await write(f.db,post({role:'staff'}))).status,503)
  assert.equal(f.roleCalls().filter(([name])=>name===writeId).length,1)
 })
 test(runtime+' rejects a valid but different receipt without another write',async t=>{
  const f=fixture(t,{value:'admin'})
  const result=await write(f.db,post({role:'staff'}))
  assert.equal(result.status,503)
  assert.equal(Object.hasOwn(await result.json(),'ok'),false)
  assert.deepEqual(f.roleCalls(),[[writeId,{p_role:'staff'}]])
 })
 test(runtime+' does not read or change the preview for a different authorized app role',async t=>{
  const f=fixture(t,{owner:false})
  assert.equal((await read(f.db,get())).status,403)
  assert.equal((await write(f.db,post({role:'staff'}))).status,403)
  assert.deepEqual(f.roleCalls(),[])
 })
 test(runtime+' distinguishes an invalid role from an incomplete body',async t=>{
  const f=fixture(t)
  assert.equal((await write(f.db,post({role:null}))).status,400)
  const controller=new AbortController()
  let pulled
  const bodyRead=new Promise(resolve=>{pulled=resolve})
  let cancelled=false
  const body=new ReadableStream({pull(){pulled()},cancel(){cancelled=true}},{highWaterMark:0})
  const pending=write(f.db,post(body,{duplex:'half',signal:controller.signal}))
  await bodyRead
  controller.abort()
  assert.equal((await pending).status,408)
  assert.equal(cancelled,true)
  assert.deepEqual(f.roleCalls(),[])
 })
 for(const [name,call,expected] of [
  ['lookup',(db,signal)=>read(db,get(signal)),[readId,undefined]],
  ['change',(db,signal)=>write(db,post({role:'staff'},{signal})),[writeId,{p_role:'staff'}]],
 ])test(runtime+' stops waiting when the '+name+' disconnects, without retry',async t=>{
  const f=fixture(t,{suspend:true}),controller=new AbortController()
  const pending=call(f.db,controller.signal)
  const signal=await f.reading
  controller.abort()
  assert.equal((await pending).status,503)
  assert.equal(signal.aborted,true)
  assert.deepEqual(f.roleCalls(),[expected])
 })
}
test('original preview role preserves the distinct authorization service failure',async t=>{
 const f=fixture(t,{authorize:false})
 assert.equal((await route.GET(get())).status,503)
 assert.equal((await route.POST(post({role:'staff'}))).status,503)
 assert.deepEqual(f.roleCalls(),[])
})

for(const [runtime,read,write] of runtimes){
 test(runtime+' keeps role preview unavailable while ownership cannot be confirmed',async t=>{
  const f=fixture(t,{owner:true,ownerError:{message:'fixture outage'}})
  const result=await read(f.db,get())
  assert.equal(result.status,503)
  assert.match(result.headers.get('cache-control'),/no-store/)
  assert.equal((await write(f.db,post({role:'staff'}))).status,503)
  assert.deepEqual(f.roleCalls(),[])
 })
}

test('original preview stops an interrupted ownership check without reading the role',async t=>{
 const f=fixture(t),rpc=f.db.rpc,controller=new AbortController()
 let ready,checkCount=0
 const started=new Promise(resolve=>{ready=resolve})
 f.db.rpc=(name,args)=>{
  if(name!=='upt_current_is_owner')return rpc(name,args)
  checkCount++
  return {
   retry(enabled){assert.equal(enabled,false);return this},
   abortSignal(signal){ready(signal);return new Promise(()=>{})},
  }
 }
 const response=route.GET(get(controller.signal))
 const signal=await started
 controller.abort()
 assert.equal((await response).status,503)
 assert.equal(signal.aborted,true)
 assert.equal(checkCount,1)
 assert.deepEqual(f.roleCalls(),[])
})
