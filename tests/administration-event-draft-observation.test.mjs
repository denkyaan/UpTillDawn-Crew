import test from 'node:test'
import assert from 'node:assert/strict'
import {canPrefillAdministrationDraft} from '../lib/administration/event-draft-observation.ts'

const draft={name:'Crew planning',start_at:'2030-07-01T10:00:00.123455Z',end_at:'2030-07-01T10:00:00.123456Z',
 venue:'Fixture room',address:'Fixture street',latitude:0,longitude:10}

test('editable drafts distinguish an explicitly cleared location from absent or invalid fields',()=>{
 for(const patch of [{},{latitude:-90,longitude:180},{venue:null,address:null,latitude:null,longitude:null},
   {address:'Manually entered address',latitude:null,longitude:null}]){
  assert.equal(canPrefillAdministrationDraft({...draft,...patch}),true)
 }
 for(const patch of [
  {name:null},{name:'  '},{start_at:draft.end_at},{end_at:'infinity'},{start_at:'2030-06-31T12:00:00Z'},
  {venue:undefined},{address:undefined},{latitude:null},{longitude:181},{latitude:91},{latitude:NaN},{longitude:'10'},
 ]){
  assert.equal(canPrefillAdministrationDraft({...draft,...patch}),false)
 }
})
