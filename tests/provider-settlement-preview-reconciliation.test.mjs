import test from 'node:test'
import assert from 'node:assert/strict'
import {hasExactSettlementSources,parseCents,previewProviderSettlement} from '../lib/administration/provider-bank-settlement.ts'

const event='eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee'
const credit='aaaaaaaa-1111-4111-8111-111111111111'
const first={id:'bbbbbbbb-1111-4111-8111-111111111111',transaction_id:'ticket-1',provider:'eventix',event_id:event,status:'paid',amount_cents:6500}
const second={id:'cccccccc-1111-4111-8111-111111111111',transaction_id:'ticket-2',provider:'eventix',event_id:event,status:'refunded',amount_cents:400}
test('settlement preview cannot count one imported transaction twice when identifiers differ only in case',()=>{
 const duplicate={...first,id:first.id.toUpperCase()}
 assert.equal(previewProviderSettlement([first,{...second,id:null}],200),null)
 assert.equal(previewProviderSettlement([first,duplicate],200),null)
 assert.equal(previewProviderSettlement([duplicate,first],200),null)
 assert.deepEqual(previewProviderSettlement([duplicate,second],200),{
  provider:'eventix',eventId:event,transactionCount:2,providerNetCents:6100,feeCents:200,payoutCents:5900,
 })
})
test('receipt review requires exactly the requested bank credit and set of transactions, independent of order',()=>{
 const record={id:credit.toUpperCase()}
 const selected=[first.id,second.id]
 assert.equal(hasExactSettlementSources(credit,record,selected,[second,first]),true)
 for(const [bank,ids,rows] of [
  [{id:event},selected,[first,second]],[record,selected,[first]],
  [record,[first.id,first.id.toUpperCase()],[first,second]],
  [record,selected,[first,{...first,id:first.id.toUpperCase()}]],
  [record,selected,[first,{...second,id:event}]],
  [record,selected,[first,null]],
 ])assert.equal(hasExactSettlementSources(credit,bank,ids,rows),false)
})
test('exact cents accept confirmed integer data and reject incomplete or negative values',()=>{
 for(const [value,expected] of [[0,0],['0',0],[5900,5900],['5900',5900],['5900.00',null],[null,null],['',null],[-1,null],['-1',null]]){
  assert.equal(parseCents(value),expected)
 }
})
