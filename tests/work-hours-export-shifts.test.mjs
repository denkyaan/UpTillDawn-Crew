import test from 'node:test'
import assert from 'node:assert/strict'
import {workHoursExportShifts} from '../lib/work-hours-export-shifts.ts'

const raw=n=>'2026-12-01T'+n+':00:00Z'
const segment={sessionId:'worked',userId:'crew',eventId:'show',workplaceId:'bar',start:Date.parse(raw('17'))}
const session={id:'worked',shift_id:'assigned',user_id:'crew',event_id:'show'}
const shift={id:'assigned',user_id:'crew',event_id:'show',workplace_id:'bar',status:'scheduled',
 scheduled_start:raw('18'),scheduled_end:raw('22')}

test('historical hours report prefers directly linked shift before or after its schedule',()=>{
 const cancelled={...shift,status:'cancelled'}
 const index=workHoursExportShifts([session],[cancelled,{...shift,id:'overlap',scheduled_start:raw('17')}])
 assert.equal(index.startingWorkplace(session),'bar')
 assert.equal(index.forSegment(segment),cancelled)
 assert.equal(index.forSegment({...segment,start:Date.parse(raw('23'))}),cancelled)
})
test('a transferred segment can use a unique eligible roster at its workplace',()=>{
 const moved={...shift,id:'moved',workplace_id:'merch',scheduled_start:raw('19')}
 const index=workHoursExportShifts([session],[shift,moved,{...moved,id:'cancelled',status:'cancelled'},
  {...moved,id:'malformed',scheduled_end:'invalid'},{...moved,id:'wrong-event',event_id:'other'}])
 assert.equal(index.forSegment({...segment,workplaceId:'merch',start:Date.parse(raw('20'))}),moved)
 assert.equal(index.forSegment({...segment,workplaceId:'merch',start:Date.parse(raw('22'))}),undefined)
})
test('ambiguous and mismatched assignments never supply a guessed label',()=>{
 const row={...segment,start:Date.parse(raw('19'))}
 const index=workHoursExportShifts([session],[{...shift,user_id:'someone-else'},
  {...shift,id:'one'},{...shift,id:'two'}])
 assert.equal(index.startingWorkplace(session),null)
 assert.equal(index.forSegment(row),undefined)
 assert.equal(index.forSegment({...row,sessionId:'unknown',workplaceId:'not-scheduled'}),undefined)
})

test('missing scheduled start or end never synthesizes roster hours nor hides a valid event-wide assignment',()=>{
 const linked={...shift,workplace_id:null,scheduled_end:undefined}
 const missingStart={...shift,id:'no-start',scheduled_start:null}
 const valid={...shift,id:'event-wide',workplace_id:null,scheduled_start:raw('17')}
 const index=workHoursExportShifts([session],[linked,missingStart,valid])
 assert.equal(index.startingWorkplace(session),null)
 assert.equal(index.forSegment({...segment,workplaceId:null}),valid)
 assert.equal(index.forSegment(segment),undefined)
 assert.equal(index.forSegment({...segment,workplaceId:null,start:Date.parse(raw('22'))}),undefined)
})

test('declined roster is retained as direct historical evidence but never inferred after transfer',()=>{
 const direct={...shift,response_status:'declined'}
 const refused={...shift,id:'declined',workplace_id:'merch',response_status:'declined'}
 const active={...shift,id:'accepted',workplace_id:'merch',response_status:'accepted'}
 const moved={...segment,workplaceId:'merch',start:Date.parse(raw('20'))}
 const exact=workHoursExportShifts([session],[direct,refused,active])
 assert.equal(exact.forSegment(segment),direct)
 assert.equal(exact.forSegment(moved),active)
 const declinedOnly=workHoursExportShifts([session],[direct,refused])
 assert.equal(declinedOnly.forSegment(segment),direct)
 assert.equal(declinedOnly.forSegment(moved),undefined)
})
