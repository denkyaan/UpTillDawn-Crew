import test from 'node:test'
import assert from 'node:assert/strict'
import {closeoutCopy} from '../lib/sales/own-shift-closeout-copy.ts'
import {parseCashShiftPreview,parseCashShiftResult} from '../lib/sales/own-shift-closeout.ts'

const id=n=>'f0000000-0000-4000-8000-'+String(n).padStart(12,'0')
const scope={eventId:id(1),workplaceId:id(2),station:'merch',scheduledShiftId:id(3)}
const attempt={fingerprint:'a'.repeat(64),requestId:id(4),openingCents:500,countedCents:2730,confirmed:true}

test('the preview must match the exact drawer and shift; unknown receipts never yield approval',()=>{
 const preview={...scope,status:'confirmed',attributedBookedCashCents:2235,attributedReceiptCount:1,fingerprint:attempt.fingerprint}
 assert.deepEqual(parseCashShiftPreview(scope,preview),{status:'confirmed',bookedCents:2235,receiptCount:1,fingerprint:attempt.fingerprint})
 for(const patch of [{scheduledShiftId:id(6)},{workplaceId:id(6)},{eventId:id(6)},{station:'bar'},
  {fingerprint:'broken'},{attributedReceiptCount:10001},{attributedBookedCashCents:'2235'}]){
  assert.equal(parseCashShiftPreview(scope,{...preview,...patch}),null)
 }
 assert.deepEqual(parseCashShiftPreview(scope,{...preview,status:'unattributed-history'}),{status:'unattributed-history'})
})

test('confirmation requires exact scope, request ID, physical count and arithmetic',()=>{
 const value={...scope,status:'confirmed',requestId:id(4),receiptCount:1,bookedCashCents:2235,
  openingCents:500,countedCents:2730,differenceCents:-5,confirmedAt:'2026-12-10T12:00:00Z'}
 assert.equal(parseCashShiftResult(scope,value,attempt)?.differenceCents,-5)
 for(const patch of [{scheduledShiftId:id(6)},{requestId:id(6)},{confirmedAt:'invalid'},
  {differenceCents:0},{openingCents:495,differenceCents:0}]){
  assert.equal(parseCashShiftResult(scope,{...value,...patch},attempt),null)
 }
 assert.equal(parseCashShiftResult(scope,null),null)
})

test('all four localized cash count screens cover the same roles, controls and feedback',()=>{
 assert.deepEqual(Object.keys(closeoutCopy).sort(),['de','en','fr','nl'])
 const keys=Object.keys(closeoutCopy.nl).sort()
 for(const dictionary of Object.values(closeoutCopy)){
  assert.deepEqual(Object.keys(dictionary).sort(),keys)
  for(const key of keys)assert.ok(dictionary[key].trim())
 }
 for(const key of keys)assert.equal(new Set(Object.values(closeoutCopy).map(dict=>dict[key])).size,4,key)
})
