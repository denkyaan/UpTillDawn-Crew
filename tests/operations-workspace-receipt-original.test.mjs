import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {registerHooks} from 'node:module'
import ts from 'typescript'
import {renderToStaticMarkup} from 'react-dom/server'

const file=new URL('../app/(app)/operations/operations-workspace.tsx',import.meta.url).href
const slot=Symbol.for('upt.operations.observed.fixture')
const state='globalThis[Symbol.for("upt.operations.observed.fixture")]'
const fixtures={
 'next/navigation':'export const redirect=path=>{throw Error("REDIRECT:"+path)}',
 'next/link':'export default ()=>null',
 '@/lib/actions/auth':'export const getCurrentUser=async()=>'+state+'.actor',
 '@/lib/supabase/crew-server':'export const createClient=async()=>'+state+'.db',
 '@/lib/server-locale':'export const requestUiLocale=async()=>'+state+'.locale',
 '@/components/responsible/shift-handover-panel':'export const ShiftHandoverPanel=()=>null',
 './operations-client':'export default props=>{'+state+'.operational=props;return null}',
}
const hook=registerHooks({
 resolve(id,context,next){
  if(context.parentURL===file&&Object.hasOwn(fixtures,id))return {url:'data:text/javascript,'+encodeURIComponent(fixtures[id]),shortCircuit:true}
  if(id.startsWith('@/'))return next(new URL('../'+id.slice(2)+'.ts',import.meta.url).href,context)
  return next(id,context)
 },
 load(url,context,next){
  if(url!==file)return next(url,context)
  return {format:'module',shortCircuit:true,source:ts.transpileModule(readFileSync(new URL(url),'utf8'),{compilerOptions:{
   jsx:ts.JsxEmit.ReactJSX,target:ts.ScriptTarget.ES2022,module:ts.ModuleKind.ESNext,inlineSources:true,inlineSourceMap:true,
  }}).outputText}
 },
})
const {OperationsWorkspace}=await import(file).finally(()=>hook.deregister())

const id=n=>'10000000-0000-4000-8000-'+String(n).padStart(12,'0')
const [actor,event,workplace,shift]=[1,2,3,4].map(id)
const acknowledged=data=>({data,error:null})
const ops={events:[{id:event,name:'Event fixture'}],shifts:[{id:shift,event_id:event,user_id:actor,workplace_id:workplace,status:'scheduled'}],
 'responsible_assignments:event_id':[{event_id:event}],'responsible_assignments:event_id,workplace_id':[{event_id:event,workplace_id:workplace}],
 work_sessions:null,workplaces:[{id:workplace,event_id:event,name:'Merch'}],break_sessions:null,
 check_ins:[],check_outs:[],upt_driver_dashboard:[],upt_operational_alerts:[],upt_manager_live_sessions:[],
 upt_responsible_crew_directory:[],upt_shift_handovers:[],upt_shift_handover_inventory_snapshots:[],upt_handover_candidates:[],
}
async function render(overrides={},role='responsible_lead'){
 const ctx={actor:{id:actor,role},locale:'en',reads:[],operational:null}
 const responses={...Object.fromEntries(Object.entries(ops).map(([name,value])=>[name,acknowledged(value)])),...overrides}
 ctx.db={from(table){
  let fields,liveBreaks=false
  const settle=()=>{
   const key=table==='responsible_assignments'?table+':'+fields:table==='break_sessions'&&liveBreaks?'live_breaks':table
   assert.ok(Object.hasOwn(responses,key),key)
   ctx.reads.push(key)
   return Promise.resolve(responses[key])
  }
  const q={select(value){fields=value;return q},eq(){return q},neq(){return q},lte(){return q},gte(){return q},order(){return q},
   is(){return q},in(column){if(column==='work_session_id')liveBreaks=true;return q},or(){return q},limit(){return q},retry(value){assert.equal(value,false);return q},
   abortSignal(signal){assert.ok(signal instanceof AbortSignal);return q},
   maybeSingle:settle,range:settle,then(resolve,reject){return settle().then(resolve,reject)},
  }
  return q
 },rpc(name){return this.from(name)}}
 globalThis[slot]=ctx
 try{
  ctx.html=renderToStaticMarkup(await OperationsWorkspace({searchParams:Promise.resolve({event,workplace})}))
  return ctx
 }finally{delete globalThis[slot]}
}

