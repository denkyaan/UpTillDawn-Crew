import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
const source=readFileSync('app/(app)/admin/page.tsx','utf8')
test('admin dashboard counts unfinished task assignments server-side without transferring rows',()=>{
 assert.match(source,/s\.from\('task_assignments'\)\.select\('id,tasks!inner\(event_id\)',\{count:'exact',head:true\}\)\.not\('tasks\.event_id','is',null\)\.neq\('status','COMPLETED'\)/)
 assert.match(source,/openAssignmentCount=assignments\.count\b/)
 assert.match(source,/openAssignmentCount\+' open taaktoewijzing/)
 assert.match(source,/label="Open taaktoewijzingen" value=\{openAssignmentCount\}/)
 assert.match(source,/assignments=confirmDashboardCount\(observed\[5\]\)/)
 assert.doesNotMatch(source,/assignmentRows\.length/)
})
