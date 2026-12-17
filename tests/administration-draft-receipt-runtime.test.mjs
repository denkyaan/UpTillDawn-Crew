import assert from 'node:assert/strict'
import {test} from 'node:test'
import {registerHooks} from 'node:module'
import {finalOperationsActionResponse} from '../modern/src/api/native-final-operations-actions.ts'
import {encode} from '../lib/migration/wire.ts'

const generated=new URL('../lib/migration/generated/app___app___portals__administration__modules___slug___page.ts',import.meta.url).href
const mocked={
 'server-only':'',
 'next/cache':'export const revalidatePath=path=>globalThis.draftReceiptFixture.refresh.push(path)',
 'next/navigation':"export const redirect=path=>{throw Error('REDIRECT:'+path)}",
 '@/lib/actions/auth':'export const getCurrentUser=async()=>globalThis.draftReceiptFixture.user',
 '@/lib/supabase/crew-server':'export const createClient=async()=>globalThis.draftReceiptFixture.db',
 '@/lib/actions/uptilldawn':"export const markAllNotificationsRead=()=>{throw Error('No notifications expected')}",
}
const hook=registerHooks({resolve(id,context,next){
 if(context.parentURL===generated&&Object.hasOwn(mocked,id))
  return {url:'data:text/javascript,'+encodeURIComponent(mocked[id]),shortCircuit:true}
 if(id.startsWith('@/'))return next(new URL('../'+id.slice(2)+'.ts',import.meta.url).href,context)
 return next(id,context)
}})
const {saveAdministrationEventDraft}=await import(generated).finally(()=>hook.deregister())

const draft='635fed14-00f9-4add-ae55-000000000201',other='635fed14-00f9-4add-ae55-000000000202',actor='635fed14-00f9-4add-ae55-000000000203'
const register='/portals/administration/modules/events'
const action='app/(app)/portals/administration/modules/[slug]/page.tsx#saveAdministrationEventDraft'
const origin='https://fixture.invalid'
const base={name:'Fixture event',venue:'Fixture venue',start_at:'2030-01-01T10:00:00Z',end_at:'2030-01-01T11:00:00Z'}
const location={address:'  Fixturelaan 20  ',latitude:'51.1',longitude:'4.2'}

function fixture(result,{hang=false,ready}={}){
 const calls=[],refresh=[],transport=[]
 const user={id:actor,approved:true,account_blocked:false,isOwner:false,realIsAdmin:false,role:'staff'}
 const db={
  auth:{getUser:async()=>({data:{user:{id:actor}},error:null})},
  rpc(name,args){
   if(name==='upt_current_session_context')return Promise.resolve({data:[{...user,is_owner:false}],error:null})
   if(name==='upt_my_portal_assignments')return Promise.resolve({data:[{portal:'administration',role:'administrative_staff',approved:true,revoked_at:null}],error:null})
   calls.push([name,args])
   return {
    retry(on){transport.push(on);return this},abortSignal(signal){transport.push(signal);ready?.();return hang?new Promise(()=>{}):Promise.resolve(result)},
   }
  }
 }
 return {db,user,calls,refresh,transport}
}
async function exercise(runtime,f,fields,expected,locale='en'){
 const form=new FormData()
 for(const [key,value] of Object.entries({...base,...fields}))form.set(key,value)
 globalThis.draftReceiptFixture=f
 try{
  if(runtime==='Next'){
   await assert.rejects(saveAdministrationEventDraft(form),error=>
    expected===200?error.message==='REDIRECT:'+register+'?draft='+draft:
     expected===409?error.name==='DraftSaveUnconfirmed':/Controleer je rechten/.test(error.message))
   return {}
  }
  const payload=new FormData()
  payload.set('_id',action);payload.set('_args',JSON.stringify(encode([form],payload)))
  const response=await finalOperationsActionResponse(new Request(origin+'/api/migration/actions',{
   method:'POST',headers:{origin,'accept-language':locale},body:payload,
  }),f.db,action)
  assert.equal(response.status,expected)
  assert.equal(response.headers.get('cache-control'),'private, no-store')
  const json=await response.json()
  if(expected===200)assert.equal(json.redirect,register+'?draft='+draft)
  else assert.equal(json.redirect,undefined)
  if(expected===409)assert.equal(json.code,'event_draft_save_unconfirmed')
  return json
 }finally{delete globalThis.draftReceiptFixture}
}
for(const runtime of ['Next','Main']){
 test(runtime+' Administration refreshes only after an exact draft ID, without changing the address flow',async()=>{
  for(const [fields,data,error,status] of [
   [{},draft,null,200],[location,draft,null,200],[{...location,event_id:draft.toUpperCase()},draft,null,200],
   [{event_id:draft},other,null,409],[location,null,null,409],
   [{},[draft],null,409],[{},draft,{code:'FETCH_ERROR'},409],
   [{},null,{code:'42501'},422],
  ]){
   const f=fixture({data,error})
   await exercise(runtime,f,fields,status)
   assert.equal(f.calls.length,1)
   const [name,args]=f.calls[0]
   assert.equal(name,fields.address?'upt_administration_save_located_event_draft':'upt_administration_save_event_draft')
   if(fields.address)assert.deepEqual([args.p_address,args.p_latitude,args.p_longitude],['Fixturelaan 20',51.1,4.2])
   else assert.equal(Object.hasOwn(args,'p_address'),false)
   assert.equal(args.p_event_id,fields.event_id??null)
   assert.deepEqual(f.transport,[false,f.transport[1]])
   assert.ok(f.transport[1] instanceof AbortSignal)
   assert.deepEqual(f.refresh,runtime==='Next'&&status===200?[register,'/events']:[])
  }
 })
 test(runtime+' Administration never replays a timed-out draft save or redirects to a false success',async t=>{
  t.mock.timers.enable({apis:['setTimeout']})
  let ready
  const started=new Promise(resolve=>{ready=resolve})
  const f=fixture(null,{hang:true,ready})
  const promise=exercise(runtime,f,location,409)
  await started
  t.mock.timers.tick(8000)
  await promise
  assert.equal(f.calls.length,1)
  assert.ok(f.transport[1].aborted)
  assert.deepEqual(f.refresh,[])
 })
}
test('Main tells Administration what to verify before resubmitting in all four languages',async()=>{
 for(const [locale,copy] of [['nl',/Controleer de evenementconcepten/],['fr',/Vérifiez les brouillons/],['en',/Check the event drafts/],['de',/Prüfe die Veranstaltungsentwürfe/]]){
  const result=await exercise('Main',fixture({data:null,error:null}),{},409,locale)
  assert.match(result.error,copy)
 }
})
