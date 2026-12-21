import test from 'node:test'
import assert from 'node:assert/strict'
import {observeEventLifecycleReceipt} from '../lib/events/event-lifecycle-receipt.ts'

test('Event checklist accepts an acknowledged expected state or explicitly absent reopened step',()=>{
 const done={concept:{state:'complete',updatedAt:'2035-09-10T12:00:00Z'}}
 assert.deepEqual(observeEventLifecycleReceipt({data:done,error:null},{step:'concept',state:'complete'}),{kind:'confirmed',confirmations:done})
 assert.deepEqual(observeEventLifecycleReceipt({data:{},error:null},{step:'concept',state:'open'}),{kind:'confirmed',confirmations:{}})
 assert.deepEqual(observeEventLifecycleReceipt({data:done,error:null}),{kind:'confirmed',confirmations:done})
 assert.deepEqual(observeEventLifecycleReceipt({data:done,error:null},{step:'concept',state:'blocked'}),{kind:'unconfirmed'})
})
test('Event checklist distinguishes a rolled-back validation from a missing or unconfirmed receipt',()=>{
 const expected={step:'concept',state:'complete'}
 for(const code of ['22023','42501']){
  assert.deepEqual(observeEventLifecycleReceipt({data:null,error:{code}},expected),{kind:'rejected'})
  assert.deepEqual(observeEventLifecycleReceipt({data:null,error:{code}}),{kind:'unconfirmed'})
 }
 for(const reply of [null,undefined,{data:{}},{data:{},error:false},{data:{},error:{code:'08006'}},{data:[],error:null}]){
  assert.deepEqual(observeEventLifecycleReceipt(reply,expected),{kind:'unconfirmed'})
 }
})
