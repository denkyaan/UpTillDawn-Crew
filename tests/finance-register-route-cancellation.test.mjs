import test from 'node:test'
import assert from 'node:assert/strict'
import {registerHooks} from 'node:module'

const routes=['bank-statements','provider-settlements'].map(name=>new URL('../app/api/administration/'+name+'/route.ts',import.meta.url).href)
const hook=registerHooks({resolve(id,ctx,next){
 if(routes.includes(ctx.parentURL)){
  if(id==='next/server')return next('next/server.js',ctx)
  if(id==='@/lib/administration/access')return {
   url:'data:text/javascript,export const administrationAccess=signal=>globalThis.__registerCancellationFixture.authorize(signal);export const sameOrigin=()=>false',
   shortCircuit:true,
  }
  if(id.startsWith('@/'))return next(new URL('../'+id.slice(2)+'.ts',import.meta.url).href,ctx)
 }
 return next(id,ctx)
}})
const handlers=await Promise.all(routes.map(async url=>(await import(url)).GET)).finally(()=>hook.deregister())

for(const [index,name] of ['bank-statements','provider-settlements'].entries()){
 test(name+' abandons a signed register read when the request closes',async()=>{
  const controller=new AbortController()
  let release,started,accessSignal
  const awaitingFirstRead=new Promise(resolve=>{started=resolve})
  const hold=new Promise(resolve=>{release=resolve})
  const reads=[]
  function query(stage,data){
   const q={select:()=>q,order:()=>q,eq:()=>q,is:()=>q,in:()=>q,range:()=>q,retry(enabled){
    assert.equal(enabled,false);return q
   },abortSignal(signal){
    reads.push([stage,signal])
    started()
    return hold.then(()=>({data,count:Array.isArray(data)?data.length:null,error:null}))
   }}
   return q
  }
  const db={from:table=>query(table,[]),rpc:fn=>query(fn,true)}
  globalThis.__registerCancellationFixture={authorize:async signal=>{
   accessSignal=signal
   return {ok:true,db}
  }}
  const request=new Request('https://fixture.invalid/api/administration/'+name,{signal:controller.signal})
  try{
   const pending=handlers[index](request)
   await awaitingFirstRead
   controller.abort()
   release()
   const response=await pending
   assert.equal(response.status,503)
   assert.equal(response.headers.get('cache-control'),'private, no-store')
   assert.deepEqual(await response.json(),{error:index?'settlement_register_incomplete':'statement_or_invoice_data_unavailable'})
   assert.equal(accessSignal,request.signal)
   assert.equal(reads.length,5)
   assert.ok(reads.every(([,signal])=>signal===reads[0][1]&&signal.aborted))
  }finally{release();delete globalThis.__registerCancellationFixture}
 })
}
