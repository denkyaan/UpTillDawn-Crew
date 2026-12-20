import assert from 'node:assert/strict'
import test from 'node:test'
import {pendingShiftReviews,pendingShiftReviewPair} from '../lib/operations/pending-shift-review.ts'

const raw=Array.from({length:450},(_,i)=>({id:String(i)}))
const run=async(records,failAt)=>{
 const ranges=[]
 const result=await pendingShiftReviews(async(from,to)=>{
  ranges.push([from,to])
  return from===failAt?{data:null,error:new Error('fixture')}:{data:records.slice(from,to+1),error:null}
 })
 return {ranges,result}
}
test('reads subsequent signed pages and stops when the queue is complete',async()=>{
 const {ranges,result}=await run(raw.slice(0,104))
 assert.deepEqual(ranges,[[0,99],[100,199]])
 assert.equal(result.data.length,104)
 assert.equal(result.data.at(-1).id,'103')
 assert.equal(result.hasMore,false)
})
test('keeps bounded complete rows and exposes an explicit overflow signal',async()=>{
 const {ranges,result}=await run(raw)
 assert.deepEqual(ranges,[[0,99],[100,199],[200,299],[300,400]])
 assert.equal(result.data.length,400)
 assert.equal(result.hasMore,true)
 assert.equal((await run(raw.slice(0,400))).result.hasMore,false)
})
test('empty, exact-page and overflow queues preserve all confirmed rows without another read',async()=>{
 for(const size of [0,1,99,100,101,199,200,299,300,399,400,401]){
  const {ranges,result}=await run(raw.slice(0,size))
  const pages=Math.min(4,Math.floor(size/100)+1)
  assert.deepEqual(ranges,Array.from({length:pages},(_,i)=>[i*100,i===3?400:(i+1)*100-1]),'request ranges for '+size)
  assert.deepEqual(result,{data:raw.slice(0,Math.min(size,400)),unavailable:false,hasMore:size>400},'queue for '+size)
 }
})
test('later page errors do not claim a partial queue is complete',async()=>{
 const {result}=await run(raw,100)
 assert.deepEqual(result,{data:[],unavailable:true,hasMore:false})
})
test('a later transport rejection returns the same unavailable state without partial requests',async()=>{
 const ranges=[]
 const result=await pendingShiftReviews(async(from,to)=>{
  ranges.push([from,to])
  if(from===100)throw new Error('fixture lost its connection')
  return {data:raw.slice(from,to+1),error:null}
 })
 assert.deepEqual(ranges,[[0,99],[100,199]])
 assert.deepEqual(result,{data:[],unavailable:true,hasMore:false})
})
test('malformed, repeated or oversized pages do not appear complete',async()=>{
 for(const bad of [{},[null],[{id:''}],raw.slice(0,101),[{id:'0'}]]){
  const result=await pendingShiftReviews(async from=>({data:from===0?raw.slice(0,100):bad,error:null}))
  assert.deepEqual(result,{data:[],unavailable:true,hasMore:false})
 }
})
test('a stalled transport is cancelled once, even if it later reports a full page',async()=>{
 let cancel,finish
 const calls=[]
 const result=await pendingShiftReviews((from,to,signal)=>{
  calls.push([from,to])
  cancel=signal
  return new Promise(resolve=>{finish=resolve})
 },20)
 assert.equal(cancel.aborted,true)
 assert.deepEqual(result,{data:[],unavailable:true,hasMore:false})
 finish({data:raw.slice(0,100),error:null})
 await new Promise(resolve=>setImmediate(resolve))
 assert.deepEqual(calls,[[0,99]])
})

test('an incomplete arrival queue cancels an in-flight departure page and vice versa',async()=>{
 for(const bad of ['ins','outs']){
  const calls=[]
  let hold,waiting
  const stuck=new Promise(resolve=>{hold=resolve})
  const entered=new Promise(resolve=>{waiting=resolve})
  const ok=async(from,to,signal)=>{
   calls.push([from,to,signal])
   waiting()
   return stuck
  }
  const missing=async()=>{await entered;return {data:null,error:new Error('fixture incomplete')}}
  let result
  const run=pendingShiftReviewPair(bad==='ins'?missing:ok,bad==='outs'?missing:ok,1000).then(value=>{result=value})
  try{
   await entered
   await new Promise(resolve=>setImmediate(resolve))
   assert.ok(result,'unavailable queue must cancel its sibling immediately')
  }finally{if(!result)hold({data:[],error:null});await run}
  assert.deepEqual(result,[{data:[],unavailable:true,hasMore:false},{data:[],unavailable:true,hasMore:false}])
  assert.equal(calls[0][2].aborted,true)
  hold({data:raw.slice(0,100),error:null})
  await new Promise(resolve=>setImmediate(resolve))
  assert.deepEqual(calls.map(([from,to])=>[from,to]),[[0,99]])
 }
})
test('completed arrival and departure queues keep separate confirmed records',async()=>{
 const expected=[{id:'arrival'}],departure={id:'departure'}
 const queues=await pendingShiftReviewPair(async()=>({data:expected,error:null}),
  async()=>({data:[departure],error:null}),1000)
 assert.deepEqual(queues,[
  {data:expected,unavailable:false,hasMore:false},
  {data:[departure],unavailable:false,hasMore:false},
 ])
})

test('a page missing an explicit null error is unavailable, not an empty or complete queue',async()=>{
 for(const error of [undefined,false,0,'']){
  const offsets=[]
  const result=await pendingShiftReviews(async from=>{
   offsets.push(from)
   return from===0?{data:raw.slice(0,100),error:null}:{data:[],error}
  })
  assert.deepEqual(result,{data:[],unavailable:true,hasMore:false})
  assert.deepEqual(offsets,[0,100])
 }
})
