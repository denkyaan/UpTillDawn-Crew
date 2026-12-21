import test from 'node:test'
import assert from 'node:assert/strict'
import {legacySalesCloseout} from '../lib/sales/legacy-sales-closeout.ts'

const event='event'
const transaction=(id,workplace,cents,method='cash',type='sale')=>({
 id,event_id:event,workplace_id:workplace,total_cents:String(cents),quantity:1,unit_price_cents:cents,created_at:'2026-12-07T10:00:00Z',
 product_name:'Fixture item',transaction_type:type,sale_category:'merch',payment_method:method,
})
const register=(workplace,opening)=>({event_id:event,workplace_id:workplace,opening_cash_cents:opening})

test('closeout keeps cash sales without an opening float and distinguishes explicit zero',()=>{
 const rows=[
  transaction('sale','A',1800),transaction('refund','A',400,'cash','refund'),
  transaction('card','B',900,'card'),transaction('other','C',225),
  transaction('refund-only','E',300,'cash','refund'),
 ]
 assert.deepEqual(legacySalesCloseout(rows,[register('C',0),register('D',500)],event),{
  net:{event:2225,cash:1325,card:900,merch:2225,token:0,gross:2925,refundedCash:700,refundedCard:0},
  tills:[
   {workplaceId:'A',openingCents:null,netCashCents:1400,expectedCents:null},
   {workplaceId:'C',openingCents:0,netCashCents:225,expectedCents:225},
   {workplaceId:'D',openingCents:500,netCashCents:0,expectedCents:500},
   {workplaceId:'E',openingCents:null,netCashCents:-300,expectedCents:null},
  ],
 })
})

test('wrong event, malformed sales and duplicate opening balances cannot yield an export',()=>{
 const row=transaction('sale','A',1800)
 for(const bad of [{...row,event_id:'other'},{...row,total_cents:null},{...row,workplace_id:''}]){
  assert.equal(legacySalesCloseout([bad],[],event),null)
 }
 for(const invalid of [[register('A',0),register('A',500)],[register('A',null)],[{...register('A',0),event_id:'other'}]]){
  assert.equal(legacySalesCloseout([row],invalid,event),null)
 }
})

test('closed cashier export preserves workplace scope, a card refund, and a negative physical cash adjustment',()=>{
 const sales=[
  transaction('sale','A',300),
  transaction('refunded','A',700,'cash','refund'),
  transaction('card-refund','A',100,'card','refund'),
 ]
 assert.deepEqual(legacySalesCloseout(sales,[register('A',20)],event,'A'),{
  net:{event:-500,merch:-500,token:0,cash:-400,card:-100,gross:300,refundedCash:700,refundedCard:100},
  tills:[{workplaceId:'A',openingCents:20,netCashCents:-400,expectedCents:-380}],
 })
 assert.equal(legacySalesCloseout(sales,[register('B',20)],event,'A'),null)
 assert.equal(legacySalesCloseout([...sales,transaction('next','B',250)],[],event,'A'),null)
 assert.equal(legacySalesCloseout([null],[],event,'A'),null)
 assert.equal(legacySalesCloseout([], [null],event,'A'),null)
 assert.equal(legacySalesCloseout([transaction('pending sale','A',300,'paypal')],[],event,'A'),null)
})
