import test from 'node:test'
import assert from 'node:assert/strict'
import {registerHooks} from 'node:module'
import {readFileSync} from 'node:fs'
import ts from 'typescript'

const source=new URL('../components/crew/incident-form.tsx',import.meta.url)
const slot=Symbol.for('upt.original.incident-ui.fixture')
const state='globalThis[Symbol.for("upt.original.incident-ui.fixture")]'
const aliases={
 react:'export const useRef=current=>({current}); export const useState=value=>{const f='+state+', index=f.hookIndex++; return [f.hookValues.has(index)?f.hookValues.get(index):value,next=>f.effects.push(next)]}',
 'next/navigation':'export const useRouter=()=>({refresh:()=>'+state+'.refresh++})',
 '@/lib/crew-queue':'export const enqueue=(...args)=>'+state+'.enqueue(...args);export const enqueueIncidentPhoto=(...args)=>'+state+'.enqueue(...args)',
}
const loader=registerHooks({
 resolve(id,context,next){
  if(context.parentURL===source.href&&id==='@/lib/optional-incident-location')return next(new URL('../lib/optional-incident-location.ts',import.meta.url).href,context)
  if(context.parentURL!==source.href||!Object.hasOwn(aliases,id))return next(id,context)
  return {url:'data:text/javascript,'+encodeURIComponent(aliases[id]),shortCircuit:true}
 },
 load(url,context,next){
  if(url!==source.href)return next(url,context)
  return {format:'module',shortCircuit:true,source:ts.transpileModule(readFileSync(source,'utf8'),{compilerOptions:{
   target:ts.ScriptTarget.ES2022,jsx:ts.JsxEmit.ReactJSX,module:ts.ModuleKind.ESNext,inlineSourceMap:true,inlineSources:true,
  }}).outputText}
 },
})
const {IncidentForm}=await import(source.href).finally(()=>loader.deregister())
const event='93000000-0000-4000-8000-000000000001',desk='93000000-0000-4000-8000-000000000002',user='93000000-0000-4000-8000-000000000003'
const realForm=globalThis.FormData
const coords={latitude:0,longitude:0,accuracy:0}
function setup(t,option){
 const f={calls:[],effects:[],refresh:0,resets:0,gps:0,starts:Promise.withResolvers(),hookIndex:0,hookValues:new Map()}
 if(option.file)f.hookValues.set(4,option.file)
 f.enqueue=async(...args)=>{f.calls.push(args);if(option.failQueue)throw new Error('Temporary local storage interruption')}
 globalThis[slot]=f
 const oldNavigator=Object.getOwnPropertyDescriptor(globalThis,'navigator')
 const device={onLine:!option.offline,
  ...(option.noGps?{}:{geolocation:{getCurrentPosition(done,fail,settings){
   f.gps++
   assert.deepEqual(settings,{timeout:2500,maximumAge:0,enableHighAccuracy:true})
   f.starts.resolve(done)
   if(option.throwGps)throw new Error('Permission not available')
   if(option.denied)fail()
   else if(!option.wait)done(option.missingCoords?{}:{coords:option.coords??coords})
  }}}),
 }
 if(option.blockedProperty)Object.defineProperty(device,'geolocation',{get(){throw Error('Permission not available')}})
 Object.defineProperty(globalThis,'navigator',{configurable:true,value:device})
 const form=t.mock.method(globalThis,'FormData',function(current){
  assert.equal(current,f.current)
  return current.values
 })
 f.current={values:new realForm(),reset(){f.resets++}}
 for(const [key,value] of Object.entries({event,workplace:desk,message:'  Synthetic incident  ',category:'technical',
  urgency:'urgent',people_involved:'  Fixture crew  ',...option.fields}))f.current.values.set(key,value)
 f.tree=IncidentForm({userId:user,events:[{id:event,name:'Fixture event'},...(option.otherEvent?[{id:option.otherEvent,name:'Next event'}]:[])],contexts:[{
  event_id:event,workplace_id:desk,event_name:'Fixture event',workplace_name:'Fixture desk',
 }],locale:option.locale??'en',defaultEventId:event,defaultWorkplaceId:desk})
 f.submit=()=>f.tree.props.onSubmit({preventDefault(){},currentTarget:f.current})
 f.done=()=>{form.mock.restore();Object.defineProperty(globalThis,'navigator',oldNavigator);delete globalThis[slot]}
 return f
}
const payload={event_id:event,workplace_id:desk,message:'Synthetic incident',category:'technical',urgency:'urgent',people_involved:'Fixture crew'}

