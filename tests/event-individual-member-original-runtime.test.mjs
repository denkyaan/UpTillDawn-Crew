import test from 'node:test'
import assert from 'node:assert/strict'
import {registerHooks} from 'node:module'

const context='globalThis.briefingEditFixture'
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
const {addEventMember}=await import('../lib/actions/uptilldawn.ts').finally(()=>hook.deregister())

const actor='10000000-0000-4000-8000-000000000001'
const event='10000000-0000-4000-8000-000000000002'
const member='10000000-0000-4000-8000-000000000003'
const success=data=>({data,error:null})
function fixture(t,{signed=actor,allow=true,profile=success({approved:true,role:'staff'}),availability=success({response:'can'}),save}={}){
 const effects=[],reads=[],writes=[]
 const db={
  auth:{getUser:async()=>success({user:signed?{id:signed}:null})},
  rpc(name,args){
   if(name==='upt_is_approved')return Promise.resolve(success(allow))
   if(name==='upt_is_admin'){assert.deepEqual(args,{uid:actor});return Promise.resolve(success(allow))}
   assert.equal(name,'upt_admin_profiles')
   return {select(fields){
    assert.equal(fields,'approved,role')
    return {eq(field,value){
     assert.deepEqual([field,value],['id',member])
     return {single:async()=>{reads.push('profile');return profile}}
    }}
   }}
  },
  from(table){
   if(table==='event_members')return {upsert(row,options){
    writes.push([row,options])
    const reply=save??success([row])
    const q={select(fields){assert.equal(fields,'event_id,user_id,event_role');return q},
     retry(value){assert.equal(value,false);return q},
     abortSignal(signal){assert.ok(signal instanceof AbortSignal);return q},
     then(ok,bad){return Promise.resolve(reply).then(ok,bad)}}
    return q
   }}
   assert.equal(table,'event_availability')
   const filters=[]
   const query={eq(key,value){filters.push([key,value]);return query},
    async maybeSingle(){assert.deepEqual(filters,[['event_id',event],['user_id',member]]);reads.push('availability');return availability}}
   return {select(fields){assert.equal(fields,'response');return query}}
  },
 }
 const fd=new FormData()
 fd.set('event_id',event)
 fd.set('user_id',member)
 globalThis.briefingEditFixture={db,effects}
 t.after(()=>delete globalThis.briefingEditFixture)
 return {fd,reads,writes,effects}
}

test('existing administrator member addition preserves the scoped match and exact role',async t=>{
 const f=fixture(t,{profile:success({approved:true,role:'responsible_lead'})})
 await addEventMember(f.fd)
 assert.deepEqual(f.reads.sort(),['availability','profile'])
 assert.deepEqual(f.writes,[[{event_id:event,user_id:member,event_role:'responsible_lead'},{onConflict:'event_id,user_id'}]])
 assert.deepEqual(f.effects,['/events','/tasks','/briefings','/shifts','/workplaces'])
})

for(const [kind,response] of [
 ['profile', {data:{approved:true,role:'staff'},error:{code:'57014'}}],
 ['availability',{data:{response:'can'},error:{code:'57014'}}],
]){
 test('partial '+kind+' observation never saves or refreshes an event assignment',async t=>{
  const f=fixture(t,{[kind]:response})
  await assert.rejects(addEventMember(f.fd),/De aanvraag kon niet worden verwerkt/)
  assert.deepEqual(f.reads.sort(),['availability','profile'])
  assert.deepEqual(f.writes,[])
  assert.deepEqual(f.effects,[])
 })
}

test('a confirmed unavailable person is not assigned',async t=>{
 const f=fixture(t,{availability:success({response:'cannot'})})
 await assert.rejects(addEventMember(f.fd),/heeft aangeduid dat die kan/)
 assert.deepEqual(f.writes,[])
 assert.deepEqual(f.effects,[])
})

test('unapproved membership is distinct from an unavailable lookup',async t=>{
 const f=fixture(t,{profile:success({approved:false,role:'staff'})})
 await assert.rejects(addEventMember(f.fd),/Account niet goedgekeurd/)
 assert.deepEqual(f.writes,[])
 assert.deepEqual(f.effects,[])
})

test('incomplete administrator session performs no member lookups or writes',async t=>{
 const f=fixture(t,{signed:null})
 await assert.rejects(addEventMember(f.fd),/Aanmelden vereist/)
 assert.deepEqual(f.reads,[])
 assert.deepEqual(f.writes,[])
 assert.deepEqual(f.effects,[])
})

test('individual participation never refreshes after an empty, unrelated or ambiguous write receipt',async t=>{
 const expected={event_id:event,user_id:member,event_role:'employee'}
 for(const data of [null,[],[{...expected,event_id:actor}],[{...expected,user_id:actor}],[{...expected,event_role:'admin'}],[expected,expected]]){
  const f=fixture(t,{save:success(data)})
  await assert.rejects(addEventMember(f.fd),{cause:'platform_operation_unknown'})
  assert.equal(f.writes.length,1)
  assert.deepEqual(f.effects,[])
 }
})

test('Original enrollment waits for exactly one event and one person before looking up availability',async t=>{
 const f=fixture(t)
 for(const [key,value] of [
  ['event_id',actor],['event_id',event],['event_id',''],['event_id',new File(['event'],'selection.txt')],
  ['user_id',actor],['user_id',member],['user_id',''],['user_id',new File(['person'],'selection.txt')],
 ]){
  f.fd.append(key,value)
  await assert.rejects(addEventMember(f.fd))
  assert.deepEqual(f.reads,[])
  assert.deepEqual(f.writes,[])
  assert.deepEqual(f.effects,[])
  f.fd.set(key,key==='event_id'?event:member)
 }
 await addEventMember(f.fd)
 assert.equal(f.writes.length,1)
 assert.equal(f.writes[0][0].user_id,member)
})
