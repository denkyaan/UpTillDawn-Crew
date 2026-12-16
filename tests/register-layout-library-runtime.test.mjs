import test from 'node:test'
import assert from 'node:assert/strict'
import {readRegisterLayoutLibrary,readRegisterLayoutSummary} from '../lib/venue/register-library-read.ts'

const saved={id:'fixture-one',name:'Standaard',revision:1,isDefault:true}
const second={id:'fixture-two',name:'Tweede',revision:2,isDefault:false}
test('Named register layout reads confirm exact metadata and a genuine empty library',()=>{
 assert.deepEqual(readRegisterLayoutSummary({...saved,unused:'not rendered'}),saved)
 assert.deepEqual(readRegisterLayoutLibrary([saved,second]),[saved,second])
 assert.deepEqual(readRegisterLayoutLibrary([]),[])
})
test('Named register layout reads reject incomplete revisions or inconsistent selection states',()=>{
 for(const data of [null,{},[null],[{...saved,name:''}],[{...saved,name:'x'.repeat(81)}],
  [{...saved,revision:0}],[{...saved,revision:'2'}],[{...saved,isDefault:1}],
  [saved,{...second,id:saved.id}],[saved,{...second,isDefault:true}]]){
  assert.equal(readRegisterLayoutLibrary(data),null)
 }
})
