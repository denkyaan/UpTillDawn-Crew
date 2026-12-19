import test from 'node:test'
import assert from 'node:assert/strict'
import {GuestlistLocalReadUnavailable,readGuestlistLocal} from '../lib/events/guestlist-document-read.ts'

test('a guestlist local spreadsheet read has one shared, explicit deadline and no replay',async t=>{
 t.mock.timers.enable({apis:['setTimeout']})
 const late=Promise.withResolvers()
 let reads=0
 const result=assert.rejects(readGuestlistLocal(()=>{reads++;return late.promise}),GuestlistLocalReadUnavailable)
 await new Promise(setImmediate)
 t.mock.timers.tick(6000)
 await result
 late.resolve('fictional late view')
 await new Promise(setImmediate)
 assert.equal(reads,1)
 const abort=new AbortController()
 abort.abort()
 await assert.rejects(readGuestlistLocal(()=>assert.fail('read upon navigation'),abort.signal),GuestlistLocalReadUnavailable)
})
