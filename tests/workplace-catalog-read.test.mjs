import test from 'node:test'
import assert from 'node:assert/strict'
import {confirmedWorkplaceCatalog} from '../lib/crew/workplace-catalog-read.ts'

const row={id:'a',name:'Fixture Bar'}
const read=data=>confirmedWorkplaceCatalog({data,error:null})

test('workplace catalog keeps confirmed empty lists and stable database order',()=>{
 assert.deepEqual(read([]),[])
 assert.deepEqual(read([row,{id:'b',name:'Fixture Entrance'}]),[row,{id:'b',name:'Fixture Entrance'}])
})
test('workplace catalog rejects failed, malformed, incomplete or duplicate reads',()=>{
 assert.equal(confirmedWorkplaceCatalog(null),null)
 assert.equal(confirmedWorkplaceCatalog({data:[row],error:{code:'PGRST000'}}),null)
 for(const data of [null,{},[row,row],[row,null],[{...row,name:'  '}],[{...row,id:7}]])assert.equal(read(data),null)
})
