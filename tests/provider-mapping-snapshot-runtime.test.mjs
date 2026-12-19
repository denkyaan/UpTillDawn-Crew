import test from 'node:test'
import assert from 'node:assert/strict'
import {readProviderMappingSnapshot} from '../lib/administration/provider-mapping-snapshot.ts'

const rows=Array.from({length:201},(_,i)=>({
 id:'00000000-0000-4000-8000-'+String(i+1).padStart(12,'0'),
 provider:'eventpay',
 external_event_id:'fictional-'+(i+1),
 event_id:'00000000-0000-4000-8000-000000000250',
 enabled:false,
 created_at:'2026-01-01T10:00:00Z',
}))
function snapshot(load){
 const ranges=[],signals=[]
 const db={from(table){
  assert.equal(table,'admin_provider_event_mappings')
  return {select(fields,options){
   assert.equal(fields,'id,provider,external_event_id,event_id,enabled,created_at')
   assert.deepEqual(options,{count:'exact'})
   let order=[]
   const query={order(column,value){assert.deepEqual(value,{ascending:false});order.push(column);return query},range(from,to){
    assert.deepEqual(order,['created_at','id']);order=[]
    ranges.push([from,to])
    return {retry(enabled){assert.equal(enabled,false);return this},abortSignal(signal){
     signals.push(signal);return load(from,signal)
    }}
   }}
   return query
  }}
 }}
 return {db,ranges,signals}
}
test('pagination does not return a partial event mapping if the next signed page fails',async()=>{
 const good={data:rows.slice(0,200),error:null,count:rows.length}
 const complete=snapshot(async from=>from===0?good:{data:rows.slice(200),error:null,count:rows.length})
 assert.deepEqual(await readProviderMappingSnapshot(complete.db),rows)
 assert.deepEqual(complete.ranges,[[0,199],[200,399]])
 const interrupted=snapshot(async from=>{if(from===0)return good;throw Error('fixture transport disconnected')})
 assert.equal(await readProviderMappingSnapshot(interrupted.db),null)
 assert.deepEqual(interrupted.ranges,complete.ranges)
 assert.equal(interrupted.signals[0],interrupted.signals[1])
})

test('mapping pagination handles the empty, exact limit and oversized receipts without extra queries',async()=>{
 for(const size of [0,200,2000,2001]){
  const expected=Array.from({length:Math.min(size,2000)},(_,i)=>({
   ...rows[0],id:'00000000-0000-4000-8000-'+String(i+1).padStart(12,'0'),
   external_event_id:'fictional-'+(i+1),
  }))
  const fixture=snapshot(async from=>({data:expected.slice(from,from+200),count:size,error:null}))
  assert.deepEqual(await readProviderMappingSnapshot(fixture.db),size>2000?null:expected)
  const pages=size>2000?1:Math.max(1,Math.ceil(size/200))
  assert.deepEqual(fixture.ranges,Array.from({length:pages},(_,i)=>[i*200,i*200+199]))
 }
})
