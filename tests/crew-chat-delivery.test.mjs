import test from 'node:test'
import assert from 'node:assert/strict'
import {createChatDeliveryObserver} from '../lib/crew-chat-delivery.ts'

test('only the exact operation receipt confirms chat delivery',async()=>{
 const delivery=createChatDeliveryObserver(100)
 const first=delivery.wait('first',()=>new Promise(()=>{}))
 const second=delivery.wait('second',()=>{})
 assert.equal(await delivery.wait('first',()=>{throw Error('duplicate observer started')}),false)
 delivery.confirm('irrelevant')
 delivery.confirm('first')
 assert.equal(await first,true)
 assert.equal(await second,false)
})

test('a stalled or failed transmission reports pending and ignores a late receipt',async()=>{
 const delivery=createChatDeliveryObserver(5)
 let starts=0
 const pending=delivery.wait('stalled',()=>{starts++;return new Promise(()=>{})})
 assert.equal(await pending,false)
 delivery.confirm('stalled')
 assert.equal(starts,1)
 assert.equal(await delivery.wait('failure',()=>Promise.reject(Error('temporary'))),false)
 assert.equal(await delivery.wait('late',()=>{}),false)
 delivery.confirm('late')
})
