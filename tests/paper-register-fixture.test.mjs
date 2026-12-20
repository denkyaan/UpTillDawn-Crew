import test from 'node:test'
import assert from 'node:assert/strict'
import {barMenus,expectedTenderTotal,preparePaperRegisterOperation} from '../lib/venue/paper-register.ts'
function fresh(mode='own'){
 return {
  eventId:'example-event',mode,version:0,tokenPriceCents:233,
  paperAvailable:200,paperIssued:0,paperCollected:0,
  products:[
   {id:'cola',menu:'softs',price:1,quantity:8},
   {id:'vodka',menu:'strongs',price:2,quantity:6},
   {id:'chips',menu:'food',price:3,quantity:5},
   {id:'shirt',menu:'merch',price:1999,quantity:4},
  ],
  operations:new Map(),paymentRefs:new Set(),
 }
}
const proof=(ref,paidCents,method='paypal_qr')=>({ref,method,currency:'EUR',paidCents})
const issue=(id='issue1',quantity=20,payment=proof('capture',4660))=>({eventId:'example-event',kind:'issue',id,quantity,payment})
const redeem=(id='bar1',collected=6,lines=[{productId:'cola',quantity:1},{productId:'vodka',quantity:1},{productId:'chips',quantity:1}])=>({eventId:'example-event',kind:'serve',id,collected,lines})
const merch=(id,payment)=>({eventId:'example-event',kind:'merch',id,lines:[{productId:'shirt',quantity:1}],payment})
const prep=(before,op,station,version=before.version)=>preparePaperRegisterOperation(before,{eventId:'example-event',station},op,version)
function apply(current,operation,station){
 const r=prep(current,operation,station)
 assert.equal(r.status,'prepared',JSON.stringify(r))
 assert.equal(r.expectedVersion,current.version)
 return r.next
}
test('paper issuance and grouped bar fulfillment update paper and stock separately and atomically',()=>{
 assert.deepEqual(barMenus,['softs','strongs','food'])
 const initial=fresh()
 const issued=apply(initial,issue(),'tokens')
 assert.deepEqual([issued.paperAvailable,issued.paperIssued,issued.paperCollected],[180,20,0])
 assert.deepEqual(issued.products,initial.products)
 const delivered=apply(issued,redeem(),'bar')
 assert.deepEqual([delivered.paperAvailable,delivered.paperIssued,delivered.paperCollected],[180,20,6])
 assert.deepEqual(delivered.products.map(p=>p.quantity),[7,5,4,4])
 assert.equal(delivered.paperIssued-delivered.paperCollected,14)
 assert.deepEqual(initial.products.map(p=>p.quantity),[8,6,5,4])
 assert.equal(initial.operations.size,0)
})
test('retry after a lost response never issues paper, consumes stock or reuses payment twice',()=>{
 const issued=apply(fresh(),issue(),'tokens')
 assert.deepEqual(prep(issued,issue(),'tokens',0),{ok:true,status:'already_recorded',version:1})
 assert.deepEqual(prep(issued,issue('issue1',19),'tokens',0),{ok:false,reason:'retry_conflict'})
 assert.deepEqual(prep(issued,issue('other'),'tokens'),{ok:false,reason:'payment_reused'})
 const fulfilled=apply(issued,redeem(),'bar')
 const order=redeem()
 assert.deepEqual(prep(fulfilled,{...order,lines:[...order.lines].reverse()},'bar',1),{ok:true,status:'already_recorded',version:2})
 assert.deepEqual(prep(fulfilled,redeem('different'),'bar',1),{ok:false,reason:'version'})
})
test('wrong event, mode, station, shortage and invalid payment cannot change a counter',()=>{
 assert.deepEqual(prep(fresh('eventpay'),issue(),'tokens'),{ok:false,reason:'disabled'})
 assert.deepEqual(prep(fresh(),{...issue(),eventId:'other-event'},'tokens'),{ok:false,reason:'event'})
 assert.deepEqual(prep(fresh(),issue(),'bar'),{ok:false,reason:'station'})
 assert.deepEqual(prep(fresh(),issue('too-many',201),'tokens'),{ok:false,reason:'stock'})
 assert.deepEqual(prep(fresh(),issue('wrong-money',20,proof('wrong',4661)),'tokens'),{ok:false,reason:'payment_amount'})
 assert.deepEqual(prep(fresh(),issue('wrong-currency',20,{...proof('wrong',4660),currency:'USD'}),'tokens'),{ok:false,reason:'invalid'})
 const issued=apply(fresh(),issue(),'tokens')
 for(const [op,code] of [
  [redeem('wrong',7),'voucher_count'],
  [redeem('outsold',9,[{productId:'cola',quantity:9}]),'stock'],
  [redeem('merch',1,[{productId:'shirt',quantity:1}]),'invalid'],
 ])assert.deepEqual(prep(issued,op,'bar'),{ok:false,reason:code})
 assert.deepEqual([issued.paperAvailable,issued.paperIssued,issued.paperCollected],[180,20,0])
 assert.deepEqual(issued.products.map(p=>p.quantity),[8,6,5,4])
})
test('merch explicitly does not consume any bar voucher and only accepts cash/PayPal',()=>{
 const initial=fresh()
 const cash=apply(initial,merch('merch1',proof('till1',2000,'cash')),'merch')
 const paypal=apply(cash,merch('merch2',proof('transaction',1999)),'merch')
 assert.deepEqual([paypal.paperAvailable,paypal.paperIssued,paypal.paperCollected],[200,0,0])
 assert.deepEqual(paypal.products.map(p=>p.quantity),[8,6,5,2])
 assert.deepEqual(prep(paypal,merch('bad',proof('attempt',1999,'voucher')),'merch'),{ok:false,reason:'invalid'})
})
test('cash rounding over five cents is applied to the order only; PayPal is exact',()=>{
 assert.deepEqual([0,1,2,3,4,5,6,7,8,9,10,1999,202].map(n=>expectedTenderTotal(n,'cash')),
  [0,1,2,3,4,5,5,5,10,10,10,2000,200])
 for(const n of [1,3,1999,2001])assert.equal(expectedTenderTotal(n,'paypal_qr'),n)
})
test('bounded mixed baskets never produce negative drink, food or voucher counts',()=>{
 const issued=apply(fresh(),issue(),'tokens')
 let together=0
 for(let cola=1;cola<=8;cola++)for(let vodka=1;vodka<=6;vodka++)for(let chips=1;chips<=5;chips++){
  const cost=cola+2*vodka+3*chips
  const lines=[{productId:'cola',quantity:cola},{productId:'vodka',quantity:vodka},{productId:'chips',quantity:chips}]
  const result=prep(issued,redeem('new',cost,lines),'bar')
  if(cost>20)assert.deepEqual(result,{ok:false,reason:'voucher_count'})
  else{
   assert.equal(result.status,'prepared')
   assert.equal(result.next.paperIssued-result.next.paperCollected,20-cost)
   assert.deepEqual(result.next.products.map(p=>p.quantity),[8-cola,6-vodka,5-chips,4])
  }
  together++
 }
 assert.equal(together,240)
})

