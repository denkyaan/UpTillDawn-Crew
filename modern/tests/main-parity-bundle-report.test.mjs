import {test} from 'node:test'
import assert from 'node:assert/strict'
import {assembleMainParityBundle} from './main-parity-bundle-report.mjs'
const outcomes=Object.fromEntries(['ACTIONS','ALIGNMENT','REHEARSAL','SCREENS','AUTH_PROVIDERS','STANDALONE','DESTROY'].map(k=>['PARITY_'+k,'success']))
const binding={sha:'a'.repeat(40),run:'123',attempt:'1'}
test('the isolated bundled result cannot authorize Main, even with all seven green',()=>{
 const r=assembleMainParityBundle({...binding,outcomes})
 assert.equal(r.isolatedBundlePassed,true)
 assert.equal(r.mainCutoverAllowed,false)
 assert.equal(Object.keys(r.hosted).length,4)
})
test('unobserved, cancelled, skipped or failed checks leave the bundle red',()=>{
 for(const bad of ['failure','cancelled','skipped',undefined,'arbitrary']){
  const r=assembleMainParityBundle({...binding,outcomes:{...outcomes,PARITY_DESTROY:bad}})
  assert.equal(r.isolatedBundlePassed,false)
 }
 assert.throws(()=>assembleMainParityBundle({...binding,sha:'main',outcomes}),/MAIN_PARITY_BUNDLE_UNBOUND/)
})
