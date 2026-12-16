import assert from 'node:assert/strict'
import test from 'node:test'
import {godOverviewDatabaseCredential,godOverviewOptionalRead} from '../lib/god-overview-optional-reads.ts'

test('the verified result is retained whether an optional read is a builder or already a promise',async()=>{
 const result={data:[{status:'resolved'}],error:null}
 let supplied
 const builder=Object.assign(Promise.resolve(result),{abortSignal(signal){supplied=signal;return this}})
 assert.equal(await godOverviewOptionalRead(()=>builder),result)
 assert.equal(supplied.aborted,false)
 assert.equal(await godOverviewOptionalRead(()=>Promise.resolve(result)),result)
})

test('an optional overview read aborts after its budget even if the request ignores abort',async()=>{
 let release,supplied
 const never=new Promise(resolve=>{release=resolve})
 const builder=Object.assign(never,{abortSignal(signal){supplied=signal;return this}})
 assert.equal(await godOverviewOptionalRead(()=>builder,25),null)
 assert.equal(supplied.aborted,true)
 release({data:[],error:null})
})

test('a rejected or synchronously unavailable optional overview read does not fail the overview',async()=>{
 assert.equal(await godOverviewOptionalRead(()=>Promise.reject(Error('not available'))),null)
 assert.equal(await godOverviewOptionalRead(()=>{throw Error('not available')}),null)
})

test('only a successful result containing a key can activate production’s read-only checks',()=>{
 for(const bad of [null,{data:null,error:null},{data:123,error:null},{data:'',error:null},{data:'ignored',error:{message:'unconfirmed'}}])
  assert.equal(godOverviewDatabaseCredential(bad),undefined)
 assert.equal(godOverviewDatabaseCredential({data:'synthetic-key',error:null}),'synthetic-key')
})
