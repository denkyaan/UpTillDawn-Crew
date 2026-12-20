// Generated from app/(app)/portals/administration/promotion-tasks/page.tsx by modern/scripts/generate-original-actions.mjs. Do not edit.
import "server-only"
import { confirmTaskAssignmentRemoval, readTaskRemovalScope, TaskSaveUnconfirmed } from "@/lib/crew/task-assignment-confirmation";
import { requestQueryOnce } from "@/lib/request-deadline";
import { promotionTaskWriteFeedback } from "@/lib/administration/promotion-task-receipt";
import { revalidatePath } from "next/cache";
import { getCurrentUser } from "@/lib/actions/auth";
import { createClient } from "@/lib/supabase/crew-server";
import { removeGeneralPromotionAssignment } from "@/lib/actions/promotion-tasks";
export async function assignPromotionTask(form: FormData) {
    "use server";
    const actor = await getCurrentUser();
    if (!actor || (!actor.realIsAdmin && !actor.isOwner) || (!actor.approved && !actor.isOwner) || (actor.account_blocked && !actor.isOwner))
        throw new Error("Admin authorization required");
    if (form.get("operation") === "classify") {
        const assignment = String(form.get("assignment_id") ?? "");
        const scope = String(form.get("portal_scope") ?? "");
        if (!/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(assignment) || !["promotion", "event_operations"].includes(scope))
            throw new Error("Invalid task classification");
        const db = await createClient();
        const result = await promotionTaskWriteFeedback(() => db.rpc("upt_admin_classify_event_task_assignment", { p_assignment: assignment, p_scope: scope }), assignment);
        if (result === "unconfirmed")
            throw new TaskSaveUnconfirmed();
        if (result)
            throw new Error("Task classification failed");
        revalidatePath("/portals/administration/promotion-tasks");
        revalidatePath("/admin/management/promotion-tasks");
        revalidatePath("/portals/promotion/tasks");
        revalidatePath("/portals/promotion");
        revalidatePath("/tasks");
        return;
    }
    const task = String(form.get("task_id") ?? "");
    const user = String(form.get("user_id") ?? "");
    const uuid = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;
    if (!uuid.test(task) || !uuid.test(user))
        throw new Error("Invalid task or user");
    const db = await createClient();
    const { data: target, error: taskError } = await db.from("tasks").select("id,event_id").eq("id", task).maybeSingle();
    if (taskError || target?.id !== task || !target.event_id)
        throw new Error("Only event tasks can be assigned through this workflow");
    const { data: membership, error: membershipError } = await db.from("event_members").select("user_id").eq("event_id", target.event_id).eq("user_id", user).maybeSingle();
    if (membershipError || membership?.user_id !== user)
        throw new Error("User is not a member of this event");
    const { data: profile, error: profileError } = await db.rpc("upt_visible_operational_profiles", undefined, { get: true }).select("id").eq("id", user).eq("approved", true).maybeSingle();
    if (profileError || profile?.id !== user)
        throw new Error("User is not an approved member");
    const result = await promotionTaskWriteFeedback(() => db.rpc("upt_admin_assign_event_promotion_task", { p_task: task, p_user: user }));
    if (result === "unconfirmed")
        throw new TaskSaveUnconfirmed();
    if (result)
        throw new Error("Task assignment failed");
    revalidatePath("/portals/administration/promotion-tasks");
    revalidatePath("/admin/management/promotion-tasks");
}
export async function removePromotionAssignment(form: FormData) {
    "use server";
    const actor = await getCurrentUser();
    if (!actor || (!actor.realIsAdmin && !actor.isOwner) || (!actor.approved && !actor.isOwner) || (actor.account_blocked && !actor.isOwner))
        throw new Error("Admin authorization required");
    const id = String(form.get("assignment_id") ?? "");
    if (!/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(id))
        throw new Error("Invalid assignment");
    const db = await createClient();
    const { data: assignment, error: lookupError } = await readTaskRemovalScope(signal => requestQueryOnce(db.from("task_assignments").select("id,task_id,portal_scope").eq("id", id).maybeSingle(), signal));
    if (lookupError || assignment?.id !== id || assignment.portal_scope === "event_operations")
        throw new Error("Promotion assignment not found");
    const { data: eventTask, error: taskLookupError } = await readTaskRemovalScope(signal => requestQueryOnce(db.from("tasks").select("id,event_id").eq("id", assignment.task_id).maybeSingle(), signal));
    if (!taskLookupError && eventTask?.id === assignment.task_id && eventTask.event_id === null) {
        await removeGeneralPromotionAssignment(form);
        return;
    }
    if (taskLookupError || eventTask?.id !== assignment.task_id || !eventTask.event_id)
        throw new Error("Only event task assignments can be removed through this workflow");
    if (!await confirmTaskAssignmentRemoval(signal => requestQueryOnce(db.rpc("upt_remove_task_assignment", { p_assignment: id }), signal)))
        throw new Error("Could not remove task assignment");
    revalidatePath("/portals/administration/promotion-tasks");
    revalidatePath("/admin/management/promotion-tasks");
}
