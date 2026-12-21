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
function setup(t,{geolocation,readError=false,loading=false,online=true,resetError=false,refresherError=false,locale="nl",rows}={}){
 const received=[],effects=[],picker=Promise.withResolvers()
 const storage={received,effects,picker,locale,stateIndex:0,fail:true,confirmed:0,resets:0,reloads:0,focused:[],shifts:{refresh:()=>storage.reloads++,data:rows??[{event_id:'event-fixture',workplace_id:'bar'}],loading,error:readError}}
 storage.submit=async input=>{received.push(input);if(storage.fail)throw Error('Local receipt unavailable')}
 globalThis[slot]=storage
 const descriptor=Object.getOwnPropertyDescriptor(globalThis,'navigator')
 Object.defineProperty(globalThis,'navigator',{configurable:true,value:{onLine:online,get geolocation(){return geolocation?.(picker)}}})
 const fields=new RealFormData()
 fields.set('message','Fixture incident')
 storage.fields=fields
 const mock=t.mock.method(globalThis,'FormData',function(){return fields})
 const form=findForm(IncidentReport({onSubmitted:()=>{
  storage.confirmed++
  if(refresherError)throw Error('Local refresh failed')
 }}))
 const currentTarget={elements:{namedItem(name){return {focus(){storage.focused.push(name)}}}},reset(){storage.resets++;if(resetError)throw Error('Local form reset failed')}}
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

test('Worker incident shows localized controls, a retry on unavailable shifts, and offline or confirmed receipts',async t=>{
 for(const [locale,copy] of Object.entries({
  nl:['Urgent incident melden','Incident indienen','Opnieuw proberen','Geen beschikbare evenementen','Nog niet verzonden','server bevestigd'],
  en:['Report an urgent incident','Submit incident','Try again','No available events','Not sent yet','confirmed by the server'],
  fr:['Signaler un incident urgent','Envoyer le signalement','Réessayer','Aucun événement disponible','Pas encore envoyé','confirmé par le serveur'],
  de:['Dringenden Vorfall melden','Vorfall melden','Erneut versuchen','Keine verfügbaren Veranstaltungen','Noch nicht gesendet','vom Server bestätigt'],
 }))await t.test(locale,async sub=>{
  const f=setup(sub,{online:false})
  f.storage.locale=locale
  const get=()=>{f.storage.stateIndex=0;return IncidentReport({})}
  const children=(node)=>node?.props?.children
  const button=(view,predicate)=>findNode(view,node=>node.type==='button'&&predicate(node))
  try{
   assert.equal(children(findNode(get(),node=>node.type==='h2')),copy[0])
   assert.equal(children(button(get(),node=>node.props.className==='primary')),copy[1])
   f.storage.shifts.error='request_failed'
   const failed=get()
   assert.equal(button(failed,node=>node.props.className==='primary').props.disabled,true)
   const retry=button(failed,node=>node.props.type==='button')
   assert.equal(children(retry),copy[2])
   retry.props.onClick()
   assert.equal(f.storage.reloads,1)
   f.storage.shifts.error=null
   f.storage.shifts.data=[]
   assert.ok(findNode(get(),node=>node.type==='p'&&node.props.role==='status'&&children(node).includes(copy[3])))
   f.storage.shifts.data=[{event_id:'event-fixture',workplace_id:'bar'}]
   const form=findForm(get())
   const action={preventDefault(){},currentTarget:{reset(){}}}
   form.props.onSubmit(action)
   await new Promise(setImmediate)
   assert.ok(f.effects.some(value=>typeof value==='string'&&value.includes(copy[4])),locale)
   f.storage.fail=false
   form.props.onSubmit(action)
   await new Promise(setImmediate)
   assert.ok(f.effects.some(value=>typeof value==='string'&&value.includes(copy[5])),locale)
  }finally{f.cleanup()}
 })
})

test('Worker incident keeps a pinned draft while shift refresh is loading or temporarily unavailable',async t=>{
 const f=setup(t)
 f.storage.locale='en'
 f.storage.inputState=['event-fixture','bar']
 try{
  for(const [loading,error,copy] of [[true,null,'Loading shifts'],[false,'request_failed','Could not load your shifts']]){
   f.storage.stateIndex=0
   Object.assign(f.storage.shifts,{data:null,loading,error})
   const view=IncidentReport({})
   assert.ok(findNode(view,node=>node.type==='p'&&typeof node.props.children==='string'&&node.props.children.includes(copy)))
   assert.equal(findNode(view,node=>node.type==='p'&&typeof node.props.children==='string'&&node.props.children.includes('no longer available')),undefined)
   findForm(view).props.onSubmit({preventDefault(){},currentTarget:{reset(){assert.fail('Unsent draft was reset')}}})
   await new Promise(setImmediate)
   assert.deepEqual(f.received,[])
   assert.deepEqual(f.storage.inputState,['event-fixture','bar'])
  }
  f.storage.stateIndex=0
  Object.assign(f.storage.shifts,{data:[{event_id:'event-fixture',workplace_id:'bar'}],loading:false,error:null})
  const recovered=IncidentReport({})
  assert.equal(findNode(recovered,node=>node.type==='select'&&node.props.required).props.value,'event-fixture')
  assert.equal(findNode(recovered,node=>node.type==='select'&&node.props.value==='bar').props.value,'bar')
  assert.equal(findNode(recovered,node=>node.type==='button'&&node.props.className==='primary').props.disabled,false)
 }finally{f.cleanup()}
})

test('Worker incident explains blank or oversized input before trying location or a write',async t=>{
 const f=setup(t,{locale:'en',geolocation(){assert.fail('Validation must run before asking for location')}})
 try{
  for(const [fields,name,copy] of [
   [{message:'   ',people:''},'message','at least 3'],
   [{message:'  ab  ',people:''},'message','at least 3'],
   [{message:'x'.repeat(4001),people:''},'message','4,000'],
   [{message:'Fixture incident',people:'x'.repeat(2001)},'people','2,000'],
  ]){
   for(const [key,value] of Object.entries(fields))f.storage.fields.set(key,value)
   await f.submit()
   await new Promise(setImmediate)
   assert.ok(f.effects.some(value=>typeof value==='string'&&value.includes(copy)),name)
   assert.equal(f.storage.focused.at(-1),name)
   assert.deepEqual(f.received,[])
   assert.equal(f.storage.resets,0)
  }
 }finally{f.cleanup()}
})

test('incident labels never silently pick contradictory names or indistinguishable references',t=>{
 const one='same-ref-01',two='same-ref-02'
 const rows=[
  {event_id:one,events:{id:one,name:' Fixture One '},workplace_id:'crew-bar',
   workplaces:{id:'crew-bar',name:' North Bar '}},
  {event_id:one,events:{id:one,name:'Fixture Two'},workplace_id:'crew-door',
   workplaces:{id:'crew-door',name:'   '}},
  {event_id:two,events:{id:two,name:''},workplace_id:null,workplaces:null},
 ]
 const fallback={nl:['Evenement','Werkplek'],en:['Event','Workplace'],fr:['Événement','Poste'],de:['Veranstaltung','Arbeitsplatz']}
 for(const [locale,[event,workplace]] of Object.entries(fallback)){
  const f=setup(t,{locale,rows})
  try{
   f.storage.stateIndex=0
   const view=IncidentReport({})
   for(const [value,name] of [[one,event+' · '+one],[two,event+' · '+two],['crew-bar','North Bar'],['crew-door',workplace+' · crew-doo']]){
    const option=findNode(view,child=>child.type==='option'&&child.props.value===value)
    assert.equal(option?.props.children,name,locale+' '+value)
   }
  }finally{f.cleanup()}
 }
})
