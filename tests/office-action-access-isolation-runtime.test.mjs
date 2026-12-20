import test from 'node:test'
import assert from 'node:assert/strict'
import {registerHooks} from 'node:module'
import {encode} from '../lib/migration/wire.ts'
import {finalOperationsActionResponse} from '../modern/src/api/native-final-operations-actions.ts'

const load=name=>new URL('../lib/migration/generated/app___app___portals__'+name+'__page.ts',import.meta.url).href
const urls={
 contacts:load('administration__counterparties'),
 rosters:load('administration__rosters'),
 bookings:load('administration__modules__artists___id_'),
 promotion:load('promotion__tasks'),
}
const boundary=Symbol.for('upt.office-action.access')
const current='globalThis[Symbol.for("upt.office-action.access")]'
const aliases={
 'server-only':'export {}',
 'next/cache':'export const revalidatePath=()=>{throw Error("unexpected refresh")}',
 'next/navigation':'export function redirect(location){throw Object.assign(Error("redirect"),{location})} export function notFound(){throw Error("unexpected notFound")}',
 '@/lib/actions/auth':'export const getCurrentUser=()=>'+current+'.user',
 '@/lib/administration/page-access':'export const administrationPageAccess=()=>'+current+'.access',
 '@/lib/supabase/crew-server':'export const createClient=async()=>'+current+'.db',
}
const hook=registerHooks({resolve(id,ctx,next){
 if(Object.hasOwn(aliases,id))return {url:'data:text/javascript,'+encodeURIComponent(aliases[id]),shortCircuit:true}
 if(id.startsWith('@/'))return next(new URL('../'+id.slice(2)+'.ts',import.meta.url).href,ctx)
 return next(id,ctx)
}})
const [contacts,rosters,bookings,promotion]=await Promise.all(Object.values(urls).map(url=>import(url))).finally(()=>hook.deregister())

const id='40000000-0000-4000-8000-000000000001'
const person={id,role:'staff',approved:true,realIsAdmin:false,isOwner:false,account_blocked:false}
function install(t){
 const calls=[]
 const access={ok:false,status:503}
 const f={calls,access,user:person,db:{
  from(table){assert.fail('unexpected data read/write '+table)},
  rpc(name){
   assert.equal(name,'upt_my_portal_assignments')
   calls.push(name)
   const read={retry(enabled){assert.equal(enabled,false);return read},abortSignal(signal){assert.ok(signal instanceof AbortSignal);return Promise.resolve(f.assignment)}}
   return read
  },
 }}
 globalThis[boundary]=f
 t.after(()=>delete globalThis[boundary])
 t.mock.method(globalThis,'fetch',()=>assert.fail('unexpected provider call'))
 return f
}
function form(values){
 const f=new FormData()
 for(const [name,value] of Object.entries(values))f.set(name,value)
 return f
}
const transient=error=>error.message==='Administration access temporarily unavailable'&&!('location' in error)
const login=location=>error=>error.location===location

test('contact create and edit in Admin and Administration distinguish an identity outage from an expired session',async t=>{
 const f=install(t)
 for(const action of [contacts.addCounterparty,contacts.updateCounterparty])for(const admin of [false,true]){
  const fields={id,name:'Synthetic contact',kind:'supplier',...(admin?{admin_counterparty_workspace:'admin'}:{})}
  f.access={status:503,ok:false}
  await assert.rejects(action(form(fields)),transient)
  f.access={status:401,ok:false}
  await assert.rejects(action(form(fields)),login(admin?'/login':'/login/administration'))
  if(admin){
   f.access={ok:true,db:f.db,user:person}
   await assert.rejects(action(form(fields)),login('/unauthorized'))
  }
 }
 assert.deepEqual(f.calls,[])
})

test('all four roster actions retain their workspace on a temporary identity failure and do not write',async t=>{
 const f=install(t)
 for(const io of ['createProposal','shiftAction','planNewShift','changeStatus']){
  f.access={status:503,ok:false}
  await assert.rejects(rosters[io](form({id,event:id,title:'Synthetic roster'})),transient)
  f.access={status:401,ok:false}
  await assert.rejects(rosters[io](form({id,event:id})),login('/login/administration'))
 }
 assert.deepEqual(f.calls,[])
})

