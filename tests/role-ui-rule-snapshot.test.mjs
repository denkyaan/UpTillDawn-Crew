import test from 'node:test'
import assert from 'node:assert/strict'
import {readRoleUiRuleSnapshot} from '../lib/role-ui-rule-snapshot.ts'
import {getDefaultRoleUiRules,hasActiveResponsibleAssignment,ruleMatches,ruleUsable} from '../lib/role-ui.ts'

test('fresh rules preserve role-local layout ordering and an explicitly unavailable route',()=>{
 for(const role of ['staff','responsible_lead','admin']){
  const current=getDefaultRoleUiRules(role).map(row=>row.feature_key==='events'?{...row,visible:false}:row)
  const rows=readRoleUiRuleSnapshot(current,role)
  assert.deepEqual(rows,current.map(row=>{const expected={...row};delete expected.settings;return expected}))
  const events=rows.find(row=>row.feature_key==='events')
  assert.equal(ruleUsable(events,{assignedEvent:true,assignedWorkplaceRole:true,eventActive:true,shiftActive:true}),false)
 }
 assert.deepEqual(readRoleUiRuleSnapshot([],'staff'),[])
})

test('incomplete or contradictory navigation reads are not accepted as a rule snapshot',()=>{
 const row=getDefaultRoleUiRules('staff')[0]
 for(const malformed of [null,{},'[]',[null],[[]],[row,row],[row,{...row,feature_key:''}],
  [{...row,role:'admin'}],[{...row,visible:'false'}],[{...row,enabled:null}],
  [{...row,label:1}],[{...row,group_key:null}],[{...row,sort_order:2.5}],
  [{...row,condition_key:'unknown'}]]){
  assert.equal(readRoleUiRuleSnapshot(malformed,'staff'),null)
 }
})

test('navigation visibility and usability distinguish inactive events from workplaces and active shifts',()=>{
 const empty={assignedEvent:false,assignedWorkplaceRole:false,eventActive:false,shiftActive:false}
 const rule=getDefaultRoleUiRules('staff').find(r=>r.feature_key==='briefings')
 const conditions=[
  ['always',null],['assigned_event','assignedEvent'],['assigned_workplace_role','assignedWorkplaceRole'],
  ['event_active','eventActive'],['shift_active','shiftActive'],['never',null],['unrecognized',null],
 ]
 for(const [condition,key] of conditions){
  const row={...rule,condition_key:condition}
  const matching=key?{...empty,[key]:true}:empty
  assert.equal(ruleMatches(row,empty),condition==='always',condition)
  assert.equal(ruleMatches(row,matching),key!==null||condition==='always',condition)
  assert.equal(ruleUsable({...row,enabled:false},matching),false,condition)
  assert.equal(ruleUsable(row,empty,true),true,condition)
  assert.equal(ruleUsable({...row,visible:false},matching),false,condition)
 }
 assert.equal(ruleUsable(undefined,empty,true),false)
 assert.equal(ruleMatches(undefined,empty,true),false)
 assert.equal(ruleMatches({...rule,visible:false},empty,true),true)
})

test('the responsible work-hours window does not grant unrelated shift-only tools',()=>{
 const now=Date.parse('2030-07-14T20:00:00Z')
 const event={id:'fixture-event',start_at:'2030-07-14T21:00:00Z',end_at:'2030-07-14T23:00:00Z'}
 const assignment={event_id:event.id,workplace_id:'fixture-bar'}
 assert.equal(hasActiveResponsibleAssignment([event],[assignment],now-1),false)
 assert.equal(hasActiveResponsibleAssignment([event],[assignment],now),true)
 assert.equal(hasActiveResponsibleAssignment([event],[assignment],Date.parse(event.end_at)+1),false)
 assert.equal(hasActiveResponsibleAssignment([{...event,status:'archived'}],[assignment],now),false)
 assert.equal(hasActiveResponsibleAssignment([event],[{...assignment,workplace_id:''}],now),false)
 const context={assignedEvent:true,assignedWorkplaceRole:true,eventActive:false,shiftActive:false,activeResponsibleAssignment:true}
 const forRole=(role,key)=>getDefaultRoleUiRules(role).find(r=>r.feature_key===key)
 assert.equal(ruleUsable(forRole('responsible_lead','operations'),context),true)
 assert.equal(ruleUsable(forRole('responsible_lead','tasks'),context),false)
 assert.equal(ruleUsable(forRole('staff','operations'),context),false)
 assert.equal(ruleUsable(forRole('staff','operations'),{...context,activeWorkSession:true}),true)
 assert.equal(ruleUsable(forRole('staff','incidents'),{...context,activeWorkSession:true}),false)
})
