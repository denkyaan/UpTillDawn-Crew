import assert from 'node:assert/strict'
import test from 'node:test'
import {readOverviewProgressively} from '../lib/administration/overview-reads.ts'

test('settled results are published without waiting on a slower read, preserving bounded concurrency', async()=>{
 const finance=Promise.withResolvers()
 const inventoryVisible=Promise.withResolvers()
 let running=0, peak=0
 const lazy=async(promise)=>{
  running++
  peak=Math.max(peak,running)
  try{return await promise}finally{running--}
 }
 const starts=work=>({then: (resolve,reject)=>lazy(work()).then(resolve,reject)})
 const progress=[]
 const final=readOverviewProgressively({
  finance:starts(()=>finance.promise),
  inventory:starts(()=>Promise.resolve({data:['fixture inventory'],error:null})),
  events:starts(()=>Promise.resolve({data:['fixture event'],error:null})),
 },2,(data,pending)=>{
  progress.push({data,pending})
  if(data.inventory)inventoryVisible.resolve()
 })
 try{
  await inventoryVisible.promise
  assert.equal(peak,2)
  assert.deepEqual(progress[0].data,{inventory:{data:['fixture inventory'],error:null}})
  assert.deepEqual([...progress[0].pending],['finance','events'])
 }finally{finance.resolve({data:null,error:true})}
 assert.deepEqual(await final,{
  finance:{data:null,error:true},inventory:{data:['fixture inventory'],error:null},events:{data:['fixture event'],error:null},
 })
 assert.deepEqual(Object.keys(progress[0].data),['inventory'],'published results remain immutable')
 assert.deepEqual([...progress[0].pending],['finance','events'])
})
