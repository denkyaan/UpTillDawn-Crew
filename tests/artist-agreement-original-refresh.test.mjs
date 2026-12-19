import test from 'node:test'
import assert from 'node:assert/strict'
import {registerHooks} from 'node:module'

const moduleUrl=new URL('../lib/migration/generated/app___app___portals__administration__modules__artists___id___agreement__page.ts',import.meta.url).href
const mocks={
 'server-only':'',
 'next/cache':"export const revalidatePath=()=>{throw Error('Refresh should not invalidate the page')}",
 'next/navigation':"export const notFound=()=>{throw Error('NOT_FOUND')};export const redirect=path=>{throw Error('REDIRECT:'+path)}",
 '@/lib/actions/auth':'export const getCurrentUser=()=>globalThis.__artistRefresh.user()',
 '@/lib/supabase/crew-server':'export const createClient=()=>globalThis.__artistRefresh.db()',
 '@/lib/administration/contract-signing-refresh':'export const refreshContractSigningStatus=(...args)=>globalThis.__artistRefresh.refresh(...args)',
 '@/lib/administration/contract-approval-verifier':"export const createApprovedArtistVersionVerifier=()=>{throw Error('Read-only refresh')}",
}
const hook=registerHooks({resolve(id,context,next){
 if(context.parentURL===moduleUrl&&Object.hasOwn(mocks,id))return {url:'data:text/javascript,'+encodeURIComponent(mocks[id]),shortCircuit:true}
 if(id.startsWith('@/'))return next(new URL('../'+id.slice(2)+'.ts',import.meta.url).href,context)
 return next(id,context)
}})
const {refreshSigning}=await import(moduleUrl).finally(()=>hook.deregister())

const id=n=>'71000000-0000-4000-8000-'+String(n).padStart(12,'0')
const [booking,version,event]=[1,2,3].map(id)
const admin={id:id(4),approved:true,account_blocked:false,isAdmin:true,realIsAdmin:true}
const office={...admin,isAdmin:false,realIsAdmin:false}
const entitlement={portal:'administration',role:'administrative_staff',approved:true,revoked_at:null}
const makeForm=(extra={})=>{
 const f=new FormData()
 for(const [key,value] of Object.entries({booking_id:booking,version_id:version,version:'2',...extra}))f.set(key,value)
 return f
}
const reply=data=>({data,error:null})
function fixture({user=admin,assignment=reply([entitlement]),selected=reply({id:version}),scoped=reply({id:booking,event_id:event})}={}){
 const calls=[]
 const query=(table,result)=>{
  const filters=[]
  let signal,attempt
  const q={
   select:()=>q,eq:(...args)=>{filters.push(args);return q},not:(...args)=>{filters.push(args);return q},
   retry(value){assert.equal(value,false);attempt=true;return q},
   abortSignal(value){signal=value;return q},
   maybeSingle(){return q},
   then(resolve,reject){
    assert.ok(attempt&&signal instanceof AbortSignal)
    calls.push({table,filters,signal})
    Promise.resolve(result).then(resolve,reject)
   },
  }
  return q
 }
 globalThis.__artistRefresh={
  user:async()=>user,db:async()=>({
   rpc(name){assert.equal(name,'upt_my_portal_assignments');return query(name,assignment)},
   from(table){
    assert.ok(['admin_artist_bookings','admin_artist_agreement_versions'].includes(table),table)
    return query(table,table==='admin_artist_bookings'?scoped:selected)
   },
  }),
  async refresh(input,signal){
   assert.deepEqual(input,{documentType:'artist',documentId:version,version:2})
   calls.push({table:'fixture-read-only-signing',signal})
   return {state:'prepared'}
  },
 }
 return calls
}
test('real Original refresh reads only the approved version, using the same cancellation in both authorized workspaces',async()=>{
 for(const [user,fields,tables] of [
  [office,{},['upt_my_portal_assignments','admin_artist_agreement_versions','fixture-read-only-signing']],
  [admin,{admin_artist_event:event},['admin_artist_bookings','admin_artist_agreement_versions','fixture-read-only-signing']],
 ]){
  const calls=fixture({user})
  assert.deepEqual(await refreshSigning(makeForm(fields)),{bookingId:booking,versionId:version,version:2,state:'prepared'})
  assert.deepEqual(calls.map(c=>c.table),tables)
  assert.equal(new Set(calls.map(c=>c.signal)).size,1)
  assert.deepEqual(calls.find(c=>c.table==='admin_artist_agreement_versions').filters,
   [['id',version],['booking_id',booking],['version_number',2],['approved_at','is',null]])
 }
})
test('real Original refresh never falls through to the signing read after blocked or uncertain preflight',async()=>{
 for(const [setup,fields,message,tables] of [
  [{user:null},{},'REDIRECT:/login',[]],
  [{user:{...admin,account_blocked:true}},{},'REDIRECT:/portals',[]],
  [{user:office,assignment:reply([])},{},'REDIRECT:/portals',['upt_my_portal_assignments']],
  [{user:office,assignment:{data:null,error:{code:'fixture'}}},{},'Administration access temporarily unavailable',['upt_my_portal_assignments']],
  [{user:office},{admin_artist_event:event},'Admin event workspace required',['upt_my_portal_assignments']],
  [{scoped:reply({id:booking,event_id:id(6)})},{admin_artist_event:event},'Booking not found in this event',['admin_artist_bookings']],
  [{selected:reply({id:id(7)})},{},'Approved agreement version required',['admin_artist_agreement_versions']],
  [{},{version:'0'},'NOT_FOUND',[]],
 ]){
  const calls=fixture(setup)
  await assert.rejects(refreshSigning(makeForm(fields)),{message})
  assert.deepEqual(calls.map(c=>c.table),tables)
 }
})
test('delayed assignment read is aborted and a late success does not re-open the signing path',async t=>{
 t.mock.timers.enable({apis:['setTimeout']})
 let resolve
 const calls=fixture({user:office,assignment:new Promise(r=>{resolve=r})})
 const result=assert.rejects(refreshSigning(makeForm()),{name:'TimeoutError'})
 for(let i=0;i<8;i++)await Promise.resolve()
 assert.equal(calls.length,1)
 t.mock.timers.tick(7000)
 await result
 assert.equal(calls[0].signal.aborted,true)
 resolve(reply([entitlement]))
 for(let i=0;i<8;i++)await Promise.resolve()
 assert.deepEqual(calls.map(c=>c.table),['upt_my_portal_assignments'])
})
