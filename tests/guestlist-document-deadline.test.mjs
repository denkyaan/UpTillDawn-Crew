import test from 'node:test'
import assert from 'node:assert/strict'
import {readGuestlistDocumentText,requestGuestlistDocumentProvider,withGuestlistDocumentDeadline} from '../lib/events/guestlist-document-read.ts'
test('guestlist conversion accepts documented text formats only and bounds the model input',()=>{
 const text='A'.repeat(120_050)
 assert.equal(readGuestlistDocumentText([{format:'markdown',data:text}]).length,120_000)
 assert.equal(readGuestlistDocumentText({format:'text',data:'Fixture'}),'Fixture')
 for(const data of [null,[],{format:'unknown',data:'fixture'},{format:'text',data:{}},{format:'error',data:'   '}])
  assert.equal(readGuestlistDocumentText(data),null)
})
test('timeouts end the guestlist wait and cancel later stages; provider internals stay private',async()=>{
 let finish,started=false,afterTimeout=false
 const p=withGuestlistDocumentDeadline(async signal=>{
  started=true
  await new Promise(resolve=>{finish=resolve})
  if(!signal.aborted)afterTimeout=true
 },undefined,10)
 await assert.rejects(p,/tijdelijk niet beschikbaar/)
 assert.equal(started,true)
 finish()
 await Promise.resolve()
 assert.equal(afterTimeout,false)
 await assert.rejects(requestGuestlistDocumentProvider(()=>{throw Error('private fixture')}),error=>
  /tijdelijk niet beschikbaar/.test(error.message)&&!error.message.includes('private fixture'))
})
