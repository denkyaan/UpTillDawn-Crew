import {test} from 'node:test'
import assert from 'node:assert/strict'
import {parseOwnRegisterReceiptEvidence,confirmedOwnRegisterReview,sameOwnRegisterReceipt} from '../lib/sales/own-register-receipt-evidence.ts'

test('only exact receipt evidence with coherent immutable station amounts is shown',()=>{
 const input={eventId:'event',workplaceId:'desk',receiptId:'exact',station:'merch',originalCents:1238,cashCents:1240,
  issuedVouchers:0,redeemedHalfUnits:0,lines:[{label:'Shirt',quantity:1,unit:1238}],cup:null,recordedAt:'2034-01-03T23:30:09Z',correctionReason:'wrong_items',reviewClosedAt:null,canCloseReview:false}
 const preview=value=>parseOwnRegisterReceiptEvidence(value,'event','desk','exact')
 assert.deepEqual(preview(input),{receiptId:'exact',station:'merch',recordedAt:input.recordedAt,originalCents:1238,cashCents:1240,
  issuedVouchers:0,redeemedHalfUnits:0,lines:input.lines,cup:null,correctionReason:'wrong_items',reviewClosedAt:null,canCloseReview:false})
 for(const patch of [{workplaceId:'elsewhere'},{receiptId:'other'},{eventId:'other'},{cashCents:1238},
  {redeemedHalfUnits:2},{recordedAt:'2034-01-03T23:30:09'},{correctionReason:'refunded'},{operatorId:'private'},{lines:[]},{lines:[{...input.lines[0],unit:1240}]},
  {lines:[{...input.lines[0],tileId:'internal'}]},{cup:{unit:1,eligible:1,returned:0}}])
  assert.equal(preview({...input,...patch}),null)
 const bar={...input,station:'bar',originalCents:0,cashCents:0,redeemedHalfUnits:9,correctionReason:null,
  lines:[{label:'Cola',quantity:2,unit:4}],cup:{unit:1,eligible:2,returned:1}}
 assert.deepEqual(preview(bar)?.cup,bar.cup)
 assert.equal(preview({...bar,cup:null}),null)
 assert.equal(preview({...bar,cup:{...bar.cup,returned:3}}),null)
 const tokens={...input,station:'tokens',originalCents:1000,cashCents:1000,issuedVouchers:5,
  lines:[{label:null,quantity:2,unit:500}]}
 assert.ok(preview(tokens))
 assert.equal(preview({...tokens,lines:[{label:null,quantity:1,unit:500},{label:null,quantity:1,unit:500}]}),null)
 assert.ok(preview({...input,canCloseReview:true}))
 assert.ok(preview({...input,reviewClosedAt:'2034-01-04T11:00:00Z'}))
 assert.equal(preview({...input,correctionReason:null,canCloseReview:true}),null)
 assert.equal(preview({...input,reviewClosedAt:'tomorrow'}),null)
 assert.equal(preview({...input,reviewClosedAt:'2034-01-03T23:30:08.999999Z'}),null)
 const precision={...input,recordedAt:'2034-01-03T23:30:09.000002Z'}
 assert.equal(preview({...precision,reviewClosedAt:'2034-01-03T23:30:09.000001Z'}),null)
 assert.ok(preview({...precision,reviewClosedAt:'2034-01-04T00:30:09.000002+01:00'}))

 assert.equal(preview({...input,reviewClosedAt:'2034-01-04T11:00:00Z',canCloseReview:true}),null)

})

test('correction acknowledgement requires the exact receipt and a pending human-review case',()=>{
 const input={eventId:'event',workplaceId:'desk',receiptId:'exact',station:'merch',requestedAt:'2034-01-03T23:30:09Z',
  caseId:'fc108939-d9a4-4a81-acaa-6e2958d0d220',reason:'wrong_items',status:'awaiting-manual-review'}
 const confirmed=value=>confirmedOwnRegisterReview(value,'event','desk','exact','merch')
 assert.equal(confirmed(input),'wrong_items')
 for(const patch of [{workplaceId:'elsewhere'},{receiptId:'other'},{station:'bar'},{caseId:'unknown'},
  {status:'paid'},{requestedAt:'unknown'},{reason:'refunded'},{operatorId:'private'}])
  assert.equal(confirmed({...input,...patch}),null)
})

test('receipt recheck can change only the review status, not the underlying items or cup record',()=>{
 const base={receiptId:'fixture',recordedAt:'2034-01-03T23:30:09.000001Z',station:'bar',originalCents:0,cashCents:0,
  issuedVouchers:0,redeemedHalfUnits:9,lines:[{label:'Cola',quantity:1,unit:4},{label:'Water',quantity:1,unit:4}],
  cup:{unit:1,eligible:2,returned:1},correctionReason:null,reviewClosedAt:null,canCloseReview:false}
 assert.equal(sameOwnRegisterReceipt(base,{...base,recordedAt:'2034-01-04T00:30:09.000001+01:00',
  correctionReason:'wrong_items',reviewClosedAt:'2034-01-04T00:00:00Z'}),true)
 for(const change of [
  {receiptId:'other'},{station:'tokens'},{recordedAt:'2034-01-03T23:30:09.000002Z'},{originalCents:1},
  {cashCents:5},{issuedVouchers:1},{redeemedHalfUnits:10},{lines:[]},{lines:[...base.lines].reverse()},
  {lines:[{...base.lines[0],quantity:2},base.lines[1]]},{lines:[{...base.lines[0],unit:6},base.lines[1]]},
  {cup:null},{cup:{...base.cup,unit:2}},{cup:{...base.cup,eligible:1}},{cup:{...base.cup,returned:0}},
 ])assert.equal(sameOwnRegisterReceipt(base,{...base,...change}),false,JSON.stringify(change))
 assert.equal(sameOwnRegisterReceipt({...base,cup:null},{...base,cup:null}),true)
 assert.equal(sameOwnRegisterReceipt({...base,cup:null},base),false)
})
