import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {asOfficeEventTasks,eventTasksHref,eventTasksUseOfficeContext} from '../lib/event-tasks-workspace.ts'
const page=readFileSync('app/(app)/admin/management/event-tasks/page.tsx','utf8')
const tasks=readFileSync('app/(app)/tasks/manager-page.tsx','utf8')
test('admin event task overview enforces role and approval',()=>{
 assert.ok(page.includes('!actor?.isAdmin'))
 assert.ok(page.includes('actor.account_blocked'))
 assert.ok(page.includes('.not("event_id","is",null)'))
 assert.ok(page.includes('.range((page-1)*30,page*30)'))
 assert.ok(page.includes('requestedEvent&&!event'))
 assert.ok(page.includes('query=query.eq("event_id",event)'))
 assert.ok(page.includes('eventNames.get(task.event_id)'))
 assert.ok(page.includes('eventTasksHref(office,p,event??undefined)'))
})
test('event task overview stays within admin and has all locales',()=>{
 assert.ok(tasks.includes('href="/admin/management/event-tasks"'))
 assert.ok(page.includes('href="/tasks"'))
 assert.ok(page.includes('href="/tasks"'))
 for(const locale of ['nl:','fr:','en:','de:'])assert.ok(page.includes(locale))
 assert.ok(!page.includes('href="/portals/administration'))
})

test('admin creates tasks through existing authorized server action with eligible event members',()=>{
 assert.ok(page.includes('<TaskCreateForm createAction={createTask}'))
 const form=readFileSync('components/crew/task-create-form.tsx','utf8')
 assert.match(form,/const result=await .*createAction\(data\)/)
 assert.ok(form.includes('blocked.current'))
 assert.ok(page.includes('name="event_id" value={selectedEvent}'))
 assert.match(page,/<select[^>]* name="user_id"[^>]* required\b/)
 assert.ok(page.includes('.eq("response","can")'))
 assert.ok(page.includes('.eq("approved",true)'))
 assert.ok(page.includes('directoryIncomplete'))
})

test('multi-assignment uses repeated user_id fields and invalid event does not select another event',()=>{
 assert.match(page,/<select[^>]* name="user_id"[^>]* required multiple\b/)
 assert.match(page,/const selectedEvent=requestedEvent\?event:\(upcomingError\?null:/)
 assert.ok(page.indexOf('if(requestedEvent&&!event)')<page.indexOf('const selectedEvent='))
 assert.match(page,/:!selectedEvent\?<p[^>]*>\{guide\.noEvent\}<\/p>:!eligible\.length\?<p>\{t\.unavailable\}/)
})

test('admin task assignment changes require authorization and audited RPCs',()=>{
 assert.ok(page.includes('actor.realIsAdmin'))
 assert.ok(page.includes('actor.account_blocked'))
 assert.ok(page.includes('upt_assign_task'))
 assert.ok(page.includes('upt_remove_task_assignment'))
 assert.ok(page.includes('revalidatePath("/admin/management/event-tasks")'))
 assert.ok(page.includes('assignmentOverflow'))
 assert.ok(page.includes('createAction={updateAssignment}'))
})

test('admin assignment lists show staff names and fail closed on incomplete directory',()=>{
 assert.ok(page.includes('assignedNames.get(item.user_id)'))
 assert.ok(page.includes('assignmentNamesIncomplete'))
 assert.match(page,/const assignmentsUnavailable=Boolean\(assignmentError\|\|assignmentOverflow\|\|assignedProfilesError\|\|assignmentNamesIncomplete\)/)
 assert.match(page,/const canAssign=!directoryError&&!assignmentsUnavailable&&eligible.length>0/)
 assert.match(page,/assignmentUsers.length&&!assignmentError&&!assignmentOverflow&&!assignmentNamesIncomplete/)
 assert.match(page,/eligibleIds.length&&!availabilityError&&!membersError&&!directoryIncomplete/)
})

test('task editing uses authenticated audited RPC and bounded fields',()=>{
 assert.ok(page.includes('createAction={editEventTask}'))
 assert.ok(page.includes('upt_admin_update_event_task'))
 assert.ok(page.includes('title.length>200||description.length>4000'))
 assert.ok(page.includes('revalidatePath("/tasks")'))
})

test('task creation prioritizes next upcoming event and assignment statuses are visible',()=>{
 assert.ok(page.includes('.gte("start_at",new Date().toISOString())'))
 assert.ok(page.includes('upcomingEvent?.id'))
 assert.ok(page.includes('upcomingError?null'))
 assert.ok(page.includes('.select("id,task_id,user_id,status,confirmed_at")'))
 assert.ok(page.includes('{item.status}'))
})

test('task progress and completion confirmation are derived from persisted assignments',()=>{
 assert.ok(page.includes('.select("id,task_id,user_id,status,confirmed_at")'))
 assert.ok(page.includes('item.status==="COMPLETED"'))
 assert.ok(page.includes('item.confirmed_at'))
 assert.ok(page.includes('new Date(item.confirmed_at).toLocaleString(locale)'))
 assert.ok(page.includes('!assignmentError&&!assignmentOverflow'))
})

test('the existing task and personnel management views stay inside Administration without new authority',()=>{
 const officePage=readFileSync('app/(app)/portals/administration/modules/tasks/page.tsx','utf8')
 const peoplePage=readFileSync('app/(app)/portals/administration/personnel/page.tsx','utf8')
 assert.match(officePage,/params.view===officeEventTasksView\)return <OfficeAdminOperation back="tasks" render=\{\(\)=>AdminEventTasks/)
 assert.match(page,/name="view" value=\{officeEventTasksView\}/)
 assert.match(page,/revalidatePath\(officeEventTasksPath\)/)
 assert.equal(eventTasksUseOfficeContext({page:'1',view:'event-management',office:true}),false)
 assert.equal(eventTasksUseOfficeContext(asOfficeEventTasks({page:'1'})),true)
 assert.equal(eventTasksHref(false,2,'a&event=b'),'/admin/management/event-tasks?page=2&event=a%26event%3Db')
 assert.equal(eventTasksHref(true,2,'a&event=b'),'/portals/administration/modules/tasks?view=event-management&page=2&event=a%26event%3Db')
 assert.ok(peoplePage.indexOf('if(!user.isAdmin)return')<peoplePage.indexOf('management?<CrewManagementPage'))
 assert.match(peoplePage,/base\+'\?view=management'/)
})
