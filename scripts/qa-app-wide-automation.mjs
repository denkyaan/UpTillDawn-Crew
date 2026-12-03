import {readFileSync} from "node:fs"
import {pathToFileURL} from "node:url"
import assert from "node:assert/strict"
import {verifyErrorAiAttemptLeases} from "./qa-error-ai-attempt-leases.mjs"
import {verifyDriverMileage} from "./qa-driver-mileage-fixture.mjs"
import {verifyInventoryDiscrepancySummary} from "./qa-inventory-discrepancy-summary.mjs"
import {verifyPayrollReadiness} from "./qa-payroll-readiness-fixture.mjs"

// The runner uses in-memory PostgreSQL only. No database URL, provider key,
// or live connection is accepted.
const modulePath=process.argv[2]
assert.ok(modulePath?.startsWith("/"),"Provide the local PGlite module entry file")
const {PGlite}=await import(pathToFileURL(modulePath).href)
const read=path=>readFileSync(new URL("../"+path,import.meta.url),"utf8")

let db=new PGlite()
try{
 await db.exec(`
   create role anon;
   create role authenticated;
   create schema upt_private;
   create table public.automation_rules (
     automation_key text primary key, enabled boolean, last_run_at timestamptz);
   insert into public.automation_rules values
   ('shift_reminders',true,null),('break_reminders',true,null),('operational_alerts',true,null),
   ('incident_escalation',true,null),('platform_intelligence',true,null),('data_anomalies',true,null),
   ('account_approval_reminder',true,null),('event_readiness',true,null),('event_close_ready',true,null),
   ('open_task_shift_reminder',true,null),('responsible_ops_watch',true,null),('staff_ops_watch',true,null);
   create function upt_private.automation_enabled(p_key text,p_default boolean default true)
   returns boolean language sql stable as $f$
     select coalesce((select enabled from public.automation_rules where automation_key=p_key),p_default)
   $f$;
 `)
 await db.exec(read("supabase/migrations/20261203195100_isolate_automation_cycle_failures.sql"))
 await db.exec(read("tests/sql/automation-cycle-lane-isolation.sql"))
 const {rows}=await db.query("select count(*)::int as dirty from public.automation_rules where last_run_at is not null")
 assert.equal(rows[0].dirty,0,"scheduler fixture transaction was not rolled back")
 console.log("PASS scheduler: independent lanes, truthful heartbeat, no open role execution")
}finally{await db.close()}

db=new PGlite()
try{
 for(const file of ["tests/fixtures/automation-handoff/setup.sql",
  "supabase/migrations/20261203200200_align_planning_and_timesheet_automation.sql",
  // Exact reapply must neither fail nor attach a second intake trigger.
  "supabase/migrations/20261203200200_align_planning_and_timesheet_automation.sql",
  "tests/fixtures/automation-handoff/assertions.sql",
  "tests/fixtures/automation-handoff/reminders.sql"])await db.exec(read(file))
 const {rows}=await db.query("select count(*)::int as dirty from crew_notifications")
 assert.equal(rows[0].dirty,0,"handoff fixture did not roll back")
 console.log("PASS planning and staff/administration handoff: FIFO, preference, eligible accounts, no assignment or timesheet approval, one correctly scoped notice")
 console.log("PASS handover and administration deadlines: current workplace scope, active office access and exact case link")
 console.log("PASS registration and staff reminders: verified pending only; no blocked recipient, declined shift or completed assignment; no duplicate or auto-approval")
}finally{await db.close()}

await verifyPayrollReadiness(modulePath)

await verifyDriverMileage(modulePath)
await verifyInventoryDiscrepancySummary(modulePath)
await verifyErrorAiAttemptLeases(modulePath)
