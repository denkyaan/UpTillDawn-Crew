import test from 'node:test'
import assert from 'node:assert/strict'
import {exactMappedLocations,executedMappingPoint} from '../tooling/chromium-source-evidence.mjs'

test('inner zero-count ranges mask executed outer ranges using half-open offsets',()=>{
 const ranges=[{startOffset:0,endOffset:100,count:1},{startOffset:10,endOffset:20,count:0},
  {startOffset:12,endOffset:15,count:1}]
 assert.equal(executedMappingPoint(10,ranges),false)
 assert.equal(executedMappingPoint(12,ranges),true)
 assert.equal(executedMappingPoint(15,ranges),false)
 assert.equal(executedMappingPoint(20,ranges),true)
 assert.equal(executedMappingPoint(100,ranges),false)
})

test('only exact source contents map to an allowlisted repository path',()=>{
 const opts={root:'/project',bundleText:'xy',mapFile:'/project/local/bundle.js.map',tracked:['app/page.tsx'],
  mapText:JSON.stringify({version:3,sources:['../app/page.tsx'],sourcesContent:['ab'],names:[],mappings:'AAAA,CAAC'}),
  loadSource:()=> 'ab'}
 const {locations}=exactMappedLocations(opts)
 assert.deepEqual(locations.map(x=>[x.file,x.offset,x.line]),[['app/page.tsx',0,1],['app/page.tsx',1,1]])
 assert.throws(()=>exactMappedLocations({...opts,loadSource:()=> 'stale'}),/STALE_MAP/)
 assert.throws(()=>exactMappedLocations({...opts,tracked:['app/other.tsx']}),/MISSING_SOURCE/)
})
