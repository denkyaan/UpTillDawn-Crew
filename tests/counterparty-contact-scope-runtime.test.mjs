import test from 'node:test'
import assert from 'node:assert/strict'
import {registerHooks} from 'node:module'

const url=new URL('../lib/migration/generated/app___app___portals__administration__counterparties__page.ts',import.meta.url).href
const mocks={
 'server-only':'',
 'next/cache':'export const revalidatePath=path=>globalThis.contactsFixture.refresh.push(path)',
 'next/navigation':"export const redirect=path=>{throw Error('REDIRECT:'+path)}",
 '@/lib/administration/page-access':'export const administrationPageAccess=async()=>globalThis.contactsFixture.access',
}
const hook=registerHooks({resolve(id,context,next){
 if(context.parentURL===url&&Object.hasOwn(mocks,id))return {url:'data:text/javascript,'+encodeURIComponent(mocks[id]),shortCircuit:true}
 if(id.startsWith('@/'))return next(new URL('../'+id.slice(2)+'.ts',import.meta.url).href,context)
 return next(id,context)
}})
const {addCounterparty,updateCounterparty}=await import(url).finally(()=>hook.deregister())
const event='13cfba2c-e2b4-40a8-962a-0c8735f7c3d8', contact='44eb1535-2563-4329-b311-2d18aa292edf'
const booking='4339414c-9d8e-40a8-949a-93c22adb9fec', route='/events/'+event+'/command?artists=contacts&booking='+booking

function fixture(action,{confirm,scoped=true,admin=true,invalid=false}={}){
 const calls=[],refresh=[],started=Promise.withResolvers()
 const db={from(table){
  calls.push(table)
  const filters={}
  let signal,savedId
  const query={select:()=>query,eq:(key,value)=>{filters[key]=value;return query},
   retry:enabled=>{assert.equal(enabled,false);return query},
   abortSignal:value=>{assert.ok(value instanceof AbortSignal);signal=value;return query},
   insert:values=>{assert.equal(values.name,'Isolated fixture');savedId=values.id;return query},
   update:values=>{assert.equal(values.name,'Isolated fixture');return query},
   maybeSingle:async()=>{
    assert.ok(signal instanceof AbortSignal)
    if(table==='admin_artist_bookings'){
     assert.deepEqual(filters,{id:booking,event_id:event})
     started.resolve(signal)
     return confirm?confirm():{data:{id:booking,event_id:event},error:null}
    }
    assert.equal(table,'admin_counterparties')
    if(action===updateCounterparty)assert.deepEqual(filters,{id:contact})
    return {data:{id:savedId??contact},error:null}
   },
  }
  return query
 }}
 const access={ok:true,db,user:{role:admin?'admin':'staff',realIsAdmin:admin,isOwner:false,account_blocked:false,approved:true}}
 const fd=new FormData()
 for(const [k,v] of Object.entries({name:'  Isolated fixture  ',kind:'supplier',id:contact,return_q:'Fixture contact',return_kind:'supplier',return_page:'2',...(scoped?{admin_artist_event:event,admin_artist_booking:booking}:{}),...(invalid?{country_code:'BEL'}:{})}))fd.set(k,v)
 return {calls,refresh,started:started.promise,async run(){
  globalThis.contactsFixture={refresh,access}
  try{return await action(fd)}finally{delete globalThis.contactsFixture}
 }}
}

for(const action of [addCounterparty,updateCounterparty]){
 const filter=action===updateCounterparty?'&q=Fixture+contact&kind=supplier&page=2':''
 test('Original '+action.name+' confirms the current booking then saves in the same workspace',async()=>{
  const f=fixture(action)
  await assert.rejects(f.run(),{message:'REDIRECT:'+route+filter})
  assert.deepEqual(f.calls,['admin_artist_bookings','admin_counterparties'])
  assert.deepEqual(f.refresh,['/portals/administration/counterparties','/admin/management/counterparties'])
  const office=fixture(action,{scoped:false,admin:false})
  await assert.rejects(office.run(),{message:'REDIRECT:/portals/administration/counterparties'+filter.replace(/^&/,'?')})
  assert.deepEqual(office.calls,['admin_counterparties'])
 })
 test('Original '+action.name+' does not write or invalidate on mismatched scope, invalid input or unavailable role',async()=>{
  for(const [opts,calls,message] of [
   [{confirm:()=>({data:{id:booking,event_id:contact},error:null})},['admin_artist_bookings'],'REDIRECT:'+route+filter+'&error=1'],
   [{invalid:true},[],'REDIRECT:'+route+filter+'&error=1'],
   [{admin:false},[],'Admin event workspace required'],
  ]){
   const f=fixture(action,opts)
   await assert.rejects(f.run(),{message})
   assert.deepEqual(f.calls,calls)
   assert.deepEqual(f.refresh,[])
  }
 })
 test('Original '+action.name+' aborts a hung booking preflight and ignores late success without a write',async t=>{
  const late=Promise.withResolvers()
  t.mock.timers.enable({apis:['setTimeout']})
  try{
   const f=fixture(action,{confirm:()=>late.promise})
   const result=f.run()
   const signal=await f.started
   t.mock.timers.tick(3500)
   await assert.rejects(result,{message:'REDIRECT:'+route+filter+'&error=1'})
   assert.equal(signal.aborted,true)
   late.resolve({data:{id:booking,event_id:event},error:null})
   await new Promise(resolve=>setImmediate(resolve))
   assert.deepEqual(f.calls,['admin_artist_bookings'])
   assert.deepEqual(f.refresh,[])
  }finally{late.resolve();t.mock.timers.reset()}
 })
}
