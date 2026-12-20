import test from 'node:test'
import assert from 'node:assert/strict'
import {nativeCatalogSyncResponse} from '../src/api/native-workplace-catalog-sync.ts'

const id=n=>'11111111-2222-4333-8444-'+String(n).padStart(12,'0')
const ok={data:{workplaces:2,items:3},error:null}
const fixture=(loaded,planned=()=>Promise.resolve(ok))=>{
 const calls=[]
 const query={select(fields,options){
  assert.equal(fields,'id');assert.deepEqual(options,{count:'exact'});return query
 },neq(column,value){
  assert.deepEqual([column,value],['status','archived']);return query
 },gte(column,value){
  assert.equal(column,'end_at');assert.equal(new Date(value).toISOString(),value)
  return read(loaded)
 }}
 function read(response){
  return {
   retry(enabled){assert.equal(enabled,false);return this},
   abortSignal(signal){assert.ok(signal instanceof AbortSignal);return Promise.resolve(response)},
  }
 }
 return {
  calls,db:{from(table){assert.equal(table,'events');return query},
   rpc(procedure,args){
    assert.equal(procedure,'upt_sync_workplace_catalog_to_event','follow-up must not repeat the catalog write')
    calls.push(args.p_event)
    return {
     retry(enabled){assert.equal(enabled,false);return this},
     abortSignal(signal){assert.ok(signal instanceof AbortSignal);return planned(args.p_event,signal)},
    }
   },
  },
 }
}
async function check(response,notice){
 assert.equal(response.status,200)
 assert.equal(response.headers.get('cache-control'),'private, no-store')
 assert.deepEqual(await response.json(),{value:['undefined'],refresh:true})
 const cookie=response.headers.get('set-cookie')
 if(notice)assert.match(cookie,new RegExp('^upt-save-success='+notice+';'))
 else assert.equal(cookie,null)
}

test('complete workplace sync distinguishes an automatic follow-up from a requested retry, including an empty calendar',async()=>{
 for(const data of [[],[{id:id(1)},{id:id(2)}]])for(const retry of [false,true]){
  const {db,calls}=fixture({data,error:null,count:data.length})
  await check(await nativeCatalogSyncResponse(db,retry),retry?'catalog_synced':null)
  assert.deepEqual(calls,data.map(row=>row.id))
 }
})

test('incomplete future schedule reports a partial sync, while duplicate or blank events never duplicate a stock update',async()=>{
 for(const response of [
  {data:[{id:id(1)},{id:id(2)}],error:null,count:3},
  {data:[{id:id(1)},{id:id(1)},null,{id:id(2)}],error:null,count:4},
 ]){
  const {db,calls}=fixture(response)
  await check(await nativeCatalogSyncResponse(db,true),'catalog_sync_incomplete')
  assert.deepEqual(calls,[id(1),id(2)])
 }
 const {db,calls}=fixture({data:[{id:id(1)}],error:{message:'unconfirmed calendar'},count:1})
 await check(await nativeCatalogSyncResponse(db,true),'catalog_sync_incomplete')
 assert.deepEqual(calls,[])
})

test('catalog follow-up bounds simultaneous event writes and continues after one unavailable event',async()=>{
 const events=[1,2,3,4,5].map(n=>({id:id(n)}))
 const pool=new Map()
 const {db,calls}=fixture({data:events,error:null,count:events.length},(event,signal)=>{
  const reply=Promise.withResolvers()
  pool.set(event,{reply,signal})
  return reply.promise
 })
 const result=nativeCatalogSyncResponse(db,true)
 const nextTurn=()=>new Promise(resolve=>setImmediate(resolve))
 await nextTurn()
 try{
  assert.deepEqual(calls,[id(1),id(2),id(3)])
  pool.get(id(1)).reply.reject(Error('fixture event temporarily unavailable'))
  await nextTurn()
  assert.deepEqual(calls,[id(1),id(2),id(3),id(4)])
  pool.get(id(2)).reply.resolve(ok)
  await nextTurn()
  assert.deepEqual(calls,[id(1),id(2),id(3),id(4),id(5)])
  for(const entry of pool.values())entry.reply.resolve(ok)
  await check(await result,'catalog_sync_incomplete')
 }finally{for(const entry of pool.values())entry.reply.resolve(ok)}
})

test('leaving during catalog synchronization prevents remaining events from starting or an interrupted write from reporting success',async()=>{
 const events=[1,2,3,4,5].map(n=>({id:id(n)}))
 const pool=new Map(),controller=new AbortController()
 const {db,calls}=fixture({data:events,error:null,count:events.length},(event,signal)=>{
  const reply=Promise.withResolvers()
  pool.set(event,{reply,signal})
  return reply.promise
 })
 const result=nativeCatalogSyncResponse(db,true,controller.signal)
 await new Promise(resolve=>setImmediate(resolve))
 try{
  assert.deepEqual(calls,[id(1),id(2),id(3)])
  controller.abort()
  await check(await result,'catalog_sync_incomplete')
  assert.ok([...pool.values()].every(entry=>entry.signal.aborted))
 }finally{controller.abort();for(const entry of pool.values())entry.reply.resolve(ok)}
 await new Promise(resolve=>setImmediate(resolve))
 assert.deepEqual(calls,[id(1),id(2),id(3)])
})
