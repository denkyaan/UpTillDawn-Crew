import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
const dashboard=readFileSync('components/administration/administration-overview-dashboard.tsx','utf8')

test('Administration overview shares one deadline across all nine primary reads',()=>{
 assert.match(dashboard,/setTimeout\(\(\)=>scope\.abort\(new DOMException\('Overview deadline expired','TimeoutError'\)\),12_000\)/)
 assert.match(dashboard,/readOverviewProgressively\(overviewQueries\(db,currentUserId,signal,deadline\),3,/)
 const querySection=dashboard.slice(dashboard.indexOf('function overviewQueries('),dashboard.indexOf('type OverviewSnapshot'))
 assert.equal((querySection.match(/\.abortSignal\(signal\)/g)||[]).length,9)
 assert.match(querySection,/boundedOverviewRead\(query,signal,deadline\)/)
 assert.doesNotMatch(querySection,/upt_administration_timesheet_labels/)
})
test('Optional timesheet labels have their own deadline and never gate the primary snapshot',()=>{
 assert.match(dashboard,/upt_administration_timesheet_labels[\s\S]*?\.abortSignal\(signal\)/)
 assert.match(dashboard,/setSnapshot\(result\)[\s\S]*?withRequestDeadline\(6000,signal=>readOverviewLabels\(db,ids,signal\),viewRequest\.signal\)/)
 assert.match(dashboard,/active=false;viewRequest\.abort\(\)/)
 assert.match(dashboard,/if\(active\)setLabels\(overviewUnavailable\)/)
})
test('Timed-out overview queries display unavailable status, never invented zero counts',()=>{
 assert.match(dashboard,/const hasDataError=Boolean\(hours\.error/)
 assert.match(dashboard,/!pending&&hasDataError&&<>\s*<p role="alert"/)
 assert.match(dashboard,/item\.error\?w\.loadError:item\.detail/)
 assert.match(dashboard,/waiting\|\|item\.error\?"—":item\.count\?\?"—"/)
 assert.match(dashboard,/confirmedEvents===null\?w\.loadError:w\.noEvents/)
 assert.match(dashboard,/confirmOverviewEvents\(events\.data,events\.error\)/)
})
