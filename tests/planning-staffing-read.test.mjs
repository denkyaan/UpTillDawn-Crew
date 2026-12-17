import test from 'node:test'
import assert from 'node:assert/strict'
import {confirmedPlanningShifts,confirmedPlanningResponsibilities} from '../lib/crew/planning-staffing-read.ts'

const shift={id:'shift',event_id:'event',workplace_id:'post',user_id:'person',role_name:'Bar',
 status:'scheduled',response_status:'accepted',scheduled_start:'2026-12-17T17:00:00Z',scheduled_end:'2026-12-18T02:00:00Z'}
const assignment={workplace_id:'post',user_id:'person'}

test('detailed planning keeps complete and empty reads, not malformed shifts or someone else’s own shift',()=>{
 assert.deepEqual(confirmedPlanningShifts([],null),[])
 assert.deepEqual(confirmedPlanningShifts([shift],null,'person'),[shift])
 assert.equal(confirmedPlanningShifts([shift],null,'different'),null)
 assert.equal(confirmedPlanningShifts([shift],{code:'PGRST000'}),null)
 for(const data of [null,{},[null],[[]],[shift,shift],[{...shift,scheduled_end:shift.scheduled_start}],
  [{...shift,scheduled_start:'invalid'}],[{...shift,workplace_id:null}],[{...shift,status:null}],
  [{...shift,response_status:{toString:null}}],[{...shift,overlap_allowed:'false'}],
  [{...shift,response_reason:5}],[{...shift,confirmed_at:'invalid'}]])assert.equal(confirmedPlanningShifts(data,null),null)
})

test('responsibility coverage distinguishes empty from incomplete assignments',()=>{
 assert.deepEqual(confirmedPlanningResponsibilities([],null),[])
 assert.deepEqual(confirmedPlanningResponsibilities([assignment,{...assignment,user_id:'other'}],null),
  [assignment,{...assignment,user_id:'other'}])
 assert.equal(confirmedPlanningResponsibilities([assignment],{code:'PGRST000'}),null)
 for(const data of [null,{},[null],[assignment,assignment],[{...assignment,user_id:''}],[{...assignment,workplace_id:5}]])
  assert.equal(confirmedPlanningResponsibilities(data,null),null)
})
