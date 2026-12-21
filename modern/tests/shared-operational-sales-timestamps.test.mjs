import test from 'node:test'
import assert from 'node:assert/strict'
import {operationalRegisterSample,operationalSalesSample} from '../../lib/sales/operational-ai-sample.ts'

const time='2028-02-29T23:59:59.000001+01:00'
const sale={id:'merch-fixture',event_id:'event-fixture',workplace_id:'merch-fixture',created_at:time,
 transaction_type:'sale',payment_method:'card',sale_category:'merch',quantity:2,unit_price_cents:'250',total_cents:500}
const register={event_id:sale.event_id,workplace_id:sale.workplace_id,opening_cash_cents:1200}
test('Worker sales evidence accepts Brussels leap day instants, cash refunds and a separate event',()=>{
 const refund={...sale,id:'refund-fixture',payment_method:'cash',sale_category:'token',transaction_type:'refund',
  quantity:1,unit_price_cents:200,total_cents:'200'}
 const other={...sale,id:'other-fixture',event_id:'other-event',created_at:'2028-02-29T22:59:59.000002Z'}
 assert.deepEqual(operationalSalesSample([sale,refund,other],null),[
  {eventId:sale.event_id,net:300,cash:-200,card:500,merch:500,tokens:-200},
  {eventId:other.event_id,net:500,cash:0,card:500,merch:500,tokens:0},
 ])
 assert.deepEqual(operationalSalesSample([],null,sale.event_id),[])
 assert.equal(operationalSalesSample([sale,other],null,sale.event_id),null)
 for(const created_at of [null,'','2026-02-29T23:59:59+01:00','2028-04-31T23:59:59Z','2028-02-29','2028-02-29T23:59:59']){
  assert.equal(operationalSalesSample([sale,{...refund,created_at}],null,sale.event_id),null,JSON.stringify(created_at))
 }
})
test('Worker operations do not confuse known zero cash opening with incomplete register evidence',()=>{
 assert.deepEqual(operationalRegisterSample([],null,sale.event_id),[])
 assert.deepEqual(operationalRegisterSample([register,{...register,event_id:'other-event',opening_cash_cents:0}],null),[
  register,{...register,event_id:'other-event',opening_cash_cents:0},
 ])
 for(const rows of [null,[null],[[]],[register,register],[{...register,event_id:''}],
  [{...register,event_id:'other-event'}],[{...register,opening_cash_cents:null}]]){
  assert.equal(operationalRegisterSample(rows,null,sale.event_id),null,JSON.stringify(rows))
 }
 assert.equal(operationalRegisterSample([register],new Error('fixture connection lost'),sale.event_id),null)
})
