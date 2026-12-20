import test from 'node:test'
import assert from 'node:assert/strict'
import {registerHooks} from 'node:module'

const source=new URL('../components/crew/staff-register-tender-guard.ts',import.meta.url).href
const slot=Symbol.for('upt.tender-guard.test')
const loader=registerHooks({resolve(id,ctx,next){
 if(ctx.parentURL===source&&id==='react'){
  return {shortCircuit:true,url:'data:text/javascript,'+encodeURIComponent(
   'const state=()=>globalThis[Symbol.for("upt.tender-guard.test")];'+
   'export const createContext=(value)=>({initial:value}),useContext=context=>state().context(context),useLayoutEffect=(...args)=>state().effect(...args);')}
 }
 return next(id,ctx)
}})
const {StaffRegisterTenderGuard,useStaffRegisterTenderGuard}=await import(source).finally(()=>loader.deregister())

function TenderGuardProbe({active}){
 useStaffRegisterTenderGuard(active)
 return null
}

function mount(t){
 let provider,keys,cleanup
 globalThis[slot]={
  context(value){assert.equal(value,StaffRegisterTenderGuard);return provider===undefined?value.initial:provider},
  effect(fn,next){if(!keys||next.some((value,i)=>!Object.is(keys[i],value))){cleanup?.();keys=next;cleanup=fn()}},
 }
 t.after(()=>{cleanup?.();delete globalThis[slot]})
 return {
  paint(active,report){provider=report;TenderGuardProbe({active})},
  close(){cleanup?.();cleanup=undefined},
 }
}
test('signed staff till activates the parent guard once until cash or vouchers are resolved',t=>{
 const panel=mount(t),reported=[]
 const report=value=>reported.push(value)
 panel.paint(false,report)
 assert.deepEqual(reported,[])
 panel.paint(true,report)
 panel.paint(true,report)
 assert.deepEqual(reported,[true])
 panel.paint(false,report)
 assert.deepEqual(reported,[true,false])
 panel.paint(true,report)
 panel.close()
 assert.deepEqual(reported,[true,false,true,false])
})
test('swapping checkout context releases the old till, while previews own no guard',t=>{
 const panel=mount(t),reported=[]
 const a=value=>reported.push(['shift-a',value])
 const b=value=>reported.push(['shift-b',value])
 panel.paint(true)
 assert.deepEqual(reported,[])
 panel.paint(true,a)
 panel.paint(true,b)
 panel.paint(true)
 assert.deepEqual(reported,[['shift-a',true],['shift-a',false],['shift-b',true],['shift-b',false]])
})
