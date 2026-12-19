import test from 'node:test'
import assert from 'node:assert/strict'
import {loadPersonnelDirectoryPhotos,readPersonnelDirectory,readPersonnelDirectoryPages,readPersonnelProfilePages} from '../lib/crew/personnel-directory-read.ts'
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

test('directory returns complete counted pages, never a partial or unowned result',async()=>{
 const rows=Array.from({length:501},(_,i)=>({id:String(i),user_id:'fixture-user'}))
 const calls=[]
 const complete=await readPersonnelDirectoryPages(async(from,to,signal)=>{
  calls.push([from,to]);assert.equal(signal.aborted,false)
  return {data:rows.slice(from,to+1),count:501,error:null}
 })
 assert.deepEqual(complete,{data:rows,error:null})
 assert.deepEqual(calls,[[0,499],[500,999]])
 for(const last of [[],[{id:'500',user_id:''}],[rows[0]]]){
  const rejected=await readPersonnelDirectoryPages(async from=>({data:from===0?rows.slice(0,500):last,count:501,error:null}))
  assert.deepEqual(rejected,{data:null,error:true})
 }
})

test('directory deadline discards late first page without requesting a second page',async t=>{
 const set=globalThis.setTimeout
 t.mock.method(globalThis,'setTimeout',(fn,ms,...args)=>set(fn,ms===6500?12:ms,...args))
 let late,stop,calls=0
 const pending=readPersonnelDirectoryPages((from,to,signal)=>{
  calls++;stop=signal;assert.deepEqual([from,to],[0,499])
  return new Promise(resolve=>{late=resolve})
 })
 assert.deepEqual(await pending,{data:null,error:true})
 assert.equal(stop.aborted,true)
 late({data:Array.from({length:500},(_,id)=>({id:String(id),user_id:'fixture-user'})),count:501,error:null})
 await Promise.resolve()
 await Promise.resolve()
 assert.equal(calls,1)
})

test('crew profile pages do not drop the last visible account or accept an unnamed identity',async()=>{
 const profiles=Array.from({length:501},(_,n)=>({id:String(n),full_name:n===500?'Fixture profile':null}))
 const requests=[]
 const result=await readPersonnelProfilePages(async(from,to)=>{
  requests.push([from,to]);return {data:profiles.slice(from,to+1),count:501,error:null}
 })
 assert.deepEqual(result,{data:profiles,error:null})
 assert.deepEqual(requests,[[0,499],[500,999]])
 for(const bad of [{id:''},null,{id:'0'}]){
  assert.deepEqual(await readPersonnelProfilePages(async(from)=>({data:from===0?profiles.slice(0,500):[bad],count:501,error:null})),{data:null,error:true})
 }
})
