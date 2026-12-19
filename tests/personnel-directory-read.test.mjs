import test from 'node:test'
import assert from 'node:assert/strict'
import {loadPersonnelDirectoryPhotos,readPersonnelDirectory} from '../lib/crew/personnel-directory-read.ts'
import {readPersonnelRolePages,readPersonnelRoleSnapshots} from '../lib/crew/personnel-approval-role-read.ts'

test('one stalled personnel read is unavailable while completed reads remain usable',async t=>{
 const set=globalThis.setTimeout
 t.mock.method(globalThis,'setTimeout',(fn,ms,...args)=>set(fn,ms===6500?12:ms,...args))
 let attempts=0, signal
 const slow=readPersonnelDirectory(stop=>{
  attempts++;signal=stop
  return new Promise(()=>{})
 })
 const ok=readPersonnelDirectory(async()=>({data:[{id:'staff-fixture'}],error:null}))
 const rejection=readPersonnelDirectory(async()=>{throw new Error('fixture disconnect')})
 assert.deepEqual(await Promise.all([slow,ok,rejection]),[
  {data:null,error:true},{data:[{id:'staff-fixture'}],error:null},{data:null,error:true},
 ])
 assert.equal(attempts,1)
 assert.equal(signal.aborted,true)
})

test('personal photos use only private requested paths and can never hold up the directory',async t=>{
 const rows=Array.from({length:101},(_,i)=>({id:'person-'+i,profile_photo_url:'fixture/'+i+'.png'}))
 assert.deepEqual(await loadPersonnelDirectoryPhotos(rows.slice(0,1),async(paths,ttl)=>{
  assert.deepEqual(paths,['fixture/0.png']);assert.equal(ttl,300)
  return {error:null,data:[
   {path:'elsewhere',signedUrl:'/ignored',error:null},
   {path:'fixture/0.png',signedUrl:'/safe',error:null},
  ]}
 }),{'person-0':'/safe'})
 const set=globalThis.setTimeout
 t.mock.method(globalThis,'setTimeout',(fn,ms,...args)=>set(fn,ms===1200?12:ms,...args))
 let started=0,done
 const result=await loadPersonnelDirectoryPhotos(rows,(paths,ttl)=>{
  started++;assert.equal(paths.length,100);assert.equal(ttl,300)
  return new Promise(resolve=>{done=resolve})
 })
 assert.deepEqual(result,{})
 done({data:[],error:null})
 await Promise.resolve()
 assert.equal(started,1)
})

test('approvals wait for a complete role snapshot and reject missing or conflicting rows',async ()=>{
 const rows=Array.from({length:501},(_,id)=>({id:String(id)}))
 const load=(signal,read)=>readPersonnelRolePages(signal,read,row=>row.id)
 const snapshot=await readPersonnelRoleSnapshots(signal=>Promise.all([
  load(signal,async(from,to)=>({data:rows.slice(from,to+1),count:501,error:null})),
  load(signal,async()=>({data:[],count:0,error:null})),
 ]))
 assert.deepEqual(snapshot,[rows,[]])
 for(const response of [{data:null,count:0,error:null},{data:[],count:1,error:null},
  {data:[rows[0],rows[0]],count:2,error:null}]){
  assert.equal(await readPersonnelRoleSnapshots(signal=>load(signal,async()=>response)),null)
 }
})

test('approvals abort a sibling read after a failed role lookup and ignore a late next page',async t=>{
 const set=globalThis.setTimeout
 t.mock.method(globalThis,'setTimeout',(fn,ms,...args)=>set(fn,ms===6500?12:ms,...args))
 const rows=Array.from({length:500},(_,id)=>({id:String(id)}))
 let late,stop,calls=0
 const held=readPersonnelRoleSnapshots(signal=>{
  stop=signal
  return readPersonnelRolePages(signal,()=>{calls++;return new Promise(resolve=>{late=resolve})},row=>row.id)
 })
 assert.equal(await held,null)
 assert.equal(stop.aborted,true)
 late({data:rows,count:501,error:null})
 await Promise.resolve()
 assert.equal(calls,1)
 let sibling
 assert.equal(await readPersonnelRoleSnapshots(signal=>Promise.all([
  readPersonnelRolePages(signal,async()=>({data:[],count:1,error:null}),row=>row.id),
  new Promise(()=>{sibling=signal}),
 ])),null)
 assert.equal(sibling.aborted,true)
})
