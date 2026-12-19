import test from 'node:test'
import assert from 'node:assert/strict'
import {registerHooks} from 'node:module'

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
  async rpc(name){
   assert.equal(name,'upt_my_portal_assignments')
   calls.push(name)
   return f.assignment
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

test('Promotion changes do not interpret an unavailable assignment service as lack of access',async t=>{
 const f=install(t)
 const run=()=>promotion.changePromotionTaskStatus(form({assignment_id:id,status:'IN PROGRESS'}))
 f.assignment={data:null,error:{code:'unavailable'}}
 await assert.rejects(run(),error=>error.message==='Promotion access temporarily unavailable'&&!('location' in error))
 f.assignment={data:[],error:null}
 await assert.rejects(run(),{message:'Promotion access denied'})
 f.user={...person,account_blocked:true}
 await assert.rejects(run(),{message:'Promotion access denied'})
 f.user=null
 await assert.rejects(run(),login('/login'))
 assert.deepEqual(f.calls,['upt_my_portal_assignments','upt_my_portal_assignments'])
})
