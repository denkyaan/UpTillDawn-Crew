import test from 'node:test'
import assert from 'node:assert/strict'
import {activeUiLocale,deviceUiLocale,initialUiLocale,initialUiLocaleSource,LANGUAGE_STORAGE_KEY,parseAcceptLanguage} from '../lib/locale-preferences.ts'
import {brusselsRecordedTime} from '../lib/administration/roster-local-time.ts'
import {eventDocumentUnconfirmedResponse} from '../lib/crew/event-document-write-confirmation.ts'

function browserGlobals(values, run){
 const descriptors=Object.fromEntries(Object.keys(values).map(key=>[key,Object.getOwnPropertyDescriptor(globalThis,key)]))
 try{
  for(const [key,value] of Object.entries(values))Object.defineProperty(globalThis,key,{value,configurable:true})
  run()
 }finally{
  for(const [key,descriptor] of Object.entries(descriptors)){
   if(descriptor)Object.defineProperty(globalThis,key,descriptor)
   else delete globalThis[key]
  }
 }
}

test('first launch uses the device rather than an old manual language',()=>{
 const window={localStorage:{getItem:key=>key===LANGUAGE_STORAGE_KEY?'de':'manual'}}
 browserGlobals({window,document:{documentElement:{lang:'en-GB'}},navigator:{language:' FR-be ',languages:['nl-BE']}},()=>{
  assert.equal(deviceUiLocale(),'fr')
  assert.equal(initialUiLocale(),'fr')
  assert.equal(initialUiLocaleSource(),'device')
  assert.equal(activeUiLocale(),'en','the live rendered language still wins in an already opened screen')
 })
})

test('unsupported device preferences fall back in order and tolerate blocked settings',()=>{
 const window={get localStorage(){throw new DOMException('Storage unavailable','SecurityError')}}
 const document={documentElement:{lang:'it-IT'}}
 browserGlobals({window,document,navigator:{language:'it-IT',languages:['es','DE_de','fr']}},()=>{
  assert.equal(deviceUiLocale(),'de')
  assert.equal(activeUiLocale(),'de')
 })
 browserGlobals({window,document,navigator:{language:'it-IT',languages:['es','pt']}},()=>{
  assert.equal(deviceUiLocale(),'nl')
  assert.equal(initialUiLocale(),'nl')
 })
 browserGlobals({window:undefined,document:undefined,navigator:undefined},()=>{
  assert.equal(deviceUiLocale(),'nl')
  assert.equal(activeUiLocale(),'nl')
 })
 assert.equal(parseAcceptLanguage('it-IT, de-DE;q=0.8, en;q=0.5'),'de')
 assert.equal(parseAcceptLanguage('it-IT, es;q=0.8'),null)
})

test('server language follows the strongest supported preference, never an explicit refusal',()=>{
 assert.equal(parseAcceptLanguage('nl;q=0, fr-BE;q=1'),'fr')
 assert.equal(parseAcceptLanguage('fr;q=0.2, de-DE;q=0.9'),'de')
 assert.equal(parseAcceptLanguage('nl;q=0, fr;q=0.000'),null)
 assert.equal(parseAcceptLanguage('fr;q=.8, nl;q=0.1, en;q=1.1'),'nl','invalid weights are not default preference')
 assert.equal(parseAcceptLanguage('de;q=0.8, en;q=0.8'),'de')
 assert.equal(parseAcceptLanguage('de;q=0.8, en'),'en')
})

test('recorded Brussels time distinguishes both occurrences of the autumn hour in all four app languages',()=>{
 for(const locale of ['nl-BE','fr-BE','en-GB','de-DE']){
  const first=brusselsRecordedTime('2024-10-27T00:30:00Z',locale)
  const second=brusselsRecordedTime('2024-10-27T01:30:00Z',locale)
  assert.match(first,/02:30/)
  assert.match(second,/02:30/)
  assert.match(first,/\+0?2(?:\b|:00)/)
  assert.match(second,/\+0?1(?:\b|:00)/)
  assert.notEqual(first,second,'two equally labelled wall clock times must retain their recorded offset')
  assert.equal(brusselsRecordedTime('2024-10-27T00:30:00Z',locale),first,'cached locale formatter preserves the exact result')
  assert.match(brusselsRecordedTime('2024-03-31T01:30:00Z',locale),/03:30/)
 }
})

test('a document confirmation error uses weighted server language unless the user has chosen one',async()=>{
 const request=headers=>new Request('https://fixture.invalid/api/migration/actions',{headers})
 const headers={'Accept-Language':'nl;q=0, fr-BE;q=0.4, de-DE;q=0.9'}
 const negotiated=eventDocumentUnconfirmedResponse(request(headers))
 assert.equal(negotiated.status,409)
 assert.equal(negotiated.headers.get('Cache-Control'),'private, no-store')
 const body=await negotiated.json()
 assert.equal(body.code,'document_unconfirmed')
 assert.match(body.error,/Lade die Dokumente/)
 const manual=eventDocumentUnconfirmedResponse(request({...headers,Cookie:'uptilldawn-language=fr-BE'}))
 assert.match((await manual.json()).error,/Actualisez les documents/)
})
