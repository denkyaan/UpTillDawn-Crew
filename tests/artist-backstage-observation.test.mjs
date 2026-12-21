import test from 'node:test'
import assert from 'node:assert/strict'
import {isArtistBackstageChecklistRow,observeArtistBackstageChecklist} from '../lib/events/artist-backstage-observation.ts'

const event='370dbffb-de3c-47b6-a400-f1ee2102be38',other='370dbffb-de3c-47b6-a400-f1ee2102be39'
const first={guestlist_entry_id:'1f210f60-5f8a-40b5-a86b-ccda3593be3f',event_id:event,drinks:'2 waters',
 hospitality_notes:null,drinks_ready:false,artist_received:false,drinks_ready_at:null,artist_received_at:null}
const second={...first,guestlist_entry_id:'2f210f60-5f8a-40b5-a86b-ccda3593be3f',
 drinks:null,hospitality_notes:'Quiet arrival',drinks_ready:true,artist_received:true,
 drinks_ready_at:'2034-01-03T11:35:12.123456+01:00',artist_received_at:'2034-01-03 10:37:10.123456+00'}
test('an acknowledged empty backstage list or both valid independent checklist flags are usable',()=>{
 assert.deepEqual(observeArtistBackstageChecklist([],event),[])
 assert.deepEqual(observeArtistBackstageChecklist([first,second],event),[first,second])
 assert.equal(isArtistBackstageChecklistRow(second,event),true)
})
test('unverified or ambiguous checklist data cannot appear as confirmed readiness or hospitality',()=>{
 for(const value of [
  null,undefined,{},[null],[[]],[{...first,event_id:other}],[{...first,guestlist_entry_id:'Unknown assignment'}],
  [{...first,drinks_ready:'false'}],[{...first,artist_received:0}],[{...first,drinks:['water']}],
  [{...first,hospitality_notes:{draft:'not read'}}],[{...first,drinks_ready_at:'2034-02-31T12:00:00Z'}],
  [{...first,artist_received_at:12}],[{...first,artist_received_at:undefined}],
  [first,{...first,guestlist_entry_id:first.guestlist_entry_id.toUpperCase(),drinks_ready:true}],
 ])assert.equal(observeArtistBackstageChecklist(value,event),null)
})
