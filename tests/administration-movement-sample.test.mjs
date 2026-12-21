import assert from 'node:assert/strict'
import {test} from 'node:test'
import { confirmedMovementCount, movementSampleSize } from '../lib/administration/movement-sample.ts'

const movement=(index)=>({id:'f351de2c-9d6f-4e31-bd78-'+String(index).padStart(12,'0')})
const confirmed=data=>({data,error:null})

test('inventory logistics counts the acknowledged bounded sample (including known empty)',()=>{
 assert.equal(movementSampleSize,50)
 assert.equal(confirmedMovementCount(confirmed([])),0)
 assert.equal(confirmedMovementCount(confirmed(Array.from({length:50},(_,i)=>movement(i)))),50)
})

test('logistics does not count a repeated movement twice or hide a bad receipt as empty',()=>{
 const row=movement(1)
 for(const reply of [confirmed([row,row]),confirmed([row,{id:row.id.toUpperCase()}]),confirmed([null]),
  confirmed([{id:'not-a-movement'}]),confirmed([{id:1}]),confirmed(Array.from({length:51},(_,i)=>movement(i))),
  confirmed(null),null,{data:[]},{data:[],error:{message:'unavailable'}}]){
  assert.equal(confirmedMovementCount(reply),null)
 }
})
