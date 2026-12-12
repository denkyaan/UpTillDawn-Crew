import test from 'node:test'
import assert from 'node:assert/strict'
import {prepareTokenCashOrder,tokenCashQuote} from '../lib/venue/token-cash-checkout.ts'

const tariff={voucherCents:200,vouchersPerStrip:5,minimumCents:1000,amounts:[500,200,1000,2000,5000],revision:4}

test('token cash keeps exact configured denomination counts and tariff revision',()=>{
 const basket=[2,1,1,0,0]
 const tiles=[{amountCents:200,quantity:1},{amountCents:500,quantity:2},{amountCents:1000,quantity:1}]
 assert.deepEqual(tokenCashQuote(tariff,basket),{status:'ready',grossCents:2200,cashCents:2200,vouchers:11,tiles})
 assert.deepEqual(prepareTokenCashOrder(tariff,basket,2200),{station:'tokens',tariffRevision:4,receivedCents:2200,tiles})
})

test('cash rounds only the amount received, not the voucher count',()=>{
 const single={...tariff,voucherCents:251,amounts:[1004]}
 assert.deepEqual(tokenCashQuote(single,[1]),{status:'ready',grossCents:1004,cashCents:1005,vouchers:4,tiles:[{amountCents:1004,quantity:1}]})
 assert.equal(prepareTokenCashOrder(single,[1],1004),null)
 assert.equal(prepareTokenCashOrder(single,[1],1005).receivedCents,1005)
})

test('tokens refuses fractional vouchers, stale or invalid input, and database count overflow',()=>{
 assert.equal(tokenCashQuote(tariff,[1,0,1,0,0]).status,'not-divisible')
 assert.equal(tokenCashQuote(tariff,[0,1,0,0,0]).status,'below-minimum')
 assert.equal(prepareTokenCashOrder(tariff,[,0,1,0,0],1000),null)
 assert.equal(prepareTokenCashOrder({...tariff,revision:0},[0,0,1,0,0],1000),null)
 const counts={...tariff,amounts:[200,400]}
 assert.equal(tokenCashQuote(counts,[999,0]).status,'ready')
 assert.equal(tokenCashQuote(counts,[1000,0]).status,'limit')
 assert.equal(tokenCashQuote(counts,[998,1]).status,'ready')
 assert.equal(tokenCashQuote(counts,[999,1]).status,'limit')
})

test('real checkout limits are reported even before divisibility and minimum hints',()=>{
 const mixed={...tariff,voucherCents:100,amounts:[200,1]}
 assert.equal(tokenCashQuote(mixed,[500,1]).status,'limit')
 assert.equal(tokenCashQuote(mixed,[499,1]).status,'not-divisible')
 const tiny={...tariff,voucherCents:500,minimumCents:2000,amounts:[1,2000]}
 assert.equal(tokenCashQuote(tiny,[999,0]).status,'below-minimum')
 assert.equal(tokenCashQuote(tiny,[1000,0]).status,'limit')
})
