import test from 'node:test'
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import {
  responsibleCoverageGaps,
  responsibleCoverageIsComplete,
} from '../lib/responsible-coverage-health.ts'

test('responsible coverage reports uncovered scheduled intervals', () => {
  const shifts = [
    { userId: 'staff', workplaceId: 'w1', startsAt: 0, endsAt: 100 },
    { userId: 'lead', workplaceId: 'w1', startsAt: 20, endsAt: 80 },
  ]
  const assignments = [{ userId: 'lead', workplaceId: 'w1' }]

  assert.deepEqual(responsibleCoverageGaps('w1', shifts, assignments), [
    { startsAt: 0, endsAt: 20 },
    { startsAt: 80, endsAt: 100 },
  ])
  assert.equal(responsibleCoverageIsComplete('w1', shifts, assignments), false)
})

test('responsible coverage is complete when a responsible shift spans all scheduled work', () => {
  const shifts = [
    { userId: 'staff', workplaceId: 'w1', startsAt: 10, endsAt: 40 },
    { userId: 'lead', workplaceId: 'w1', startsAt: 0, endsAt: 50 },
  ]
  const assignments = [{ userId: 'lead', workplaceId: 'w1' }]

  assert.deepEqual(responsibleCoverageGaps('w1', shifts, assignments), [])
  assert.equal(responsibleCoverageIsComplete('w1', shifts, assignments), true)
})

test('responsible assignment uses the existing locked SQL transaction before changing roles',async()=>{
 const source=await readFile(new URL('../lib/actions/uptilldawn.ts',import.meta.url),'utf8')
 const start=source.indexOf('async function setResponsibleAssignment')
 const end=source.indexOf('export async function createShift',start)
 const block=source.slice(start,end)
 assert.match(block,/adminClient\(\)/)
 assert.match(block,/upt_admin_set_responsible_assignment/)
 assert.doesNotMatch(block,/upt_admin_set_account|\.upsert\(|\.delete\(/)
 const migration=await readFile(new URL('../supabase/migrations/20261126210000_event_template_and_responsible_atomicity.sql',import.meta.url),'utf8')
 const command=migration.slice(migration.indexOf('CREATE OR REPLACE FUNCTION public.upt_admin_set_responsible_assignment'))
 const locked=command.indexOf('FROM public.profiles WHERE id=p_user FOR UPDATE')
 const overlap=command.indexOf('candidate.scheduled_start<existing.scheduled_end')
 const role=command.indexOf("upt_admin_set_account(p_user,true,'responsible_lead')")
 assert.ok(locked>=0&&overlap>locked&&role>overlap)
 assert.match(command,/candidate.scheduled_end>existing.scheduled_start/)
 assert.match(command,/upt_is_admin\(v_actor\)/)
})

test('workplace management surfaces responsible coverage health from scheduled shifts', async () => {
  const source = await readFile(new URL('../components/crew/workplace-workspace.tsx', import.meta.url), 'utf8')
  assert.match(source, /responsibleCoverageGaps/)
  assert.match(source, /scheduled_start,scheduled_end/)
  assert.match(source, /DEKKING OK/)
  assert.match(source, /DEKKINGSGAT/)
})