test('Original incident form never drops an urgent report because optional location evidence is unusable',async t=>{
 for(const row of [
  {name:'online bounded valid zero coordinates',position:coords},
  {name:'online position precision retained',coords:{latitude:50.5,longitude:4.7,accuracy:25.5},position:{latitude:50.5,longitude:4.7,accuracy:25.5}},
  {name:'offline immediate',offline:true},
  {name:'no geolocation support',noGps:true},
  {name:'permission denied still records report',denied:true},
  {name:'browser location call interrupted',throwGps:true},
  {name:'privacy layer denies reading geolocation',blockedProperty:true},
  {name:'browser callback supplies no coordinates',missingCoords:true},

  {name:'location missing accuracy',coords:{latitude:50.5,longitude:4.7}},
  {name:'unavailable browser accuracy',coords:{latitude:50.5,longitude:4.7,accuracy:NaN}},
  {name:'negative browser accuracy',coords:{latitude:50.5,longitude:4.7,accuracy:-1}},
  {name:'unusable latitude',coords:{latitude:91,longitude:4.7,accuracy:10}},
  {name:'unusable longitude',coords:{latitude:50.5,longitude:181,accuracy:10}},
 ]){
  const f=setup(t,row)
  try{
   await f.submit()
   assert.deepEqual(f.calls,[[user,'incident',{...payload,...row.position}]],row.name)
   assert.equal(f.gps,row.noGps||row.offline||row.blockedProperty?0:1,row.name)
   assert.equal(f.resets,1,row.name)
   assert.equal(f.refresh,1,row.name)
   assert.ok(f.effects.some(value=>typeof value==='string'&&value.includes('saved on this device')),row.name)
  }finally{f.done()}
 }
})

test('Original incident form saves once before a delayed permission dialog ends and ignores the late callback',async t=>{
 const f=setup(t,{wait:true})
 t.mock.timers.enable({apis:['setTimeout']})
 try{
  const first=f.submit()
  const finish=await f.starts.promise
  await f.submit()
  assert.equal(f.gps,1)
  assert.deepEqual(f.calls,[])
  t.mock.timers.tick(2500)
  await first
  assert.deepEqual(f.calls,[[user,'incident',payload]])
  assert.equal(f.refresh,1)
  finish({coords:{latitude:50.5,longitude:4.7,accuracy:10}})
  await new Promise(setImmediate)
  assert.deepEqual(f.calls,[[user,'incident',payload]])
 }finally{t.mock.timers.reset();f.done()}
})

test('Original incident form keeps text on a local-save failure and confirms only an explicit successful retry',async t=>{
 const f=setup(t,{offline:true})
 try{
  const original=[...f.current.values]
  const enqueue=f.enqueue
  f.enqueue=async(...args)=>{f.calls.push(args);throw new Error('Temporary local storage interruption')}
  await f.submit()
  assert.equal(f.resets,0)
  assert.equal(f.refresh,0)
  assert.deepEqual([...f.current.values],original)
  assert.ok(f.effects.some(value=>typeof value==='string'&&value.includes('could not be saved')))
  assert.ok(!f.effects.some(value=>typeof value==='string'&&value.includes('saved on this device')))
  f.enqueue=enqueue
  await f.submit()
  assert.equal(f.resets,1)
  assert.equal(f.refresh,1)
  assert.deepEqual(f.calls,[[user,'incident',payload],[user,'incident',payload]])
 }finally{f.done()}
})

function* elements(node){
 if(Array.isArray(node)){for(const child of node)yield* elements(child);return}
 if(!node||typeof node!=='object')return
 yield node
 yield* elements(node.props?.children)
}

test('Original urgent report never files against a previous event workplace',async t=>{
 const otherEvent='93000000-0000-4000-8000-000000000004'
 const file=new File(['synthetic image'],'incident.webp',{type:'image/webp'})
 const f=setup(t,{offline:true,file,otherEvent,fields:{event:otherEvent}})
 try{
  const select=[...elements(f.tree)].find(node=>node.props.name==='event')
  const workplace=[...elements(f.tree)].find(node=>node.props.name==='workplace')
  assert.deepEqual([...elements(workplace)].filter(node=>node.type==='option').map(node=>node.props.value),['',desk])
  select.props.onChange({target:{value:otherEvent}})
  assert.deepEqual(f.effects,[otherEvent,''])
  f.current.values.set('workplace','') // Changing events visibly clears the old selection.
  await f.submit()
  assert.deepEqual(f.calls,[[user,{event_id:otherEvent,message:payload.message,category:payload.category,
   urgency:payload.urgency,people_involved:payload.people_involved},file]])
  assert.equal(f.refresh,1)
  assert.equal(f.resets,1)
 }finally{f.done()}
})

