import assert from 'node:assert/strict'
import test from 'node:test'
import {pendingShiftReviews} from '../lib/operations/pending-shift-review.ts'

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
test('later page errors do not claim a partial queue is complete',async()=>{
 const {result}=await run(raw,100)
 assert.deepEqual(result,{data:[],unavailable:true,hasMore:false})
})
