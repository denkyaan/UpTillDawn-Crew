import test from 'node:test'
import assert from 'node:assert/strict'
import {hasWholeVoucherPurchase,changeTokenBasket,emptyTokenBasket,inspectTokenSettings,normalizeTokenSettings,sameTokenTariff,standardTokenAmounts,standardTokenMinimum,tokenBasketFor,splitTokenVouchers,tokenEurosToCents,tokenQuote} from '../lib/venue/paper-token-register.ts'

const defaults=['2','5','10','20','50']
const settings={voucherCents:250,vouchersPerStrip:5,allowHalf:false,minimumCents:standardTokenMinimum,amounts:standardTokenAmounts}
test('a saved tariff must match every field and the order of its tiles',()=>{
 assert.equal(sameTokenTariff({...settings,amounts:[...settings.amounts]},settings),true)
 assert.equal(sameTokenTariff({...settings,ecoCupCents:125},{...settings,ecoCupCents:125}),true)
 for(const change of [
  {voucherCents:200},{minimumCents:1500},{vouchersPerStrip:10},{allowHalf:true},{ecoCupCents:125},
  {amounts:settings.amounts.slice(1)},{amounts:[...settings.amounts].reverse()},
 ])assert.equal(sameTokenTariff({...settings,...change},settings),false)
})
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

test('numerically valid but unreachable checkout is distinct and never enables half issuance',()=>{
 for(const allowHalf of [false,true]){
  assert.deepEqual(inspectTokenSettings('5.01','10',['10','20','50'],'5',allowHalf),{status:'unreachable'})
  assert.equal(normalizeTokenSettings('5.01','10',['10','20','50'],'5',allowHalf),null)
 }
 assert.deepEqual(inspectTokenSettings('5.01','10',['10','10','50'],'5'),{status:'invalid'})
 assert.deepEqual(inspectTokenSettings('2500','4900',['4999.99'],'5'),{status:'unreachable'})
 const boundary=inspectTokenSettings('2500','5000',['2500'],'5')
 assert.equal(boundary.status,'ready')
 assert.equal(tokenQuote(boundary.settings,[2]).status,'ready')
})
test('reachability supports mixed amounts even if neither tile alone can make a bounded purchase',()=>{
 const mixed=inspectTokenSettings('750','4500',['2000','2500'],'5')
 assert.equal(mixed.status,'ready')
 assert.deepEqual(tokenQuote(mixed.settings,[1,1]),{status:'ready',totalCents:450000,vouchers:6})
 for(const single of ['2000','2500'])assert.deepEqual(inspectTokenSettings('750','4500',[single],'5'),{status:'unreachable'})
 const ordinary=normalizeTokenSettings('2.50','10',['10','20','50'],'5')
 assert.deepEqual(tokenQuote(ordinary,[1,1,0]),{status:'ready',totalCents:3000,vouchers:12})
})
test('scaled search agrees with bounded exhaustive mixed-basket examples',()=>{
 const asInput=cents=>(cents/100).toFixed(2)
 for(const [amounts,price,lower] of [
  [[90001,80000,40721],109361,205000],[[90001,80000,40721],131052,200000],
  [[78000,110007,21000],68151,293225],[[143000,145221,21411],82308,420000],
  [[7832,40511,219900],251075,299500],[[7832,40511,219900],500000,495000],
 ]){
  let expected=false
  for(let a=0;a*amounts[0]<=500000;a++)for(let b=0;a*amounts[0]+b*amounts[1]<=500000;b++)
   for(let c=0;a*amounts[0]+b*amounts[1]+c*amounts[2]<=500000;c++){
    const total=a*amounts[0]+b*amounts[1]+c*amounts[2]
    if(total>=lower&&total%price===0)expected=true
   }
  assert.equal(inspectTokenSettings(asInput(price),asInput(lower),amounts.map(asInput),'5').status==='ready',expected)
 }
})

test('settings admit a reachable purchase under real register voucher and per-tile quantity caps',()=>{
 assert.deepEqual(inspectTokenSettings('0.01','11',['11'],'5'),{status:'unreachable'})
 assert.deepEqual(inspectTokenSettings('0.01','10',['0.01'],'5'),{status:'unreachable'})
 // Bounded mixed combinations still work: 998 one-cent tiles + one two-cent tile.
 const mixed=inspectTokenSettings('0.01','10',['0.01','0.02'],'5')
 assert.equal(mixed.status,'ready')
 assert.equal(tokenQuote(mixed.settings,[998,1]).vouchers,1000)
 assert.equal(inspectTokenSettings('0.01','10',['10'],'5').status,'ready')
 assert.equal(inspectTokenSettings('0.02','19.99',['0.01','0.02'],'5').status,'ready')
 assert.deepEqual(inspectTokenSettings('0.02','19.99',['0.01'],'5'),{status:'unreachable'})
})

test('practice and settings preview respect the same hard order limits as checkout',()=>{
 const small={voucherCents:1,vouchersPerStrip:5,allowHalf:true,minimumCents:1000,amounts:[1000,1]}
 assert.deepEqual(tokenQuote(small,[1,0]),{status:'ready',totalCents:1000,vouchers:1000})
 assert.deepEqual(tokenQuote(small,[1,1]),{status:'limit',totalCents:0,vouchers:null})
 const capped=Object.freeze([1,0])
 assert.equal(changeTokenBasket(small,capped,1,1),capped,'adding beyond the voucher limit keeps the current basket')
 const perTile={voucherCents:2,vouchersPerStrip:5,allowHalf:false,minimumCents:1000,amounts:[1,2]}
 assert.equal(tokenQuote(perTile,[999,1]).status,'not-divisible')
 assert.equal(tokenQuote(perTile,[1000,0]).status,'limit')
 assert.deepEqual(changeTokenBasket(perTile,[999,0],0,-1),[998,0])
})

test('presses from an earlier tile arrangement do not change a shortened or replaced basket',()=>{
 const full={...settings,amounts:[500,1000,2000]}
 const current={...full,amounts:[500,1000]}
 const old=[1,1,1],short=[1,1]
 for(const [tariff,basket,index] of [[current,old,2],[full,short,2],[current,short,-1],[current,short,1.5]]){
  assert.strictEqual(changeTokenBasket(tariff,basket,index,1),basket)
  assert.strictEqual(changeTokenBasket(tariff,basket,index,-1),basket)
 }
 assert.deepEqual(changeTokenBasket(current,short,1,-1),[1,0])
 assert.deepEqual(short,[1,1])
})

test('checkout cannot resume on an unsaved tariff missing its price, minimum or amount tiles',()=>{
 for(const tariff of [[0,1000,[500,1000]],[200,0,[500,1000]],[200,1000,[]],[200,1000,[500,500]]]){
  assert.equal(hasWholeVoucherPurchase(...tariff),false)
 }
 assert.equal(hasWholeVoucherPurchase(200,1000,[500,1000]),true)
})
