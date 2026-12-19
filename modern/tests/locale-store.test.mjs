import test from 'node:test'
import assert from 'node:assert/strict'
import {registerHooks} from 'node:module'

const url=new URL('../src/lib/use-locale.ts',import.meta.url).href
const slot=Symbol.for('upt.locale.store.fixture')
const hooks=registerHooks({resolve(id,ctx,next){
 if(ctx.parentURL===url){
  if(id==='../shared/i18n')return next(new URL(id+'.ts',url).href,ctx)
  if(id==='react')return {url:'data:text/javascript,'+encodeURIComponent(
   'const current=()=>globalThis[Symbol.for("upt.locale.store.fixture")];export const useEffect=(...args)=>current().effect(...args),useSyncExternalStore=(...args)=>current().externalStore(...args)'
  ),shortCircuit:true}
 }
 return next(id,ctx)
}})
const {useLocale,setLocale}=await import(url).finally(()=>hooks.deregister())
const name='uptilldawn-modern-locale'

test('locale snapshot uses Dutch on the server without reading storage',t=>{
 const original=globalThis[slot]
 globalThis[slot]={
  effect(){},
  externalStore(_subscribe,getSnapshot,getServerSnapshot){
   assert.equal(getSnapshot(),'nl')
   return getServerSnapshot()
  },
 }
 t.after(()=>{globalThis[slot]=original})
 assert.equal(useLocale().locale,'nl')
})

test('localized screens update document and subscribers when switching language, with a device fallback when storage is denied',t=>{
 const target=new EventTarget()
 const root={}
 const stored=new Map()
 const descriptors={}
 let blocked=false,rendered,notifications=0,cleanup
 const defs={
  window:target,
  navigator:{languages:['fr-BE'],language:'en-GB'},
  document:{documentElement:root},
  localStorage:{
   getItem:key=>{if(blocked)throw Error('Storage disabled');return stored.get(key)||null},
   setItem:(key,value)=>{if(blocked)throw Error('Storage disabled');stored.set(key,value)},
  },
  addEventListener:target.addEventListener.bind(target),
  removeEventListener:target.removeEventListener.bind(target),
  dispatchEvent:target.dispatchEvent.bind(target),
 }
 for(const [key,value] of Object.entries(defs)){
  descriptors[key]=Object.getOwnPropertyDescriptor(globalThis,key)
  Object.defineProperty(globalThis,key,{configurable:true,value})
 }
 const original=globalThis[slot]
 globalThis[slot]={
  externalStore(subscribe,getSnapshot){
   cleanup??=subscribe(()=>{notifications++;rendered=useLocale()})
   return getSnapshot()
  },
  effect(fn){fn()},
 }
 t.after(()=>{
  cleanup?.()
  globalThis[slot]=original
  for(const [key,descriptor] of Object.entries(descriptors)){
   if(descriptor)Object.defineProperty(globalThis,key,descriptor)
   else delete globalThis[key]
  }
 })
 rendered=useLocale()
 assert.equal(rendered.locale,'fr')
 assert.equal(root.lang,'fr')
 const translations=new Set([rendered.t])
 for(const locale of ['de','en','nl']){
  setLocale(locale)
  assert.equal(stored.get(name),locale)
  assert.equal(rendered.locale,locale)
  assert.equal(root.lang,locale)
  translations.add(rendered.t)
 }
 assert.equal(translations.size,4)
 assert.equal(notifications,3)
 blocked=true
 rendered=useLocale()
 assert.equal(rendered.locale,'fr')
 assert.equal(root.lang,'fr')
 cleanup()
 setLocale('de')
 assert.equal(root.lang,'de')
 assert.equal(notifications,3)
 assert.equal(stored.get(name),'nl')
})
