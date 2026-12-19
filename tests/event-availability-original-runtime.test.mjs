import test from 'node:test'
import assert from 'node:assert/strict'
import {registerHooks} from 'node:module'
import {availabilityFormCopy} from '../lib/crew/event-availability-copy.ts'

const context='globalThis.eventAvailabilityFixture'
const stubs={
 '@/lib/supabase/crew-server':'export const createClient=async()=>'+context+'.db',
 '@/lib/save-success':'export const revalidatePath=async path=>'+context+'.effects.push(path);export const markSaveSuccess=async key=>'+context+'.effects.push(key)',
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
const {setEventAvailability,duplicateEvent,createInventoryItem,issueInventoryItem,requestInventorySettlement,cancelInventorySettlement}=await import('../lib/actions/uptilldawn.ts').finally(()=>hook.deregister())


const actor='10000000-0000-4000-8000-000000000001'
const event='10000000-0000-4000-8000-000000000002'
const ok=data=>({data,error:null})
const form=(response,reason)=>{
 const fd=new FormData()
 for(const [k,v] of Object.entries({event_id:event,response,setup_available:'no',breakdown_available:'yes',reason}))if(v!==undefined)fd.set(k,v)
 return fd
}
function fixture(t,{signed=true,approved=true,blocked=false,failure=null,admin=true,receipt=null,role='employee',sessionCheck,profileCheck,roleCheck}={}){
 const effects=[],writes=[]
 globalThis.eventAvailabilityFixture={effects,db:{
  auth:{getUser:async()=>sessionCheck?sessionCheck():ok({user:signed?{id:actor}:null})},
  rpc(name,args){
   const pending=(async()=>{
   if(name==='upt_is_approved')return ok(approved)
   if(name==='upt_is_admin')return ok(admin)
   if(name==='upt_current_profile')return profileCheck?profileCheck():ok([{approved,account_blocked:blocked,role}])
   if(name==='upt_current_effective_role')return roleCheck?roleCheck():ok(role)
   writes.push([name,args])
   return {data:receipt,error:failure}
   })()
   return Object.assign(pending,{retry(value){assert.equal(value,false);return this},abortSignal(signal){assert.ok(signal instanceof AbortSignal);return pending}})
  },
 }}
 t.after(()=>delete globalThis.eventAvailabilityFixture)
 return {effects,writes}
}
test('availability sends an optional trimmed explanation for the selected event and refreshes only after acknowledgement',async t=>{
 for(const [response,reason,sent] of [['cannot',' Reason ','Reason'],['cannot',undefined,undefined],['can','  ',undefined]]){
  const {effects,writes}=fixture(t)
  assert.deepEqual(await setEventAvailability(form(response,reason)),{saved:true})
  assert.deepEqual(writes,[['upt_set_event_availability_with_reason',{
   p_event:event,p_response:response,p_setup:false,p_breakdown:true,p_reason:sent,
  }]])
  assert.deepEqual(effects,['/events'])
 }
})
test('availability displays the existing reason validation without claiming a save or replaying',async t=>{
 const {effects,writes}=fixture(t,{failure:{code:'P0001',message:'Geef een reden waarom je niet meer kunt deelnemen.'}})
 await assert.rejects(setEventAvailability(form('cannot')),/Geef een reden/)
 assert.equal(writes.length,1)
 assert.deepEqual(effects,[])
})
test('availability cannot be changed by a signed-out, pending, or blocked account',async t=>{
 for(const options of [{signed:false},{approved:false},{blocked:true}]){
  const {effects,writes}=fixture(t,options)
  await assert.rejects(setEventAvailability(form('can')),/Aanmelden vereist|NIET GOEDGEKEURD/)
  assert.deepEqual(writes,[])
  assert.deepEqual(effects,[])
 }
})

test('copying an event confirms only a new event identifier and never repeats the command',async t=>{
 const start='2026-12-20T20:00:00+01:00',end='2026-12-21T04:00:00+01:00'
 const data=()=>{const f=new FormData();for(const [k,v] of Object.entries({event_id:event,name:'  Fixture copy  ',start_at:start,end_at:end}))f.set(k,v);return f}
 const write=['upt_duplicate_event',{p_event:event,p_name:'Fixture copy',p_start:start,p_end:end}]
 for(const receipt of [null,'pending',event]){
  const {effects,writes}=fixture(t,{receipt})
  await assert.rejects(duplicateEvent(data()),/kon niet worden bevestigd/)
  assert.deepEqual(writes,[write])
  assert.deepEqual(effects,[])
 }
 const confirmed=fixture(t,{receipt:actor})
 assert.deepEqual(await duplicateEvent(data()),{saved:true})
 assert.deepEqual(confirmed.writes,[write])
 assert.deepEqual(confirmed.effects,['/events','event_duplicated'])
 const rejected=fixture(t,{failure:{code:'23505',message:'PRIVATE diagnostic'}})
 assert.deepEqual(await duplicateEvent(data()),{code:'event_create_rejected'})
 assert.equal(rejected.writes.length,1)
 assert.deepEqual(rejected.effects,[])
 const denied=fixture(t,{admin:false})
 await assert.rejects(duplicateEvent(data()),/Geen toegang/)
 assert.deepEqual(denied.writes,[])
})

test('inventory create, issue and request refresh only after a real stored receipt',async t=>{
 const item=event,workplace=event
 const cases=[
  [createInventoryItem,'upt_create_inventory_item',{workplace_id:workplace,name:'Cable',quantity:'3'},'responsible_lead'],
  [issueInventoryItem,'upt_issue_inventory',{item_id:item,user_id:actor,quantity:'1'},'responsible_lead'],
  [requestInventorySettlement,'upt_request_inventory_settlement',{issue_id:item,condition:'returned',quantity:'1'},'employee'],
 ]
 for(const [action,rpc,fields,role] of cases){
  const data=new FormData()
  for(const [k,v] of Object.entries(fields))data.set(k,v)
  const missing=fixture(t,{role})
  await assert.rejects(action(data),/Controleer de inventaris/)
  assert.deepEqual(missing.writes.map(([name])=>name),[rpc])
  assert.deepEqual(missing.effects,[])
  const confirmed=fixture(t,{role,receipt:actor})
  await action(data)
  assert.deepEqual(confirmed.writes.map(([name])=>name),[rpc])
  assert.ok(confirmed.effects.includes('/workplaces'))
 }
})

test('cancelling material settlement refreshes only on a documented void receipt',async t=>{
 const form=new FormData()
 form.set('request_id',event)
 for(const receipt of [[],false,actor,null]){
  const {effects,writes}=fixture(t,{receipt})
  if(receipt===null)await cancelInventorySettlement(form)
  else await assert.rejects(cancelInventorySettlement(form),/Controleer de inventaris/)
  assert.deepEqual(writes,[['upt_cancel_inventory_settlement',{p_request:event}]])
  assert.deepEqual(effects,receipt===null?['/workplaces','/tasks','/operations']:[])
 }
})

test('availability does not submit while the signed effective role or active-profile receipt is unconfirmed',async t=>{
 for(const checks of [
  {sessionCheck:()=>({data:{user:{id:actor}},error:{status:503}})},
  {profileCheck:()=>({data:null,error:{message:'outage'}})},
  {profileCheck:()=>ok([{approved:true,account_blocked:false,role:'staff'},{approved:true,account_blocked:false,role:'admin'}])},
  {roleCheck:()=>({data:null,error:{message:'outage'}})},
  {roleCheck:()=>ok(null)}, {roleCheck:()=>ok({role:'admin'})},
 ]){
  const f=fixture(t,checks)
  await assert.rejects(setEventAvailability(form('can')),/De aanvraag kon niet worden verwerkt/)
  assert.deepEqual(f.writes,[])
  assert.deepEqual(f.effects,[])
 }
})
for(const field of ['sessionCheck','profileCheck','roleCheck'])test('availability stops a held '+field+' before an RSVP can be stored',async t=>{
 t.mock.timers.enable({apis:['setTimeout']})
 const entered=Promise.withResolvers(),reply=Promise.withResolvers()
 const f=fixture(t,{[field](){entered.resolve();return reply.promise}})
 let result
 const observed=setEventAvailability(form('can')).then(value=>{result=value},error=>{result=error.message})
 try{
  await entered.promise
  t.mock.timers.tick(6500)
  await new Promise(resolve=>setImmediate(resolve))
  assert.equal(result,'De aanvraag kon niet worden verwerkt. Probeer opnieuw.')
  assert.deepEqual(f.writes,[])
 }finally{
  reply.resolve(ok(field==='sessionCheck'?{user:{id:actor}}:field==='profileCheck'?[{approved:true,account_blocked:false,role:'staff'}]:'staff'))
  await observed
  t.mock.timers.reset()
 }
 assert.deepEqual(f.writes,[])
 assert.deepEqual(f.effects,[])
})

test('availability without a complete save receipt stays unconfirmed instead of refreshing or retrying',async t=>{
 for(const options of [{receipt:[]},{receipt:false},{failure:{code:'PGRST000'}}]){
  const f=fixture(t,options)
  assert.deepEqual(await setEventAvailability(form('can')),{code:'availability_unconfirmed'})
  assert.equal(f.writes.length,1)
  assert.deepEqual(f.effects,[])
 }
})

test('both event forms have the correct availability confirmation and read-only retry in four languages',()=>{
 for(const [locale,expected] of [
  ['nl',['Beschikbaarheid opgeslagen.','Beschikbaarheid controleren']],
  ['fr',['Disponibilité enregistrée.','Vérifier la disponibilité']],
  ['en',['Availability saved.','Check availability']],
  ['de',['Verfügbarkeit gespeichert.','Verfügbarkeit prüfen']],
 ]){
  const messages=availabilityFormCopy(locale)
  assert.deepEqual([messages.saved,messages.refresh],expected)
  assert.notEqual(messages.unknown,messages.saved)
 }
})

test('availability rejected with a known database response never renews a panel or exposes the diagnostic',async t=>{
 const f=fixture(t,{failure:{code:'42501',message:'fixture detail is not user copy'}})
 await assert.rejects(setEventAvailability(form('can')),error=>error.message==='Opslaan mislukt. Controleer je invoer en probeer opnieuw.')
 assert.equal(f.writes.length,1)
 assert.deepEqual(f.effects,[])
})
