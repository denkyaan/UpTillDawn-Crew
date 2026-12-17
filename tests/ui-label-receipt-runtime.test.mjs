import test from 'node:test'
import assert from 'node:assert/strict'
import {nlRole,nlStatus} from '../lib/ui-nl.ts'

test('fallback status and role labels stay strings and preserve unfamiliar values',()=>{
 for(const input of [null,undefined,'']){
  assert.equal(nlStatus(input),'')
  assert.equal(nlRole(input),'')
 }
 for(const input of ['future value','constructor','__proto__','toString']){
  assert.equal(nlStatus(input),input)
  assert.equal(nlRole(input),input)
 }
 assert.equal(nlStatus('  IN PROGRESS  '),'Bezig')
 assert.equal(nlStatus('ACKNOWLEDGED'),'Erkend')
 assert.equal(nlStatus('draft'),'Concept')
 assert.equal(nlRole('responsible_lead'),'Verantwoordelijke')
 assert.equal(nlRole('employee'),'Personeel')
 assert.equal(nlRole('admin'),'Beheerder')
})
