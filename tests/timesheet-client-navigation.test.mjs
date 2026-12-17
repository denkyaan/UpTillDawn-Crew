import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
const ui=readFileSync(new URL('../components/crew/timesheet-controls.tsx',import.meta.url),'utf8')
test('timesheet mutations refresh route data without resetting the entire portal',()=>{
 assert.match(ui,/useRouter/)
 assert.match(ui,/router\.refresh\(\)/)
 assert.doesNotMatch(ui,/location\.reload\(/)
})
test('timesheet mutations block repeated or ambiguous writes until an exact refresh',()=>{
 assert.match(ui,/if\(latest.current!==attempt\|\|pending\|\|request.current\)return/)
 assert.match(ui,/confirmsTimesheetAction\(observed,attempt.sheetId,eventId,attempt.actorId,attempt.expected\)/)
 assert.match(ui,/update\('uncertain'\)/)
 assert.match(ui,/role="status" aria-live="polite"/)
 assert.match(ui,/phase==='uncertain'\?'alert':'status'/)
 assert.match(ui,/data-timesheet-action-recheck[^>]+href=\{recheckHref\}/)
 assert.doesNotMatch(ui,/String\(e\)|e.message/)
})
