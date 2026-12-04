import assert from 'node:assert/strict'
import {test} from 'node:test'
import {automaticEventSteps,eventSteps,lifecycleProgress,phases,suggestedLocalDay} from '../lib/events/event-lifecycle-checklist.ts'
const snapshot=()=>({
 event:{status:'draft',startAt:'2026-03-29T08:00:00Z',endAt:'2026-03-29T21:00:00Z',ended:false},
 staffing:{workplaces:0,responsibles:0},briefing:{required:0},
 checklists:{openingTotal:0,openingCompleted:0,closingTotal:0,closingCompleted:0},
 operations:{activeSessions:0},readiness:{responsiblesReady:true,briefingReady:true,openingReady:true},
})
test('a new empty event can only prove that basics were saved, even when old absence flags are true',()=>{
 assert.deepEqual(automaticEventSteps(snapshot(),{missingOpeningChecklists:[]}),{saved:true})
 const s=snapshot();s.event.endAt=s.event.startAt
 assert.deepEqual(automaticEventSteps(s),{})
})
test('only evidenced facts are automatically complete; no physical checks or shift coverage inferred',()=>{
 const s=snapshot()
 s.staffing={workplaces:2,responsibles:2};s.briefing.required=2
 s.checklists={openingTotal:2,openingCompleted:2,closingTotal:1,closingCompleted:1}
 assert.deepEqual(automaticEventSteps(s),{saved:true,workplaces:true,leads:true,briefingPrepared:true})
 assert.deepEqual(automaticEventSteps(s,{missingOpeningChecklists:[]}),{saved:true,workplaces:true,leads:true,briefingPrepared:true,openingLists:true})
 s.event.ended=true
 const result=automaticEventSteps(s,{missingOpeningChecklists:[]})
 assert.equal(result.closingLists,true);assert.equal(result.sessionClosure,true);assert.equal(result.shifts,undefined)
 assert.equal(result.doorsGo,undefined);assert.equal(result.dryRun,undefined);assert.equal(result.archive,undefined)
})
test('a manual record cannot complete automatic evidence or skip a mandatory safety item',()=>{
 const p=lifecycleProgress({saved:true},{saved:{state:'blocked'},basics:{state:'complete'},safetyPlan:{state:'not_applicable'},guestlist:{state:'not_applicable'},budget:{state:'blocked'}})
 assert.equal(p.done,2);assert.equal(p.total,Object.keys(eventSteps).length-1);assert.equal(p.next,'concept')
 assert.equal(p.entries.find(x=>x.id==='budget').state,'blocked')
 assert.equal(p.entries.find(x=>x.id==='safetyPlan').state,'open')
 assert.deepEqual([...new Set(p.entries.map(x=>x.phase))],phases)
})
test('default dates use Belgian calendar dates across DST and do not invent deadlines',()=>{
 assert.equal(suggestedLocalDay('2026-03-29T22:30:00Z',-1),'2026-03-29')
 assert.equal(suggestedLocalDay('2026-10-25T23:30:00Z',1),'2026-10-27')
 assert.equal(suggestedLocalDay('bad',-1),null)
 assert.equal(suggestedLocalDay('2026-10-25T23:30:00Z',null),null)
})

test('preparation explicitly tracks artist booking, rider, transport and technical rehearsal as separate steps',()=>{
 const p=lifecycleProgress({saved:true},{artistShortlist:{state:'complete'}})
 const prep=p.entries.filter(x=>x.phase==='artists')
 assert.equal(prep.length,8)
 assert.equal(prep.filter(x=>x.state==='complete').length,1)
 assert.equal(prep.find(x=>x.id==='artistContract').state,'open')
 assert.equal(prep.find(x=>x.id==='artistRider').state,'open')
 assert.ok(p.entries.find(x=>x.id==='soundcheck'&&x.phase==='technical'))
})
