import test from "node:test"
import assert from "node:assert/strict"
import {readFileSync} from "node:fs"
import {findResponsibleNotificationTarget,notificationTargetId} from "../lib/responsible-notification-target.ts"
import {safeNotificationPath} from "../lib/portal-access.ts"
import {originalSearchParams} from "../modern/src/compat/search-params.ts"

const uuid=n=>"40000000-1234-0000-0000-"+String(n).padStart(12,"0")
const target={id:uuid(1),event_id:uuid(2),workplace_id:uuid(3)}
const other={...target,id:uuid(4)}
const scope={event:target.event_id,workplace:target.workplace_id}

test("a Responsible notification selects only the exact already visible, correctly scoped entity",()=>{
 const select=(visible,id,options=scope)=>findResponsibleNotificationTarget(visible,notificationTargetId(id),options,row=>row)
 assert.equal(select([other,target],target.id),target)
 assert.equal(select([other],target.id),undefined)
 assert.equal(select([target],target.id,{...scope,event:uuid(5)}),undefined)
 assert.equal(select([target],target.id,{...scope,workplace:uuid(5)}),undefined)
 assert.equal(select([{...target,workplace_id:null}],target.id,{...scope,workplace:["bad"]}),undefined)
 assert.equal(select([target],[target.id]),undefined)
 assert.equal(select([target],"#"+target.id),undefined)
 assert.equal(notificationTargetId("ABCDEF12-1234-0000-0000-000000000000"),"abcdef12-1234-0000-0000-000000000000")
})

test("one task with multiple assignments consistently focuses the first visible assignment only",()=>{
 const assignments=[{id:uuid(5),tasks:target},{id:uuid(6),tasks:target}]
 assert.equal(findResponsibleNotificationTarget(assignments,target.id,scope,row=>row.tasks),assignments[0])
})

test("the incident and task routes render a focus effect and fallback after their existing visibility filters",()=>{
 const read=p=>readFileSync(new URL("../"+p,import.meta.url),"utf8")
 const appIncidents=read("app/(app)/incidents/page.tsx")
 const appTasks=read("app/(app)/tasks/manager-page.tsx")
 assert.ok(appIncidents.indexOf("responsiblePairs.has")<appIncidents.indexOf("findResponsibleNotificationTarget(visibleIncidents"))
 assert.ok(appTasks.indexOf("activeResponsibleWorkplaceIds.has")<appTasks.indexOf("findResponsibleNotificationTarget(visibleAssignments"))
 assert.match(appIncidents,/<ResponsibleNotificationFocus anchor=\{incidentAnchor\}/)
 assert.match(appTasks,/<ResponsibleNotificationFocus anchor=\{taskAnchor\}/)
 assert.match(appIncidents,/role="status"[^>]+>\{responsibleNotificationUnavailable\[locale\]/)
 assert.match(appTasks,/role="status"[^>]+>\{unavailableCopy\}/)
 assert.doesNotMatch(appIncidents,/\.eq\('id',\s*(requestedIncident|params.incident)/)
 assert.doesNotMatch(appTasks,/\.eq\('id',\s*(requestedTask|params.task)/)
})

test("the signed notification route and standalone parser keep the focus ID and context intact",()=>{
 for(const [route,entity] of [["incidents","incident"],["tasks","task"]]){
  const href=`/${route}?event=${target.event_id}&workplace=${target.workplace_id}&${entity}=${target.id}#${entity}-${target.id}`
  assert.equal(safeNotificationPath(href),href)
  const url=new URL(href,"https://crew.example.test")
  const params=originalSearchParams(url.search)
  assert.equal(findResponsibleNotificationTarget([target],notificationTargetId(params[entity]),params,row=>row),target)
  assert.equal(url.hash,`#${entity}-${target.id}`)
 }
})
