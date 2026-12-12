import test from "node:test"
import assert from "node:assert/strict"
import {readFileSync} from "node:fs"
import {copy,languages} from "../src/shared/i18n.ts"
const active=readFileSync(new URL("../../app/(app)/portals/promotion/tasks/page.tsx",import.meta.url),"utf8")
const native=readFileSync(new URL("../src/api/native-final-operations-actions.ts",import.meta.url),"utf8")
test("mounted Promotion reads only own scoped assignments and associated evidence",()=>{
 assert.ok(active.includes('.from("task_assignments")'))
 assert.ok(active.includes('.eq("user_id",user.id).or("portal_scope.is.null,portal_scope.eq.promotion")'))
 assert.ok(active.includes('tasks!inner(id,title,description,event_id,updated_at,promotion_only)'))
 assert.ok(active.includes('.range(offset,offset+100)'))
 assert.ok(active.includes('.eq("submitted_by",user.id).in("assignment_id",visibleAssignmentIds)'))
 assert.ok(!active.includes('.from("tasks")'))
 assert.ok(!active.slice(active.indexOf("export default async function PromotionTasks")).includes(".update("))
})
test("starting own promotion uses promotion-specific audited RPC, never generic completion",()=>{
 const ops=native.slice(native.indexOf('case "changePromotionTaskStatus":'),native.indexOf('case "createProposal":'))
 assert.ok(ops.includes('rpc("upt_start_promotion_task",{p_assignment:id})'))
 assert.ok(ops.includes('rpc("upt_promotion_is_blocked")'))
 assert.ok(ops.includes('.eq("id",id).eq("user_id",actor.id).maybeSingle()'))
 assert.ok(ops.includes('assignment.portal_scope==="event_operations"'))
 assert.ok(!ops.includes('upt_complete_promotion_task'))
 assert.ok(active.includes('action={changePromotionTaskStatus}'))
 assert.ok(active.includes('if(!validAssignmentId(id)||status!=="IN PROGRESS")'))
})
test("Promotion status, availability and evidence limitations are translated in four locales",()=>{
 for(const locale of languages){
  const t=copy(locale)
  for(const key of ["promotionNotStarted","promotionInProgress","promotionCompleted","promotionCancelled","promotionAssignmentsNotice","promotionStartTask","promotionStartFailed","promotionEvidencePending"])
   assert.ok(t[key].length>=3,locale+":"+key)
 }
})
