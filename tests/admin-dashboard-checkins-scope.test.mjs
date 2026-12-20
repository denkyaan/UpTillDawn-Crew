import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
const source=readFileSync('app/(app)/admin/page.tsx','utf8')
test('admin dashboard scopes approved check-ins to relevant shift events',()=>{
 assert.match(source,/const dueShifts=shifts\.data\.filter/)
 assert.match(source,/const relevantEventIds=\[\.\.\.new Set\(dueShifts\.map/)
 assert.match(source,/\.eq\('status','approved'\)\.in\('event_id',relevantEventIds\)/)
 assert.doesNotMatch(source,/\.eq\('status','approved'\),s\.from\('responsible_assignments'\)/)
 assert.match(source,/relevantEventIds\.length\?readOverviewDetail\(async signal=>\(\{\s*data:await readCompleteRowPages\(\(from,to\)=>s\.from\('check_ins'\)\s*\.select\('id,user_id,event_id,workplace_id',\{count:'exact'\}\)\.eq\('status','approved'\)\.in\('event_id',relevantEventIds\)\s*\.order\('id'\)\.range\(from,to\)\.retry\(false\)\.abortSignal\(signal\)/)
 assert.match(source,/const missing=approvedChecks\.error\|\|profiles\.error\?\[\]:dueShifts\.filter/)
 assert.match(source,/const \[approvedRead,historyRead,breakRead\]=await Promise\.all\(\[/)
})
