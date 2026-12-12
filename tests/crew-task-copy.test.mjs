import assert from 'node:assert/strict'
import test from 'node:test'
import {statuses,taskCopy,taskStatusLabel} from '../lib/crew-task-copy.ts'

test('all four task labels keep exact signed status values and preserve unfamiliar values',()=>{
 assert.deepEqual(statuses,['NOT STARTED','IN PROGRESS','COMPLETED'])
 const expected={
  nl:['NIET GESTART','BEZIG','VOLTOOID'],en:['NOT STARTED','IN PROGRESS','COMPLETED'],
  fr:['NON COMMENCÉE','EN COURS','TERMINÉE'],de:['NICHT BEGONNEN','IN ARBEIT','ABGESCHLOSSEN'],
 }
 for(const [locale,labels] of Object.entries(expected)){
  assert.deepEqual(statuses.map(value=>taskStatusLabel(locale,value)),labels)
  assert.ok(taskCopy[locale].confirmError.trim())
  assert.equal(taskStatusLabel(locale,'CANCELLED'),'CANCELLED')
 }
})
