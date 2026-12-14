import test from 'node:test'
import assert from 'node:assert/strict'
import {verifiedImportReceipt} from '../lib/administration/import-receipt.ts'

const documentId='2f4a975d-374f-4fa9-acee-d3b990455a8d'
const id='4136673e-6834-4211-ba79-cc47e1187171'
const sales={kind:'ticket-sales'},invoice={kind:'invoice-lines',documentId}
const counts={inserted:1,skipped:2}
test('CSV receipts confirm the complete batch and its expected scope',()=>{
 assert.deepEqual(verifiedImportReceipt({id,...counts},3,sales),counts)
 assert.deepEqual(verifiedImportReceipt({documentId,...counts},3,invoice),counts)
 assert.deepEqual(verifiedImportReceipt({id,inserted:0,skipped:3},3,sales),{inserted:0,skipped:3})
 assert.equal(verifiedImportReceipt({documentId:id,...counts},3,invoice),null)
 for(const value of [null,7,'json',[],{...counts,id:'unconfirmed'},{...counts,documentId}])
  assert.equal(verifiedImportReceipt(value,3,sales),null)
})
test('CSV receipts do not accept empty, fractional, negative or mismatching totals',()=>{
 for(const [inserted,skipped,rows] of [[1,2,0],[1,2,3.5],[1,2,NaN],[1,2,4],[-1,4,3],[4,-1,3],[0.5,2.5,3],['1',2,3],[1,'2',3],[Number.MAX_VALUE,0,3]])
  assert.equal(verifiedImportReceipt({id,inserted,skipped},rows,sales),null)
})
