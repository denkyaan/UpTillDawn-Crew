import test from 'node:test'
import assert from 'node:assert/strict'
import {confirmedRouteLists,hasText,maybeText,record} from '../lib/administration/confirmed-route-list.ts'

const rows=[{id:'one',name:null},{id:'two',name:'Two'}]
const valid=row=>hasText(row.id)&&maybeText(row.name)
const req=(data,count=null,error=null)=>({abortSignal:async()=>({data,count,error})})

test('an authoritative empty page differs from missing or malformed data',async()=>{
 const read=confirmedRouteLists(1000)
 assert.deepEqual(await read(req([],0),valid,{countOffset:0}),{data:[],count:0,error:false})
 for(const value of [null,{},'no data',[null],[[]],[{id:'  ',name:null}],[{id:'one',name:2}]]){
  assert.deepEqual(await read(req(value,0),valid,{countOffset:0}),{data:[],count:null,error:true})
 }
 assert.equal((await read(req([],0,Error('unavailable')),valid)).error,true)
 assert.equal(record(Object.create(null)),true)
})
test('exact pagination rejects counts inconsistent with the observed page',async()=>{
 const read=confirmedRouteLists(1000)
 for(const count of [null,-1,0,1,1.25,Infinity]){
  assert.equal((await read(req(rows,count),valid,{countOffset:0})).error,true)
 }
 assert.equal((await read(req([],101),valid,{countOffset:100,pageSize:50})).error,true)
 assert.equal((await read(req(rows,102),valid,{countOffset:100,pageSize:50})).error,false)
 assert.equal((await read(req([],91),valid,{countOffset:100,pageSize:50})).error,false)
 assert.equal((await read(req(rows,3),valid,{countOffset:0,complete:true})).error,true)
 assert.equal((await read(req(rows,2),valid,{countOffset:0,complete:true})).error,false)
 assert.equal((await read(req(rows),valid)).error,false)
})
test('timeouts abort the read and an exhausted allowance does not send follow-up reads',async()=>{
 let time=0, signal
 const read=confirmedRouteLists(10,()=>time)
 const held={abortSignal:(s)=>{signal=s;return new Promise(()=>{})}}
 assert.equal((await read(held,valid)).error,true)
 assert.equal(signal.aborted,true)
 time=10
 let sent=0
 assert.equal((await read({abortSignal:()=>{sent++}},valid)).error,true)
 assert.equal(sent,0)
})
