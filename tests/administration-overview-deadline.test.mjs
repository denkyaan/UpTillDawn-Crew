import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
const dashboard=readFileSync('components/administration/administration-overview-dashboard.tsx','utf8')

test('Administration overview shares one deadline across all nine primary reads',()=>{
 assert.match(dashboard,/const overviewSignal=browserTimeoutSignal\(12_000\)/)
 const querySection=dashboard.slice(dashboard.indexOf('const [hours,inventory,contracts,financial,rosters,notifications,events,draftDocuments,automationRuns]'),dashboard.indexOf('function readOverviewLabels'))
 assert.equal((querySection.match(/\.abortSignal\(overviewSignal\)/g)||[]).length,9)
 assert.doesNotMatch(querySection,/upt_administration_timesheet_labels/)
})
test('Optional timesheet labels have their own deadline and never gate the primary snapshot',()=>{
 assert.match(dashboard,/upt_administration_timesheet_labels[\s\S]*?\.abortSignal\(signal\)/)
 assert.match(dashboard,/setSnapshot\(result\)[\s\S]*?withRequestDeadline\(6000,signal=>readOverviewLabels\(db,ids,signal\),labelRequest\.signal\)/)
 assert.match(dashboard,/active=false;labelRequest\.abort\(\)/)
 assert.match(dashboard,/if\(active\)setLabels\(overviewUnavailable\)/)
})
test('Timed-out overview queries display unavailable status, never invented zero counts',()=>{
 assert.match(dashboard,/const hasDataError=Boolean\(hours\.error/)
 assert.match(dashboard,/hasDataError&&<>\s*<p role="alert"/)
 assert.match(dashboard,/item\.error\?w\.loadError:item\.detail/)
 assert.match(dashboard,/item\.error\?"—":item\.count\?\?"—"/)
 assert.match(dashboard,/events\.error\?w\.loadError:w\.noEvents/)
})
