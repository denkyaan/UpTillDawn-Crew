import test from 'node:test'
import assert from 'node:assert/strict'
import {nativeTranslateChat} from '../src/api/native-push-translation.ts'

const body=(text,targetLanguage)=>JSON.stringify({text,targetLanguage})
const message=(raw,signal)=>new Request('https://fixture.invalid/api/translate-chat',{
 method:'POST',headers:{Origin:'https://fixture.invalid','Content-Type':'application/json'},body:raw,signal,
})
const languageNames={nl:'Dutch',fr:'French',en:'English',de:'German'}
const original='  @crew 3 → https://fixture.invalid/info\n🎫\nÉlodie  '

test('Worker chat translation uses the selected language and preserves message data boundaries',async()=>{
 for(const [language,translation] of Object.entries({
  nl:'@crew Baal 3 → https://fixture.invalid/info\n🎫\nÉlodie',
  fr:'@crew Guichet 3 → https://fixture.invalid/info\n🎫\nÉlodie',
  en:'@crew Desk 3 → https://fixture.invalid/info\n🎫\nÉlodie',
  de:'@crew Schalter 3 → https://fixture.invalid/info\n🎫\nÉlodie',
 })){
  let calls=0
  const response=await nativeTranslateChat(message(body(original,language)),{run:async(_model,input)=>{
   calls++
   const [system,user]=input.messages
   assert.equal(system.role,'system')
   assert.match(system.content,new RegExp('into '+languageNames[language]))
   assert.equal(user.role,'user')
   assert.deepEqual(JSON.parse(user.content),{message:original.trim()})
   return {response:'  '+translation+'  '}
  }})
  assert.equal(response.status,200)
  assert.equal(response.headers.get('cache-control'),'no-store')
  assert.deepEqual(await response.json(),{translated:translation})
  assert.equal(calls,1)
 }
})

test('incomplete or over-limit translation input never starts translation; a corrected message at the boundary succeeds',async()=>{
 let runs=0
 const ai={run:async()=>{runs++;return {response:'Corrected message'}}}
 for(const [raw,status] of [
  ['{',400],
  [body('  ','fr'),400],
  [body('Message','es'),400],
  [body('a'.repeat(4001),'fr'),400],
  [body('a'.repeat(25000),'fr'),413],
 ]){
  const response=await nativeTranslateChat(message(raw),ai)
  assert.equal(response.status,status)
  assert.deepEqual(await response.json(),{error:'Ongeldige vertaalaanvraag.'})
 }
 assert.equal(runs,0)
 const response=await nativeTranslateChat(message(body('é'.repeat(4000),'fr')),ai)
 assert.equal(response.status,200)
 assert.deepEqual(await response.json(),{translated:'Corrected message'})
 assert.equal(runs,1)
})

test('an offline, stalled or empty translation never replaces the original and a fresh request can recover',async()=>{
 for(const [reply,status,error] of [
  [undefined,502,'Vertaling gaf geen resultaat.'],
  [{response:'   '},502,'Vertaling gaf geen resultaat.'],
  [{response:42},502,'Vertaling gaf geen resultaat.'],
  [new Error('Local translation service offline'),503,'Vertaling is tijdelijk niet beschikbaar.'],
 ]){
  let runs=0
  const response=await nativeTranslateChat(message(body(original,'de')),{run:async()=>{
   runs++
   if(reply instanceof Error)throw reply
   return reply
  }})
  assert.equal(response.status,status)
  assert.deepEqual(await response.json(),{error})
  assert.equal(runs,1)
 }
 let calls=0
 const controller=new AbortController()
 const started=Promise.withResolvers(),pending=Promise.withResolvers()
 const ai={run:async()=>{calls++;started.resolve();return pending.promise}}
 const waiting=nativeTranslateChat(message(body(original,'de'),controller.signal),ai)
 await started.promise
 controller.abort()
 const interrupted=await waiting
 assert.equal(interrupted.status,503)
 assert.deepEqual(await interrupted.json(),{error:'Vertaling is tijdelijk niet beschikbaar.'})
 pending.resolve({response:'Late answer'})
 assert.equal(calls,1)
 const retry=await nativeTranslateChat(message(body(original,'de')),ai)
 assert.equal(retry.status,200)
 assert.deepEqual(await retry.json(),{translated:'Late answer'})
 assert.equal(calls,2)
})
