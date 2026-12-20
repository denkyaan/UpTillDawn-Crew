import test from 'node:test'
import assert from 'node:assert/strict'
import {
 activeUiLocale,deviceUiLocale,initialUiLocale,initialUiLocaleSource,LANGUAGE_CHANGE_EVENT,
 LANGUAGE_SOURCE_KEY,LANGUAGE_STORAGE_KEY,parseAcceptLanguage,persistUiLocale,requestUiLocale,
 storedUiLocale,storedUiLocaleSource,
} from '../../lib/locale-preferences.ts'

function browser(t,{language='fr-BE',languages=[],html='',failure=false,cookieBlocked=false}={}){
 const previous=Object.fromEntries(['window','document','navigator'].map(name=>[name,Object.getOwnPropertyDescriptor(globalThis,name)]))
 const storage=new Map(),cookies=[],requests=[]
 const document={documentElement:{lang:html}}
 Object.defineProperty(document,'cookie',{set(value){if(cookieBlocked)throw Error('Cookie storage unavailable');cookies.push(value)}})
 const window=new EventTarget()
 window.addEventListener(LANGUAGE_CHANGE_EVENT,e=>requests.push(e.detail))
 window.localStorage={
  getItem(key){if(failure)throw Error('Device preferences temporarily unavailable');return storage.get(key)??null},
  setItem(key,value){if(failure)throw Error('Device preferences temporarily unavailable');storage.set(key,value)},
 }
 const navigator={language,languages}
 for(const [name,value] of Object.entries({window,document,navigator}))Object.defineProperty(globalThis,name,{value,configurable:true})
 t.after(()=>{for(const [name,value] of Object.entries(previous))if(value)Object.defineProperty(globalThis,name,value);else delete globalThis[name]})
 return {navigator,document,storage,cookies,requests}
}

test('device locale follows the first supported preference after each launch, not its previous manual choice',t=>{
 const b=browser(t,{language:'nl-BE',languages:['nl-BE','fr-FR']})
 assert.equal(initialUiLocale(),'nl')
 assert.equal(initialUiLocaleSource(),'device')
 assert.equal(storedUiLocaleSource(),null)
 b.storage.set(LANGUAGE_SOURCE_KEY,'old-import')
 assert.equal(storedUiLocaleSource(),null)
 requestUiLocale('de')
 assert.equal(storedUiLocale(),'de')
 assert.equal(storedUiLocaleSource(),'manual')
 assert.equal(activeUiLocale(),'de')
 assert.deepEqual(b.requests,['de'])
 assert.match(b.cookies[0],/^uptilldawn-language=de;/)
 b.navigator.language='es-ES'
 b.navigator.languages=['es-ES',' FR_be ','en-GB']
 assert.equal(initialUiLocale(),'fr','a fresh app launch should prefer the newly supported device language')
 b.document.documentElement.lang='de-CH'
 assert.equal(activeUiLocale(),'de','the current rendered manual choice still stays active')
 b.navigator.languages=['es','it']
 assert.equal(deviceUiLocale(),'nl')
})

test('localized UI choice still applies on the device when either storage path is unavailable',async t=>{
 for(const options of [{failure:true},{cookieBlocked:true}]){
  await t.test(JSON.stringify(options),t=>{
   const b=browser(t,{language:'es',languages:['en-GB'],...options})
   assert.equal(initialUiLocale(),'en')
   assert.equal(storedUiLocale(),null)
   requestUiLocale('fr')
   assert.deepEqual(b.requests,['fr'])
   if(options.failure){
    assert.equal(storedUiLocale(),null)
    assert.equal(storedUiLocaleSource(),null)
    assert.ok(b.cookies.some(value=>value.startsWith(LANGUAGE_SOURCE_KEY+'=manual;')))
   }else{
    assert.equal(storedUiLocale(),'fr')
    assert.equal(storedUiLocaleSource(),'manual')
    assert.deepEqual(b.cookies,[])
   }
   b.document.documentElement.lang='fr'
   assert.equal(activeUiLocale(),'fr')
   persistUiLocale('en','device')
   if(!options.failure){
    assert.equal(b.storage.get(LANGUAGE_STORAGE_KEY),'en')
    assert.equal(storedUiLocaleSource(),'device')
   }
  })
 }
})

test('locale negotiation honors quality and uses header order only for ties',()=>{
 for(const [header,locale] of [
  ['pt-BR,de;q=0.3,fr-BE;q=0.900,nl;q=0.9','fr'],
  ['fr;q=0,de;q=0,en;q=0,nl;q=0',null],
  ['en;q=oops,fr;q=1.1,de;q=0.3','de'],
  ['es,nl;q=0.900,en-GB;q=0.901','en'],
  ['en-us;q=1.000,fr;q=1','en'],[undefined,null],
 ])assert.equal(parseAcceptLanguage(header),locale,header)
})
