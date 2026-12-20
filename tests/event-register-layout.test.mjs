import test from 'node:test'
import assert from 'node:assert/strict'
import {readLayoutOptions,readLayoutStatus} from '../lib/venue/event-register-layout.ts'

const first={id:'fixture-1',name:'Saturday',isDefault:true}
const second={id:'fixture-2',name:'Sunday',isDefault:false}
const generation='880ff786-762d-41e6-b7b9-927cf0121674'
const waiting={id:first.id,name:first.name,generation,state:'pending',
 pending:[{name:'Water',stockName:null,state:'pending'},{name:'Cola',stockName:'Cola',state:'ambiguous'}]}

test('event register accepts a genuinely empty or complete set of layouts',()=>{
 assert.deepEqual(readLayoutOptions([]),[])
 assert.deepEqual(readLayoutOptions([first,second]),[first,second])
})
for(const [name,value] of [
 ['truncated',null],['malformed row',[null]],['blank name',[{...first,name:'  '}]],
 ['missing id',[{...first,id:''}]],['ambiguous id',[first,{...second,id:first.id}]],
 ['ambiguous default',[first,{...second,isDefault:true}]],['non-boolean default',[{...first,isDefault:'true'}]],
])test('event register does not offer a write for '+name+' layout data',()=>assert.throws(()=>readLayoutOptions(value),/invalid layout options/))

test('event register only accepts explicit null as no waiting layout, and retains exact waiting generation',()=>{
 assert.equal(readLayoutStatus(null),null)
 assert.deepEqual(readLayoutStatus(waiting),waiting)
 for(const state of ['copied','conflict'])
  assert.deepEqual(readLayoutStatus({...waiting,state,pending:[]}),{...waiting,state,pending:[]})
})
for(const [name,value] of [
 ['missing acknowledgment',undefined],['unknown state',{...waiting,state:'done'}],
 ['invalid generation',{...waiting,generation:'old'}],['invalid stock name',{...waiting,pending:[{...waiting.pending[0],stockName:3}]}],
 ['inconsistent applied state',{...waiting,state:'copied'}],['unrecognized match state',{...waiting,pending:[{...waiting.pending[0],state:'guessed'}]}],
])test('event register rejects '+name,()=>assert.throws(()=>readLayoutStatus(value),/invalid layout status/))
