import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {DASHBOARD_EVENT_RETENTION_MS,dashboardEarliestEventEnd} from '../lib/dashboard-next-action.ts'

test('dashboard lower bound preserves active, upcoming and the exact 72-hour boundary',()=>{
 const now=Date.parse('2026-10-25T01:30:00Z')
 const floor=dashboardEarliestEventEnd(now)
 assert.equal(floor,'2026-10-22T01:30:00.000Z')
 assert.equal(now-Date.parse(floor),72*60*60*1000)
 for(const ends of [now-DASHBOARD_EVENT_RETENTION_MS-1,now-DASHBOARD_EVENT_RETENTION_MS,now,now+1])
  assert.equal(ends>=Date.parse(floor),ends+DASHBOARD_EVENT_RETENTION_MS>=now)
})
test('dashboard applies its inclusive bound in the RLS-scoped API and retains original visibility',()=>{
 const s=readFileSync(new URL('../app/(app)/page.tsx',import.meta.url),'utf8')
 assert.match(s,/s\.from\('events'\)\.select\('id,name,venue,start_at,end_at,status'\)\.neq\('status','archived'\)\.gte\('end_at',dashboardEarliestEventEnd\(nowMs\)\)\.order\('start_at'/)
 assert.match(s,/assignedEventIds\.has\(event\.id\)&&nowMs<=end\+DASHBOARD_EVENT_RETENTION_MS/)
 assert.match(s,/eventById\.get\(row\.event_id\)/)
 assert.match(s,/Boolean\(event&&Date\.parse\(event\.end_at\)\+DASHBOARD_EVENT_RETENTION_MS>=nowMs\)/)
})
