import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {runInNewContext} from 'node:vm'
import ts from 'typescript'

const source=readFileSync(new URL('../components/save-success-toaster.tsx',import.meta.url),'utf8')
const {outputText}=ts.transpileModule(source,{compilerOptions:{
 target:ts.ScriptTarget.ES2022,module:ts.ModuleKind.CommonJS,jsx:ts.JsxEmit.ReactJSX,
}})
const prefix='upt-save-success='
function mount(raw,locale='nl'){
 let cookie=raw===undefined?'other=yes':'other=yes;'+prefix+raw
 const toasts=[],listeners={},timers={},clears=[],exports={}
 const document={
  documentElement:{lang:locale},
  get cookie(){return cookie},
  set cookie(value){clears.push(value);cookie=cookie.split(';').filter(part=>!part.startsWith(prefix)).join(';')},
 }
 const window={
  setInterval(fn,delay){timers[delay]=fn;return delay},clearInterval(id){delete timers[id]},
  addEventListener(name,fn){listeners[name]=fn},removeEventListener(name){delete listeners[name]},
 }
 const useEffect=fn=>fn()
 const send=kind=>element=>toasts.push({kind,element})
 const require=id=>{
  if(id==='react')return {useEffect}
  if(id==='react/jsx-runtime')return {jsx:(type,props)=>({type,props})}
  if(id==='sonner')return {toast:{success:send('success'),warning:send('warning')}}
  assert.fail('Unexpected import: '+id)
 }
 // Capture mount cleanup without acknowledging queued notices.
 let cleanup
 runInNewContext(outputText,{exports,require:id=>id==='react'?{useEffect:fn=>{cleanup=fn()}}:require(id),document,window})
 assert.equal(exports.SaveSuccessToaster(),null)
 const render=index=>{
  const {element}=toasts[index]
  const unmount=cleanup
  try{return element.type(element.props)}finally{cleanup=unmount}
 }
 return {toasts,render,listeners,timers,clears,cleanup:()=>cleanup(),replace:value=>{cookie='other=yes;'+prefix+value}}
}
for(const [lang,expected] of [
 ['nl-BE','Succesvol opgeslagen.'],['fr-BE','Enregistré avec succès.'],
 ['en-GB','Saved successfully.'],['de-DE','Erfolgreich gespeichert.'],
])test('confirmed save is shown and acknowledged only on rendering: '+lang,()=>{
 const f=mount('%73aved',lang)
 assert.equal(f.toasts.length,1)
 assert.equal(f.toasts[0].kind,'success')
 assert.equal(f.clears.length,0)
 assert.equal(f.render(0),expected)
 assert.equal(f.clears.length,1)
 f.listeners.focus();f.timers[350]()
 assert.equal(f.toasts.length,1)
 f.cleanup()
 assert.equal(f.listeners.focus,undefined);assert.equal(f.timers[350],undefined)
})
test('invalid or absent notice never gives false save confirmation',()=>{
 for(const raw of [undefined,'','%','historical_state','constructor','toString']){
  const f=mount(raw)
  f.timers[350]();f.listeners.focus()
  assert.equal(f.toasts.length,0)
  assert.equal(f.clears.length,raw===undefined?0:1)
  f.cleanup()
 }
})
test('resolving an old notification does not consume a newer catalog warning',()=>{
 const f=mount('saved','en')
 f.replace('catalog_sync_incomplete')
 assert.equal(f.render(0),'Saved successfully.')
 assert.equal(f.clears.length,0)
 f.listeners.focus()
 assert.equal(f.toasts[1].kind,'warning')
 assert.equal(f.render(1),'Catalog saved. Sync not fully confirmed.')
 assert.equal(f.clears.length,1)
 f.cleanup()
})
