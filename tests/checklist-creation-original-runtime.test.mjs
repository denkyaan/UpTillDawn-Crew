import test from 'node:test'
import assert from 'node:assert/strict'
import {registerHooks} from 'node:module'

const context='globalThis.checklistCreationFixture'
const stubs={
 '@/lib/supabase/crew-server':'export const createClient=async()=>'+context+'.db',
 '@/lib/save-success':'export const revalidatePath=async path=>'+context+'.effects.push(path);export const markSaveSuccess=async()=>{}',
 '@/lib/actions/auth':'export const getCurrentUser=async()=>{throw Error("unexpected lookup")}',
 '@/lib/geoapify':'export const geocodeGeoapify=async()=>{throw Error("no real provider")};export const drivingRouteGeoapify=geocodeGeoapify',
 'next/navigation':'export const redirect=()=>{throw Error("unexpected navigation")}',
 'server-only':'export {}',
}
const hook=registerHooks({resolve(id,s,next){
 if(stubs[id])return {url:'data:text/javascript,'+encodeURIComponent(stubs[id]),shortCircuit:true}
 if(id.startsWith('@/'))return next(new URL('../'+id.slice(2)+'.ts',import.meta.url).href,s)
 return next(id,s)
}})
const {applyOperationalChecklistTemplate,createOperationalChecklist,addOperationalChecklistItem}=await import('../lib/actions/uptilldawn.ts').finally(()=>hook.deregister())



const key=n=>'10000000-0000-4000-8000-'+String(n).padStart(12,'0')
const [actor,event,workplace,checklist,template,created]=[1,2,3,4,5,6].map(key)
const ok=data=>({data,error:null})
const form=()=>{
 const f=new FormData()
 for(const [k,v] of Object.entries({event_id:event,workplace_id:workplace,checklist_id:checklist,template_id:template,kind:'opening',title:'Fixture checklist',label:'Fixture item'}))f.set(k,v)
 return f
}
function fixture(t,receipt,readWorkplace){
 const effects=[],writes=[]
 globalThis.checklistCreationFixture={effects,db:{
  auth:{getUser:async()=>ok({user:{id:actor}})},
  from(table){
   assert.equal(table,'workplaces')
   const query={select(){return query},eq(k,v){assert.deepEqual([k,v],['id',workplace]);return query},retry(enabled){assert.equal(enabled,false);return query},abortSignal(signal){query.signal=signal;return query},
    maybeSingle:async()=>readWorkplace?readWorkplace(query.signal):ok({id:workplace,event_id:event})}
   return query
  },
  rpc(name,args){
   if(name==='upt_current_profile')return Promise.resolve(ok([{approved:true,account_blocked:false,role:'admin'}]))
   if(name==='upt_current_effective_role')return Promise.resolve(ok('admin'))
   writes.push([name,args])
   const q={retry(value){assert.equal(value,false);return q},abortSignal(signal){
    assert.ok(signal instanceof AbortSignal)
    if(receipt instanceof Error)return Promise.reject(receipt)
    return Promise.resolve(receipt)
   }}
   return q
  },
 }}
 t.after(()=>delete globalThis.checklistCreationFixture)
 return {effects,writes}
}
const operations=[
 [applyOperationalChecklistTemplate,'upt_apply_operational_checklist_template'],
 [createOperationalChecklist,'upt_create_operational_checklist'],
 [addOperationalChecklistItem,'upt_add_operational_checklist_item'],
]
test('original checklist actions accept exact-type successful UUID receipts and keep scopes signed',async t=>{
 for(const [operation,method] of operations){
  const f=fixture(t,ok(created))
  await operation(form())
  assert.equal(f.writes.length,1)
  assert.equal(f.writes[0][0],method)
  if(operation!==addOperationalChecklistItem)assert.equal(f.writes[0][1].p_event,event)
  assert.ok(f.effects.includes('/tasks'))
 }
})
test('original checklist actions never request a second write or refresh on an unknown receipt',async t=>{
 for(const [operation] of operations){
  for(const receipt of [ok(null),ok({id:created}),{data:created},{data:created,error:false},new Error('Temporary failure')]){
   const f=fixture(t,receipt)
   await assert.rejects(operation(form()),{name:'ChecklistCreationUnconfirmed'})
   assert.equal(f.writes.length,1)
   assert.deepEqual(f.effects,[])
  }
 }
})

test('original checklist stops a stalled signed workplace read before any write and retains the current view',async t=>{
 const started=Promise.withResolvers(),reply=Promise.withResolvers()
 const f=fixture(t,ok(created),signal=>{started.resolve(signal);return reply.promise})
 t.mock.timers.enable({apis:['setTimeout']})
 const creation=createOperationalChecklist(form())
 const signal=await started.promise
 try{
  assert.ok(signal instanceof AbortSignal,'the SDK read must receive a deadline')
  t.mock.timers.tick(3500)
  await assert.rejects(creation,{name:'ChecklistWorkplaceUnavailable'})
  assert.equal(signal.aborted,true)
 }finally{reply.resolve(ok({id:workplace,event_id:event}));await creation.catch(()=>{})}
 assert.deepEqual(f.writes,[])
 assert.deepEqual(f.effects,[])
})

test('original checklist rejects malformed controls before scope or mutation and accepts corrected values',async t=>{
 const [apply,create,add]=operations.map(([action])=>action)
 const invalid=[
  [apply,f=>f.append('template_id',template)],
  [apply,f=>f.set('event_id',new File(['event'],'event.txt'))],
  [create,f=>f.append('workplace_id',workplace)],
  [create,f=>f.set('kind','typo')],
  [create,f=>f.set('title',' ')],
  [create,f=>f.set('description',new File(['note'],'note.txt'))],
  [add,f=>f.append('label','other')],
  [add,f=>f.set('requires_photo','yes')],
  [add,f=>{f.append('required','on');f.append('required','off')}],
 ]
 let reads=0
 const f=fixture(t,ok(created),()=>{reads++;return ok({id:workplace,event_id:event})})
 for(const [operation,edit] of invalid){
  const input=form();edit(input)
  await assert.rejects(operation(input),error=>error instanceof Error&&error.name!=='ChecklistCreationUnconfirmed')
 }
 assert.equal(reads,0)
 assert.deepEqual(f.writes,[])
 assert.deepEqual(f.effects,[])
 const corrected=form()
 corrected.set('required','on')
 await add(corrected)
 assert.deepEqual(f.writes,[['upt_add_operational_checklist_item',{p_checklist:checklist,p_label:'Fixture item',p_required:true,p_requires_photo:false}]])
})

test('original checklist reports a definite rejection without refreshing, and a missing workplace never writes',async t=>{
 for(const [operation] of operations){
  const f=fixture(t,{data:null,error:{code:'P0001'}})
  await assert.rejects(operation(form()),error=>error instanceof Error&&error.name!=='ChecklistCreationUnconfirmed')
  assert.equal(f.writes.length,1)
  assert.deepEqual(f.effects,[])
 }
 const f=fixture(t,ok(created),()=>ok(null))
 await assert.rejects(createOperationalChecklist(form()),/Werkplek niet gevonden/)
 assert.deepEqual(f.writes,[])
 assert.deepEqual(f.effects,[])
})
