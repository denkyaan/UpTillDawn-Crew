import test from 'node:test'
import assert from 'node:assert/strict'
import {readProviderTransactionSnapshot} from '../lib/administration/provider-transaction-snapshot.ts'

const rowId=i=>'11111111-2222-4333-8444-'+i.toString(16).padStart(12,'0')

function fixture(size, transforms={}){
 const ranges=[]
 const order=[]
 const rows=Array.from({length:size},(_,i)=>({id:rowId(size-i),occurred_at:'2026-12-20T12:00:00Z'}))
 return {ranges,order,rows,db:{from(table){
  assert.equal(table,'admin_provider_transactions')
  return {select(fields,opts){
   assert.match(fields,/^id,event_id,/)
   assert.deepEqual(opts,{count:'exact'})
   return {order(column,{ascending}){
    order.push([column,ascending])
    return this
   },async range(start,end){
    ranges.push([start,end])
    const page={data:rows.slice(start,end+1),count:size,error:null}
    return transforms[start]?.(page)??page
   }}
  }}
 }}}
}
for(const size of [0,1,499,500,501,1001,5000])test(`returns the full snapshot of ${size} rows`,async()=>{
 const {db,ranges,order,rows}=fixture(size)
 assert.deepEqual(await readProviderTransactionSnapshot(db),rows)
 assert.deepEqual(ranges,Array.from({length:Math.max(1,Math.ceil(size/500))},(_,i)=>[i*500,i*500+499]))
 assert.deepEqual(order,Array.from({length:ranges.length},()=>[['occurred_at',false],['id',false]]).flat())
})
test('refuses oversized or incomplete snapshots, duplicates and a drifting count',async()=>{
 assert.equal(await readProviderTransactionSnapshot(fixture(5001).db),null)
 for(const modify of [
  p=>({...p,count:null}),
  p=>({...p,count:p.count+1}),
  p=>({...p,count:p.count-1}),
  p=>({...p,data:p.data.slice(1)}),
  p=>({...p,data:[{id:rowId(501)}]}),
  p=>({...p,data:[{id:null}]}),
  p=>({...p,error:new Error('unavailable')}),
  ()=>{throw new Error('unavailable')}
 ])assert.equal(await readProviderTransactionSnapshot(fixture(501,{500:modify}).db),null)
})

test('disconnected provider transaction reader does not initiate a snapshot query',async()=>{
 const request=new AbortController()
 request.abort()
 let calls=0
 const {db}=fixture(1)
 const from=db.from
 db.from=(...args)=>{calls++;return from(...args)}
 assert.equal(await readProviderTransactionSnapshot(db,{signal:request.signal}),null)
 assert.equal(calls,0)
})

test('snapshot deadline aborts its pending signed page, never starting another page on a late response',async()=>{
 const offsets=[]
 let active,finish
 const db={from(){
  const q={select:()=>q,order:()=>q,range(offset){
   offsets.push(offset)
   return {retry(enabled){assert.equal(enabled,false);return this},abortSignal(signal){
    active=signal
    return new Promise(resolve=>{finish=resolve})
   }}
  }}
  return q
 }}
 assert.equal(await readProviderTransactionSnapshot(db,{timeoutMs:25}),null)
 assert.equal(active.aborted,true)
 finish({data:Array.from({length:500},(_,id)=>({id:rowId(id)})),count:501,error:null})
 await new Promise(resolve=>setImmediate(resolve))
 assert.deepEqual(offsets,[0])
})

test('malformed first-page receipts and case-equivalent identifiers stop further reads',async()=>{
 for(const data of [
  rows=>[{id:''},...rows.slice(1)],
  rows=>[{id:'missing-uuid'},...rows.slice(1)],
  rows=>[rows[0],{id:rows[0].id.toUpperCase()},...rows.slice(2)],
  ()=>({length:500,*[Symbol.iterator](){assert.fail('non-array receipt must not be iterated')}}),
 ]){
  const {db,ranges}=fixture(501,{0:page=>({...page,data:data(page.data)})})
  assert.equal(await readProviderTransactionSnapshot(db),null)
  assert.deepEqual(ranges,[[0,499]],'no signed read follows an invalid receipt')
 }
})

test('same-count, unique rows cannot move forward across the provider page boundary',async()=>{
 for(const patch of [
  {occurred_at:'2026-12-20T12:00:00.000001Z'},
  {id:rowId(99999),occurred_at:'2026-12-20T13:00:00+01:00'},
 ]){
  const {db,ranges}=fixture(1001,{500:page=>({...page,data:[{...page.data[0],...patch},...page.data.slice(1)]})})
  assert.equal(await readProviderTransactionSnapshot(db),null)
  assert.deepEqual(ranges,[[0,499],[500,999]])
 }
})
test('provider snapshot preserves microsecond ordering across equivalent timezone offsets',async()=>{
 const {db,rows}=fixture(501)
 rows[499].occurred_at='2026-12-20T13:00:00.000000+01:00'
 rows[500].occurred_at='2026-12-20T11:59:59.999999Z'
 rows[500].id=rowId(99999)
 assert.deepEqual(await readProviderTransactionSnapshot(db),rows)
})
