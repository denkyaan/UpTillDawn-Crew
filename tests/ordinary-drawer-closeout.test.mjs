import test from 'node:test'
import assert from 'node:assert/strict'
import {exactDrawerChange,exactPlannedDrawer,parseDrawerListing,parseDrawerResult} from '../lib/sales/ordinary-drawer-closeout.ts'

const id=n=>'40000000-0000-4000-8000-'+String(n).padStart(12,'0')
const scope={eventId:id(1),workplaceId:id(2)}
const window={id:id(3),workplaceId:scope.workplaceId,station:'tokens',
 startsAt:'2026-10-25T02:05:00+02:00',endsAt:'2026-10-25T02:05:00+01:00'}
const listed={...scope,status:'listed',windows:[window],hasOrphans:true,desks:[{workplaceId:window.workplaceId,station:window.station}]}
const preview={...scope,drawerWindowId:window.id,station:window.station,status:'ready',
 fingerprint:'f'.repeat(64),receiptCount:2,bookedCents:600}
const saved={...preview,status:'confirmed',confirmedAt:'2026-10-25T01:10:00+00:00',requestId:id(4),
 openingCents:400,countedCents:950,differenceCents:-50}

test('drawer list rejects mismatch, duplicate windows, noncash station, malformed and empty time intervals',()=>{
 assert.deepEqual(parseDrawerListing(listed,scope),{status:'listed',windows:[window],hasOrphans:true,desks:[{workplaceId:window.workplaceId,station:window.station}]})
 assert.deepEqual(parseDrawerListing({...listed,windows:[]},scope),{status:'listed',windows:[],hasOrphans:true,desks:listed.desks})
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

test('planned drawer returns exact scope and accepts an equivalent offset only for the same instant',()=>{
 const response={...window,eventId:scope.eventId,status:'planned',startsAt:'2026-10-25T00:05:00Z'}
 assert.equal(exactPlannedDrawer(response,scope.eventId,window),true)
 assert.equal(exactPlannedDrawer({...response,startsAt:'2026-10-25T01:05:00Z'},scope.eventId,window),false)
 assert.equal(exactPlannedDrawer({...response,station:'merch'},scope.eventId,window),false)
})

test('drawer changes confirm only the requested window and exact occurrence of the repeated hour',()=>{
 const requestId=id(8)
 const reply={eventId:scope.eventId,workplaceId:window.workplaceId,station:window.station,originalId:window.id,changeId:requestId}
 const replacement={...window,startsAt:'2026-10-25T02:20:00+02:00',endsAt:'2026-10-25T02:25:00+01:00'}
 const match=(value,expected=replacement)=>exactDrawerChange(value,scope.eventId,{original:window,requestId,replacement:expected})
 const corrected={...reply,status:'corrected',startsAt:'2026-10-25T00:20:00Z',endsAt:'2026-10-25T01:25:00Z'}
 assert.equal(match(corrected),true)
 for(const change of [{eventId:id(6)},{workplaceId:id(6)},{station:'merch'},{originalId:id(6)},{changeId:id(6)},
  {startsAt:'2026-10-25T02:20:00+01:00'},{endsAt:'2026-10-25T02:25:00+02:00'},{startsAt:'2026-10-25T02:20:00'}])
  assert.equal(match({...corrected,...change}),false)
 const cancelled={...reply,status:'cancelled',startsAt:null,endsAt:null}
 assert.equal(match(cancelled,null),true)
 assert.equal(match({...cancelled,endsAt:corrected.endsAt},null),false)
 assert.equal(match(cancelled,replacement),false)
 assert.equal(match(corrected,null),false)
})

test('drawer periods reject impossible calendar dates and keep valid sub-millisecond intervals',()=>{
 const micro={...window,startsAt:'2026-02-28T01:00:00.000001Z',endsAt:'2026-02-28T01:00:00.000002Z'}
 assert.deepEqual(parseDrawerListing({...listed,windows:[micro]},scope)?.windows,[micro])
 const invalid={...micro,startsAt:'2026-02-29T01:00:00Z',endsAt:'2026-03-02T01:00:00Z'}
 assert.equal(parseDrawerListing({...listed,windows:[invalid]},scope),null)
 const wrongOrder={...micro,startsAt:micro.endsAt,endsAt:micro.startsAt}
 assert.equal(parseDrawerListing({...listed,windows:[wrongOrder]},scope),null)
 assert.equal(parseDrawerResult({...saved,confirmedAt:'2026-02-29T01:00:00Z'},scope.eventId,window),null)
})

test('drawer plan and change receipts do not accept a different database microsecond',()=>{
 const expected={...window,startsAt:'2026-10-25T02:05:00.000001+02:00'}
 const scopeReply={...expected,eventId:scope.eventId,status:'planned'}
 const right='2026-10-25T00:05:00.000001Z'
 const wrong='2026-10-25T00:05:00.000002Z'
 assert.equal(exactPlannedDrawer({...scopeReply,startsAt:right},scope.eventId,expected),true)
 assert.equal(exactPlannedDrawer({...scopeReply,startsAt:wrong},scope.eventId,expected),false)
 const requestId=id(20)
 const correction={...scopeReply,status:'corrected',originalId:window.id,changeId:requestId}
 assert.equal(exactDrawerChange({...correction,startsAt:right},scope.eventId,{original:window,requestId,replacement:expected}),true)
 assert.equal(exactDrawerChange({...correction,startsAt:wrong},scope.eventId,{original:window,requestId,replacement:expected}),false)
})

test('drawer discovery distinguishes an inactive station, a restricted list and a genuinely empty event',()=>{
 for(const status of ['inactive','limit-exceeded']){
  assert.deepEqual(parseDrawerListing({...scope,status},scope),{status})
 }
 const eventScope={...scope,workplaceId:null}
 const tokenDesk=listed.desks[0]
 const merchDesk={workplaceId:id(21),station:'merch'}
 const editable={...window,canChange:true}
 const locked={...window,id:id(22),...merchDesk,canChange:false}
 const all={...eventScope,status:'listed',windows:[editable,locked],hasOrphans:false,desks:[tokenDesk,merchDesk]}
 const expectedLocked={...window,id:id(22),...merchDesk}
 assert.deepEqual(parseDrawerListing(all,eventScope),{status:'listed',windows:[editable,expectedLocked],hasOrphans:false,desks:[tokenDesk,merchDesk]})
 assert.deepEqual(parseDrawerListing({...all,windows:[],desks:[]},eventScope),{status:'listed',windows:[],hasOrphans:false,desks:[]})
 for(const patch of [
  {status:'pending'},{windows:null},{hasOrphans:null},{desks:null},{desks:[tokenDesk,tokenDesk]},
  {desks:[null]},{desks:[{...tokenDesk,station:'bar'}]},{desks:[{...tokenDesk,workplaceId:'missing'}]},
  {windows:[{...editable,canChange:'yes'}]},{windows:[{...editable,startsAt:null}]},
  {windows:[{...editable,endsAt:42}]},{windows:Array(501).fill(editable)},{desks:Array(501).fill(tokenDesk)},
 ]){
  assert.equal(parseDrawerListing({...all,...patch},eventScope),null)
 }
 assert.equal(parseDrawerListing({...listed,desks:[merchDesk]},scope),null)
})

test('drawer closeout preserves zero amounts, rejects negative counts, and does not infer a result from no response',()=>{
 for(const countedCents of [0,500,700]){
  const receipt={...saved,receiptCount:0,bookedCents:0,openingCents:500,countedCents,differenceCents:countedCents-500}
  assert.deepEqual(parseDrawerResult(receipt,scope.eventId,window),{
   status:'confirmed',requestId:saved.requestId,confirmedAt:saved.confirmedAt,
   receiptCount:0,bookedCents:0,openingCents:500,countedCents,differenceCents:countedCents-500
  })
 }
 for(const receipt of [null,[],{...saved,receiptCount:-1},{...saved,countedCents:-1},{...saved,status:'unconfirmed'}]){
  assert.equal(parseDrawerResult(receipt,scope.eventId,window),null)
 }
})