test('Original urgent report can be sent without selecting any workplace',async t=>{
 const f=setup(t,{offline:true,fields:{workplace:''}})
 try{
  await f.submit()
  assert.equal(f.calls[0][1],'incident')
  assert.ok(!Object.hasOwn(f.calls[0][2],'workplace_id'))
  assert.equal(f.refresh,1)
 }finally{f.done()}
})

test('Original incident validation keeps the draft and never starts location or queues an incomplete report',async t=>{
 for(const [fields,text] of [[{event:''},'Select an event'],[{message:'  '},'Describe what is happening first.']]){
  const f=setup(t,{fields})
  try{
   await f.submit()
   assert.equal(f.gps,0)
   assert.deepEqual(f.calls,[])
   assert.equal(f.resets,0)
   assert.equal(f.refresh,0)
   assert.deepEqual(f.effects,[text])
  }finally{f.done()}
 }
})

test('Removing a selected incident attachment clears the native input without discarding report text',async t=>{
 const f=setup(t,{file:new File(['test'],'fixture.webp',{type:'image/webp'})})
 try{
  const elementsInForm=[...elements(f.tree)]
  const attachment=elementsInForm.find(node=>node.props.type==='file')
  const remove=elementsInForm.find(node=>node.type==='button'&&node.props.type==='button')
  remove.props.onClick()
  assert.deepEqual(f.effects,[])
  let focused=0
  attachment.props.ref.current={value:'fixture.webp',focus(){focused++}}
  remove.props.onClick()
  assert.equal(attachment.props.ref.current.value,'')
  assert.equal(focused,1)
  assert.deepEqual(f.effects,[null])
  assert.equal(f.current.values.get('message'),'  Synthetic incident  ')
  assert.deepEqual(f.calls,[])
 }finally{f.done()}
})

test('Original incident does not queue input outside the incident size limits',async t=>{
 for(const [locale,body,people] of [
  ['nl','4.000 tekens','2.000 tekens'],['en','4,000 characters','2,000 characters'],
  ['fr','4 000 caractères','2 000 caractères'],['de','4.000 Zeichen','2.000 Zeichen'],
 ])for(const [fields,text] of [[{message:'x'.repeat(4001)},body],[{people_involved:'y'.repeat(2001)},people]]){
  const f=setup(t,{locale,fields})
  try{
   await f.submit()
   assert.equal(f.gps,0)
   assert.deepEqual(f.calls,[])
   assert.equal(f.resets,0)
   assert.equal(f.refresh,0)
   assert.ok(f.effects.some(value=>typeof value==='string'&&value.includes(text)),locale)
  }finally{f.done()}
 }
})

test('a stale incident workplace is not silently discarded and the reporter can explicitly continue without it',async t=>{
 const oldDesk='93000000-0000-4000-8000-000000000008'
 const selected=new File(['synthetic image'],'incident.webp',{type:'image/webp'})
 for(const [locale,expect] of [
  ['nl',/Kies een andere werkplek of ga verder zonder werkplek/],
  ['en',/Choose another workplace or continue without one/],
  ['fr',/Choisissez un autre poste ou continuez sans poste/],
  ['de',/Wähle einen anderen Arbeitsplatz oder fahre ohne fort/],
 ]){
  const f=setup(t,{locale,file:selected,fields:{workplace:oldDesk}})
  try{
   await f.submit()
   assert.match(f.effects.at(-1),expect)
   assert.deepEqual(f.calls,[])
   assert.equal(f.gps,0)
   assert.equal(f.resets,0)
   assert.equal(f.refresh,0)
   assert.equal(f.current.values.get('message'),'  Synthetic incident  ')
   f.current.values.set('workplace','')
   await f.submit()
   assert.deepEqual(f.calls,[[user,{event_id:event,message:payload.message,category:payload.category,
    urgency:payload.urgency,people_involved:payload.people_involved,...coords},selected]])
   assert.equal(f.resets,1)
  }finally{f.done()}
 }
})
