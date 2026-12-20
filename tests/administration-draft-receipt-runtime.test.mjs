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
 '@/lib/actions/uptilldawn':"export const markAllNotificationsRead=form=>globalThis.draftReceiptFixture.markAll(form)",
}
const hook=registerHooks({resolve(id,context,next){
 if(context.parentURL===generated&&Object.hasOwn(mocked,id))
  return {url:'data:text/javascript,'+encodeURIComponent(mocked[id]),shortCircuit:true}
 if(id.startsWith('@/'))return next(new URL('../'+id.slice(2)+'.ts',import.meta.url).href,context)
 return next(id,context)
}})
const {saveAdministrationEventDraft,markAdministrationNotificationRead,markAllAdministrationNotificationsRead}=await import(generated).finally(()=>hook.deregister())

const draft='635fed14-00f9-4add-ae55-000000000201',other='635fed14-00f9-4add-ae55-000000000202',actor='635fed14-00f9-4add-ae55-000000000203'
const register='/portals/administration/modules/events'
const action='app/(app)/portals/administration/modules/[slug]/page.tsx#saveAdministrationEventDraft'
const origin='https://fixture.invalid'
const base={name:'Fixture event',venue:'Fixture venue',start_at:'2030-01-01T10:00:00Z',end_at:'2030-01-01T11:00:00Z'}
const location={address:'  Fixturelaan 20  ',latitude:'51.1',longitude:'4.2'}

