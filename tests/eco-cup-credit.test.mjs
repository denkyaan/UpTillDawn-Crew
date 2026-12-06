import assert from 'node:assert/strict'
import {test} from 'node:test'
import {prepareEcoCupCredit,reconcileBarCups,ecoCupVoucherUnits,previewEcoCupCredit} from '../lib/venue/eco-cup-credit.ts'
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

test('exact half-bon cup amounts work only when the physical denomination is enabled',()=>{
 assert.equal(ecoCupVoucherUnits(150,300,true),1)
 assert.equal(ecoCupVoucherUnits(150,300,false),null)
 assert.equal(ecoCupVoucherUnits(150,200,true),null,'1.50 is not a multiple of a €1 half-bon')
 assert.equal(ecoCupVoucherUnits(150,100,true),3)
 assert.equal(ecoCupVoucherUnits(150,100,false),null)
 assert.equal(ecoCupVoucherUnits(201,201,false),2)
 assert.equal(ecoCupVoucherUnits(100,201,true),null,'odd cents are not rounded in half')
 assert.equal(ecoCupVoucherUnits(0,200,true),null)
})
test('example deduction is capped to one manual mark per drink',()=>{
 const input={cupCents:150,voucherCents:300,allowHalf:true,eligibleDrinks:3,marked:4}
 assert.deepEqual(previewEcoCupCredit(input),{applied:3,removed:1,creditCents:450,creditHalfUnits:3,remainingCupHalfUnits:0})
 assert.deepEqual(previewEcoCupCredit({...input,marked:0}),{applied:0,removed:0,creditCents:0,creditHalfUnits:0,remainingCupHalfUnits:3})
 assert.equal(previewEcoCupCredit({...input,allowHalf:false}),null)
})
