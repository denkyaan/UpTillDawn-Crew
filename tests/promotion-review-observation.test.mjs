import assert from 'node:assert/strict'
import test from 'node:test'
import {confirmPromotionReviewRows} from '../lib/promotion-review-observation.ts'
const identity=row=>row.id
test('promotion lists distinguish actual empty data, partial rows and temporary failures',()=>{
 const rows=[{id:'one'},{id:'two'}]
 assert.equal(confirmPromotionReviewRows(rows,null,identity),rows)
 assert.deepEqual(confirmPromotionReviewRows([],null,identity),[])
 for(const value of [null,undefined,{},[null],[[]],[0],[{}],[{id:' '}],[{id:'same'},{id:'same'}]])
  assert.equal(confirmPromotionReviewRows(value,null,identity),null)
 assert.equal(confirmPromotionReviewRows(rows,new Error('Fixture unavailable'),identity),null)
 assert.equal(confirmPromotionReviewRows(rows,null,row=>row.id==='one'?row.id:null),null)
})
