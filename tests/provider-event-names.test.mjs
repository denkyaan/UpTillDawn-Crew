import test from 'node:test'
import assert from 'node:assert/strict'
import {providerEventNameKey,readProviderEventNames} from '../lib/administration/provider-event-names.ts'

const id=n=>'73000000-0000-4000-8000-'+String(n).padStart(12,'0')

test('mapped and reported events share one stable read key without accepting other selectors',async()=>{
 assert.equal(providerEventNameKey([id(2),'bad input',id(1),id(2)]),id(1)+','+id(2))
 let reads=0
 const unexpected=async()=>{reads++;return {data:[],error:null}}
 assert.deepEqual(await readProviderEventNames('',unexpected),new Map())
 for(const key of ['bad selector',id(1)+','+id(1),id(2)+','+id(1)])
  await assert.rejects(readProviderEventNames(key,unexpected),/Invalid event name scope/)
 assert.equal(reads,0)
})
test('visible older event names are read in capped batches with two concurrent requests',async()=>{
 const ids=Array.from({length:130},(_,i)=>id(i))
 let active=0,peak=0
 const chunks=[]
 const result=await readProviderEventNames(providerEventNameKey(ids),async subset=>{
  chunks.push(subset);active++;peak=Math.max(active,peak)
  await Promise.resolve()
  const data=subset.filter(entry=>entry!==id(129)).map(entry=>({id:entry,name:'Event '+entry.slice(-3)}))
  active--
  return {data,error:null}
 })
 assert.equal(peak,2)
 assert.deepEqual(chunks.map(part=>part.length),[64,64,2])
 assert.deepEqual(chunks.flat(),ids)
 assert.equal(result.size,129)
 assert.equal(result.get(id(128)),'Event 128')
 assert.equal(result.has(id(129)),false,'an unavailable signed event remains unknown')
})
test('mapped label reads stop on incomplete responses, duplicate or wrong event rows',async()=>{
 for(const data of [[{id:id(2),name:'Other project'}],[{id:id(1),name:''}],
  [{id:id(1),name:'First'},{id:id(1),name:'Second'}]]){
  await assert.rejects(readProviderEventNames(id(1),async()=>({data,error:null})),/Unconfirmed event names/)
 }
 await assert.rejects(readProviderEventNames(id(1),async()=>({data:null,error:new Error('offline')})),/Event names unavailable/)
})
