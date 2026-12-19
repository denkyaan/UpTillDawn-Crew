import test from 'node:test'
import assert from 'node:assert/strict'
import {confirmedChatReaders} from '../lib/chat-reader-receipts.ts'

const receipt={user_id:'7e08b53f-5af8-4c65-99e9-ac89eff6780f',full_name:'Synthetic reader',read_at:'2026-01-04T00:00:00Z'}
test('only an authoritative empty receipt is rendered as nobody read the message',()=>{
 assert.deepEqual(confirmedChatReaders([],null),[])
 assert.deepEqual(confirmedChatReaders([{...receipt,extra:null}],null),[receipt])
 assert.throws(()=>confirmedChatReaders([],{message:'failure'}),{message:'READ_RECEIPTS_UNAVAILABLE'})
})
test('receipt inconsistencies never appear as an empty or partial reader list',()=>{
 for(const data of [null,{},[null],[[]],[{...receipt,user_id:'unknown'}],[{...receipt,full_name:null}],
   [{...receipt,read_at:'oops'}],[{...receipt,read_at:1}],[receipt,{...receipt,user_id:receipt.user_id.toUpperCase()}],Array(201).fill(receipt)]){
  assert.throws(()=>confirmedChatReaders(data,null),{message:'READ_RECEIPTS_UNAVAILABLE'})
 }
})

test('read times require a real calendar date and a timezone',()=>{
 const valid={...receipt,read_at:'2028-02-29T13:45:00.123456+01:00'}
 assert.deepEqual(confirmedChatReaders([valid],null),[valid])
 for(const read_at of ['2026-02-29T00:00:00Z','2026-02-31T00:00:00Z',
  '2026-01-04','2026-01-04T00:00:00','2026-01-04T24:00:00Z']){
  assert.throws(()=>confirmedChatReaders([{...receipt,read_at}],null),{message:'READ_RECEIPTS_UNAVAILABLE'})
 }
})
