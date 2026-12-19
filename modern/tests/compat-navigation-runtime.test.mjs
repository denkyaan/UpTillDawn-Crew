import test from 'node:test'
import assert from 'node:assert/strict'
import {registerHooks} from 'node:module'

const source=new URL('../src/compat/navigation.ts',import.meta.url).href
const slot=Symbol.for('upt.compat-navigation.fixture')
const state='globalThis[Symbol.for("upt.compat-navigation.fixture")]'
const groups={
 react:['useLayoutEffect','useMemo','useRef'],
 'react-router-dom':['useLocation','useNavigate','useParams'],
}
const hook=registerHooks({resolve(id,context,next){
 const exports=context.parentURL===source?groups[id]:null
 if(!exports)return next(id,context)
 return {shortCircuit:true,url:'data:text/javascript,'+encodeURIComponent(exports.map(name=>
  'export const '+name+'=(...args)=>'+state+'.'+name+'(...args)').join('\n'))}
}})
const adapter=await import(source).finally(()=>hook.deregister())

test('Main portal navigation keeps selected queries and uses the latest router after rerender',t=>{
 const calls=[]
 const origin='/portals/administration/timesheets'
 const where={pathname:origin,search:'?event=one&mode=review'}
 let ref,memo
 const state={
  useLayoutEffect:apply=>apply(),
  useMemo:(factory,deps)=>deps.length?factory():memo??=factory(),
  useRef:initial=>ref??={current:initial},
  useLocation:()=>where,
  useNavigate:()=>((...args)=>calls.push(['initial',...args])),
  useParams:()=>({slug:'timesheets'}),
 }
 globalThis[slot]=state
 const previous=Object.getOwnPropertyDescriptor(globalThis,'window')
 Object.defineProperty(globalThis,'window',{configurable:true,value:{
  dispatchEvent:event=>calls.push(['event',event.type]),
  location:{replace:href=>calls.push(['document',href])},
 }})
 t.after(()=>{delete globalThis[slot];if(previous)Object.defineProperty(globalThis,'window',previous);else delete globalThis.window})
 const router=adapter.useRouter()
 assert.equal(adapter.usePathname(),origin)
 assert.equal(adapter.useSearchParams().get('event'),'one')
 assert.deepEqual(adapter.useParams(),{slug:'timesheets'})
 router.push(origin+'?event=two&mode=review#totals')
 state.useNavigate=()=>((...args)=>calls.push(['latest',...args]))
 assert.equal(adapter.useRouter(),router)
 where.search='?event=two&mode=review'
 assert.equal(adapter.useSearchParams().get('event'),'two')
 router.replace(origin+'?event=two&mode=review')
 router.refresh()
 router.back()
 router.forward()
 router.prefetch(origin)
 assert.throws(()=>adapter.redirect(origin+'?event=two'),{message:'DOCUMENT_REDIRECT'})
 assert.throws(()=>adapter.notFound(),{message:'DOCUMENT_NOT_FOUND'})
 assert.deepEqual(calls,[
  ['initial',origin+'?event=two&mode=review#totals'],
  ['latest',origin+'?event=two&mode=review',{replace:true}],
  ['event','upt-source-refresh'],
  ['latest',-1],
  ['latest',1],
  ['document',origin+'?event=two'],
 ])
})
