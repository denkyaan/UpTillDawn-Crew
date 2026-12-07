import {test} from 'node:test'
import assert from 'node:assert/strict'
import {parseOwnRegisterReceiptEvidence} from '../lib/sales/own-register-receipt-evidence.ts'

test('only exact receipt evidence with coherent immutable station amounts is shown',()=>{
 const input={eventId:'event',workplaceId:'desk',receiptId:'exact',station:'merch',originalCents:1238,cashCents:1240,
  issuedVouchers:0,redeemedHalfUnits:0,recordedAt:'2034-01-03T23:30:09Z',correctionReason:'wrong_items'}
 const preview=value=>parseOwnRegisterReceiptEvidence(value,'event','desk','exact')
 assert.deepEqual(preview(input),{receiptId:'exact',station:'merch',recordedAt:input.recordedAt,originalCents:1238,cashCents:1240,
  issuedVouchers:0,redeemedHalfUnits:0,correctionReason:'wrong_items'})
 for(const patch of [{workplaceId:'elsewhere'},{receiptId:'other'},{eventId:'other'},{cashCents:1238},
  {redeemedHalfUnits:2},{recordedAt:'2034-01-03T23:30:09'},{correctionReason:'refunded'},{operatorId:'private'}])
  assert.equal(preview({...input,...patch}),null)
 assert.ok(preview({...input,station:'bar',originalCents:0,cashCents:0,redeemedHalfUnits:1,correctionReason:null}))
 assert.ok(preview({...input,station:'tokens',originalCents:1000,cashCents:1000,issuedVouchers:5}))
})
