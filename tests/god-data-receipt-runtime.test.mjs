import assert from 'node:assert/strict'
import {registerHooks} from 'node:module'
import test from 'node:test'

const url='https://crew.fixture.invalid/api/god/data'
const endpoint=new URL('../app/api/god/data/route.ts',import.meta.url).href
const slot=Symbol.for('upt.god-data.runtime')
const fake='data:text/javascript,'+encodeURIComponent(`
 export const authorizeStudio=request=>globalThis[Symbol.for('upt.god-data.runtime')](request)
 export const studioBody=request=>request.json()
 export const studioResponse=(data,status=200)=>Response.json(data,{status,headers:{'cache-control':'no-store'}})
 export class StudioError extends Error{constructor(message,status){super(message);this.status=status}}
 export const studioFailure=error=>studioResponse({error:error instanceof StudioError?error.message:'Fixture rejected'},error instanceof StudioError?error.status:401)
`)
const hook=registerHooks({resolve(id,ctx,next){
 if(ctx.parentURL===endpoint&&id==='@/lib/god-studio-server')return {url:fake,shortCircuit:true}
 if(ctx.parentURL===endpoint&&id.startsWith('@/'))return next(new URL('../'+id.slice(2)+'.ts',import.meta.url).href,ctx)
 return next(id,ctx)
}})
const route=await import(endpoint).finally(()=>hook.deregister())
const row={id:'fictional-1',label:'Briefing'}
const base={table:'fixture_events',operation:'update',key:{id:row.id},before:row,values:{label:'Updated'}}
const req=(body,signal)=>new Request(url,{method:'POST',body:JSON.stringify(body),signal})
function fixture(t,reply={data:{ok:true,row},error:null},authorized=true){
 const calls=[]
 globalThis[slot]=request=>{
  if(!authorized)throw Error()
  return {token:'synthetic-data-fixture',signal:request.signal,client:{rpc(name,args){
   calls.push([name,args])
   return {retry(value){assert.equal(value,false);return this},
    abortSignal(signal){assert.ok(signal instanceof AbortSignal);return typeof reply==='function'?reply(signal):Promise.resolve(reply)}}
  }}}
 }
 t.after(()=>delete globalThis[slot])
 t.mock.method(globalThis,'fetch',()=>assert.fail('data fixtures must never contact network'))
 return calls
}
for(const operation of ['insert','update','delete'])test('God Data confirms one real receipt for a synthetic '+operation,async t=>{
 const data={ok:true,row:operation==='delete'?null:row}
 const calls=fixture(t,{data,error:null})
 const res=await route.POST(req({...base,operation}))
 assert.equal(res.status,200)
 assert.equal(res.headers.get('cache-control'),'no-store')
 assert.deepEqual(await res.json(),data)
 assert.equal(calls.length,1)
 assert.equal(calls[0][0],'upt_god_data_mutate')
 assert.equal(calls[0][1].p_operation,operation)
 assert.equal(calls[0][1].p_table,base.table)
})
for(const [name,reply,operation='insert'] of [
 ['missing receipt',{data:null,error:null}],
 ['missing row on success',{data:{ok:true,row:null},error:null}],
 ['empty row on success',{data:{ok:true,row:{}},error:null}],
 ['wrong success flag',{data:{ok:'true',row},error:null}],
 ['wrong delete receipt',{data:{ok:true,row},error:null},'delete'],
 ['ambiguous transport error',{data:null,error:{code:'',message:'fixture unavailable'}}],
 ['thrown transport error',()=>{throw Error('fixture unavailable')}],
])test('God Data neither reports success nor submits again after '+name,async t=>{
 const calls=fixture(t,reply)
 const res=await route.POST(req({...base,operation}))
 assert.equal(res.status,503)
 assert.match((await res.json()).error,/niet bevestigd/)
 assert.equal(calls.length,1)
})
for(const [name,reply,code] of [
 ['conflict',{data:null,error:{code:'P0001',message:'Row changed; reload before saving'}},409],
 ['constraint',{data:null,error:{code:'23502',message:'fixture raw value'}},400],
 ['explicit invalid row',{data:null,error:{code:'P0001',message:'Values required'}},400],
])test('God Data separates a confirmed '+name+' from an unknown outcome',async t=>{
 const calls=fixture(t,reply)
 const res=await route.POST(req(base))
 assert.equal(res.status,code)
 assert.doesNotMatch((await res.json()).error,/fixture raw value|Values required/)
 assert.equal(calls.length,1)
})
test('God Data does not submit an invalid request or a missing authorized session',async t=>{
 const calls=fixture(t,undefined,false)
 assert.equal((await route.POST(req(base))).status,401)
 assert.deepEqual(calls,[])
})
test('God Data does not submit an unsupported operation',async t=>{
 const calls=fixture(t)
 assert.equal((await route.POST(req({...base,operation:'unknown'}))).status,400)
 assert.deepEqual(calls,[])
})
test('God Data cancels the one pending request after the browser disconnects',async t=>{
 const c=new AbortController()
 let started
 const reached=new Promise(resolve=>{started=resolve})
 const calls=fixture(t,signal=>new Promise(resolve=>{
  signal.addEventListener('abort',()=>resolve({data:null,error:{code:'',message:'aborted'}}))
  started()
 }))
 const pending=route.POST(req(base,c.signal))
 await reached
 c.abort()
 assert.equal((await pending).status,503)
 assert.equal(calls.length,1)
})
for(const [name,path,value,code,rpc] of [
 ['empty catalog','',[],200,'upt_god_data_catalog'],
 ['table rows','?table=fixture_events&offset=50',[row],200,'upt_god_data_rows'],
 ['unavailable catalog','',null,503,'upt_god_data_catalog'],
 ['invalid page offset','?table=fixture_events&offset=-1',[],400,null],
])test('God Data read distinguishes '+name,async t=>{
 const calls=fixture(t,{data:value,error:null})
 const res=await route.GET(new Request(url+path))
 assert.equal(res.status,code)
 if(code===200)assert.deepEqual(await res.json(),{data:value})
 assert.deepEqual(calls.map(([name])=>name),rpc?[rpc]:[])
 if(rpc==='upt_god_data_rows')assert.equal(calls[0][1].p_offset,50)
})
test('God Data does not report an empty catalogue if the response omits its status',async t=>{
 const calls=fixture(t,{data:[]})
 const res=await route.GET(new Request(url))
 assert.equal(res.status,503)
 assert.deepEqual(await res.json(),{error:'Gegevens konden niet worden geladen.'})
 assert.deepEqual(calls.map(([name])=>name),['upt_god_data_catalog'])
})
