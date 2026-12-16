import test from 'node:test'
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { declineRequiresReason, availabilityWindowIsValid, canAcceptShift } from '../lib/crew-self-service.ts'

test('declining an assigned shift requires an explicit reason', () => {
  assert.equal(declineRequiresReason({
    shiftId: 'shift',
    userId: 'user',
    response: 'declined',
    reason: 'Niet beschikbaar',
    updatedAt: 0,
  }), false)

  assert.equal(declineRequiresReason({
    shiftId: 'shift',
    userId: 'user',
    response: 'declined',
    reason: '   ',
    updatedAt: 0,
  }), true)
})

test('shift actions integrate accept decline and admin reassignment', async () => {
  const source = await readFile(new URL('../lib/actions/uptilldawn.ts', import.meta.url), 'utf8')
  assert.match(source, /export async function declineShift/)
  assert.match(source, /declineRequiresReason/)
  assert.match(source, /upt_respond_shift/)
  assert.match(source, /p_response:'declined'/)
  assert.match(source, /export async function reassignShift/)
  assert.match(source, /upt_reassign_shift/)
  assert.match(source, /upt_admin_set_responsible_assignment/)
  const migration = await readFile(new URL('../supabase/migrations/20261126210000_event_template_and_responsible_atomicity.sql', import.meta.url), 'utf8')
  const responsible = migration.slice(migration.indexOf('CREATE OR REPLACE FUNCTION public.upt_admin_set_responsible_assignment'))
  assert.match(responsible, /s\.response_status<>'declined'/)
  assert.match(responsible, /candidate\.response_status<>'declined'/)
  assert.match(responsible, /existing\.response_status<>'declined'/)
})

test('merged workplace shift UI exposes response state refusal and controlled reassignment', async () => {
  const [page,planner] = await Promise.all([
    readFile(new URL('../components/crew/workplace-workspace.tsx', import.meta.url), 'utf8'),
    readFile(new URL('../components/crew/workplace-shift-planner.tsx', import.meta.url), 'utf8'),
  ])
  for (const label of ['WACHT OP REACTIE','SHIFT GEWEIGERD','ALSNOCH BEVESTIGEN','DIENST WEIGEREN','HERPLAN DIENST']) {
    assert.ok(planner.includes(label), label)
  }
  assert.match(page, /response_reason/)
  assert.match(planner, /declineShift/)
  assert.match(planner, /reassignShift/)
  assert.match(page, /plannerPeopleByEvent/)
})

test('declined shifts are excluded from staffing coverage', async () => {
  const source = await readFile(new URL('../components/crew/workplace-workspace.tsx', import.meta.url), 'utf8')
  assert.match(source, /neq\('response_status','declined'\)/)
})

test('database migration makes shift response and reassignment auditable and authoritative', async () => {
  const source = await readFile(new URL('../supabase/migrations/20260927085413_shift_self_service_reassignment.sql', import.meta.url), 'utf8')
  for (const column of ['response_status','response_reason','responded_at']) assert.ok(source.includes(column))
  assert.match(source, /shifts_response_status_check/)
  assert.match(source, /shifts_response_reason_check/)
  assert.match(source, /create or replace function public\.upt_respond_shift/)
  assert.match(source, /create or replace function public\.upt_reassign_shift/)
  assert.match(source, /response_status <> 'declined'/)
  assert.match(source, /shift\.declined/)
  assert.match(source, /shift\.accepted/)
  assert.match(source, /shift\.reassigned/)
  assert.match(source, /confirmation_revision=now\(\)/)
  assert.match(source, /revoke all on function public\.upt_respond_shift/)
  assert.match(source, /revoke all on function public\.upt_reassign_shift/)
})

test('availability windows reject non-finite and fractional timestamps and unsupported statuses',()=>{
 const base={startsAt:1000,endsAt:2000,status:'available'}
 assert.equal(availabilityWindowIsValid(base),true)
 for(const patch of [{startsAt:NaN},{endsAt:Infinity},{startsAt:1000.5},{endsAt:1000},{endsAt:999},{status:'unknown'}]){
  assert.equal(availabilityWindowIsValid({...base,...patch}),false,JSON.stringify(patch))
 }
})
test('shift acceptance requires valid assignee identity and response metadata',()=>{
 const base={shiftId:'shift-1',userId:'user-1',response:'pending',updatedAt:0}
 assert.equal(canAcceptShift(base),true)
 assert.equal(canAcceptShift({...base,response:'declined'}),true)
 for(const patch of [{shiftId:' '},{userId:''},{updatedAt:NaN},{updatedAt:Infinity},{response:'accepted'},{response:'unknown'}]){
  assert.equal(canAcceptShift({...base,...patch}),false,JSON.stringify(patch))
 }
})
