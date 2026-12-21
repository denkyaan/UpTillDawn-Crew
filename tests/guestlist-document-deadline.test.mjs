import test from 'node:test'
import assert from 'node:assert/strict'
import {GuestlistLocalReadUnavailable,readGuestlistDelimitedText,readGuestlistUpload,readGuestlistDocumentText,requestGuestlistDocumentProvider,withGuestlistDocumentDeadline} from '../lib/events/guestlist-document-read.ts'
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

test('stalled guestlist form input has a fixed deadline and releases its stream',async t=>{
 t.mock.timers.enable({apis:['setTimeout']})
 const started=Promise.withResolvers()
 let cancelled=0
 const body=new ReadableStream({
  pull(){started.resolve();return new Promise(()=>{})},cancel(){cancelled++},
 },{highWaterMark:0})
 const request=new Request('https://crew.fixture.invalid/api/guestlist/import',{
  method:'POST',headers:{'content-type':'multipart/form-data; boundary=fixture'},body,duplex:'half',
 })
 const result=readGuestlistUpload(request,100)
 const rejected=assert.rejects(result,GuestlistLocalReadUnavailable)
 await started.promise
 t.mock.timers.tick(14_000)
 await rejected
 assert.equal(cancelled,1)
 assert.equal(body.locked,false)
})

test('guestlist text input retains accents and distinguishes local encoding from a cancelled provider conversion',async()=>{
 const signal=new AbortController().signal
 assert.equal(await readGuestlistDelimitedText(new File(['\uFEFFNaam\nZoë'], 'names.csv'),signal),'Naam\nZoë')
 await assert.rejects(readGuestlistDelimitedText(new File([Uint8Array.of(0xff)],'names.csv'),signal),/UTF-8/)
 const local=new AbortController()
 local.abort()
 await assert.rejects(readGuestlistDelimitedText(new File(['Naam'], 'names.csv'),local.signal),GuestlistLocalReadUnavailable)
 const failure=new Error('Synthetic conversion validation failure')
 await assert.rejects(withGuestlistDocumentDeadline(async()=>{throw failure}),error=>error===failure)
 const provider=new AbortController()
 provider.abort()
 await assert.rejects(withGuestlistDocumentDeadline(async()=>assert.fail('cancelled conversion was started'),provider.signal),/tijdelijk niet beschikbaar/)
})
