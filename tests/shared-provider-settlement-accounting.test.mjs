import test from 'node:test'
import assert from 'node:assert/strict'
import {hasExactSettlementSources,parseCents,parseEuroFee,previewProviderSettlement} from '../lib/administration/provider-bank-settlement.ts'
const event='11111111-1111-4111-8111-111111111111'
const a={id:'22222222-2222-4222-8222-222222222222',provider:'sumup',event_id:event,transaction_id:'paid-receipt',status:'paid',amount_cents:4500}
const b={...a,id:'33333333-3333-4333-8333-333333333333',transaction_id:'refund-receipt',status:'refunded',amount_cents:500}

test('provider reconciliation validates the precise displayed payment set and signed currency limits',()=>{
 const bankId='99999999-9999-4999-8999-999999999aaa', bank={id:bankId.toUpperCase()}
 assert.equal(hasExactSettlementSources(bankId,bank,[a.id,b.id],[b,a]),true)
 for(const [source,selection,rows] of [
  [bank,[a.id,b.id],null],[bank,[a.id,b.id],[a,null]],[bank,[a.id,b.id],[a,[]]],
  [[bank],[a.id,b.id],[a,b]],[{id:null},[a.id,b.id],[a,b]],[{id:a.id},[a.id,b.id],[a,b]],
  [bank,[a.id,'unavailable'],[a,b]],[bank,[a.id,a.id],[a,b]],[bank,[a.id,b.id],[a,{id:null}]],
 ]) assert.equal(hasExactSettlementSources(bankId,source,selection,rows),false)
 assert.equal(parseCents(null),null)
 assert.equal(parseCents(4500),4500)
 assert.equal(parseEuroFee(' 12,7 '),1270)
 assert.equal(parseEuroFee('999999999.99'),99_999_999_999)
 assert.equal(parseEuroFee('1000000000.00'),null)
 for(const rows of [[null],[{...a,event_id:'missing'}],[{...a,provider:'not-connected'}],
  Array.from({length:501},()=>a),[{...a,amount_cents:99_999_999_999},b,{...a,id:bankId,amount_cents:501}]]){
  assert.equal(previewProviderSettlement(rows,0),null)
 }
 assert.equal(previewProviderSettlement([a],100_000_000_000),null)
 assert.deepEqual(previewProviderSettlement([{...a,amount_cents:99_999_999_999}],99_999_999_998),{
  provider:'sumup',eventId:event,transactionCount:1,providerNetCents:99_999_999_999,feeCents:99_999_999_998,payoutCents:1,
 })
})
