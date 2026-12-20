import test from 'node:test'
import assert from 'node:assert/strict'
import {registerHooks} from 'node:module'
import {readFileSync} from 'node:fs'
import ts from 'typescript'

const source=new URL('../src/screens/incident-report.tsx',import.meta.url)
const state='globalThis[Symbol.for("upt.worker.incident.fixture")]'
const slot=Symbol.for('upt.worker.incident.fixture')
const mocks={
 react:'export const useRef=current=>({current});export const useState=value=>[value,next=>'+state+'.effects.push(next)]',
 '../lib/session':'export const useSession=()=>({identity:{id:"fixture-user"}})',
 '../lib/use-private-query':'export const usePrivateQuery=()=>'+state+'.shifts',
 '../lib/operational-reads':'export const ownShifts=()=>{throw Error("unexpected network read")}',
 '../lib/transactional-operations':'export const submitOwnIncident=input=>'+state+'.submit(input)',
 '../lib/operational-writes':'export const MIGRATION_WRITES_ENABLED=true',
}
const loader=registerHooks({
 resolve(id,context,next){
  if(context.parentURL!==source.href)return next(id,context)
  if(id==='../../../lib/optional-incident-location')return next(new URL(id+'.ts',source).href,context)
  if(!Object.hasOwn(mocks,id))return next(id,context)
  return {url:'data:text/javascript,'+encodeURIComponent(mocks[id]),shortCircuit:true}
 },
 load(url,context,next){
  if(url!==source.href)return next(url,context)
  return {format:'module',shortCircuit:true,source:ts.transpileModule(readFileSync(source,'utf8'),{compilerOptions:{
   target:ts.ScriptTarget.ES2022,jsx:ts.JsxEmit.ReactJSX,module:ts.ModuleKind.ESNext,inlineSourceMap:true,inlineSources:true,
  }}).outputText}
 },
})
const {default:IncidentReport}=await import(source.href).finally(()=>loader.deregister())
const RealFormData=globalThis.FormData
function findForm(node){
 if(!node||typeof node!=='object')return
 if(Array.isArray(node)){for(const child of node){const form=findForm(child);if(form)return form}}
 else if(node.type==='form')return node
 else return findForm(node.props?.children)
}
function setup(t,{geolocation,readError=false,loading=false,online=true,resetError=false,refresherError=false}={}){
 const received=[],effects=[],picker=Promise.withResolvers()
 const storage={received,effects,picker,fail:true,confirmed:0,resets:0,shifts:{data:[{event_id:'event-fixture',workplace_id:'bar'}],loading,error:readError}}
 storage.submit=async input=>{received.push(input);if(storage.fail)throw Error('Local receipt unavailable')}
 globalThis[slot]=storage
 const descriptor=Object.getOwnPropertyDescriptor(globalThis,'navigator')
 Object.defineProperty(globalThis,'navigator',{configurable:true,value:{onLine:online,get geolocation(){return geolocation?.(picker)}}})
 const fields=new RealFormData()
 fields.set('message','Fixture incident')
 const mock=t.mock.method(globalThis,'FormData',function(){return fields})
 const form=findForm(IncidentReport({onSubmitted:()=>{
  storage.confirmed++
  if(refresherError)throw Error('Local refresh failed')
 }}))
 const currentTarget={reset(){storage.resets++;if(resetError)throw Error('Local form reset failed')}}
 const original=form.props.onSubmit
 const submit=()=>{
  const results=original({preventDefault(){},currentTarget})
  return Promise.resolve(results)
 }
 const cleanup=()=>{mock.mock.restore();Object.defineProperty(globalThis,'navigator',descriptor);delete globalThis[slot]}
 return {...storage,storage,submit,cleanup}
}

test('Worker incident report with blocked GPS keeps the first operation on an explicit retry',async t=>{
 const f=setup(t,{geolocation(){throw Error('Location permission unavailable')}})
 try{
  await f.submit()
  await new Promise(setImmediate)
  assert.equal(f.received.length,1)
  assert.equal(f.received[0].position,null)
  assert.equal(f.storage.resets,0)
  assert.ok(f.effects.some(value=>typeof value==='string'&&value.includes('Geen serverbevestiging')))
  f.storage.fail=false
  await f.submit()
  await new Promise(setImmediate)
  assert.deepEqual(f.received[1],f.received[0])
  assert.equal(f.storage.confirmed,1)
  assert.equal(f.storage.resets,1)
 }finally{f.cleanup()}
})

test('Worker incident report never duplicates an in-flight urgent action while location is pending',async t=>{
 const f=setup(t,{geolocation:picker=>({getCurrentPosition(done){picker.resolve(done)}})})
 try{
  f.storage.fail=false
  await f.submit()
  const finish=await f.picker.promise
  await f.submit()
  assert.deepEqual(f.received,[])
  finish({})
  await new Promise(setImmediate)
  assert.equal(f.received.length,1)
  assert.equal(f.received[0].position,null)
  assert.equal(f.storage.confirmed,1)
 }finally{f.cleanup()}
})

test('Worker incident report does not write using a stale shift after availability read fails',async t=>{
 const f=setup(t,{readError:true,geolocation(){assert.fail('Location should not be requested')}})
 try{
  await f.submit()
  await new Promise(setImmediate)
  assert.deepEqual(f.received,[])
  assert.equal(f.storage.confirmed,0)
 }finally{f.cleanup()}
})

test('Worker incident report records valid location and handles offline, missing and declined optional position',async t=>{
 const valid={latitude:50.9,longitude:4.7,accuracy:11}
 for(const [name,options,expected] of [
  ['valid precise coordinates',{geolocation:()=>({getCurrentPosition(done){done({coords:valid})}})},valid],
  ['missing provider',{},null],
  ['declined position',{geolocation:()=>({getCurrentPosition(_done,fail){fail()}})},null],
  ['failed provider read',{geolocation:()=>({getCurrentPosition(done){done({get coords(){throw Error('Browser coordinate interrupted')}})}})},null],
  ['invalid coordinates',{geolocation:()=>({getCurrentPosition(done){done({coords:{...valid,latitude:181}})}})},null],
  ['offline skips location',{online:false,geolocation(){assert.fail('Location was requested despite offline state')}},null],
 ])await t.test(name,async sub=>{
  const f=setup(sub,options)
  try{
   f.storage.fail=false
   await f.submit()
   await new Promise(setImmediate)
   assert.equal(f.received.length,1)
   assert.deepEqual(f.received[0].position,expected)
   assert.equal(f.storage.confirmed,1)
   assert.equal(f.storage.resets,1)
  }finally{f.cleanup()}
 })
})

test('Worker incident stays confirmed when refreshing the workspace fails after the receipt',async t=>{
 const f=setup(t,{refresherError:true,resetError:true})
 try{
  f.storage.fail=false
  await f.submit()
  await new Promise(setImmediate)
  assert.equal(f.received.length,1)
  assert.equal(f.storage.confirmed,1)
  assert.equal(f.storage.resets,1)
  assert.equal(f.effects.filter(value=>typeof value==='string'&&value.includes('bevestigd.')).length,1)
  assert.equal(f.effects.filter(value=>typeof value==='string'&&value.includes('Geen serverbevestiging')).length,0)
 }finally{f.cleanup()}
})
