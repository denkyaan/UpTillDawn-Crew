import {test} from 'node:test'
import assert from 'node:assert/strict'
import {summarizeTimesheetDriving as summarize} from '../lib/crew/timesheet-driving-totals.ts'
import {readCompleteRowPages} from '../lib/complete-row-pages.ts'

const t=n=>new Date(n*1000).toISOString()
const work=(id='w1',start=10,end=100)=>({id,event_id:'event',user_id:'driver',started_at:t(start),ended_at:end===null?null:t(end)})
const drive=(id='d1',parent='w1',start=20,end=40,km=0)=>({...work(id,start,end),work_session_id:parent,actual_km:km})
const compute=(w,d)=>summarize(w,d,'event',['driver'],110000)

test('driving totals use complete work time and distinguish known zero kilometers from missing measurement',()=>{
 assert.deepEqual(compute([work(),work('w2',100,null)],[drive(),drive('d2','w1',50,52,1.25),drive('d3','w1',55,65,null),drive('d4','w2',105,null,null)]),[
  {userId:'driver',eventSeconds:63,drivingSeconds:37,recordedKmCents:125,unmeasured:1,rides:4}
 ])
 assert.deepEqual(compute([work()],[]),[])
})

test('inconsistent work and driving sources cannot produce a total',()=>{
 for(const bad of [
  {...drive(),event_id:'other'},{...drive(),user_id:'different'},{...drive(),actual_km:-1},{...drive(),actual_km:'12'},
  drive('d1','unknown'),drive('d1','w1',5,30),drive('d1','w1',20,101),drive('d1','w1',40,20),
  drive('d1','w1',50,null),{...drive(),ended_at:'invalid'},
 ])assert.equal(compute([work()],[bad]),null)
 assert.equal(compute([work()],[drive(),drive('d2','w1',35,50)]),null)
 assert.equal(compute([work('w2')],[drive()]),null)
})

test('complete driving reads page past the server limit and reject a trimmed or shifting result',async()=>{
 const source=Array.from({length:1001},(_,id)=>({id:String(id)})), requests=[]
 const complete=await readCompleteRowPages(async(from,to)=>{requests.push([from,to]);return {data:source.slice(from,to+1),count:source.length,error:null}},row=>row.id)
 assert.equal(complete.length,1001)
 assert.deepEqual(requests,[[0,499],[500,999],[1000,1499]])
 await assert.rejects(readCompleteRowPages(async(from,to)=>({data:source.slice(from,to+1),count:source.length+(from>0?1:0),error:null}),row=>row.id),/rows_unavailable/)
})

test('the counted reader ignores even a valid late page and never schedules another query after cancellation',async()=>{
 for(const size of [1,501]){
  const controller=new AbortController(),pending=Promise.withResolvers(),entered=Promise.withResolvers(),calls=[]
  const run=readCompleteRowPages((from,to)=>{
   calls.push([from,to]);entered.resolve();return pending.promise
  },row=>row.id,'observation_unavailable',controller.signal)
  const rejected=assert.rejects(run,/observation_unavailable/)
  await entered.promise
  controller.abort()
  pending.resolve({error:null,count:size,data:Array.from({length:Math.min(size,500)},(_,i)=>({id:String(i)}))})
  await rejected
  assert.deepEqual(calls,[[0,499]])
 }
 const controller=new AbortController()
 controller.abort()
 await assert.rejects(readCompleteRowPages(()=>{assert.fail('an already-aborted read must not start')},row=>row.id,'observation_unavailable',controller.signal),/observation_unavailable/)
})

test('counted reads make precisely the required number of calls at empty and limit boundaries',async()=>{
 for(const size of [0,500,15000,15001]){
  const calls=[]
  const rows=Array.from({length:Math.min(size,15000)},(_,i)=>({id:String(i)}))
  const run=readCompleteRowPages(async(from,to)=>{
   calls.push([from,to])
   return {data:rows.slice(from,to+1),count:size,error:null}
  },row=>row.id)
  if(size>15000)await assert.rejects(run,/rows_unavailable/)
  else assert.deepEqual(await run,rows)
  assert.deepEqual(calls,Array.from({length:size>15000?1:Math.max(1,Math.ceil(size/500))},(_,i)=>[i*500,i*500+499]))
 }
})

test('counted reads reject a repeated identity across pages without returning a partial total',async()=>{
 const offsets=[]
 await assert.rejects(readCompleteRowPages(async from=>{
  offsets.push(from)
  return {data:Array.from({length:500},(_,i)=>({id:String(i)})),count:1500,error:null}
 },row=>row.id),/rows_unavailable/)
 assert.deepEqual(offsets,[0,500])
})

test('a same-second driving marker sorts before the measured interval independent of row order',()=>{
 const measured=drive('measured','w1',20,35,3.25)
 const marker=drive('stop-start','w1',20,20,null)
 for(const rows of [[measured,marker],[marker,measured]]){
  assert.deepEqual(compute([work()],rows),[
   {userId:'driver',eventSeconds:75,drivingSeconds:15,recordedKmCents:325,unmeasured:1,rides:2},
  ])
 }
})

test('a driving list without its selected parent page must not report zero hours',()=>{
 assert.equal(compute([], [drive()]),null)
 assert.equal(compute([{...work(),started_at:null}], []),null)
 const recovered=compute([work()],[drive()])
 assert.equal(recovered[0].drivingSeconds,20)
 assert.equal(recovered[0].eventSeconds,70)
})

test('driver hours refuse rolled-over calendar values, repeated rides and overlapping work sessions',()=>{
 const badWork={...work(),started_at:'2025-02-29T20:00:00Z',ended_at:'2025-03-01T22:00:00Z'}
 const validWork={...work(),started_at:'2025-03-01T20:00:00Z',ended_at:'2025-03-01T22:00:00Z'}
 const measured={...drive(),started_at:'2025-03-01T20:15:00Z',ended_at:'2025-03-01T20:30:00Z'}
 assert.equal(compute([badWork],[measured]),null)
 assert.equal(compute([validWork],[{...measured,started_at:'2025-02-29T20:15:00Z'}]),null)
 assert.equal(compute([work()],[drive('repeat','w1',25,25,2),drive('repeat','w1',25,25,2)]),null)
 assert.equal(compute([work(),work('second',30,90)],[drive()]),null)
})

test('rides differing by sub-millisecond timing must still be contained and non-overlapping',()=>{
 const within={...work(),started_at:'2026-12-01T20:00:00.000500Z',ended_at:'2026-12-01T21:00:00.000900Z'}
 const one={...drive(),started_at:'2026-12-01T21:00:00.000600+01:00',ended_at:'2026-12-01T20:30:00.000600Z'}
 const next={...drive('next'),started_at:'2026-12-01T20:30:00.000600Z',ended_at:'2026-12-01T21:00:00.000900Z'}
 assert.equal(compute([within],[{...one,started_at:'2026-12-01T20:00:00.000499Z'}]),null)
 assert.equal(compute([within],[one,{...next,started_at:'2026-12-01T20:30:00.000599Z'}]),null)
 const [result]=compute([within],[next,one])
 assert.equal(result.drivingSeconds,3600.0003)
 assert.equal(result.eventSeconds,0.0001)
})