test('artist booking and communication never log or edit when identity is unknown',async t=>{
 const f=install(t)
 for(const action of [bookings.recordCommunication,bookings.updateBooking])for(const scoped of [false,true]){
  const fields={id,kind:'email_sent',details:'Synthetic only',status:'negotiating',...(scoped?{admin_artist_event:id}:{})}
  f.access={status:503,ok:false}
  await assert.rejects(action(form(fields)),transient)
  f.access={status:401,ok:false}
  await assert.rejects(action(form(fields)),login('/login/administration'))
 }
 assert.deepEqual(f.calls,[])
})

function promotionChange(){
 return promotion.changePromotionTaskStatus(form({assignment_id:id,status:'IN PROGRESS'}))
}

test('Promotion changes do not interpret an unavailable assignment service as lack of access',async t=>{
 const f=install(t)
 for(const unconfirmed of [null,{}, {data:null,error:{code:'unavailable'}},{data:null,error:null},
  {data:[null],error:null},{data:[{portal:'promotion',role:'promoter',approved:'yes',revoked_at:null}],error:null}]){
  f.assignment=unconfirmed
  await assert.rejects(promotionChange(),error=>error.message==='Promotion access temporarily unavailable'&&!('location' in error))
 }
 f.assignment={data:[],error:null}
 await assert.rejects(promotionChange(),{message:'Promotion access denied'})
 f.user={...person,account_blocked:true}
 await assert.rejects(promotionChange(),{message:'Promotion access denied'})
 f.user=null
 await assert.rejects(promotionChange(),login('/login'))
 assert.equal(f.calls.length,7)
 assert.ok(f.calls.every(name=>name==='upt_my_portal_assignments'))
})

test('Promotion identity transport is canceled after its read deadline without sending a task action',{timeout:2000},async t=>{
 const f=install(t)
 const started=Promise.withResolvers()
 const schedule=globalThis.setTimeout
 t.mock.method(globalThis,'setTimeout',(fn,ms,...args)=>schedule(fn,ms===3400?15:ms,...args))
 let retries,calls=0
 const query={retry(enabled){retries=enabled;return query},
  abortSignal(signal){started.resolve(signal);return new Promise(()=>{})},then(){}}
 f.db.rpc=name=>{
  assert.equal(name,'upt_my_portal_assignments')
  calls++
  return query
 }
 const result=assert.rejects(promotionChange(),{message:'Promotion access temporarily unavailable'})
 const signal=await started.promise
 await result
 assert.equal(retries,false)
 assert.equal(signal.aborted,true)
 assert.equal(calls,1)
})

test('Main returns unavailable rather than forbidden for a malformed Promotion assignment receipt',async t=>{
 t.mock.method(globalThis,'fetch',()=>assert.fail('unexpected provider call'))
 const action='app/(app)/portals/promotion/tasks/page.tsx#changePromotionTaskStatus'
 const staff={id,role:'staff',approved:true,account_blocked:false,is_owner:false}
 for(const [data,status,want] of [[[null],503,'action_unavailable'],[[{portal:'promotion',role:'promoter',approved:'true',revoked_at:null}],503,'action_unavailable'],
  [null,503,'action_unavailable'],[[],422,'action_failed'],[[{portal:'events',role:'event_staff',approved:true,revoked_at:null}],422,'action_failed']]){
  const calls=[]
  const db={
   auth:{getUser:async()=>({data:{user:{id}},error:null})},
   rpc(name){
    assert.ok(['upt_current_session_context','upt_my_portal_assignments'].includes(name))
    calls.push(name)
    const result={data:name==='upt_current_session_context'?[staff]:data,error:null}
    const once={retry(value){assert.equal(value,false);return once},abortSignal(signal){assert.ok(signal instanceof AbortSignal);return Promise.resolve(result)}}
    return once
   },
   from(){assert.fail('uncertain or missing access must not start a task read')},
  }
  const body=new FormData()
  body.set('_id',action)
  body.set('_args',JSON.stringify(encode([form({assignment_id:id,status:'IN PROGRESS'})],body)))
  const req=new Request('https://fixture.invalid/api/migration/actions',{method:'POST',body,headers:{origin:'https://fixture.invalid'}})
  const response=await finalOperationsActionResponse(req,db,action)
  assert.equal(response.status,status)
  assert.equal((await response.json()).code,want)
  assert.deepEqual(calls,['upt_current_session_context','upt_my_portal_assignments'])
 }
})
