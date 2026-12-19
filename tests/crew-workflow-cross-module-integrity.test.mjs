import test from 'node:test'
import assert from 'node:assert/strict'
import {detectPlanningConflicts,occupancyStatus} from '../lib/planning-rules.ts'
import {briefingNeedsConfirmation} from '../lib/briefing-versioning.ts'
import {timesheetCanSubmit} from '../lib/timesheet-approval.ts'
test('planning rejects invalid timestamps, rest thresholds and malformed existing shifts',()=>{
 const shift={id:'1',userId:'u',startsAt:100,endsAt:200}
 assert.deepEqual(detectPlanningConflicts({...shift,startsAt:NaN},[]),['invalid-range'])
 assert.deepEqual(detectPlanningConflicts(shift,[],Infinity),['invalid-range'])
 assert.ok(detectPlanningConflicts(shift,[{...shift,id:'2',endsAt:Infinity}]).includes('invalid-range'))
 assert.ok(detectPlanningConflicts(shift,[{...shift,id:'2',startsAt:150,endsAt:250}]).includes('overlap'))
 assert.equal(occupancyStatus(NaN,1),'understaffed')
})
test('briefing confirmation refuses impossible version or timestamps',()=>{
 const briefing={id:'b',eventId:'e',version:2,publishedAt:100,requiresReconfirmation:true}
 assert.equal(briefingNeedsConfirmation(briefing,{userId:'u',briefingVersion:3,confirmedAt:200}),true)
 assert.equal(briefingNeedsConfirmation(briefing,{userId:'u',briefingVersion:2,confirmedAt:200}),false)
 assert.equal(briefingNeedsConfirmation({...briefing,publishedAt:-1},null),true)
})
test('rejected timesheet requires a recorded review and rejection reason before resubmission',()=>{
 const base={userId:'u',eventId:'e',status:'rejected',submittedAt:100,reviewedAt:200,reviewedBy:'admin',rejectionReason:'Missing hours'}
 assert.equal(timesheetCanSubmit(base),true)
 assert.equal(timesheetCanSubmit({...base,rejectionReason:' '}),false)
 assert.equal(timesheetCanSubmit({...base,reviewedAt:null,reviewedBy:null}),false)
})

test('rest constraints hold on both sides of a shift, without comparing other people or an old copy of the same shift',()=>{
 const shift={id:'candidate',userId:'crew-1',startsAt:36_000_000,endsAt:43_200_000}
 const previous={id:'previous',userId:shift.userId,startsAt:25_200_000,endsAt:32_400_000}
 const next={id:'next',userId:shift.userId,startsAt:46_800_000,endsAt:54_000_000}
 assert.deepEqual(detectPlanningConflicts(shift,[previous,next],1),[])
 assert.deepEqual(detectPlanningConflicts(shift,[{...previous,endsAt:32_400_001}],1),['insufficient-rest'])
 assert.deepEqual(detectPlanningConflicts(shift,[{...next,startsAt:46_799_999}],1),['insufficient-rest'])
 assert.deepEqual(detectPlanningConflicts(shift,[{...previous,endsAt:shift.startsAt}],0),[])
 assert.deepEqual(detectPlanningConflicts(shift,[{...previous,endsAt:shift.startsAt},{...next,startsAt:shift.endsAt}],1),['insufficient-rest'])
 assert.deepEqual(detectPlanningConflicts(shift,[{...shift,endsAt:0},{...shift,id:'another',userId:'crew-2'}],1),[])
 assert.deepEqual(detectPlanningConflicts(shift,[],Number.MAX_VALUE),['invalid-range'])
})
test('staffing thresholds distinguish minimum, target, optional target and malformed counts',()=>{
 for(const [active,minimum,target,expected] of [
  [2,3,5,'understaffed'],[3,3,5,'ok'],[5,3,5,'ok'],[6,3,5,'overstaffed'],
  [3,3,1,'ok'],[4,3,1,'overstaffed'],[5,3,undefined,'ok'],[2,0,-1,'understaffed'],[2.5,0,3,'understaffed']
 ])assert.equal(occupancyStatus(active,minimum,target),expected)
})
