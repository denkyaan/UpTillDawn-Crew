import test from 'node:test'
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'

test('core automation vocabulary and actual scheduler retain enabled, event and workplace gates', async () => {
  const source = await readFile(new URL('../lib/automation-engine.ts', import.meta.url), 'utf8')
  for (const trigger of ['shift-starting','shift-started','shift-ended','task-overdue','briefing-updated','incident-created','occupancy-changed','event-phase-changed']) assert.ok(source.includes(`'${trigger}'`))
  for (const action of ['notify-user','notify-responsible','notify-admin','create-task','reset-briefing-confirmation','escalate-incident']) assert.ok(source.includes(`'${action}'`))
  const scheduler = await readFile(new URL('../supabase/migrations/20261203195100_isolate_automation_cycle_failures.sql', import.meta.url), 'utf8')
  const operational = await readFile(new URL('../supabase/migrations/20261203200200_align_planning_and_timesheet_automation.sql', import.meta.url), 'utf8')
  assert.match(scheduler, /upt_private\.automation_enabled\(v_lane,true\)/)
  assert.match(scheduler, /where enabled and automation_key=any\(v_rules\)/)
  assert.match(operational, /where ra\.event_id=v_row\.event_id and ra\.workplace_id=v_row\.workplace_id/)
  assert.match(operational, /ra\.event_id=h\.event_id and ra\.workplace_id=h\.workplace_id and ra\.user_id=h\.incoming_responsible_id/)
})

test('event templates support selective cloning', async () => {
  const source = await readFile(new URL('../lib/event-template.ts', import.meta.url), 'utf8')
  for (const section of ['workplaces','roles','shifts','briefing','tasks','checklists','responsibles','automations']) assert.ok(source.includes(`'${section}'`))
})

test('post-event reporting includes attendance, net work and completion metrics', async () => {
  const source = await readFile(new URL('../lib/post-event-report.ts', import.meta.url), 'utf8')
  assert.match(source, /workedMinutes - input\.breakMinutes/)
  assert.match(source, /netWorkedMinutes - input\.plannedMinutes/)
  assert.match(source, /attendanceRate/)
  assert.match(source, /taskCompletionRate/)
})
