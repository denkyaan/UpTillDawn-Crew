import assert from 'node:assert/strict'
import {test} from 'node:test'
import {prepareEcoCupCredit,reconcileBarCups} from '../lib/venue/eco-cup-credit.ts'
const products=[{id:'cola',kind:'drink'},{id:'sealed',kind:'drink',requiresCup:false},{id:'meal',kind:'food'},{id:'cup',kind:'cup'}]
const lines=[{productId:'cola',quantity:3},{productId:'sealed',quantity:2},{productId:'meal',quantity:5},{productId:'cup',quantity:1}]
test('manual selection is capped to one cup per eligible drink, never autoadded',()=>{
 assert.deepEqual(reconcileBarCups(products,lines,0),{drinksRequiringCup:3,chargedCups:0,removedCups:0})
 assert.deepEqual(reconcileBarCups(products,lines,4),{drinksRequiringCup:3,chargedCups:3,removedCups:1})
 assert.deepEqual(reconcileBarCups(products,lines.slice(1),4),{drinksRequiringCup:0,chargedCups:0,removedCups:4})
 assert.equal(reconcileBarCups(products,[...lines,lines[0]],2),null)
})
test('real monetary conversion fails closed without an exact configured voucher value',()=>{
 const input={requestedCups:2,drinksRequiringCup:2,returnedCups:1,ecoTokensReceived:0,cupChargeCents:150,unitVoucherCents:null,drinkFoodVouchers:8}
 assert.deepEqual(prepareEcoCupCredit(input),{ok:false,reason:'conversion_required'})
 assert.deepEqual(prepareEcoCupCredit({...input,unitVoucherCents:100}),{ok:false,reason:'conversion_required'})
 assert.deepEqual(prepareEcoCupCredit({...input,unitVoucherCents:150}),{ok:true,chargedCups:2,removedCups:0,creditVouchers:1,creditCents:150,netVouchers:9})
 assert.deepEqual(prepareEcoCupCredit({...input,ecoTokensReceived:2,unitVoucherCents:150}),{ok:false,reason:'additional_cup_not_charged'})
})
