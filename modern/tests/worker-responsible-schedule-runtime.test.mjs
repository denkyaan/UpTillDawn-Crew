import test from 'node:test'
import assert from 'node:assert/strict'
import {registerHooks} from 'node:module'
import {readFileSync} from 'node:fs'
import ts from 'typescript'

const url=new URL('../src/screens/responsible.tsx',import.meta.url).href
const slot=Symbol.for('upt.responsible.schedule.fixture')
const state='globalThis[Symbol.for("upt.responsible.schedule.fixture")]'
const aliases={
 react:`export const useState=(...args)=>${state}.useState(...args);export const useRef=current=>useState({current})[0];
 export const useEffect=(...args)=>${state}.effects.push(args);export const Suspense=()=>null;export const lazy=()=>()=>null`,
 '../lib/session':'export const useSession=()=>({identity:{id:"local-crew",role:globalThis[Symbol.for("upt.responsible.schedule.fixture")].role}})',
 '../lib/use-locale':`import {copy} from ${JSON.stringify(new URL('../src/shared/i18n.ts',import.meta.url).href)};
 export const useLocale=()=>{const {locale}=${state};return {locale,t:copy(locale)}}`,
 '../lib/use-private-query':'export const usePrivateQuery=(uid,key,load)=>{const f='+state+';f.loads.set(key,[uid,load]);return f.replies.get(key)}',
 '../lib/operational-reads':`export const responsibleAssignments=(...args)=>${state}.loaded('assignments',args);
 export const responsibleShifts=(...args)=>${state}.loaded('shifts',args)`,
 '../components/data-ui':'export const DataList=()=>null,Refresh=()=>null,Timestamp=()=>null,WhenLoading=()=>null',

}
const hook=registerHooks({
 resolve(id,context,next){
  if(context.parentURL!==url)return next(id,context)
  if(Object.hasOwn(aliases,id))return {url:'data:text/javascript,'+encodeURIComponent(aliases[id]),shortCircuit:true}
  return next(id.startsWith('../shared/')?new URL(id+'.ts',url).href:id,context)
 },
 load(value,context,next){return value!==url?next(value,context):{
  format:'module',shortCircuit:true,source:ts.transpileModule(readFileSync(new URL(value),'utf8'),{compilerOptions:{
   target:ts.ScriptTarget.ES2022,jsx:ts.JsxEmit.ReactJSX,module:ts.ModuleKind.ESNext,inlineSources:true,inlineSourceMap:true,
  }}).outputText,
 }},
})
const {default:Responsible}=await import(url).finally(()=>hook.deregister())
function all(tree,predicate){
 if(Array.isArray(tree))return tree.flatMap(item=>all(item,predicate))
 if(!tree||typeof tree!=='object')return []
 return [...(predicate(tree)?[tree]:[]),...all(tree.props?.children,predicate)]
}
const selection=['event-one','event-two']
const locales={
 nl:['Verantwoordelijke · werkpostplanning','Evenement','Diensten per werkpost','In afwachting','Geen actieve werkpostverantwoordelijkheid zichtbaar.'],
 fr:['Responsable · planning des postes','Événement','Services par poste','En attente','Aucune responsabilité de poste active.'],
 en:['Supervisor · workplace schedule','Event','Shifts by workplace','Pending','No active workplace responsibility.'],
 de:['Verantwortliche · Arbeitsplatzplanung','Veranstaltung','Schichten nach Arbeitsplatz','Ausstehend','Keine aktive Arbeitsplatzverantwortung.'],
}
function fixture(t,locale,role){
 const slots=new Map(),loads=new Map(),reads=[],effects=[]
 let active,cursor
 let assignmentRefresh=0,shiftRefresh=0
 const assignments={data:[{event_id:selection[0]},{event_id:selection[1]},{event_id:selection[0]}],loading:false,error:null,refresh(){assignmentRefresh++}}
 const shifts={data:[{id:'one',role_name:null,shift_kind:null,status:'scheduled',response_status:'pending',workplace_id:'front-door',
  scheduled_start:'2030-07-14T20:00:00Z',scheduled_end:'2030-07-14T22:00:00Z'},{id:'two',role_name:'Support',status:'completed',response_status:null}],
  loading:false,error:null,refresh(){shiftRefresh++}}
 const f={locale,role,effects,loads,replies:new Map([['responsible-assignments',assignments],...selection.map(id=>['responsible-shifts:'+id,shifts])]),
  loaded(kind,args){reads.push([kind,...args]);return Promise.resolve([])},
  useState(initial){
   const list=slots.get(active),i=cursor++
   if(i===list.length)list.push(typeof initial==='function'?initial():initial)
   return [list[i],value=>{list[i]=typeof value==='function'?value(list[i]):value}]
  },
 }
 const draw=(component,props)=>{
  active=component;cursor=0
  if(!slots.has(component))slots.set(component,[])
  return component(props)
 }
 globalThis[slot]=f
 t.after(()=>delete globalThis[slot])
 const screen=()=>draw(Responsible,{})
 const plan=()=>{const x=all(screen(),html=>html.props?.uid==='local-crew')[0];return x&&draw(x.type,x.props)}
 return {screen,plan,assignments,shifts,loads,reads,refreshes:()=>[assignmentRefresh,shiftRefresh]}
}
for(const [locale,[title,eventText,shiftTitle,pending,empty]] of Object.entries(locales)){
 test('Worker supervisor handles assignment selection, independent lookup and local recovery in '+locale,async t=>{
  const x=fixture(t,locale,'responsible')
  const byTag=(tree,tag)=>all(tree,v=>v.type===tag)
  const findText=(tree,tag,wanted)=>byTag(tree,tag).some(el=>String(el.props.children).includes(wanted))
  assert.equal(findText(x.screen(),'h1',title),true)
  assert.equal(findText(x.screen(),'label',eventText),true)
  assert.deepEqual(byTag(x.screen(),'option').map(el=>el.props.value),selection)
  byTag(x.screen(),'select')[0].props.onChange({target:{value:selection[1]}})
  assert.equal(byTag(x.screen(),'select')[0].props.value,selection[1])
  const plan=x.plan()
  assert.equal(findText(plan,'h2',shiftTitle),true)
  assert.equal(findText(plan,'span',pending),true)
  assert.equal(findText(plan,'strong','Support'),true)
  const signal=new AbortController().signal
  await x.loads.get('responsible-assignments')[1](signal)
  await x.loads.get('responsible-shifts:'+selection[1])[1](signal)
  assert.deepEqual(x.reads,[['assignments','local-crew',signal],['shifts',selection[1],signal]])
  x.shifts.data=null;x.shifts.error='unavailable'
  assert.equal(all(x.plan(),el=>el.props?.error==='unavailable').length,1)
  all(x.plan(),el=>typeof el.props?.onClick==='function')[0].props.onClick()
  x.assignments.data=null;x.assignments.error='unavailable'
  assert.equal(all(x.screen(),el=>el.props?.error==='unavailable').length,1)
  all(x.screen(),el=>typeof el.props?.onClick==='function')[0].props.onClick()
  assert.deepEqual(x.refreshes(),[1,1])
  x.assignments.error=null;x.assignments.data=[]
  assert.equal(findText(x.screen(),'p',empty),true)
  assert.equal(byTag(x.screen(),'select').length,0)
 })
}
test('Worker admin can review attendance without a personal assignment',t=>{
 const x=fixture(t,'en','admin')
 const scopes=()=>all(x.screen(),el=>Object.hasOwn(el.props??{},'eventId')).map(el=>el.props.eventId)
 assert.deepEqual(scopes(),[selection[0],null])
 x.assignments.data=[]
 assert.deepEqual(scopes(),[null])
 assert.match(String(all(x.screen(),el=>el.type==='p')[0].props.children),/No assigned events/)
})

