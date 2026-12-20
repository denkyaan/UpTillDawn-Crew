import test from 'node:test'
import assert from 'node:assert/strict'
import {confirmGodGithubConnectionWrite,confirmedGodGithubConnectionReply} from '../lib/god-github-connection-receipt.ts'

test('only an explicit success acknowledges a God Mode connection API response',()=>{
 assert.equal(confirmedGodGithubConnectionReply({ok:true}),true)
 for(const payload of [undefined,null,false,true,{},[],{ok:false},{ok:'true'},{ok:1}]){
  assert.equal(confirmedGodGithubConnectionReply(payload),false)
 }
})

test('a cancelled GitHub credential write is never started or replayed and cannot be acknowledged late',async()=>{
 const before=new AbortController()
 before.abort()
 let calls=0
 assert.equal(await confirmGodGithubConnectionWrite(before.signal,()=>{calls++;throw Error('must not start')}),false)
 assert.equal(calls,0)
 const after=new AbortController()
 let check
 const result=confirmGodGithubConnectionWrite(after.signal,signal=>{
  calls++
  check=signal
  return new Promise(resolve=>signal.addEventListener('abort',()=>resolve({data:null,error:null}),{once:true}))
 })
 await Promise.resolve()
 assert.equal(calls,1)
 after.abort()
 assert.equal(await result,false)
 assert.equal(check.aborted,true)
 assert.equal(calls,1)
})
