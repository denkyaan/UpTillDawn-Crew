import test from 'node:test'
import assert from 'node:assert/strict'
import {registerHooks} from 'node:module'

const source=new URL('../lib/client-save-success.ts',import.meta.url).href
const slot=Symbol.for('upt.confirmed-save-feedback')
const hook=registerHooks({resolve(id,context,next){
 if(id==='sonner'&&context.parentURL===source)
  return {shortCircuit:true,url:'data:text/javascript,'+encodeURIComponent('export const toast={success:(message)=>globalThis[Symbol.for("upt.confirmed-save-feedback")].push(message)}')}
 return next(id,context)
}})
const {showSaveSuccess}=await import(source)
hook.deregister()

test('local confirmed-save feedback follows all four selected UI languages, independent of browser language',t=>{
 const old=Object.fromEntries(['document','window','navigator'].map(key=>[key,Object.getOwnPropertyDescriptor(globalThis,key)]))
 const messages=[];globalThis[slot]=messages
 const doc={documentElement:{lang:'nl'}}
 Object.defineProperties(globalThis,{
  document:{configurable:true,value:doc},
  navigator:{configurable:true,value:{language:'en-GB',languages:[]}},
  window:{configurable:true,value:{localStorage:{getItem:key=>key==='uptilldawn-language'?'fr-BE':null}}},
 })
 t.after(()=>{
  delete globalThis[slot]
  for(const [key,value] of Object.entries(old))if(value)Object.defineProperty(globalThis,key,value);else delete globalThis[key]
 })
 for(const lang of ['nl-BE','fr-BE','en-GB','de-DE','']){
  doc.documentElement.lang=lang
  showSaveSuccess()
 }
 assert.deepEqual(messages,[
  'Succesvol opgeslagen.','Enregistré avec succès.','Saved successfully.','Erfolgreich gespeichert.',
  'Enregistré avec succès.',
 ])
})
