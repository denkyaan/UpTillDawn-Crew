import test from 'node:test'
import assert from 'node:assert/strict'
import {operationalWriteOutcome} from '../lib/crew-operational-write-receipt.ts'
const incidentActionOutcome=result=>operationalWriteOutcome(result,null)

test('the original acknowledge and resolve RPCs require explicit successful void',()=>{
 for(const status of [200,204])assert.equal(incidentActionOutcome({status,data:null,error:null}),'confirmed')
 for(const receipt of [null,undefined,[],{error:null},{status:200,error:null},
  {status:200,data:{id:'another report'},error:null},{status:200,data:null},{status:204,data:null,error:{}},
  {status:'204',data:null,error:null},{status:204.5,data:null,error:null},{status:302,data:null,error:null}]){
  assert.equal(incidentActionOutcome(receipt),'unconfirmed')
 }
})

test('only an explicit database rejection makes a new manual attempt safe',()=>{
 for(const [status,code] of [[400,'P0001'],[403,'42501'],[400,'22P02']]){
  assert.equal(incidentActionOutcome({status,data:null,error:{code}}),'rejected')
 }
 for(const [status,code] of [[0,'P0001'],[408,'42501'],[502,'P0001'],[403,'PGRST000'],[400,null]]){
  assert.equal(incidentActionOutcome({status,data:null,error:{code}}),'unconfirmed')
 }
})

test('task RPCs need the exact assignment receipt before refreshing an action',()=>{
 const assignment='481eb92d-b2e3-4248-8cd5-5f009e89e5d9'
 assert.equal(operationalWriteOutcome({status:200,data:assignment,error:null},assignment),'confirmed')
 for(const data of [undefined,null,'wrong-id',{id:assignment},[assignment]])assert.equal(
  operationalWriteOutcome({status:200,data,error:null},assignment),'unconfirmed')
})
