import test from 'node:test'
import assert from 'node:assert/strict'
import {registerHooks} from 'node:module'
import {randomUUID} from '../src/compat/crypto.ts'
import {revalidatePath,revalidateTag} from '../src/compat/cache.ts'

const scope=globalThis
const state=Symbol.for('upt.manage.source-adapters.fixture')
function replace(t,key,value){
 const previous=Object.getOwnPropertyDescriptor(scope,key)
 Object.defineProperty(scope,key,{value,configurable:true})
 t.after(()=>previous?Object.defineProperty(scope,key,previous):delete scope[key])
}
const crew=new URL('../src/compat/crew-browser.ts',import.meta.url).href
const locale=new URL('../src/compat/server-locale.ts',import.meta.url).href
const source={
 '@/lib/locale-preferences':new URL('../../lib/locale-preferences.ts',import.meta.url).href,
 '@/lib/product-copy':new URL('../../lib/product-copy.ts',import.meta.url).href,
}
const hook=registerHooks({resolve(id,context,next){
 if(context.parentURL===crew&&id==='./crew-client')return {shortCircuit:true,url:'data:text/javascript,'+
  encodeURIComponent('export const createClient=()=>globalThis[Symbol.for("upt.manage.source-adapters.fixture")]()')}
 if(source[id])return next(source[id],context)
 return next(id,context)
}})
let createClient,requestUiLocale
try{
 const crewModule=await import(crew)
 const localeModule=await import(locale)
 createClient=crewModule.createClient
 requestUiLocale=localeModule.requestUiLocale
}finally{hook.deregister()}

test('ported server-rendered screens keep the signed browser client and the current portal language',async t=>{
 const db={id:'signed fixture'},langs=['nl','fr','en','de']
 let calls=0
 replace(t,state,()=>{calls++;return db})
 replace(t,'document',{documentElement:{lang:'nl'}})
 for(const lang of langs){
  document.documentElement.lang=lang
  assert.equal(await requestUiLocale(),lang)
  assert.equal(await createClient(),db)
 }
 assert.equal(calls,langs.length)
})

test('ported task and catalog writes notify their current view without navigating',t=>{
 const tab=new EventTarget(),events=[]
 replace(t,'window',tab)
 tab.addEventListener('upt-source-refresh',()=>events.push('refresh'))
 revalidatePath('/tasks')
 revalidateTag('catalog')
 assert.deepEqual(events,['refresh','refresh'])
})

test('new browser-side task drafts receive valid independent UUIDs',()=>{
 const ids=Array.from({length:8},randomUUID)
 assert.equal(new Set(ids).size,ids.length)
 for(const id of ids)assert.match(id,/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/)
})
