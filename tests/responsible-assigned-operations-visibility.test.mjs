import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {getDefaultRoleUiLabel,getDefaultRoleUiRules,hasActiveResponsibleAssignment,ruleMatches,ruleUsable} from '../lib/role-ui.ts'

const operations=role=>getDefaultRoleUiRules(role).find(rule=>rule.feature_key==='operations')
const outside={assignedEvent:false,assignedWorkplaceRole:false,eventActive:false,shiftActive:false}
const assigned={...outside,assignedEvent:true,assignedWorkplaceRole:true,eventActive:true,activeResponsibleAssignment:true}

test('assigned Responsible can reach operations without a personal shift',()=>{
 const rule=operations('responsible_lead')
 assert.equal(ruleMatches(rule,assigned),true)
 assert.equal(ruleUsable(rule,assigned),true)
})

test('personal shift, explicit role rules and unrelated features are unchanged',()=>{
 const rule=operations('responsible_lead')
 assert.equal(ruleMatches(rule,outside),false)
 assert.equal(ruleMatches(rule,{...outside,shiftActive:true}),true)
 assert.equal(ruleMatches({...rule,visible:false},assigned),false)
 assert.equal(ruleUsable({...rule,enabled:false},assigned),false)
 assert.equal(ruleMatches({...rule,condition_key:'never'},assigned),false)
 assert.equal(ruleMatches(operations('staff'),assigned),false)
 assert.equal(ruleMatches(getDefaultRoleUiRules('responsible_lead').find(r=>r.feature_key==='tasks'),assigned),false)
})

test('only an exact workplace assignment in the server event window counts',()=>{
 const event={id:'own',start_at:'2026-12-03T14:00:00Z',end_at:'2026-12-03T15:00:00Z',status:'active'}
 const own={event_id:'own',workplace_id:'assigned'}
 const at=(time)=>Date.parse('2026-12-03T'+time+'Z')
 assert.equal(hasActiveResponsibleAssignment([event],[own],at('12:59:59')),false)
 assert.equal(hasActiveResponsibleAssignment([event],[own],at('13:00:00')),true)
 assert.equal(hasActiveResponsibleAssignment([event],[own],at('15:00:00')),true)
 assert.equal(hasActiveResponsibleAssignment([event],[own],at('15:00:01')),false)
 assert.equal(hasActiveResponsibleAssignment([{...event,status:'archived'}],[own],at('14:00:00')),false)
 assert.equal(hasActiveResponsibleAssignment([event],[{...own,event_id:'other'}],at('14:00:00')),false)
 assert.equal(hasActiveResponsibleAssignment([event],[{...own,workplace_id:''}],at('14:00:00')),false)
 assert.equal(hasActiveResponsibleAssignment([{...event,start_at:'invalid'}],[own],at('14:00:00')),false)
})

test('the assigned workplace regression checks the real non-translated title',()=>{
 const source=readFileSync(new URL('../components/crew/workplace-workspace.tsx',import.meta.url),'utf8')
 const browser=readFileSync(new URL('../modern/tests/qa-local-assigned-responsible.mjs',import.meta.url),'utf8')
 assert.match(source,/<b data-workplace-name data-no-translate>\{workplace\.name\}<\/b>/)
 assert.match(browser,/waitUntil:'commit'/)
 assert.match(browser,/own\.locator\('\[data-workplace-name\]'\)/)
 assert.match(browser,/title\.innerText\(\)\)\.trim\(\)===fixture\.assignedName/)
 assert.match(browser,/await outside\.count\(\)===0/)
})

test('Staff and Responsible workplace-scoped routes wait for signed context without treating failed reads as denial',()=>{
 const layout=readFileSync(new URL('../components/layout/app-layout.tsx',import.meta.url),'utf8')
 const browser=readFileSync(new URL('../scripts/e2e-all-portals.mjs',import.meta.url),'utf8')
 assert.match(layout,/workplaceRouteNeedsContext=Boolean\(workplaceContextKey&&\(roleKey==="staff"\|\|roleKey==="responsible_lead"\)&&\s*currentRule\?\.visible===true&&\(workplaceUsesEvent\|\|currentRule\.condition_key==="assigned_workplace_role"/)
 assert.match(layout,/workplaceUsesEvent=currentFeature==="workplaces"&&currentRule\?\.condition_key==="assigned_event"/)
 assert.match(layout,/event:assignedEvent\|\|\(!eventsError&&Array\.isArray\(events\)&&membershipsConfirmed&&ownShifts&&ownResponsibilities\)\?assignedEvent:null/)
 const crew=readFileSync(new URL('../scripts/15-bot-browser-test.mjs',import.meta.url),'utf8')
 assert.match(crew,/await requireVisible\(page, inventoryCard, 'inventory lifecycle fixture missing'\)/)
 assert.match(crew,/staff unexpectedly received responsible inventory mutation control/)
 assert.match(crew,/break_sessions.*work_session_id/)
 assert.match(layout,/verifiedWorkplaceContext\?\.key===workplaceContextKey/)
 assert.match(layout,/const ownShifts=confirmedOwnWorkplaceRows\(shiftRead,true\)/)
 assert.match(layout,/const ownResponsibilities=confirmedOwnWorkplaceRows\(responsibilityRead,false\)/)
 assert.match(layout,/assigned:ownShifts&&ownResponsibilities\?assignedWorkplaceRole:null/)
 assert.match(layout,/workplaceContextUnavailable=workplaceRouteNeedsContext&&verifiedWorkplaceAssignment===null/)
 assert.ok(layout.includes('role={workplaceContextPending?"status":undefined} data-feature-hidden={!workplaceContextPending||undefined}'))
 assert.match(layout,/ruleMatches\(currentRule,currentRouteContext,false\)/)
 assert.match(browser,/workplace\.waitFor\(\{state:'visible',timeout:20_000\}\)/)
 assert.match(browser,/Expected the assigned Responsible workplace/)
})

test('an open work session keeps only permitted Operations visible after scheduled end',()=>{
 const context={...outside,activeWorkSession:true}
 for(const role of ['staff','responsible_lead']){
  const rule=operations(role)
  assert.equal(ruleMatches(rule,context),true)
  assert.equal(ruleUsable(rule,context),true)
  assert.equal(ruleMatches({...rule,visible:false},context),false)
  assert.equal(ruleUsable({...rule,enabled:false},context),false)
  assert.equal(ruleMatches({...rule,condition_key:'never'},context),false)
  for(const key of ['tasks','incidents']){
   const other=getDefaultRoleUiRules(role).find(r=>r.feature_key===key)
   assert.equal(ruleMatches(other,context),false)
  }
  assert.equal(ruleMatches(rule,{...context,activeWorkSession:false}),false)
 }
})

test('default navigation labels distinguish operational views and preserve unconfigured labels',()=>{
 assert.equal(getDefaultRoleUiLabel('admin','operations','Fallback'),'Werkuren')
 for(const role of ['staff','responsible_lead']){
  assert.equal(getDefaultRoleUiLabel(role,'operations','Fallback'),'Mijn werkuren')
  assert.equal(getDefaultRoleUiLabel(role,'unknown','Fallback'),'Fallback')
 }
})
