import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
const source=readFileSync('app/(app)/admin/page.tsx','utf8')
test('admin dashboard scopes approved check-ins to relevant shift events',()=>{
 assert.match(source,/const dueShifts=shifts\.data\.filter/)
 assert.match(source,/const relevantEventIds=\[\.\.\.new Set\(dueShifts\.map/)
 assert.match(source,/\.eq\('status','approved'\)\.in\('event_id',relevantEventIds\)/)
 assert.doesNotMatch(source,/\.eq\('status','approved'\),s\.from\('responsible_assignments'\)/)
 assert.match(source,/relevantEventIds\.length\?readOverviewDetail\(signal=>s\.from\('check_ins'\)[^\n]*\.in\('event_id',relevantEventIds\)\.abortSignal\(signal\)/)
 assert.match(source,/const missing=approvedChecks\.error\|\|profiles\.error\?\[\]:dueShifts\.filter/)
 assert.match(source,/const \[approvedRead,historyRead,breakRead\]=await Promise\.all\(\[/)
})
