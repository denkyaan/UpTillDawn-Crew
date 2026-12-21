import test from 'node:test'
import assert from 'node:assert/strict'
import {allocateTime} from '../lib/crew-time.ts'
const session={id:'s',user_id:'u',event_id:'e',workplace_id:'bar',started_at:'2026-01-01T08:00Z',ended_at:'2026-01-01T12:00Z'}
test('time allocation rejects invalid allocation clocks',()=>{
 for(const now of [NaN,Infinity,-1])assert.throws(()=>allocateTime([session],[],[],now),/Invalid allocation clock/)
})
test('zero-length breaks are rejected rather than treated as a valid break',()=>{
 assert.throws(()=>allocateTime([session],[{work_session_id:'s',started_at:'2026-01-01T09:00Z',ended_at:'2026-01-01T09:00Z'}],[],0),/Invalid break interval/)
})
test('simultaneous workplace transitions are ambiguous and rejected',()=>{
 const transitions=[{work_session_id:'s',to_workplace_id:'ticket',confirmed_at:'2026-01-01T10:00Z'},{work_session_id:'s',to_workplace_id:'backstage',confirmed_at:'2026-01-01T10:00Z'}]
 assert.throws(()=>allocateTime([session],[],transitions,0),/Conflicting workplace transitions/)
})
test('ordered distinct workplace transitions preserve total allocated time',()=>{
 const transitions=[{work_session_id:'s',to_workplace_id:'ticket',confirmed_at:'2026-01-01T09:00Z'},{work_session_id:'s',to_workplace_id:'backstage',confirmed_at:'2026-01-01T10:00Z'}]
 const segments=allocateTime([session],[],transitions,0)
 assert.deepEqual(segments.map(s=>s.workplaceId),['bar','ticket','backstage'])
 assert.equal(segments.reduce((n,s)=>n+s.grossSeconds,0),14400)
})

test('only an explicit null denotes an active work session or in-progress break',()=>{
 const clock=Date.parse('2026-01-01T10:00:00Z')
 const ongoing={...session,started_at:'2026-01-01T08:00:00Z',ended_at:null}
 const activePause={work_session_id:ongoing.id,started_at:'2026-01-01T09:00:00Z',ended_at:null}
 const [active]=allocateTime([ongoing],[activePause],[],clock)
 assert.deepEqual([active.grossSeconds,active.regularBreakSeconds,active.excessBreakSeconds,active.netSeconds],[7200,3600,0,7200])
 for(const bad of ['',undefined,'not a date',false,0,[]]){
  assert.throws(()=>allocateTime([{...ongoing,ended_at:bad}],[],[],clock),/Invalid work interval/)
  assert.throws(()=>allocateTime([ongoing],[{...activePause,ended_at:bad}],[],clock),/Invalid break interval/)
 }
})

test('cross-station, overlapping pauses remain exact without scanning every other session',()=>{
 const clock=Date.parse('2026-12-01T01:00Z')
 const windows=240
 let breakReads=0,transitionReads=0
 const sessions=Array.from({length:windows},(_,i)=>({id:'s'+i,user_id:'u'+i,event_id:'test',workplace_id:'bar',
  started_at:'2026-11-30T20:00Z',ended_at:'2026-12-01T01:00Z'}))
 const breaks=sessions.flatMap(({id})=>[
  {get work_session_id(){breakReads++;return id},started_at:'2026-11-30T20:45Z',ended_at:'2026-11-30T21:45Z'},
  {get work_session_id(){breakReads++;return id},started_at:'2026-11-30T21:00Z',ended_at:'2026-11-30T22:00Z'},
 ])
 const tri=sessions.map(({id})=>({get work_session_id(){transitionReads++;return id},to_workplace_id:'merch',confirmed_at:'2026-11-30T21:30Z'}))
 const result=allocateTime(sessions.reverse(),breaks.reverse(),tri.reverse(),clock)
 assert.equal(result.length,windows*2)
 for(let i=0;i<result.length;i+=2){
  const [bar,merch]=result.slice(i,i+2)
  assert.equal(bar.userId,merch.userId)
  assert.deepEqual([bar.workplaceId,bar.grossSeconds,bar.regularBreakSeconds,bar.excessBreakSeconds,bar.netSeconds],['bar',5400,2700,0,5400])
  assert.deepEqual([merch.workplaceId,merch.grossSeconds,merch.regularBreakSeconds,merch.excessBreakSeconds,merch.netSeconds],['merch',12600,900,900,11700])
 }
 assert.ok(breakReads<=breaks.length*2,'inspect pause ownership once, not once per work session')
 assert.ok(transitionReads<=tri.length*2,'inspect transition ownership once, not once per work session')
})

test('invalid persisted calendar dates cannot become a work segment, break, or transfer on another day',()=>{
 const bad='2025-02-29T10:00:00Z'
 const valid={...session,started_at:'2025-03-01T08:00:00Z',ended_at:'2025-03-01T12:00:00Z'}
 assert.throws(()=>allocateTime([{...valid,started_at:bad}],[],[],0),/Invalid work interval/)
 assert.throws(()=>allocateTime([valid],[{work_session_id:'s',started_at:bad,ended_at:'2025-03-01T11:00:00Z'}],[],0),/Invalid break interval/)
 assert.throws(()=>allocateTime([valid],[],[{work_session_id:'s',to_workplace_id:'merch',confirmed_at:bad}],0),/Invalid workplace transition/)
})

test('distinct recorded microsecond transitions allocate time to each workplace without false duplicates',()=>{
 const shifts={...session,started_at:'2026-01-01T08:00:00.000100Z',ended_at:'2026-01-01T08:00:00.000900Z'}
 const transfers=[
  {work_session_id:'s',to_workplace_id:'ticket',confirmed_at:'2026-01-01T09:00:00.000200+01:00'},
  {work_session_id:'s',to_workplace_id:'merch',confirmed_at:'2026-01-01T08:00:00.000400Z'},
 ]
 const pauses=[{work_session_id:'s',started_at:'2026-01-01T08:00:00.000300Z',ended_at:'2026-01-01T08:00:00.000500Z'}]
 const segments=allocateTime([shifts],pauses,transfers,Date.parse('2026-01-01T08:01:00Z'))
 assert.deepEqual(segments.map(x=>[x.workplaceId,x.grossSeconds,x.regularBreakSeconds]),[
  ['bar',0.0001,0],['ticket',0.0002,0.0001],['merch',0.0005,0.0001],
 ])
})