test('Original work and handover controls wait for explicit acknowledgement of the current event, shift and workplace',async()=>{
 for(const [table,part] of [
  ['events','operations'],['shifts','operations'],['responsible_assignments:event_id','scope'],
  ['workplaces','operations'],['break_sessions','operations'],['check_ins','operations'],
  ['responsible_assignments:event_id,workplace_id','scope'],
 ])for(const error of [undefined,false,0,'']){
  const f=await render({[table]:{data:ops[table],error}})
  assert.match(f.html,new RegExp('data-operations-read-retry="'+part+'"'),table)
  assert.match(f.html,/href=""/,table)
  assert.equal(f.operational,null,table)
  assert.ok(!f.reads.includes('upt_shift_handovers'),table)
 }
 const confirmed=await render()
 assert.doesNotMatch(confirmed.html,/data-operations-read-retry=/)
 assert.equal(confirmed.operational.shifts[0].id,shift)
 assert.equal(confirmed.operational.workplaces[0].id,workplace)
 assert.ok(confirmed.reads.includes('upt_shift_handovers'))
})

test('an unacknowledged empty selection never redirects from Operations, while confirmed absence still does',async()=>{
 for(const role of ['staff','responsible_lead']){
  const uncertain=await render({events:{data:[]}},role)
  assert.match(uncertain.html,/data-operations-read-retry="operations"/)
  assert.deepEqual(uncertain.reads.sort(),['events','work_sessions'])
  await assert.rejects(render({events:acknowledged([])},role),/REDIRECT:\/events/)
 }
})

test('Original Operations keeps the active-session controls hidden when the check-out queue could not be confirmed',async()=>{
 const active={id:id(5),user_id:actor,event_id:event,shift_id:shift,started_at:'2030-01-04T20:01:00Z',ended_at:null}
 for(const error of [undefined,false,0,'']){
  const f=await render({work_sessions:acknowledged(active),check_outs:{data:[],error}},'staff')
  assert.match(f.html,/data-operations-read-retry="operations"/)
  assert.equal(f.operational,null)
  assert.ok(f.reads.includes('check_outs'))
 }
 const fresh=await render({work_sessions:acknowledged(active),upt_work_session_time_summary:acknowledged([])},'staff')
 assert.doesNotMatch(fresh.html,/data-operations-read-retry=/)
 assert.deepEqual(fresh.operational.activeSession,active)
 assert.equal(fresh.operational.personalWork,true)
})

test('Admin Operations distinguishes an unavailable early-start queue, live status, alerts and directory without hiding confirmed siblings',async()=>{
 const good={id:id(6),user_id:id(7),shift_id:shift,work_session_id:id(8),
  status:'pending',adjusted_start:null,reason:'Opened the venue',
  requested_start:'2030-01-04T20:01:00Z',scheduled_start:'2030-01-04T20:01:00.000001Z'}
 const healthy={time_review_requests:acknowledged([good]),upt_visible_operational_profiles:acknowledged([])}
 for(const [table,part,data] of [
  ['time_review_requests','early-reviews',[good]],
  ['upt_manager_live_sessions','manager',[]],
  ['upt_operational_alerts','alerts',[]],
  ['upt_visible_operational_profiles','directory',[]],
 ])for(const error of [undefined,false,0,'']){
  const f=await render({...healthy,[table]:{data,error}},'admin')
  assert.match(f.html,new RegExp('data-operations-read-retry="'+part+'"'),table)
  assert.ok(f.operational,table)
  assert.deepEqual(f.operational.timeReviews,table==='time_review_requests'?null:[good],table)
  assert.equal(f.operational.liveSessions===null,table==='upt_manager_live_sessions',table)
  assert.equal(f.operational.crewDirectoryUnavailable,table==='upt_visible_operational_profiles',table)
 }
 const notEarly=await render({...healthy,time_review_requests:acknowledged([{...good,requested_start:good.scheduled_start}])},'admin')
 assert.match(notEarly.html,/data-operations-read-retry="early-reviews"/)
 assert.equal(notEarly.operational.timeReviews,null)
 const fresh=await render(healthy,'admin')
 assert.doesNotMatch(fresh.html,/data-operations-read-retry=/)
 assert.deepEqual(fresh.operational.timeReviews,[good])
 assert.deepEqual(fresh.operational.liveSessions,[])
})


test('Admin keeps verified live shifts while retrying their unconfirmed pause list',async()=>{
 const live={session_id:id(6),event_id:event}
 for(const error of [undefined,false,0,'']){
  const f=await render({time_review_requests:acknowledged([]),upt_visible_operational_profiles:acknowledged([]),
   upt_manager_live_sessions:acknowledged([live]),live_breaks:{data:[],error}},'admin')
  assert.match(f.html,/data-operations-read-retry="breaks"/)
  assert.deepEqual(f.operational.liveSessions,[live])
  assert.equal(f.operational.liveBreaks,null)
 }
 const fresh=await render({time_review_requests:acknowledged([]),upt_visible_operational_profiles:acknowledged([]),
  upt_manager_live_sessions:acknowledged([live]),live_breaks:acknowledged([])},'admin')
 assert.doesNotMatch(fresh.html,/data-operations-read-retry=/)
 assert.deepEqual(fresh.operational.liveBreaks,[])
})
