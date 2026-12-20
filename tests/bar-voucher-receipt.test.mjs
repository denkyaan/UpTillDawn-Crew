import {test} from 'node:test'
import assert from 'node:assert/strict'
import {barVoucherHalfUnits,voucherHandout} from '../lib/venue/voucher-handout.ts'

test('bar uses the same strip language and exact half-units as Tokens',()=>{
 assert.equal(barVoucherHalfUnits(7.5,true),15)
 assert.equal(barVoucherHalfUnits(7.5,false),null)
 assert.equal(barVoucherHalfUnits(7.25,true),null)
 assert.equal(barVoucherHalfUnits(1e40,true),null)
 assert.equal(voucherHandout('nl',7.5,5),'1 strip + 2 bonnetjes + 1 halve bon')
 assert.equal(voucherHandout('nl',10,5),'2 strips')
 assert.equal(voucherHandout('en',0.5,5),'1 half voucher')
 assert.equal(voucherHandout('fr',6.5,5),'1 bande + 1 ticket + 1 demi-ticket')
 assert.equal(voucherHandout('de',6.5,5),'1 Streifen + 1 Bon + 1 halber Bon')
 assert.equal(voucherHandout('nl',0),'0 bonnetjes')
 assert.equal(voucherHandout('nl',null,5),'—')
})

test('one loose voucher is localized, and a missing strip configuration leaves physical halves intact',()=>{
 for(const [locale,one,oneAndHalf] of [
  ['nl','1 bonnetje','1 bonnetje + 1 halve bon'],
  ['en','1 voucher','1 voucher + 1 half voucher'],
  ['fr','1 ticket','1 ticket + 1 demi-ticket'],
  ['de','1 Bon','1 Bon + 1 halber Bon'],
 ]){
  assert.equal(voucherHandout(locale,1,5),one)
  assert.equal(voucherHandout(locale,1.5),oneAndHalf)
  assert.equal(voucherHandout(locale,1.5,0),'—')
  assert.equal(voucherHandout(locale,1.25),'—')
 }
})
