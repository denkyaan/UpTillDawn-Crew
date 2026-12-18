import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {boundedQueries} from '../lib/administration/bounded-queries.ts'
import {boundedQueryObservations} from '../lib/admin-dashboard-query-observations.ts'
const source=readFileSync('app/(app)/admin/page.tsx','utf8')

test('Admin thirteen concurrent reads have one deadline and a four-request cap',()=>{
 assert.match(source,/const adminOverviewSignal=browserTimeoutSignal\(15_000\)/)
 assert.match(source,/const observed=await boundedQueryObservations\(\[/)
 const batch=source.slice(source.indexOf('const observed=await boundedQueryObservations(['),source.indexOf('],4,adminOverviewSignal)'))
 assert.equal((batch.match(/\.abortSignal\(adminOverviewSignal\)/g)||[]).length,13)
 assert.match(source,/\],4,adminOverviewSignal\)/)
 assert.match(source,/const \[approvedRead,historyRead,breakRead\]=await Promise\.all\(\[/)
})
test('Bounded lazy reads preserve ordered values and failure propagation',async()=>{
 let active=0,peak=0
 const queries=Array.from({length:13},(_,i)=>({then(resolve){
  active++;peak=Math.max(peak,active)
  setTimeout(()=>{active--;resolve({index:i})},3)
 }}))
 const rows=await boundedQueries(queries,4)
 assert.equal(peak,4)
 assert.equal(active,0)
 assert.deepEqual(rows.map(r=>r.index),Array.from({length:13},(_,i)=>i))
 await assert.rejects(()=>boundedQueries([Promise.reject(new Error('read denied'))],2),/read denied/)
 await assert.rejects(()=>boundedQueries(queries,0),/positive integer/)
})
test('Admin never shows a fabricated zero or empty incident state on failed sources',()=>{
 assert.ok(source.includes('value===null?"—":value'))
 for(const label of ['Actieve evenementen','Aan het werk','Open help oproepen','Nieuwe accountgoedkeuringen','Goedgekeurd personeel']){
  const row=source.split('\n').find(line=>line.includes('label="'+label+'"'))
  assert.ok(row&&row.includes('.error?null:'),label)
 }
 assert.match(source,/incidents\.error\?<p role="status"/)
 assert.match(source,/runningShiftsUnavailable\?<p role="status"/)
})

test('A stalled overview returns its confirmed siblings and never starts queued work after abort',async()=>{
 const deadline=new AbortController()
 const started=[]
 let release=()=>{}
 const queries=Array.from({length:6},(_,index)=>({then(resolve,reject){
  started.push(index)
  if(index===0)resolve({data:[{id:'confirmed'}],error:null})
  if(index===1)reject(new Error('unavailable'))
  if(index===2)release=()=>resolve({data:[{id:'too late'}],error:null})
  if(index===4)deadline.abort()
 }}))
 const output=await boundedQueryObservations(queries,3,deadline.signal)
 assert.deepEqual(started,[0,1,2,3,4])
 assert.deepEqual(output,[{data:[{id:'confirmed'}],error:null},undefined,undefined,undefined,undefined,undefined])
 release()
 await new Promise(resolve=>setImmediate(resolve))
 assert.deepEqual(started,[0,1,2,3,4])
 assert.equal(output[2],undefined)
})

test('Overview handles an already cancelled request and a ready batch without leaking the abort listener',async()=>{
 const controller=new AbortController()
 const signal=controller.signal
 const {getEventListeners}=await import('node:events')
 const observations=await boundedQueryObservations([
  Promise.resolve('first'),Promise.resolve(null),Promise.resolve('last'),
 ],2,signal)
 assert.deepEqual(observations,['first',null,'last'])
 assert.equal(getEventListeners(signal,'abort').length,0)
 assert.deepEqual(await boundedQueryObservations([],2,signal),[])
 controller.abort()
 assert.deepEqual(await boundedQueryObservations([{then(){assert.fail('cancelled query started')}}],1,signal),[undefined])
 await assert.rejects(boundedQueryObservations([],1.5,signal),/positive integer/)
})
