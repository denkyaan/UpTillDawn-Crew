import test from 'node:test'
import assert from 'node:assert/strict'
import {parseDrawerListing,parseDrawerResult} from '../lib/sales/ordinary-drawer-closeout.ts'

const id=n=>'40000000-0000-4000-8000-'+String(n).padStart(12,'0')
const scope={eventId:id(1),workplaceId:id(2)}
const window={id:id(3),workplaceId:scope.workplaceId,station:'tokens',
 startsAt:'2026-10-25T02:05:00+02:00',endsAt:'2026-10-25T02:05:00+01:00'}
const listed={...scope,status:'listed',windows:[window],hasOrphans:true}
const preview={...scope,drawerWindowId:window.id,station:window.station,status:'ready',
 fingerprint:'f'.repeat(64),receiptCount:2,bookedCents:600}
const saved={...preview,status:'confirmed',confirmedAt:'2026-10-25T01:10:00+00:00',requestId:id(4),
 openingCents:400,countedCents:950,differenceCents:-50}

test('drawer list rejects mismatch, duplicate windows, noncash station, malformed and empty time intervals',()=>{
 assert.deepEqual(parseDrawerListing(listed,scope),{status:'listed',windows:[window],hasOrphans:true})
 assert.deepEqual(parseDrawerListing({...listed,windows:[]},scope),{status:'listed',windows:[],hasOrphans:true})
 for(const bad of [{...listed,eventId:id(5)},{...listed,workplaceId:null},{...listed,windows:[window,window]},
  ...[{station:'bar'},{workplaceId:id(7)},{endsAt:window.startsAt},{endsAt:'infinity'},{endsAt:'2026-10-25T03:00:00'}]
   .map(patch=>({...listed,windows:[{...window,...patch}]}))])assert.equal(parseDrawerListing(bad,scope),null)
})

test('drawer result fails closed for every scope/status; confirmed data must reconcile exactly',()=>{
 const parse=value=>parseDrawerResult(value,scope.eventId,window)
 for(const status of ['window-open','unattributed-history','limit-exceeded']){
  assert.deepEqual(parse({...preview,status}),{status})
  assert.equal(parse({...preview,status,station:'merch'}),null)
 }
 assert.equal(parse(preview).status,'ready')
 assert.equal(parse(saved).differenceCents,-50)
 for(const patch of [{requestId:'bad'},{bookedCents:-1},{openingCents:'400'},{differenceCents:-49},{drawerWindowId:id(5)},
  {receiptCount:10001},{countedCents:null}])assert.equal(parse({...saved,...patch}),null)
})
