import test from 'node:test'
import assert from 'node:assert/strict'
import {activeUiLocale,initialUiLocale,storedUiLocale,storedUiLocaleSource,persistUiLocale,requestUiLocale,LANGUAGE_CHANGE_EVENT,LANGUAGE_STORAGE_KEY,LANGUAGE_SOURCE_KEY} from '../lib/locale-preferences.ts'

const blocked=()=>{throw new DOMException('Preference storage blocked','SecurityError')}
function browser(window,document,check){
 const old={window:globalThis.window,document:globalThis.document}
 try{Object.assign(globalThis,{window,document});check()}
 finally{for(const key of ['window','document'])if(old[key]===undefined)delete globalThis[key];else globalThis[key]=old[key]}
}

test('the active language event still fires when the browser blocks storage and cookies',()=>{
 const received=[]
 browser({get localStorage(){return blocked()},dispatchEvent(event){received.push([event.type,event.detail])}},
  {documentElement:{lang:'fr-BE'},set cookie(_v){blocked()}},()=>{
   assert.equal(storedUiLocale(),null)
   assert.equal(storedUiLocaleSource(),null)
   assert.equal(activeUiLocale(),'fr')
   requestUiLocale('de')
   assert.deepEqual(received,[[LANGUAGE_CHANGE_EVENT,'de']])
  })
})
test('cookies and local preferences remain independent when one store fails',()=>{
 const cookies=[],stored=new Map(),storage={getItem:k=>stored.get(k)??null,setItem:(key,value)=>stored.set(key,value)}
 browser({localStorage:{...storage,setItem:blocked}}, {set cookie(value){cookies.push(value)}},()=>{
  persistUiLocale('en','device')
  assert.deepEqual(cookies.map(value=>value.split(';')[0]),[LANGUAGE_STORAGE_KEY+'=en',LANGUAGE_SOURCE_KEY+'=device'])
 })
 browser({localStorage:storage},{documentElement:{lang:''},set cookie(_v){blocked()}},()=>{
  persistUiLocale('de','manual')
  assert.equal(storedUiLocale(),'de')
  assert.equal(storedUiLocaleSource(),'manual')
  assert.equal(activeUiLocale(),'de')
  stored.set(LANGUAGE_SOURCE_KEY,'legacy')
  assert.equal(storedUiLocaleSource(),null)
 })
 assert.equal(initialUiLocale(),'nl')
 assert.doesNotThrow(()=>requestUiLocale('fr'))
})
