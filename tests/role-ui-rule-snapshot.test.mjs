import test from 'node:test'
import assert from 'node:assert/strict'
import {readRoleUiRuleSnapshot} from '../lib/role-ui-rule-snapshot.ts'
import {getDefaultRoleUiRules,ruleUsable} from '../lib/role-ui.ts'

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
