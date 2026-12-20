import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'

const tasks=readFileSync('app/(app)/tasks/manager-page.tsx','utf8')
const events=readFileSync('app/(app)/events/manager-page.tsx','utf8')

test('Tasks requests are RLS-scoped and bounded without altering manager permissions',()=>{
 assert.match(tasks,/await boundedQueries\(\[/)
 assert.match(tasks,/\],3\)/)
 assert.match(tasks,/isAdmin\|\|isResponsible\?taskAssignmentQuery:taskAssignmentQuery\.eq\('user_id',user\.id\)/)
 assert.match(tasks,/const manager = isAdmin \|\| isResponsible/)
 assert.match(tasks,/const hasActiveShift/)
 assert.match(tasks,/const activeEvents=\(events\|\|\[\]\)\.filter/)
 assert.match(tasks,/const openEvents=\(events\|\|\[\]\)\.filter/)
 assert.match(tasks,/manager\s*\? s\.from\('event_availability'\)/)
 assert.match(tasks,/Promise\.resolve\(\{data:\[\] as \{event_id:string;user_id:string\}\[\]\}\)/)
 const primaryReads=tasks.slice(tasks.indexOf('const ['),tasks.indexOf('],3)')+4)
 assert.equal((primaryReads.match(/s\.from\('events'\)/g)||[]).length,1,
   'Tasks must not fetch the same event listing three times per request')
 assert.match(tasks,/if \(!manager && !hasOpenAssignedEvent\) redirect\('\/events'\)/)
 assert.match(tasks,/ManagerOnly/)
 assert.match(tasks,/StaffAvailability/)
 assert.match(tasks,/<ManagerOnly><TaskCreateForm createAction=\{createTask\}/)
 assert.match(tasks,/action=\{removeTaskAssignment\}/)
})

test('Private work-media reads are bounded and signing uses the shared, scoped batch helper',()=>{
 assert.match(tasks,/withRequestDeadline\(3400,signal=>requestQueryOnce\(/)
 assert.match(tasks,/s\.from\('work_attachments'\)\.select\('id,task_id,storage_path,mime_type'\)\.in\('task_id',taskIds\)/)
 assert.match(tasks,/scope\.has\(row\.task_id\)/)
 assert.match(tasks,/signedWorkMedia\(attachmentRows\.map\(row=>row\.storage_path\)/)
 assert.match(tasks,/\.from\('work-media'\)\.createSignedUrls\(paths,ttl\)/)
 assert.doesNotMatch(tasks,/\.createSignedUrl\(/)
})

test('Events retains admin-wide availability, scoped staff response and all original workflow actions',()=>{
 assert.match(events,/user\.isAdmin\?availabilityQuery:availabilityQuery\.eq\('user_id',user\.id\)/)
 assert.match(events,/scopedAvailability,/)
 assert.match(events,/new Set\(events\.filter\(event=>Date\.parse\(event\.start_at\)<=nowMs\)/)
 assert.doesNotMatch(events,/\.select\('id'\)\.lte\('start_at','now'\)/)
 for(const action of ['createEvent','duplicateEvent','assignAvailableCrewShift'])assert.ok(events.includes('createAction={'+action+'}'),action)
 assert.equal((events.match(/<ConfirmedWriteForm createAction=\{setEventAvailability\} messages=\{availabilityFormCopy\(locale\)\} timeoutMs=\{11_000\} keepValues/g)||[]).length,2)
 assert.match(events,/<ConfirmedWriteForm createAction=\{updateEvent\} messages=\{eventUpdateCopy\(locale\)\} keepValues/)
 assert.match(events,/EmergencyInformationPanel/)
 assert.match(events,/EventDocumentsPanel/)
 assert.match(events,/AdminOnly/)
 assert.match(events,/confirmedCounts/)
})