test('a paper count that became inconsistent and forms with zero or duplicate quantities never change inventory',()=>{
 const initial=fresh()
 const duplicate=redeem('duplicate',2,[{productId:'cola',quantity:1},{productId:'cola',quantity:1}])
 for(const [state,op,station] of [
  [{...initial,paperIssued:5,paperCollected:6},issue(),'tokens'],
  [initial,issue('zero',0),'tokens'],
  [initial,duplicate,'bar'],
  [initial,redeem('no-paper',0),'bar'],
  [{...initial,tokenPriceCents:0},issue(),'tokens'],
  [{...initial,products:[...initial.products,initial.products[0]]},redeem(),'bar'],
 ]){
  assert.deepEqual(prep(state,op,station),{ok:false,reason:'invalid'})
  assert.equal(state.operations.size,0)
  assert.equal(state.paymentRefs.size,0)
 }
 assert.deepEqual(initial.products.map(product=>product.quantity),[8,6,5,4])
})

test('merch requires the exact rounded amount, preserves stock on mismatch and rejects out-of-range totals',()=>{
 const initial=fresh()
 assert.throws(()=>expectedTenderTotal(-1,'cash'),{message:'Invalid order total'})
 const excessive={...initial,products:initial.products.map(p=>p.id==='shirt'?{...p,price:600_000_000}:p)}
 const order={...merch('large',proof('payment',0)),lines:[{productId:'shirt',quantity:2}]}
 assert.deepEqual(prep(excessive,order,'merch'),{ok:false,reason:'invalid'})
 assert.deepEqual(prep(initial,merch('wrong',proof('payment',1999,'cash')),'merch'),{ok:false,reason:'payment_amount'})
 assert.equal(initial.products.at(-1).quantity,4)
 assert.equal(initial.operations.size,0)
 const corrected=apply(initial,merch('wrong',proof('payment',2000,'cash')),'merch')
 assert.equal(corrected.products.at(-1).quantity,3)
})
