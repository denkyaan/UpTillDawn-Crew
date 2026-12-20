import test from 'node:test'
import assert from 'node:assert/strict'
import {registerHooks} from 'node:module'
import {readFileSync} from 'node:fs'
import ts from 'typescript'

const source=new URL('../src/screens/incident-report.tsx',import.meta.url)
const state='globalThis[Symbol.for("upt.worker.incident.fixture")]'
const slot=Symbol.for('upt.worker.incident.fixture')
const mocks={
 react:'export const useRef=current=>({current});export const useState=value=>{const state='+state+';const index=state.stateIndex++;return [state.inputState?.[index]??value,next=>state.effects.push(next)]}',
 '../lib/use-locale':'export const useLocale=()=>({locale:'+state+'.locale??"nl"})',
 '../lib/session':'export const useSession=()=>({identity:{id:"fixture-user"}})',
 '../lib/use-private-query':'export const usePrivateQuery=()=>'+state+'.shifts',
 '../lib/operational-reads':'export const ownShifts=()=>{throw Error("unexpected network read")}',
 '../lib/transactional-operations':'export const submitOwnIncident=input=>'+state+'.submit(input)',
 '../lib/operational-writes':'export let MIGRATION_WRITES_ENABLED=true;export const setIncidentWrites=value=>{MIGRATION_WRITES_ENABLED=value}',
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
const {setIncidentWrites}=await import('data:text/javascript,'+encodeURIComponent(mocks['../lib/operational-writes']))
const RealFormData=globalThis.FormData
function findNode(node,accept){
 if(!node||typeof node!=='object')return
 if(Array.isArray(node)){for(const child of node){const match=findNode(child,accept);if(match)return match}}
 else if(accept(node))return node
 else return findNode(node.props?.children,accept)
}
const findForm=node=>findNode(node,child=>child.type==='form')
function setup(t,{geolocation,readError=false,loading=false,online=true,resetError=false,refresherError=false}={}){
 const received=[],effects=[],picker=Promise.withResolvers()
 const storage={received,effects,picker,stateIndex:0,fail:true,confirmed:0,resets:0,shifts:{data:[{event_id:'event-fixture',workplace_id:'bar'}],loading,error:readError}}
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

test('Worker incident event changes clear the old workplace and a disabled release cannot show a submit control',async t=>{
 const f=setup(t)
 try{
  f.storage.shifts.data.push({event_id:'other-event',workplace_id:'other-workplace'})
  const view=IncidentReport({})
  findForm(view).props.onInput()
  const event=findNode(view,node=>node.type==='select'&&node.props.required===true)
  const workplace=findNode(view,node=>node.type==='select'&&node.props.value==='bar')
  // An unselected workplace initially uses the blank option.
  const unselected=workplace??findNode(view,node=>node.type==='select'&&!node.props.required&&node.props.value==='')
  assert.ok(event)
  assert.ok(unselected)
  event.props.onChange({target:{value:'other-event'}})
  unselected.props.onChange({target:{value:'other-workplace'}})
  assert.deepEqual(f.effects,['event-fixture','other-event','','other-workplace'])
  assert.deepEqual(f.received,[])
  setIncidentWrites(false)
  const guarded=IncidentReport({})
  assert.equal(findForm(guarded),undefined)
  assert.match(guarded.props.children,/geblokkeerd/)
  assert.deepEqual(f.received,[])
 }finally{setIncidentWrites(true);f.cleanup()}
})

test('Worker incident refuses to silently switch when an event or workplace disappears from the current shift',async t=>{
 for(const [locale,expected] of [
  ['nl',['Je gekozen evenement','Kies een andere werkplek']],
  ['en',['Your selected event','Choose a different workplace']],
  ['fr',['L’événement choisi','Choisissez un autre poste']],
  ['de',['Die gewählte Veranstaltung','Wählen Sie einen anderen Arbeitsplatz']],
 ])await t.test(locale,async sub=>{
 const f=setup(sub)
 f.storage.locale=locale
 try{
  for(const [type,selected,shifts,validEvent] of [
   ['event',['event-fixture','bar'],[{event_id:'other-event',workplace_id:'other-workplace'}],false],
   ['workplace',['event-fixture','bar'],[{event_id:'event-fixture',workplace_id:'other-workplace'}],true],
  ]){
   f.storage.stateIndex=0
   f.storage.inputState=selected
   f.storage.shifts.data=shifts
   const view=IncidentReport({})
   const action=findNode(view,node=>node.type==='button')
   assert.equal(action.props.disabled,true,type)
   const event=findNode(view,node=>node.type==='select'&&node.props.required===true)
   assert.equal(event.props.value,validEvent?'event-fixture':'',type)
   const form=findForm(view)
   form.props.onSubmit({preventDefault(){},currentTarget:{reset(){assert.fail('stale input must stay editable')}}})
   await new Promise(setImmediate)
   assert.deepEqual(f.received,[],type)
   const status=findNode(view,node=>node.type==='p'&&node.props.role==='status')
   assert.ok(status,type)
   assert.ok(status.props.children.startsWith(expected[validEvent?1:0]),type)
  }
  f.storage.stateIndex=0
  f.storage.inputState=['event-fixture','other-workplace']
  const recovered=IncidentReport({})
  assert.equal(findNode(recovered,node=>node.type==='button').props.disabled,false)
  f.storage.fail=false
  findForm(recovered).props.onSubmit({preventDefault(){},currentTarget:{reset(){}}})
  await new Promise(setImmediate)
  assert.equal(f.received.length,1)
  assert.equal(f.received[0].eventId,'event-fixture')
  assert.equal(f.received[0].workplaceId,'other-workplace')
 }finally{f.cleanup()}
 })
})