function fixture(result,{hang=false,ready,grants}={}){
 const calls=[],refresh=[],transport=[],access=[]
 const user={id:actor,approved:true,account_blocked:false,isOwner:false,realIsAdmin:false,role:'staff'}
 const db={
  auth:{getUser:async()=>({data:{user:{id:actor}},error:null})},
  rpc(name,args){
   if(name==='upt_current_session_context')return Promise.resolve({data:[{...user,is_owner:false}],error:null})
   if(name==='upt_my_portal_assignments'){
    access.push(name)
    return Promise.resolve(grants??{data:[{portal:'administration',role:'administrative_staff',approved:true,revoked_at:null}],error:null})
   }
   calls.push([name,args])
   return {
    retry(on){transport.push(on);return this},abortSignal(signal){transport.push(signal);ready?.();return hang?new Promise(()=>{}):Promise.resolve(result)},
   }
  }
 }
 return {db,user,calls,refresh,transport,access}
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

test('Original Administration rejects invalid draft details before saving or refreshing',async()=>{
 const f=fixture({data:draft,error:null})
 globalThis.draftReceiptFixture=f
 try{
  for(const fields of [{name:' x '},{name:'x'.repeat(201)},{venue:'x'.repeat(201)},{start_at:''},{start_at:'not a date'},{end_at:'not a date'},{end_at:base.start_at},{event_id:'not a UUID'}]){
   const form=new FormData()
   for(const [key,value] of Object.entries({...base,...fields}))form.set(key,value)
   await assert.rejects(saveAdministrationEventDraft(form),/Controleer de evenementnaam/)
  }
  assert.deepEqual(f.calls,[])
  assert.deepEqual(f.refresh,[])
 }finally{delete globalThis.draftReceiptFixture}
})

test('Original Administration inbox keeps single and bulk reads scoped and refreshes only on confirmation',async()=>{
 const form=new FormData()
 form.set('notification_id',draft)
 for(const kind of ['single','bulk']){
  const run=kind==='single'?markAdministrationNotificationRead:markAllAdministrationNotificationsRead
  for(const mode of ['signed-out','blocked','unavailable','other-portal','accepted','rejected']){
   const f=fixture(null)
   const received=[]
   f.db.rpc=async(name,args)=>{
    if(name==='upt_my_portal_assignments'){
     if(mode==='unavailable')return {data:null,error:{message:'unconfirmed'}}
     return {data:mode==='other-portal'?[]:[{portal:'administration',role:'administrative_staff',approved:true,revoked_at:null}],error:null}
    }
    received.push([name,args])
    return {error:mode==='rejected'?{message:'unconfirmed'}:null}
   }
   f.markAll=async payload=>{
    received.push(['shared',payload])
    if(mode==='rejected')throw Error('Unable to update notifications')
   }
   if(mode==='signed-out')f.user=null
   if(mode==='blocked')f.user.account_blocked=true
   globalThis.draftReceiptFixture=f
   try{
    if(mode==='accepted')await run(form)
    else await assert.rejects(run(form),
     mode==='signed-out'?/REDIRECT:\/login/:mode==='blocked'||mode==='other-portal'?/REDIRECT:\/portals/:mode==='unavailable'?/Administration access temporarily unavailable/:/Unable to update notification/)
    assert.deepEqual(received,['accepted','rejected'].includes(mode)?kind==='single'?[['upt_mark_notification_read',{p_notification:draft}]]:[['shared',form]]:[])
    assert.deepEqual(f.refresh,mode==='accepted'?['/portals/administration/modules/notifications','/notifications']:[])
   }finally{delete globalThis.draftReceiptFixture}
  }
 }
})

test('both event draft runtimes validate actual calendar days and preserve explicit timezone offsets',async()=>{
 for(const bad of [
  {start_at:'2030-02-29T10:00:00Z',end_at:'2030-03-02T11:00:00Z'},
  {start_at:'2032-04-31T10:00:00+02:00',end_at:'2032-05-02T11:00:00+02:00'},
  {start_at:'2032-02-29T10:00:00',end_at:'2032-02-29T11:00:00'},
  {start_at:'2032-02-29T24:00:00Z',end_at:'2032-03-01T04:00:00Z'},
  {start_at:'2032-02-29',end_at:'2032-03-01'},
  {start_at:'2032-02-29T10:00:00+01:00',end_at:'2032-02-29T10:30:00+02:00'},
  {venue:new File(['Fixture coordinates only'],'venue.txt')},
 ]){
  const next=fixture({data:draft,error:null})
  const form=new FormData()
  for(const [key,value] of Object.entries({...base,...bad}))form.set(key,value)
  globalThis.draftReceiptFixture=next
  try{
   await assert.rejects(saveAdministrationEventDraft(form),/Controleer de evenementnaam/)
   assert.deepEqual(next.calls,[])
   assert.deepEqual(next.refresh,[])
  }finally{delete globalThis.draftReceiptFixture}
  const worker=fixture({data:draft,error:null})
  await exercise('Main',worker,bad,422)
  assert.deepEqual(worker.calls,[])
 }
 for(const runtime of ['Next','Main']){
  const good=fixture({data:draft,error:null})
  await exercise(runtime,good,{
   start_at:'2032-02-29T10:00:00.000+01:00',end_at:'2032-02-29T11:00:00Z',
  },200)
  assert.deepEqual(good.calls,[['upt_administration_save_event_draft',{
   p_event_id:null,p_name:base.name,p_venue:base.venue,p_start_at:'2032-02-29T09:00:00.000Z',
   p_end_at:'2032-02-29T11:00:00.000Z',
  }]])
 }
})

test('Original Administration draft opens the appropriate recovery path after an expired session or unavailable assignment',async()=>{
 for(const [identity,grants,error,access] of [
  [null,undefined,'REDIRECT:/login',[]],
  [{approved:false},undefined,'REDIRECT:/portals',[]],
  [{account_blocked:true},undefined,'REDIRECT:/portals',[]],
  [{},{data:null,error:{message:'Local membership service unavailable'}},'Administration access temporarily unavailable',['upt_my_portal_assignments']],
  [{},{data:null,error:null},'REDIRECT:/portals',['upt_my_portal_assignments']],
  [{},{data:[{portal:'promotion',role:'promoter',approved:true,revoked_at:null}],error:null},'REDIRECT:/portals',['upt_my_portal_assignments']],
  [{},{data:[{portal:'administration',role:'administrative_staff',approved:true,revoked_at:'2030-01-03T19:00:00Z'}],error:null},'REDIRECT:/portals',['upt_my_portal_assignments']],
 ]){
  const f=fixture({data:draft,error:null},{grants})
  f.user=identity?{...f.user,...identity}:null
  const form=new FormData()
  for(const [key,value] of Object.entries({...base,...location}))form.set(key,value)
  globalThis.draftReceiptFixture=f
  try{
   await assert.rejects(saveAdministrationEventDraft(form),{message:error})
   assert.deepEqual(f.access,access)
   assert.deepEqual(f.calls,[])
   assert.deepEqual(f.refresh,[])
   assert.equal(form.get('address'),location.address)
  }finally{delete globalThis.draftReceiptFixture}
 }
})

test('Original Administration only marks a currently selected notification and keeps the shared bulk action empty when no form was supplied',async()=>{
 for(const role of ['owner','administration']){
  const f=fixture(null)
  const delegated=[]
  if(role==='owner')Object.assign(f.user,{role:'admin',isOwner:true,realIsAdmin:true})
  f.markAll=async data=>delegated.push(data)
  globalThis.draftReceiptFixture=f
  try{
   for(const form of [new FormData(),(()=>{const data=new FormData();data.set('notification_id','old selection');return data})()]){
    await markAdministrationNotificationRead(form)
    assert.deepEqual(f.calls,[])
    assert.deepEqual(f.refresh,[])
   }
   await markAllAdministrationNotificationsRead()
   assert.deepEqual(delegated,[undefined])
   assert.deepEqual(f.refresh,['/portals/administration/modules/notifications','/notifications'])
   assert.deepEqual(f.access,role==='owner'?[]:Array(3).fill('upt_my_portal_assignments'))
  }finally{delete globalThis.draftReceiptFixture}
 }
})

test('both event draft runtimes distinguish unchanged locations, explicit clearing and valid signed zero coordinates',async()=>{
 for(const runtime of ['Next','Main']){
  for(const [fields,expectedArgs] of [
   [{event_id:draft},null],
   [{event_id:draft,address:' ',latitude:'',longitude:''},{p_address:null,p_latitude:null,p_longitude:null}],
   [{event_id:draft,address:'  Quai des Péniches ',latitude:'0',longitude:'-0.25'},
    {p_address:'Quai des Péniches',p_latitude:0,p_longitude:-0.25}],
   [{event_id:draft,address:' Hall ',latitude:'',longitude:''},{p_address:'Hall',p_latitude:null,p_longitude:null}],
  ]){
   const f=fixture({data:draft,error:null})
   await exercise(runtime,f,fields,200)
   assert.deepEqual(f.calls,[[
    'upt_administration_save'+(expectedArgs?'_located':'')+'_event_draft',
    {p_event_id:draft,p_name:base.name,p_venue:base.venue,p_start_at:'2030-01-01T10:00:00.000Z',
     p_end_at:'2030-01-01T11:00:00.000Z',...expectedArgs},
   ]])
  }
 }
 for(const fields of [
  {address:'Hall',latitude:'51.1'},
  {...location,latitude:''},
  {...location,latitude:'91'},
  {...location,longitude:'-181'},
  {...location,latitude:'not yet found'},
  {...location,address:'x'.repeat(501)},
 ]){
  const original=fixture({data:draft,error:null}),native=fixture({data:draft,error:null}),form=new FormData()
  for(const [key,value] of Object.entries({...base,...fields}))form.set(key,value)
  globalThis.draftReceiptFixture=original
  try{
   await assert.rejects(saveAdministrationEventDraft(form),{message:'Invalid event draft location'})
   assert.deepEqual(original.calls,[])
   assert.deepEqual(original.refresh,[])
  }finally{delete globalThis.draftReceiptFixture}
  await exercise('Main',native,fields,422)
  assert.deepEqual(native.calls,[])
 }
})
