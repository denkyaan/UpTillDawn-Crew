import test from 'node:test'
import assert from 'node:assert/strict'
import {changeTokenBasket,emptyTokenBasket,normalizeTokenSettings,standardTokenAmounts,standardTokenMinimum,tokenBasketFor,splitTokenVouchers,tokenEurosToCents,tokenQuote} from '../lib/venue/paper-token-register.ts'

const defaults=['2','5','10','20','50']
const settings={voucherCents:250,vouchersPerStrip:5,allowHalf:false,minimumCents:standardTokenMinimum,amounts:standardTokenAmounts}
test('euro entries are exact and all five amounts remain configurable',()=>{
 for(const [text,cents] of [['1,50',150],['2.5',250],['05',500],['0,01',1]])assert.equal(tokenEurosToCents(text),cents)
 for(const text of ['1,005','NaN','-1','1e2','€5','0','5.000,00',''])assert.equal(tokenEurosToCents(text),null)
 assert.deepEqual(normalizeTokenSettings('1,50','15',['2,75','2,50','7,50','20','50'],'5'),{voucherCents:150,vouchersPerStrip:5,allowHalf:false,minimumCents:1500,amounts:[275,250,750,2000,5000]})
 assert.equal(normalizeTokenSettings('2','10',['2','5','10','10,00','50'],'5'),null)
 assert.equal(normalizeTokenSettings('2','10',defaults,'5.5'),null)
})
test('amounts add as separate presses, hold subtracts one identical amount, and minimum is a checkout gate',()=>{
 assert.deepEqual(standardTokenAmounts,[200,500,1000,2000,5000])
 const low=changeTokenBasket(settings,emptyTokenBasket,0,1)
 assert.deepEqual(tokenQuote(settings,low),{status:'below-minimum',totalCents:200,vouchers:null})
 let b=changeTokenBasket(settings,emptyTokenBasket,1,1)
 assert.deepEqual(tokenQuote(settings,b),{status:'below-minimum',totalCents:500,vouchers:2})
 b=changeTokenBasket(settings,b,2,1)
 assert.deepEqual(tokenQuote(settings,b),{status:'ready',totalCents:1500,vouchers:6})
 b=changeTokenBasket(settings,b,1,-1)
 assert.deepEqual(tokenQuote(settings,b),{status:'ready',totalCents:1000,vouchers:4})
 assert.deepEqual(changeTokenBasket(settings,b,1,-1),b)
})
test('never rounds a non-divisible amount or accepts configured minimum changes blindly',()=>{
 const updated={voucherCents:300,vouchersPerStrip:4,allowHalf:false,minimumCents:1500,amounts:standardTokenAmounts}
 assert.equal(tokenQuote(updated,[0,0,1,0,0]).status,'below-minimum')
 assert.deepEqual(tokenQuote(updated,[0,0,0,1,0]),{status:'not-divisible',totalCents:2000,vouchers:null})
 assert.deepEqual(tokenQuote(updated,[0,1,1,0,0]),{status:'ready',totalCents:1500,vouchers:5})
 assert.equal(tokenQuote(updated,[0,0,0,0,101]).status,'limit')
 assert.equal(tokenQuote(updated,[1.5,0,0,0,0]).status,'invalid')
})
test('the strip size changes packaging only: whole strips and loose vouchers',()=>{
 const ordered=tokenQuote({...settings,voucherCents:200},[0,0,1,0,0])
 assert.deepEqual(ordered,{status:'ready',totalCents:1000,vouchers:5})
 assert.deepEqual(splitTokenVouchers(ordered.vouchers,5),{strips:1,loose:0,half:false})
 assert.deepEqual(splitTokenVouchers(7,5),{strips:1,loose:2,half:false})
 assert.deepEqual(splitTokenVouchers(11,5),{strips:2,loose:1,half:false})
 assert.deepEqual(splitTokenVouchers(2,5),{strips:0,loose:2,half:false})
 assert.equal(splitTokenVouchers(5,0),null)
})
test('the bar option cannot enable sale of half vouchers at Tokens',()=>{
 for(const allowHalf of [false,true]){
  const result=tokenQuote({...settings,voucherCents:800,allowHalf},[1,0,1,0,0])
  assert.deepEqual(result,{status:'not-divisible',totalCents:1200,vouchers:null})
  assert.deepEqual(tokenQuote({...settings,voucherCents:200,allowHalf},[0,1,1,0,0]),{status:'not-divisible',totalCents:1500,vouchers:null})
 }
 assert.ok(normalizeTokenSettings('1.99','10',defaults,'5',true))
 assert.deepEqual(splitTokenVouchers(7.5,5),{strips:1,loose:2,half:true},'bar formatting still supports half vouchers')
})
test('the editable layout preserves order and requires unique positive tile values',()=>{
 assert.equal(normalizeTokenSettings('2','10',[],'5'),null)
 assert.equal(normalizeTokenSettings('2','10',Array.from({length:13},(_,i)=>String(i+1)),'5'),null)
 assert.equal(normalizeTokenSettings('2','10',['2','2.00'],'5'),null)
 const reordered=normalizeTokenSettings('2','10',['10','2','5'],'5')
 assert.deepEqual(reordered.amounts,[1000,200,500])
 assert.deepEqual(tokenQuote(reordered,changeTokenBasket(reordered,tokenBasketFor(reordered.amounts),0,1)),{status:'ready',totalCents:1000,vouchers:5})
 assert.equal(tokenQuote({...settings,amounts:[,500,1000,2000,5000]},emptyTokenBasket).status,'invalid')
 assert.equal(tokenQuote(settings,[,0,0,0,0]).status,'invalid')
})
