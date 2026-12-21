import test from 'node:test'
import assert from 'node:assert/strict'
import {operationalArtistSample,operationalBackstageEvidence,operationalEventEvidence,assistantExactCount,readOperationalSource,operationalInventoryEvidence} from '../lib/administration/assistant-evidence.ts'

const event='de40ae4c-018f-4fa2-bbee-dc3474bd9fdd'
const other='ca40ae4c-018f-4fa2-bbee-dc3474bd9fdd'
const guest='ba12cf6e-deee-4111-beaa-89170a8d462c'
const sibling='aa12cf6e-deee-4111-beaa-89170a8d462c'

test('operational event summary preserves a real sibling and does not present an invalid event as confirmed',()=>{
 const valid={id:event,name:'Stage event'}
 const inconsistent={id:'event pending confirmation',name:'Display placeholder'}
 const elsewhere={id:other,name:'Other event'}
 assert.deepEqual(operationalEventEvidence([valid,inconsistent],event),{rows:[valid],incomplete:true})
 assert.deepEqual(operationalEventEvidence([valid,elsewhere],event),{rows:[valid],incomplete:false})
 assert.deepEqual(operationalEventEvidence([valid,inconsistent]),{rows:[valid],incomplete:true})
 assert.deepEqual(operationalEventEvidence([valid,{...valid,id:event.toUpperCase()},elsewhere]),{rows:[elsewhere],incomplete:true})
})

test('ambiguous backstage evidence never turns into a definitive artist-arrival status',()=>{
 const confirmed={event_id:event,guestlist_entry_id:guest,artist_received:true}
 const duplicate={...confirmed,event_id:event.toUpperCase(),guestlist_entry_id:guest.toUpperCase(),artist_received:false}
 const otherGuest={event_id:other,guestlist_entry_id:sibling,artist_received:false}
 const broken={event_id:event,guestlist_entry_id:'guest pending confirmation',artist_received:true}
 const observed=operationalBackstageEvidence([confirmed,duplicate,otherGuest,broken])
 assert.deepEqual(observed,{rows:[otherGuest],incomplete:true})
 const artist={id:guest,event_id:event,name:'Night Train',entry_type:'artist',spots_total:1,spots_checked_in:1}
 const result=operationalArtistSample([artist,{...artist,id:'pending'}],observed.rows,event)
 assert.deepEqual(result,{items:[{eventId:event,name:'Night Train',present:true,checkedIn:1,totalSpots:1,backstage:null}],metadata:null})
 assert.equal(operationalArtistSample([artist],[{...confirmed,guestlist_entry_id:guest.toUpperCase()}],event).items[0].backstage,true)
})

test('assistant source receipts distinguish an available empty result from an unavailable query',async()=>{
 const signal=new AbortController().signal
 for(const [kind,response,expected] of [
  ['list',{data:[],error:null},{data:[],error:null}],
  ['list',{data:void 0,error:null},{data:null,error:'unavailable'}],
  ['list',{data:[null],error:null},{data:null,error:'unavailable'}],
  ['object',{data:{ready:false},error:null},{data:{ready:false},error:null}],
  ['object',{data:[],error:null},{data:null,error:'unavailable'}],
  ['object',{data:null,error:{code:'PGRST000'}},{data:null,error:'unavailable'}],
 ]){
  let reads=0
  const result=await readOperationalSource({retry(enabled){
   assert.equal(enabled,false)
   return {abortSignal(related){
    assert.ok(related instanceof AbortSignal)
    reads++
    return Promise.resolve(response)
   }}
  }},signal,kind)
  assert.deepEqual(result,expected)
  assert.equal(reads,1)
 }
 assert.deepEqual(assistantExactCount({status:'fulfilled',value:{count:0,error:null}},{period:'this week'}),
  {period:'this week',count:0,complete:true})
 for(const count of [NaN,-1,'1',Number.MAX_SAFE_INTEGER+1])
  assert.deepEqual(assistantExactCount({status:'fulfilled',value:{count,error:null}}),{available:false})
})

test('inventory evidence retains confirmed shortfalls without turning an unusable item into zero',()=>{
 const low={name:'Water',available_quantity:8,reorder_threshold:8,missing_quantity:0,damaged_quantity:0}
 const healthy={...low,name:'Cola',available_quantity:21}
 const damaged={...healthy,name:'Flightcase',damaged_quantity:1}
 const unavailable={...healthy,name:'Ginger ale',available_quantity:null}
 assert.deepEqual(operationalInventoryEvidence([low,healthy,damaged,unavailable]),{exceptions:[low,damaged],incomplete:true})
})