for(const locale of Object.keys(locales))test('Worker supervisor switches to a still-assigned event after a roster change: '+locale,async t=>{
 const x=fixture(t,locale,'responsible')
 const select=()=>all(x.screen(),el=>el.type==='select')[0]
 select().props.onChange({target:{value:selection[1]}})
 assert.equal(select().props.value,selection[1])
 const firstSnapshot=x.plan()
 assert.ok(firstSnapshot)
 const fixtureSignal=new AbortController().signal
 await x.loads.get('responsible-shifts:'+selection[1])[1](fixtureSignal)
 x.assignments.data=[{event_id:selection[0]}]
 assert.equal(select().props.value,selection[0])
 assert.deepEqual(all(x.screen(),el=>el.type==='option').map(el=>el.props.value),[selection[0]])
 const recovery=x.plan()
 assert.ok(recovery)
 await x.loads.get('responsible-shifts:'+selection[0])[1](fixtureSignal)
 assert.deepEqual(x.reads,[['shifts',selection[1],fixtureSignal],['shifts',selection[0],fixtureSignal]])
 assert.deepEqual(all(x.screen(),el=>Object.hasOwn(el.props??{},'eventId')).map(el=>el.props.eventId),[selection[0],selection[0]])
 x.assignments.data=[]
 assert.equal(x.plan(),undefined)
 assert.equal(select(),undefined)
 assert.deepEqual(all(x.screen(),el=>Object.hasOwn(el.props??{},'eventId')),[])
})
