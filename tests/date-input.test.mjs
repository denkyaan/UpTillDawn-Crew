import test from 'node:test'
import assert from 'node:assert/strict'
import {enteredLocalDateIso,localDateInputValue,localDateInputLabel,localDateInputMessages,repeatedLocalDateIso} from '../lib/date-input.ts'
import {readFileSync} from 'node:fs'
import {createRequire} from 'node:module'
import {runInNewContext} from 'node:vm'
import ts from 'typescript'
import React from 'react'
import {renderToStaticMarkup} from 'react-dom/server'

test('stored UTC values render in the requested summer and winter offsets without mutating the instant',()=>{
 assert.equal(localDateInputValue('2026-07-04T18:15:00.000Z',-120),'2026-07-04T20:15')
 assert.equal(localDateInputValue('2026-12-04T18:15:00.000Z',-60),'2026-12-04T19:15')
 assert.equal(localDateInputValue('2026-07-04T18:15:00.000Z',0),'2026-07-04T18:15')
})
test('offset conversion handles date boundaries and half-hour time zones',()=>{
 assert.equal(localDateInputValue('2026-07-04T23:45:00Z',-120),'2026-07-05T01:45')
 assert.equal(localDateInputValue('2026-07-04T02:15:00Z',300),'2026-07-03T21:15')
 assert.equal(localDateInputValue('2026-07-04T18:15:00Z',-330),'2026-07-04T23:45')
})
test('invalid values cannot throw or generate a hidden invalid date',()=>{
 for(const iso of ['','not a date','999999999999999999'])assert.equal(localDateInputValue(iso,0),'')
 assert.equal(localDateInputValue('2026-07-04T18:15:00Z',Infinity),'')
})
test('registration deadlines have their own field label',()=>{
 assert.equal(localDateInputLabel('registration_deadline'),'Aanmelddeadline')
 assert.equal(localDateInputLabel('default_shift_end'),'Einde')
 assert.equal(localDateInputLabel('start_at'),'Begin')
})

test('a clock-forward gap cannot silently store a different local starting time',()=>{
 const original=process.env.TZ
 try{
  process.env.TZ='Europe/Brussels'
  assert.equal(enteredLocalDateIso('2026-03-29T01:59'),'2026-03-29T00:59:00.000Z')
  assert.equal(enteredLocalDateIso('2026-03-29T02:30'),'')
  assert.equal(enteredLocalDateIso('2026-03-29T03:00'),'2026-03-29T01:00:00.000Z')
  assert.equal(enteredLocalDateIso('2026-02-31T12:00'),'')
  process.env.TZ='Australia/Lord_Howe'
  assert.equal(enteredLocalDateIso('2026-10-04T02:15'),'')
  assert.equal(enteredLocalDateIso('2026-10-04T02:30'),'2026-10-03T15:30:00.000Z')
 }finally{if(original===undefined)delete process.env.TZ;else process.env.TZ=original}
})
test('a clock-back fold offers only exact additional instants, including half-hour shifts',()=>{
 const original=process.env.TZ
 try{
  for(const [zone,local,earlier,later] of [
   ['Europe/Brussels','2026-10-25T02:30','2026-10-25T00:30:00.000Z','2026-10-25T01:30:00.000Z'],
   ['Australia/Lord_Howe','2026-04-05T01:45','2026-04-04T14:45:00.000Z','2026-04-04T15:15:00.000Z'],
  ]){
   process.env.TZ=zone
   assert.equal(enteredLocalDateIso(local),earlier)
   assert.equal(repeatedLocalDateIso(local,earlier),later)
   assert.equal(repeatedLocalDateIso('2026-12-01T22:30',enteredLocalDateIso('2026-12-01T22:30')),'')
  }
 }finally{if(original===undefined)delete process.env.TZ;else process.env.TZ=original}
})
test('date validation copy is explicit in the four app languages',()=>{
 assert.equal(new Set(['nl-BE','fr-BE','en','de-DE'].map(language=>localDateInputMessages(language)[0])).size,4)
 assert.match(localDateInputMessages('FR-BE')[0],/fuseau horaire/)
})
test('server rendering is independent of the server time zone and retains the stored UTC value',()=>{
 const compiled=ts.transpileModule(readFileSync('components/crew/date-input.tsx','utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022,jsx:ts.JsxEmit.ReactJSX}}).outputText
 const exported={exports:{}},require=createRequire(import.meta.url)
 runInNewContext(compiled,{module:exported,exports:exported.exports,Date,require:name=>name==='@/lib/date-input'?{enteredLocalDateIso,localDateInputValue,localDateInputLabel,localDateInputMessages,repeatedLocalDateIso}:name==='@/lib/locale-preferences'?{LANGUAGE_APPLIED_EVENT:'uptilldawn-language-applied'}:require(name)})
 const original=process.env.TZ,instant='2026-07-04T18:15:00.000Z'
 try{
  const output=[]
  for(const timezone of ['UTC','Europe/Brussels']){
   process.env.TZ=timezone
   output.push(renderToStaticMarkup(React.createElement(exported.exports.DateInput,{name:'start',initial:instant})))
  }
  assert.equal(output[0],output[1])
  assert.ok(output[0].includes('value="2026-07-04T18:15"'))
  assert.ok(output[0].includes('name="start" value="'+instant+'"'))
 }finally{if(original===undefined)delete process.env.TZ;else process.env.TZ=original}
})

test('Original shared event date entry never emits a year that the date field or stored calendar cannot represent',()=>{
 for(const [iso,offset] of [
  ['0000-04-03T10:00:00Z',0],['0001-01-01T00:15:00Z',60],
  ['9999-12-31T23:45:00Z',-60],['+010000-01-01T02:00:00Z',0],
 ])assert.equal(localDateInputValue(iso,offset),'',iso)
 assert.equal(localDateInputValue('0001-01-01T01:15:00Z',60),'0001-01-01T00:15')
 assert.equal(localDateInputValue('9999-12-31T22:45:00Z',-60),'9999-12-31T23:45')
 assert.equal(enteredLocalDateIso('0000-04-03T10:00'),'')
 assert.equal(repeatedLocalDateIso('2034-01-01T15:00','unavailable'), '')
})
