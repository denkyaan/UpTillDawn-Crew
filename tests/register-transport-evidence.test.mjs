import test from 'node:test'
import assert from 'node:assert/strict'
import {readStaffRegisterShift} from '../lib/venue/staff-register-shift.ts'
import {readOperatorPhoto,staffRegisterPhotoUrl} from '../lib/venue/staff-register-photo.ts'
import {staffRegisterCloseResult,staffRegisterReceiptResult,signedStaffRegisterTransport} from '../lib/venue/signed-staff-register-transport.ts'
import {prepareRegisterCheckout} from '../lib/venue/register-checkout-intent.ts'

const id=n=>'90000000-0000-4000-8000-'+String(n).padStart(12,'0')
const scope=station=>({station,eventId:id(1),workplaceId:id(2),workSessionId:id(3)})
const complete={receiptCount:2,originalCashSalesCents:0,bookedCashCents:0,issuedHalfUnits:0,redeemedHalfUnits:0}
const zeroEvidence={...complete,receiptCount:0}
const totalsByStation={
 bar:{...complete,redeemedHalfUnits:5},
 tokens:{...complete,originalCashSalesCents:1000,bookedCashCents:1000,issuedHalfUnits:10},
 merch:{...complete,originalCashSalesCents:996,bookedCashCents:1000},
}
test('station totals distinguish a confirmed empty shift from an unavailable or different shift',()=>{
 for(const [station,totals] of Object.entries(totalsByStation)){
  const current=scope(station)
  assert.deepEqual(readStaffRegisterShift(current,{...current,totals}),{...current,totals})
  assert.deepEqual(readStaffRegisterShift(current,{...current,totals:zeroEvidence}),{...current,totals:zeroEvidence})
  assert.equal(readStaffRegisterShift(current,{...current,workSessionId:id(4),totals}),null)
  assert.equal(readStaffRegisterShift(current,{...current,totals:null}),null)
  assert.equal(readStaffRegisterShift(current,{...current,totals:{...totals,receiptCount:0}}),null)
  for(const field of Object.keys(complete)){
   const missing={...totals};delete missing[field]
   assert.equal(readStaffRegisterShift(current,{...current,totals:missing}),null)
   for(const malformed of [-1,0.5,'1',Number.MAX_SAFE_INTEGER+1]){
    assert.equal(readStaffRegisterShift(current,{...current,totals:{...totals,[field]:malformed}}),null)
   }
  }
 }
})
test('paper voucher movements only appear in their own station totals',()=>{
 const cases=[
  ['bar','bookedCashCents',100],
  ['bar','issuedHalfUnits',2],
  ['tokens','issuedHalfUnits',9],
  ['tokens','redeemedHalfUnits',1],
  ['merch','issuedHalfUnits',2],
  ['merch','redeemedHalfUnits',2],
 ]
 for(const [station,field,value] of cases){
  const current=scope(station)
  assert.equal(readStaffRegisterShift(current,{...current,totals:{...totalsByStation[station],[field]:value}}),null)
 }
})
test('signed photo reads retain the requested station and expose bytes only for the matching tile',()=>{
 const bar=scope('bar'),ref={...bar,tileId:id(8)}
 const url=new URL(staffRegisterPhotoUrl(bar,ref.tileId),'https://fixture.invalid')
 assert.equal(url.pathname,'/api/crew/register/tile-photo')
 assert.deepEqual(Object.fromEntries(url.searchParams),ref)
 // Small byte fixture for the transport's marker checks, not a decoded image.
 const bytes=Buffer.from([255,216,255,224,1,2,255,217])
 const result={...ref,jpeg:bytes.toString('base64')}
 assert.deepEqual(Buffer.from(readOperatorPhoto(ref,result)),bytes)
 for(const field of Object.keys(ref)){
  assert.equal(readOperatorPhoto(ref,{...result,[field]:'different'}),null)
 }
 for(const invalid of [null,[],{...result,asset:'not part of response'},
  {...result,jpeg:'invalid photo'}, {...result,jpeg:'BBBBBBBB'},
  {...result,jpeg:Buffer.alloc(66_000).toString('base64')},
 ])assert.equal(readOperatorPhoto(ref,invalid),null)
 const tokens={...scope('tokens'),tileId:id(8)}
 assert.equal(readOperatorPhoto(tokens,{...tokens,jpeg:result.jpeg}),null)
})
test('receipt recovery distinguishes missing, recorded, closed and unreadable without replay',()=>{
 const receipt={receiptId:id(5)},closure={status:'closed-unbooked',requestId:id(4)}
 assert.deepEqual(staffRegisterReceiptResult({receipt:null,closure:null}),{status:'absent'})
 assert.deepEqual(staffRegisterReceiptResult({receipt,closure:null}),{status:'found',receipt})
 assert.deepEqual(staffRegisterReceiptResult({receipt:null,closure}),{status:'closed-unbooked',closure})
 for(const value of [null,{},[],{receipt},{closure},{receipt,closure}])assert.deepEqual(staffRegisterReceiptResult(value),{status:'unavailable'})
 assert.deepEqual(staffRegisterCloseResult({status:'recorded',receipt}),{status:'found',receipt})
 assert.deepEqual(staffRegisterCloseResult(closure),{status:'closed-unbooked',closure})
 for(const value of [null,[],{status:'absent'},{}])assert.deepEqual(staffRegisterCloseResult(value),{status:'unavailable'})
})
test('register adapter keeps station-specific tenders and reads exact prior receipt references',async()=>{
 const orders={
  tokens:{station:'tokens',tariffRevision:2,receivedCents:1000,tiles:[{amountCents:500,quantity:2}]},
  bar:{station:'bar',receivedHalfUnits:5,receivedHalfPieces:1,tiles:[{tileId:id(8),quantity:1,unitVouchers:2}]},
  merch:{station:'merch',receivedCents:1500,tiles:[{tileId:id(8),quantity:1,unitCents:1500}]},
 }
 for(const [station,order] of Object.entries(orders)){
  const sheet=scope(station),req={...sheet,requestId:id(4)}
  const calls=[]
  const transport=signedStaffRegisterTransport(async (name,args)=>{
   assert.equal(name,'upt_own_register_staff_transport')
   calls.push(args)
   return {data:args.p_command==='receipt'?{receipt:null,closure:null}:{status:'closed-unbooked'},error:null}
  })
  await transport.discover()
  await transport.catalogue(sheet)
  await transport.shiftSummary(sheet)
  await transport.photo({...sheet,tileId:id(8)})
  const intent=prepareRegisterCheckout(sheet,req.requestId,order)
  assert.ok(intent)
  await transport.checkout(intent)
  assert.deepEqual(await transport.receipt(req),{status:'absent'})
  assert.equal((await transport.closeUnbooked(req,true)).status,'closed-unbooked')
  assert.deepEqual(calls.map(x=>x.p_command),['discover','catalogue','shift-summary','tile-photo','checkout','receipt','close'])
  for(const call of calls.slice(1))assert.deepEqual([call.p_station,call.p_event,call.p_workplace,call.p_session],[station,sheet.eventId,sheet.workplaceId,sheet.workSessionId])
  assert.equal(calls[3].p_request,id(8))
  assert.equal(calls[4].p_received,station==='bar'?5:order.receivedCents)
  assert.equal(calls[4].p_tariff,station==='tokens'?2:undefined)
  assert.equal(calls[4].p_half_pieces,station==='bar'?1:undefined)
  assert.equal(calls[5].p_request,req.requestId)
  assert.equal(calls[6].p_tender_clear,true)
 }
})
test('a failed signed receipt fetch cannot be treated as an absent transaction',async()=>{
 const ref={...scope('merch'),requestId:id(4)}
 for(const failure of [null,{error:null},{data:null,error:new Error('Temporary service failure')}])
  await assert.rejects(()=>signedStaffRegisterTransport(async()=>failure).receipt(ref),/Staff register unavailable/)
})

test('shift totals only confirm feasible receipt counts, voucher counts and cash rounding',()=>{
 const bad=[
  ['bar',{redeemedHalfUnits:1}],
  ['tokens',{issuedHalfUnits:2}],
  ['tokens',{bookedCashCents:0}],
  ['merch',{originalCashSalesCents:1,bookedCashCents:2}],
  ['merch',{bookedCashCents:1001}],
  ['merch',{bookedCashCents:991}],
 ]
 for(const [station,changes] of bad){
  const current=scope(station)
  assert.equal(readStaffRegisterShift(current,{...current,totals:{...totalsByStation[station],...changes}}),null,JSON.stringify(changes))
 }
 const merch=scope('merch')
 for(const [originalCashSalesCents,bookedCashCents] of [[4,4],[1004,1000],[1000,1004],[9007199254740987,9007199254740991]]){
  const totals={...complete,originalCashSalesCents,bookedCashCents}
  assert.deepEqual(readStaffRegisterShift(merch,{...merch,totals}),{...merch,totals})
 }
})
