import assert from 'node:assert/strict'
import test from 'node:test'
import {adminSelectionFromLocation,EMPTY_ADMIN_SELECTION,mergeAdminSelection,restoreAdminSelection} from '../lib/admin-selection.ts'

const eventA='41c1d478-d738-4648-8824-f9ccf21ca701'
const eventB='d4e22682-f91f-4d6e-85ea-677123ef9161'
const workplaceA='6ebe57fe-949f-4e31-bb5f-da5b0456de88'
const workplaceB='6cebaa98-4a05-4d49-a0ac-5dd31f8afbed'
const saved={eventId:eventA,workplaceId:workplaceA,userId:'8bf9ce34-a2c7-4a1f-bfff-76b309e31be4',
 shiftId:'2d4d62fa-6922-4c45-ae99-fd61c7afec8c',focus:'inventory'}

test('an explicit different event keeps no implicit scope from the previous event',()=>{
 assert.deepEqual(mergeAdminSelection(saved,{eventId:eventB,focus:'briefing'}),
  {...EMPTY_ADMIN_SELECTION,eventId:eventB,focus:'briefing'})
 assert.deepEqual(mergeAdminSelection(saved,{eventId:eventB,workplaceId:workplaceB}),
  {...EMPTY_ADMIN_SELECTION,eventId:eventB,workplaceId:workplaceB})
 assert.deepEqual(mergeAdminSelection(saved,{eventId:null}),EMPTY_ADMIN_SELECTION)
})
test('links and explicit updates within the same event preserve the remaining scope',()=>{
 assert.deepEqual(mergeAdminSelection(saved,{eventId:eventA.toUpperCase(),focus:'briefing'}),
  {...saved,focus:'briefing'})
 assert.deepEqual(mergeAdminSelection(saved,{userId:null}),{...saved,userId:null})
 assert.deepEqual(mergeAdminSelection(saved,{}),saved)
})
test('restoring explicit URL scope does not mix in stale or malformed browser preferences',()=>{
 const restored=mergeAdminSelection(EMPTY_ADMIN_SELECTION,{...saved,focus:{other:true},shiftId:42})
 assert.deepEqual(restored,{...saved,focus:null,shiftId:null})
 assert.deepEqual(mergeAdminSelection(restored,{eventId:eventB}),{...EMPTY_ADMIN_SELECTION,eventId:eventB})
})

test('legacy persisted cross-event associations are cleared, not adopted as trusted context',()=>{
 assert.deepEqual(restoreAdminSelection({...saved,eventId:eventB},{eventId:eventB}),
  {...EMPTY_ADMIN_SELECTION,eventId:eventB})
 assert.deepEqual(restoreAdminSelection({...saved,scoped:1},{eventId:eventA}),saved)
 assert.deepEqual(restoreAdminSelection({...saved,eventId:eventB},{eventId:eventB,workplaceId:workplaceB}),
  {...EMPTY_ADMIN_SELECTION,eventId:eventB,workplaceId:workplaceB})
 assert.deepEqual(restoreAdminSelection([saved],{}),EMPTY_ADMIN_SELECTION)
})

test('notification and page entry select the event in a command path over conflicting query details',()=>{
 for(const root of ['/events','/portals/administration/modules/events']){
  assert.deepEqual(adminSelectionFromLocation(new URL('https://fixture.invalid'+root+'/'+eventB+'/command?event='+eventA)),
   {...EMPTY_ADMIN_SELECTION,eventId:eventB})
 }
 assert.deepEqual(adminSelectionFromLocation(new URL('https://fixture.invalid/events?event='+eventA+'&workplace='+workplaceA)),
  {...EMPTY_ADMIN_SELECTION,eventId:eventA,workplaceId:workplaceA})
})
