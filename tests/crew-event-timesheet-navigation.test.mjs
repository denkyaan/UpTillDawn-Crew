import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
const events=readFileSync(new URL('../app/(app)/events/manager-page.tsx',import.meta.url),'utf8')
const timesheets=readFileSync(new URL('../app/(app)/timesheets/page.tsx',import.meta.url),'utf8')
const controls=readFileSync(new URL('../components/crew/timesheet-controls.tsx',import.meta.url),'utf8')
test('event cards preserve selected event when opening timesheet workflow',()=>{
 assert.match(events,/<ContextLink href=\{eventCommandDestination\(workspace,'timesheets'\)\} context=\{\{eventId:event\.id\}\}/)
})
test('timesheets list admin events independently of own event membership',()=>{
 assert.match(timesheets,/current\.realIsAdmin\|\|current\.isOwner/)
 assert.match(timesheets,/if\(isAdmin\)\{/)
 assert.match(timesheets,/s\.from\('events'\)\.select\('id,name'\)/)
 assert.match(timesheets,/withRequestDeadline\(4200,signal=>s\.from\('event_members'\)[^\n]*\n[^\n]*\.eq\('user_id',current\.id\)\.eq\('event_id',requestedId\)\.retry\(false\)\.abortSignal\(signal\)\.maybeSingle\(\)/)
 assert.match(timesheets,/eventOptions\.map\(event=>/)
 assert.match(timesheets,/query\.set\('event',id\)/)
 assert.match(timesheets,/aria-current=\{event\.id===eventId/)
})
test('invalid event identifiers are not passed to database queries',()=>{
 assert.match(timesheets,/typeof requested==='string'&&EVENT_ID\.test\(requested\)/)
 assert.match(timesheets,/if\(requestedId&&!eventOptions\.some/)
})
test('event selection retains server-side review and lock RPC authorization',()=>{
 assert.match(controls,/upt_submit_timesheet/)
 assert.match(controls,/upt_review_timesheet/)
 assert.match(controls,/upt_lock_timesheet/)
})
