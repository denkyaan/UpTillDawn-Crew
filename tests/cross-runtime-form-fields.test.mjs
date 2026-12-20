import test from 'node:test'
import assert from 'node:assert/strict'
import {z} from 'zod'
import {administrationDraftFields} from '../lib/administration/event-draft-input.ts'
import {requireFormUuid} from '../lib/form-uuid.ts'
import {handoverSaveFields} from '../lib/operations/handover-form.ts'

test('standalone forms retain the original date and UUID constraints',()=>{
 const legacyInstant=z.iso.datetime({offset:true})
 for(const start of [
  '2028-02-29T23:59:59.123456+01:00','2026-03-29T01:59:59Z','2026-11-12T12:00:00-03:30',
  '2026-02-29T12:00:00Z','2026-02-30T12:00:00Z','2026-04-31T12:00:00Z',
  '2026-11-12T24:00:00Z','2026-11-12T12:00Z','2026-11-12T12:00:00+24:00',
  '2026-11-12T12:00:00+01:60','2026-11-12T12:00:00','2026-11-12T12:00:60Z'
 ]){
  const form=new FormData()
  for(const [k,v] of Object.entries({name:'Fixture event',start_at:start,end_at:'2030-01-01T22:00:00Z'}))form.set(k,v)
  if(legacyInstant.safeParse(start).success)assert.equal(administrationDraftFields(form).p_start_at,new Date(start).toISOString())
  else assert.throws(()=>administrationDraftFields(form),/Controleer/)
 }
 const legacyUuid=z.uuid()
 for(const value of [
  'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa','AAAAAAAA-AAAA-8AAA-BAAA-AAAAAAAAAAAA',
  'aaaaaaaa-aaaa-0aaa-8aaa-aaaaaaaaaaaa','aaaaaaaa-aaaa-4aaa-7aaa-aaaaaaaaaaaa',
  '00000000-0000-0000-0000-000000000000','ffffffff-ffff-ffff-ffff-ffffffffffff',
  'FFFFFFFF-FFFF-FFFF-FFFF-FFFFFFFFFFFF','not-a-uuid','',undefined,null
 ]){
  if(legacyUuid.safeParse(value).success)assert.equal(requireFormUuid(value),value)
  else assert.throws(()=>requireFormUuid(value),/Invalid UUID/)
 }
})
test('overdracht accepteert alleen expliciete booleaanse status of geen waarde',()=>{
 const form=new FormData(),uid='aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa'
 form.set('event_id',uid)
 form.set('workplace_id',uid)
 assert.equal(handoverSaveFields(form).p_mark_ready,false)
 form.set('mark_ready','false')
 assert.equal(handoverSaveFields(form).p_mark_ready,false)
 for(const value of ['','on','TRUE','1']){
  form.set('mark_ready',value)
  assert.throws(()=>handoverSaveFields(form),/overdrachtstatus/)
 }
 form.set('mark_ready','true')
 assert.throws(()=>handoverSaveFields(form),/verantwoordelijke/)
 form.set('incoming_user_id',uid)
 assert.equal(handoverSaveFields(form).p_mark_ready,true)
})
