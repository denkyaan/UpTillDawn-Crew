import assert from 'node:assert/strict'
import {test} from 'node:test'
import {automaticEventSteps,closingChecklistEvidence,eventSteps,lifecycleProgress,parseEventConfirmations,phases,suggestedLocalDay} from '../lib/events/event-lifecycle-checklist.ts'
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
 assert.deepEqual(automaticEventSteps(s),{saved:true,workplaces:true,leads:true,briefingPrepared:true,openingLists:'unknown'})
 assert.deepEqual(automaticEventSteps(s,{missingOpeningChecklists:[]}),{saved:true,workplaces:true,leads:true,briefingPrepared:true,openingLists:true})
 s.event.ended=true
 const result=automaticEventSteps(s,{missingOpeningChecklists:[]},true)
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

test('exact closing coverage distinguishes an unfinished workplace from unavailable evidence',()=>{
 const s=snapshot()
 s.event.ended=true
 s.staffing.workplaces=2
 s.checklists.closingTotal=2
 s.checklists.closingCompleted=2
 const known=data=>({data,count:data.length,error:null})
 const posts=known([{id:'first'},{id:'second'}])
 const onlyFirst=known([{id:'c1',workplace_id:'first',status:'completed'},{id:'c2',workplace_id:'first',status:'completed'}])
 assert.equal(closingChecklistEvidence(posts,onlyFirst,s),false)
 assert.equal(automaticEventSteps(s,undefined,false).closingLists,undefined)
 assert.equal(automaticEventSteps(s,undefined,null).closingLists,'unknown')
 assert.equal(closingChecklistEvidence(posts,{data:null,error:{},count:null},s),null)
 assert.equal(closingChecklistEvidence(posts,{...onlyFirst,count:3},s),null)
 assert.equal(closingChecklistEvidence(posts,known([onlyFirst.data[0],onlyFirst.data[0]]),s),null)
 const both=known([onlyFirst.data[0],{...onlyFirst.data[1],workplace_id:'second'}])
 assert.equal(closingChecklistEvidence(posts,both,s),true)
 assert.equal(automaticEventSteps(s,{missingOpeningChecklists:null},true).openingLists,'unknown')
 s.operations.activeSessions=null
 assert.equal(automaticEventSteps(s,undefined,true).sessionClosure,'unknown')
 const unavailable=lifecycleProgress({saved:true},{basics:{state:'complete'}},true)
 assert.equal(unavailable.entries.find(x=>x.id==='basics').state,'unknown')
 assert.equal(unavailable.done,1)
})


test('checklist receipts recognize only known, permitted manual states',()=>{
 const date='2026-12-04T20:00:00Z'
 assert.deepEqual(parseEventConfirmations({}),{})
 assert.deepEqual(parseEventConfirmations({concept:{state:'blocked',updatedAt:date},guestlist:{state:'not_applicable'}}),
  {concept:{state:'blocked',updatedAt:date},guestlist:{state:'not_applicable'}})
 for(const bad of [null,[],{unknown:{state:'complete'}},{saved:{state:'complete'}},{concept:'complete'},
  {concept:{state:'not_applicable'}},{concept:{state:'complete',updatedAt:'unknown'}},{concept:{state:'open'}}])
  assert.equal(parseEventConfirmations(bad),null)
})

test('a confirmed open closing list blocks completion, rather than being shown as unavailable',()=>{
 const s=snapshot()
 s.event.ended=true
 s.staffing={workplaces:2,responsibles:2}
 s.checklists.closingTotal=2
 s.checklists.closingCompleted=1
 const counted=data=>({data,count:data.length,error:null})
 const posts=counted([{id:'bar'},{id:'entrance'}])
 const lists=counted([{id:'bar-close',workplace_id:'bar',status:'completed'},{id:'entrance-close',workplace_id:'entrance',status:'open'}])
 assert.equal(closingChecklistEvidence(posts,lists,s),false)
 assert.equal(automaticEventSteps(s,undefined,false).closingLists,undefined)
 assert.equal(automaticEventSteps(s,undefined,null).closingLists,'unknown')
 s.checklists.closingCompleted=2
 lists.data[1].status='completed'
 assert.equal(closingChecklistEvidence(posts,lists,s),true)
 assert.equal(automaticEventSteps(s,undefined,true).closingLists,true)
})

test('an entirely complete archived event has no remaining prompt, while indeterminate items remain actionable',()=>{
 const s=snapshot()
 s.event.status='archived'
 s.event.ended=true
 assert.equal(automaticEventSteps(s).archive,true)
 const auto={},manual={}
 for(const [key,step] of Object.entries(eventSteps)){
  if(step.source==='automatic')auto[key]=true
  else manual[key]={state:step.optional?'not_applicable':'complete'}
 }
 const all=lifecycleProgress(auto,manual)
 assert.equal(all.done,all.total)
 assert.equal(all.next,null)
 const unknown=lifecycleProgress({...auto,openingLists:'unknown'},manual)
 assert.equal(unknown.next,'openingLists')
 assert.equal(unknown.done,unknown.total-1)
})

test('closing checklist distinguishes incomplete evidence, open work, missing coverage and verified completion',()=>{
 const s=snapshot()
 s.event.ended=true
 s.staffing={workplaces:2,responsibles:2}
 s.checklists.closingTotal=2
 s.checklists.closingCompleted=2
 const opening={missingOpeningChecklists:[]}
 const complete=(data)=>({data,count:data.length,error:null})
 const posts=complete([{id:'bar'},{id:'entrance'}])
 const lists=complete([{id:'bar-close',workplace_id:'bar',status:'completed'},{id:'entrance-close',workplace_id:'entrance',status:'completed'}])
 for(const [name,workplaces,checklists,expected] of [
  ['no explicit workplace lookup acknowledgement',{data:posts.data,count:2},lists,null],
  ['no explicit checklist lookup acknowledgement',posts,{data:lists.data,count:2},null],
  ['non-authoritative status flag from a proxy',posts,{...lists,error:false},null],
  ['unavailable workplace lookup',{data:null,count:null,error:{code:'timeout'}},lists,null],
  ['rows returned but count was lost',posts,{...lists,count:null},null],
  ['stale report expected one fewer active workplace',complete([{id:'bar'}]),lists,null],
  ['one inactive workplace cannot count toward active coverage',posts,complete([lists.data[0],{...lists.data[1],workplace_id:'old-entrance'}]),false],
  ['workspace got two confirmations and another none',posts,complete([lists.data[0],{...lists.data[1],workplace_id:'bar'}]),false],
  ['confirmed different status disagrees with snapshot',posts,complete([lists.data[0],{...lists.data[1],status:'open'}]),null],
  ['confirmed completion covers both currently active workplaces',posts,lists,true],
 ]){
  const confirmed=closingChecklistEvidence(workplaces,checklists,s)
  assert.equal(confirmed,expected,name)
  const progress=lifecycleProgress(automaticEventSteps(s,opening,confirmed),{artistRider:{state:'complete'}})
  assert.equal(progress.entries.find(x=>x.id==='closingLists').state,expected===null?'unknown':expected?'complete':'open',name)
  assert.equal(progress.entries.find(x=>x.id==='artistRider').state,'complete',name)
 }
})
