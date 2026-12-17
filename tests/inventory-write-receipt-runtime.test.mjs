import test from 'node:test'
import assert from 'node:assert/strict'
import {confirmInventoryCancellation,confirmInventoryWrite,inventoryWriteUnconfirmedResponse} from '../lib/crew/inventory-write-receipt.ts'

const receipt='ab000000-0000-4000-8000-000000000001'
test('stock writes require an explicit success and the documented type; do not replay',async()=>{
 for(const [confirm,accepted,invalid] of [[confirmInventoryWrite,receipt,[null,'00000000-0000-0000-0000-000000000000','not an ID']],[confirmInventoryCancellation,null,[receipt,[],false]]]){
  for(const payload of [...invalid.map(data=>({data,error:null})),{data:accepted},{data:accepted,error:{code:'PGRST000'}}]){
   let attempts=0
   await assert.rejects(confirm(async()=>{attempts++;return payload}),{name:'InventoryWriteUnconfirmed'})
   assert.equal(attempts,1)
  }
  assert.equal(await confirm(async()=>({data:accepted,error:null})),accepted??true)
  assert.equal(await confirm(async()=>({data:null,error:{code:'P0001'}})),accepted===null?false:null)
 }
})

test('interrupted cancellation is unconfirmed and never retries',async()=>{
 const controller=new AbortController()
 let attempts=0
 const pending=confirmInventoryCancellation(signal=>{
  attempts++
  assert.equal(signal.aborted,false)
  return new Promise(()=>{})
 },controller.signal)
 await Promise.resolve()
 controller.abort()
 await assert.rejects(pending,{name:'InventoryWriteUnconfirmed'})
 assert.equal(attempts,1)
})

test('inventory readback instructions are localized and not cached',async()=>{
 for(const [locale,phrase] of [['nl','inventaris'],['fr','inventaire'],['en','inventory'],['de','Bestand']]){
  const response=inventoryWriteUnconfirmedResponse(new Request('https://localhost.invalid/tasks',{headers:{cookie:'uptilldawn-language='+locale,'accept-language':'es'}}))
  assert.equal(response.status,409)
  assert.equal(response.headers.get('cache-control'),'private, no-store')
  assert.match((await response.json()).error,new RegExp(phrase))
 }
})
