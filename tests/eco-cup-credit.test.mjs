import assert from 'node:assert/strict'
import {test} from 'node:test'
import {reconcileBarCups,ecoCupVoucherUnits,previewEcoCupCredit} from '../lib/venue/eco-cup-credit.ts'
const products=[{id:'cola',kind:'drink'},{id:'sealed',kind:'drink',requiresCup:false},{id:'meal',kind:'food'},{id:'cup',kind:'cup'}]
const lines=[{productId:'cola',quantity:3},{productId:'sealed',quantity:2},{productId:'meal',quantity:5},{productId:'cup',quantity:1}]
test('manual selection is capped to one cup per eligible drink, never autoadded',()=>{
 assert.deepEqual(reconcileBarCups(products,lines,0),{drinksRequiringCup:3,chargedCups:0,removedCups:0})
 assert.deepEqual(reconcileBarCups(products,lines,4),{drinksRequiringCup:3,chargedCups:3,removedCups:1})
 assert.deepEqual(reconcileBarCups(products,lines.slice(1),4),{drinksRequiringCup:0,chargedCups:0,removedCups:4})
 assert.equal(reconcileBarCups(products,[...lines,lines[0]],2),null)
})
test('active cup calculations reject invalid inventory references and impossible return counts',()=>{
 assert.equal(reconcileBarCups(products,[{productId:'gone',quantity:1}],1),null)
 assert.equal(reconcileBarCups(products,[{productId:'cola',quantity:1.5}],1),null)
 assert.equal(reconcileBarCups(products,lines,1001),null)
 assert.equal(ecoCupVoucherUnits(150,null,true),null)
 assert.equal(previewEcoCupCredit({cupCents:150,voucherCents:300,allowHalf:true,eligibleDrinks:3,marked:-1}),null)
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

test('a bulk bar basket can account for 1000 cups but must never add another deposit past the count limit',()=>{
 const drinks=[{id:'cola',kind:'drink'},{id:'water',kind:'drink',requiresCup:true},{id:'glass-bottle',kind:'drink',requiresCup:false}]
 for(const [additional,deposit] of [[1,true],[2,false]]){
  const basket=[{productId:'cola',quantity:999},{productId:'water',quantity:additional},{productId:'glass-bottle',quantity:10}]
  const counts=reconcileBarCups(drinks,basket,997)
  if(!deposit){assert.equal(counts,null);continue}
  assert.deepEqual(counts,{drinksRequiringCup:1000,chargedCups:997,removedCups:0})
  assert.deepEqual(previewEcoCupCredit({cupCents:150,voucherCents:300,allowHalf:true,eligibleDrinks:counts.drinksRequiringCup,marked:counts.chargedCups}),
   {applied:997,removed:0,creditCents:149550,creditHalfUnits:997,remainingCupHalfUnits:3})
 }
})
