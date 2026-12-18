import test from 'node:test'
import assert from 'node:assert/strict'
import {confirmFinanceDraftAttempt,validFinanceDraftAttempt} from '../../lib/administration/finance-draft-attempt.ts'

const id='34faaede-e4db-48ad-95df-5f6319657d72',actor='fixture-actor'
const expected={id,kind:'quote',status:'draft',net_amount:10,notes:null}
const row={...expected,created_by:actor}
const duplicate={error:{code:'23505'},data:null}
const attempted=result=>signal=>{assert.ok(signal instanceof AbortSignal);return Promise.resolve(result)}
const read=result=>attempted({error:null,data:result})

test('finance accepts only canonical v4 attempt UUIDs',()=>{
 assert.equal(validFinanceDraftAttempt(id),true)
 for(const x of [undefined,null,123,id.toUpperCase(),id.replace('-48ad','-38ad'),id.replace('-95df','-55df'),' '+id]){
  assert.equal(validFinanceDraftAttempt(x),false)
 }
})

test('finance accepts an exact first receipt and never rereads a definite refusal',async()=>{
 const never=()=>assert.fail('unnecessary read')
 assert.equal(await confirmFinanceDraftAttempt(expected,actor,attempted({error:null,data:[{id}]}),never),'saved')
 for(const code of ['23502','23503','23514','42501','22P02']){
  assert.equal(await confirmFinanceDraftAttempt(expected,actor,attempted({error:{code}}),never),'rejected')
 }
})

test('finance can confirm the same signed draft after loss without treating duplicate as success',async()=>{
 for(const receipt of [duplicate,{error:null,data:null},{error:null,data:[{id:'other'}]},{error:null,data:[{id},{id}]}]){
  assert.equal(await confirmFinanceDraftAttempt(expected,actor,attempted(receipt),read(row)),'saved')
 }
 assert.equal(await confirmFinanceDraftAttempt(expected,actor,async()=>{throw Error('fixture transport outage')},read(row)),'saved')
 for(const candidate of [null,[row],{...row,created_by:'other'},{...row,id:'other'},{...row,notes:'changed'},{...row,net_amount:11},{...row,status:'issued'}]){
  assert.equal(await confirmFinanceDraftAttempt(expected,actor,attempted(duplicate),read(candidate)),'unconfirmed')
 }
 assert.equal(await confirmFinanceDraftAttempt(expected,actor,attempted(duplicate),attempted({data:row,error:{code:'temp'}})),'unconfirmed')
 assert.equal(await confirmFinanceDraftAttempt(expected,actor,attempted(duplicate),async()=>{throw Error('fixture read outage')}),'unconfirmed')
})
