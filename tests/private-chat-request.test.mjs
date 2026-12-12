import test from 'node:test'
import assert from 'node:assert/strict'
import {resolvePrivateChatRequest} from '../lib/private-chat-request.ts'

const channel='09f9dab3-e767-4bab-9d83-ff54650143e2'

test('private chat navigation requires a successful canonical channel receipt',async()=>{
 const signal=new AbortController().signal
 assert.equal(await resolvePrivateChatRequest(async()=>({data:channel,error:null}),signal),channel)
 for(const data of [null,{},'not-a-channel','/portals/administration',channel+' ']){
  await assert.rejects(resolvePrivateChatRequest(async()=>({data,error:null}),signal),/Private chat unavailable/)
 }
 await assert.rejects(resolvePrivateChatRequest(async()=>({data:channel,error:{} }),signal),/Private chat unavailable/)
})

test('timed-out private chat reads cannot later confirm a channel',async()=>{
 let release
 const signal=new AbortController().signal
 const pending=new Promise(resolve=>{release=resolve})
 let actual
 await assert.rejects(resolvePrivateChatRequest(request=>{
  actual=request
  return pending
 },signal,15),/Chat request stopped/)
 assert.equal(actual.aborted,true)
 release({data:channel,error:null})
})

test('a cancelled private chat picker stops the active request and never starts a new one',async()=>{
 const caller=new AbortController()
 let actual,calls=0
 const pending=resolvePrivateChatRequest(signal=>{
  actual=signal;calls++
  return new Promise(()=>{})
 },caller.signal)
 await Promise.resolve()
 caller.abort()
 await assert.rejects(pending,/Chat request stopped/)
 assert.equal(calls,1)
 assert.equal(actual.aborted,true)
 await assert.rejects(resolvePrivateChatRequest(async()=>{calls++;return {data:channel,error:null}},caller.signal),/Chat request stopped/)
 assert.equal(calls,1)
})
