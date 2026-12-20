import assert from 'node:assert/strict'
import {registerHooks} from 'node:module'
import {test} from 'node:test'
import {finalAdminDetailsResponse} from '../modern/src/api/native-final-admin-details.ts'
import {encode} from '../lib/migration/wire.ts'

const generated=new URL('../lib/migration/generated/app___app___portals__administration__counterparties__page.ts',import.meta.url).href
const mocks={
 'server-only':'',
 'next/cache':'export const revalidatePath=path=>globalThis.counterpartyTest.refresh.push(path)',
 'next/navigation':"export const redirect=path=>{throw Error('REDIRECT:'+path)}",
 '@/lib/administration/page-access':'export const administrationPageAccess=async()=>globalThis.counterpartyTest.access??({ok:true,...globalThis.counterpartyTest})',
}
const hook=registerHooks({resolve(id,context,next){
 if(context.parentURL===generated&&Object.hasOwn(mocks,id))
  return {url:'data:text/javascript,'+encodeURIComponent(mocks[id]),shortCircuit:true}
 if(id.startsWith('@/'))return next(new URL('../'+id.slice(2)+'.ts',import.meta.url).href,context)
 return next(id,context)
}})
const actions=await import(generated).finally(()=>hook.deregister())
const row='635fed14-00f9-4add-ae55-000000000201',other='635fed14-00f9-4add-ae55-000000000202',actor='635fed14-00f9-4add-ae55-000000000203'
const origin='https://fixture.invalid', actionRoot='app/(app)/portals/administration/counterparties/page.tsx#'
const directory='/portals/administration/counterparties'
function fixture(receipt,admin=false,bookingResult){
 const calls=[],refresh=[],transport=[],bookings=[]
 const user={id:actor,approved:true,account_blocked:false,isOwner:false,realIsAdmin:admin,role:admin?'admin':'staff'}
 const db={
  auth:{getUser:async()=>({data:{user:{id:actor}},error:null})},
  async rpc(name){
   if(name==='upt_current_session_context')return {data:[{...user,is_owner:false}],error:null}
   if(name==='upt_is_admin')return {data:admin,error:null}
   if(name==='upt_my_portal_assignments')return {data:[{portal:'administration',role:'administrative_staff',approved:true,revoked_at:null}],error:null}
   throw Error('Unexpected RPC: '+name)
  },
  from(name){
   if(name==='admin_artist_bookings'){
    const filters=[]
    return {select(columns){assert.equal(columns,'id,event_id');return this},
     eq(key,value){filters.push([key,value]);return this},
     retry(value){assert.equal(value,false);return this},
     abortSignal(signal){assert.ok(signal instanceof AbortSignal);return this},
     maybeSingle(){bookings.push(filters);return Promise.resolve(bookingResult)}
    }
   }
   assert.equal(name,'admin_counterparties')
   let id
   return {
    insert(fields){id=fields.id;calls.push(['create',fields]);return this},
    update(fields){calls.push(['edit',fields]);return this},
    eq(k,v){assert.equal(k,'id');id=v;return this},
    select(k){assert.equal(k,'id');return this},
    retry(on){transport.push(on);return this},
    abortSignal(signal){transport.push(signal);return this},
    maybeSingle(){return Promise.resolve(receipt(id))},
   }
  },
 }
 return {db,user,calls,refresh,transport,bookings}
}
async function exercise(runtime,fixture,edit,expected,locale='en',inline=false,fields={},path){
 const name=edit?'updateCounterparty':'addCounterparty'
 const form=new FormData()
 for(const [k,v] of Object.entries({name:' Example partnership ',kind:'both',email:'info@example.invalid',street_address:' Example 42 ',postal_code:'1000',city:'Brussel',country_code:'be',...(edit?{id:row.toUpperCase(),return_q:'abc',return_kind:'both',return_page:'2'}:{}),...fields}))form.set(k,v)
 if(inline)form.set('counterparty_save_mode','inline')
 const returnTo=path??directory+(edit?'?q=abc&kind=both&page=2':'')
 if(runtime==='Next'){
  globalThis.counterpartyTest=fixture
  try{
   if(inline){
    assert.deepEqual(await actions[name](form),expected===200?{saved:true}:{code:expected===409?'counterparty_unconfirmed':'platform_operation_rejected'})
    return
   }
   const suffix=expected===200?'':(edit?'&':'?')+'error='+(expected===409?'unconfirmed':'1')
   await assert.rejects(actions[name](form),{message:'REDIRECT:'+returnTo+suffix})
  }finally{delete globalThis.counterpartyTest}
  return
 }
 const action=actionRoot+name, payload=new FormData()
 payload.set('_id',action);payload.set('_args',JSON.stringify(encode([form],payload)))
 const response=await finalAdminDetailsResponse(new Request(origin+'/api/migration/actions',{
  method:'POST',headers:{origin,'accept-language':locale},body:payload,
 }),fixture.db,action)
 assert.equal(response.status,expected)
 assert.equal(response.headers.get('cache-control'),'private, no-store')
 const json=await response.json()
 assert.equal(json.redirect,expected===200&&!inline?returnTo:undefined)
 if(inline&&expected===200)assert.deepEqual(json,{value:encode({saved:true},new FormData()),refresh:true})
 return json
}
for(const runtime of ['Next','Main']){
 test(runtime+' confirms exactly one selected counterparty before reporting a create or edit',async()=>{
  for(const edit of [false,true])for(const [receipt,status] of [
   [id=>({data:{id},error:null}),200],
   [()=>({data:{id:other},error:null}),409],
   [()=>({data:null,error:null}),409],
   [id=>({data:[{id}],error:null}),409],
   [()=>({data:null,error:{code:'42501'}}),422],
  ]){
   const f=fixture(receipt)
   await exercise(runtime,f,edit,status)
   assert.equal(f.calls.length,1)
   const [op,fields]=f.calls[0]
   assert.equal(op,edit?'edit':'create')
   assert.deepEqual([fields.name,fields.street_address,fields.country_code],['Example partnership','Example 42','BE'])
   if(!edit)assert.match(fields.id,/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/)
   assert.equal(f.transport[0],false)
   assert.ok(f.transport[1] instanceof AbortSignal)
   assert.equal(f.refresh.length,runtime==='Next'&&status===200?2:0)
  }
 })
}
test('Main does not tell Administration to resubmit after an unconfirmed save; all messages stay localized',async()=>{
 for(const [locale,copy] of [['nl',/Controleer het overzicht/],['fr',/Vérifiez le tableau/],['en',/Check the overview/],['de',/Prüfe zuerst die Übersicht/]]){
  const f=fixture(()=>({data:null,error:null}))
  const json=await exercise('Main',f,false,409,locale)
  assert.equal(json.code,'platform_operation_unknown')
  assert.match(json.error,copy)
 }
})

for(const runtime of ['Next','Main']){
 test(runtime+' leaves a timed-out counterparty save unconfirmed and does not replay it',async t=>{
  t.mock.timers.enable({apis:['setTimeout']})
  let ready
  const started=new Promise(resolve=>{ready=resolve})
  const f=fixture(()=>{ready();return new Promise(()=>{})})
  const result=exercise(runtime,f,false,409)
  await started
  t.mock.timers.tick(8000)
  await result
  assert.equal(f.calls.length,1)
  assert.ok(f.transport[1].aborted)
  assert.deepEqual(f.refresh,[])
 })
}

for(const runtime of ['Next','Main'])test(runtime+' returns an inline receipt without navigation and does not repeat an uncertain contact save',async()=>{
 for(const edit of [false,true])for(const [receipt,status] of [
  [id=>({data:{id},error:null}),200],
  [()=>({data:null,error:null}),409],
  [()=>({data:null,error:{code:'42501'}}),422],
 ]){
  const f=fixture(receipt)
  const json=await exercise(runtime,f,edit,status,'en',true)
  assert.equal(f.calls.length,1)
  if(runtime==='Main'&&status!==200)
   assert.equal(json.code,status===409?'platform_operation_unknown':'platform_operation_rejected')
 }
})

const adminDirectory='/admin/management/counterparties'
const signedAdmin={id:actor,approved:true,account_blocked:false,isOwner:false,realIsAdmin:true,role:'admin'}
const confirmContact=id=>({data:{id},error:null})
const requiredFields={name:' Fictitious contact ',kind:'supplier'}
function contactForm(fields={}){
 const fd=new FormData()
 for(const [name,value]of Object.entries(fields))if(value!==undefined)fd.set(name,value)
 return fd
}
async function withCounterparty(f,operation,fd,testResult){
 globalThis.counterpartyTest=f
 try{await testResult(actions[operation](fd))}
 finally{delete globalThis.counterpartyTest}
}
const expectContactRedirect=target=>result=>assert.rejects(result,{message:'REDIRECT:'+target})

for(const [field,invalid]of [
 ['name',undefined],['name','   '],['name','A'.repeat(201)],['kind',undefined],['kind','artist'],
 ['email','bad mailing address'],['email','a'.repeat(250)+'@fixture.invalid'],
 ['vat_number','BE'.repeat(21)],['enterprise_number','1'.repeat(41)],
 ['street_address','x'.repeat(301)],['postal_code','0'.repeat(33)],['city','x'.repeat(121)],
 ['country_code','BEL'],['street_address','First line\nSecond line'],
])test('original counterparties rejects '+field+' ('+(invalid===undefined?'missing':'invalid')+') without a save or invalidation',async()=>{
 for(const operation of ['addCounterparty','updateCounterparty'])for(const inline of [false,true]){
  const f=fixture(confirmContact)
  const fd=contactForm({...requiredFields,id:row,[field]:invalid,...(inline?{counterparty_save_mode:'inline'}:{})})
  const entries=[...fd]
  await withCounterparty(f,operation,fd,inline?async result=>assert.deepEqual(await result,{code:'platform_operation_rejected'}):
   expectContactRedirect(directory+'?error=1'))
  assert.deepEqual([...fd],entries)
  assert.deepEqual(f.calls,[])
  assert.deepEqual(f.transport,[])
  assert.deepEqual(f.refresh,[])
 }
})

test('original counterparties requires a selected contact before updating',async()=>{
 const f=fixture(confirmContact)
 await withCounterparty(f,'updateCounterparty',contactForm(requiredFields),expectContactRedirect(directory+'?error=1'))
 assert.deepEqual(f.calls,[])
 assert.deepEqual(f.transport,[])
 assert.deepEqual(f.refresh,[])
})

for(const [path,workspace]of [[directory,'office'],[adminDirectory,'admin']]){
 test('original '+workspace+' counterparties return to their own sign-in or show denied service access',async()=>{
  for(const [status,expected]of [
   [401,workspace==='admin'?'/login':'/login/administration'],
   [403,workspace==='admin'?'/unauthorized':'/portals'],
   [503,null],
  ]){
   const f={...fixture(confirmContact),access:{ok:false,status}}
   const fd=contactForm({...requiredFields,id:row,admin_counterparty_workspace:workspace})
   await withCounterparty(f,'updateCounterparty',fd,expected?expectContactRedirect(expected):
    result=>assert.rejects(result,{message:'Administration access temporarily unavailable'}))
   assert.deepEqual(f.calls,[])
   assert.deepEqual(f.refresh,[])
  }
 })
 test('original '+workspace+' contact edits clear optional fields and preserve valid filtered return state',async()=>{
  const f=fixture(confirmContact)
  f.user=signedAdmin
  const fd=contactForm({...requiredFields,id:row.toUpperCase(),admin_counterparty_workspace:workspace,
   vat_number:'  BE0143456701  ',enterprise_number:' 0134456789 ',postal_code:' 1000 ',
   country_code:' ',city:'  ',return_q:'  Vendor and Crew  ',return_kind:'supplier',return_page:'2'})
  const entries=[...fd]
  await withCounterparty(f,'updateCounterparty',fd,expectContactRedirect(path+'?q=Vendor+and+Crew&kind=supplier&page=2'))
  assert.deepEqual(f.calls,[['edit',{
   name:'Fictitious contact',kind:'supplier',vat_number:'BE0143456701',enterprise_number:'0134456789',email:null,
   street_address:null,postal_code:'1000',city:null,country_code:null,
  }]])
  assert.deepEqual(f.refresh,[directory,adminDirectory])
  assert.deepEqual([...fd],entries)
 })
}

for(const [label,user]of [
 ['Administration staff',{...signedAdmin,role:'staff'}],
 ['blocked admin',{...signedAdmin,account_blocked:true}],
 ['pending admin',{...signedAdmin,approved:false}],
 ['role without assigned authority',{...signedAdmin,realIsAdmin:false}],
])test('original Admin counterparties does not accept a save from '+label,async()=>{
 const f=fixture(confirmContact)
 f.user=user
 await withCounterparty(f,'addCounterparty',contactForm({...requiredFields,admin_counterparty_workspace:'admin'}),
  expectContactRedirect('/unauthorized'))
 assert.deepEqual(f.calls,[])
 assert.deepEqual(f.refresh,[])
})

test('original contact edits keep a plain directory path when view filters were cleared',async()=>{
 for(const [receipt,suffix]of [
  [confirmContact,''],
  [()=>({data:null,error:{code:'23514'}}),'?error=1'],
  [()=>({data:null,error:null}),'?error=unconfirmed'],
 ]){
  const f=fixture(receipt)
  const fd=contactForm({...requiredFields,id:row,return_q:'  ',return_kind:'invalid filter',return_page:'0'})
  await withCounterparty(f,'updateCounterparty',fd,expectContactRedirect(directory+suffix))
  assert.equal(f.calls.length,1)
  assert.deepEqual(f.refresh,suffix?[]:[directory,adminDirectory])
 }
})

test('native directory keeps a signed Admin in its own workspace when clearing or preserving optional contact and filter fields',async()=>{
 for(const [admin,fields,path] of [
  [true,{admin_counterparty_workspace:'admin',return_q:' ',return_kind:'unknown',return_page:''},adminDirectory],
  [true,{admin_counterparty_workspace:'admin',return_q:' Supplier + stage ',return_kind:'supplier',return_page:'900000'},adminDirectory+'?q=Supplier+%2B+stage&kind=supplier&page=100000'],
  [false,{return_q:' ',return_kind:' ',return_page:'-2'},directory],
 ]){
  const f=fixture(confirmContact,admin)
  await exercise('Main',f,true,200,'en',false,{...fields,street_address:' ',postal_code:'',
   city:' ',country_code:' ',email:' ',vat_number:' ',enterprise_number:' '},path)
  assert.deepEqual(f.calls,[['edit',{name:'Example partnership',kind:'both',email:null,vat_number:null,
   enterprise_number:null,street_address:null,postal_code:null,city:null,country_code:null}]])
  assert.equal(f.transport[0],false)
 }
})

test('native directory rejects outdated country formatting, a broken contact address, or a label above its ordinary field limit',async()=>{
 for(const fields of [{country_code:'Belgium'},{street_address:'Line one\nLine two'},
  {name:' '},{email:'someone at example'},{vat_number:'1'.repeat(41)},
  {enterprise_number:'1'.repeat(41)},{postal_code:'1'.repeat(33)},
 ]){
  const f=fixture(confirmContact)
  const json=await exercise('Main',f,true,422,'en',false,fields)
  assert.equal(json.code,'action_failed')
  assert.deepEqual(f.calls,[])
  assert.deepEqual(f.transport,[])
 }
})

test('native booked-artist contact editor verifies the event before contact save and returns to the same dossier',async()=>{
 const event='635fed14-00f9-4add-ae55-000000000209'
 const booking='635fed14-00f9-4add-ae55-000000000210'
 const scope={admin_artist_event:event,admin_artist_booking:booking}
 const target='/events/'+event+'/command?artists=contacts&booking='+booking
 const signed={data:{id:booking,event_id:event},error:null}
 const uncertain=()=>({data:null,error:null})
 const rejected=()=>({data:null,error:{code:'23514'}})
 for(const row of [
  {name:'new contact returns to its dossier',edit:false,status:200},
  {name:'new contact returns to its dossier even with unrelated directory list fields',edit:false,fields:{return_q:'Artist + team',return_kind:'supplier',return_page:'7'},status:200},
  {name:'existing contact keeps current directory parameters within the event',edit:true,fields:{return_q:'Artist + team',return_kind:'supplier',return_page:'7'},status:200,query:'&q=Artist+%2B+team&kind=supplier&page=7'},
  {name:'existing contact with no view filters stays in the event dossier',edit:true,fields:{return_q:' ',return_kind:'invalid',return_page:'1'},status:200},
  {name:'large page is clamped without altering event scope',edit:true,fields:{return_q:' ',return_kind:'',return_page:'990000'},status:200,query:'&page=100000'},
  {name:'inline creation has no navigation',edit:false,inline:true,status:200},
  {name:'inline edit has no navigation',edit:true,inline:true,status:200},
  {name:'uncertain inline edit reports unconfirmed instead of success',edit:true,inline:true,receipt:uncertain,status:409},
  {name:'uncertain inline creation has one write and no navigation',edit:false,inline:true,receipt:uncertain,status:409},
  {name:'known rejection has one attempt and keeps inline editor open',edit:true,inline:true,receipt:rejected,status:422},
  {name:'selected booking was removed',edit:true,bookingResult:{data:null,error:null},status:422,skipWrite:true},
  {name:'booking read is temporarily unavailable',edit:false,bookingResult:{data:null,error:{code:'unavailable'}},status:422,skipWrite:true},
  {name:'booking now belongs to another event',edit:true,bookingResult:{data:{id:booking,event_id:other},error:null},status:422,skipWrite:true},
  {name:'event lookup returned a different booking',edit:true,bookingResult:{data:{id:other,event_id:event},error:null},status:422,skipWrite:true},
  {name:'event context alone does not let a contact be saved',edit:false,fields:{admin_artist_booking:''},status:422,skipWrite:true,skipRead:true},
  {name:'booking context alone does not default to the general directory',edit:true,fields:{admin_artist_event:''},status:422,skipWrite:true,skipRead:true},
  {name:'invalid event is stopped before lookup',edit:true,fields:{admin_artist_event:'old event'},status:422,skipWrite:true,skipRead:true},
 ]){
  const desk=fixture(row.receipt??confirmContact,true,row.bookingResult??signed)
  const json=await exercise('Main',desk,row.edit,row.status,'en',row.inline,
   {...scope,return_q:'',return_kind:'',return_page:'',...row.fields},target+(row.query??''))
  assert.deepEqual(desk.bookings,row.skipRead?[]:[[['id',booking],['event_id',event]]],row.name)
  assert.equal(desk.calls.length,row.skipWrite?0:1,row.name)
  if(row.status===409)assert.equal(json.code,'platform_operation_unknown',row.name)
  if(row.status===422)assert.equal(json.code,row.inline?'platform_operation_rejected':'action_failed',row.name)
 }
})

test('Original booked-artist contact editor preserves scoped filtering and keeps every uncertain save in place',async()=>{
 const event='635fed14-00f9-4add-ae55-000000000209'
 const booking='635fed14-00f9-4add-ae55-000000000210'
 const target='/events/'+event+'/command?artists=contacts&booking='+booking
 const signed={data:{id:booking,event_id:event},error:null}
 for(const operation of ['addCounterparty','updateCounterparty'])for(const [state,result,expected] of [
  ['saved',confirmContact,{saved:true}],
  ['uncertain',()=>({data:null,error:null}),{code:'counterparty_unconfirmed'}],
  ['rejected',()=>({data:null,error:{code:'23514'}}),{code:'platform_operation_rejected'}],
  ['stale booking',null,{code:'counterparty_unconfirmed'}],
 ]){
  for(const inline of [false,true]){
   const f=fixture(result,true,state==='stale booking'?{data:{...signed.data,event_id:other},error:null}:signed)
   const fd=contactForm({...requiredFields,id:row,admin_artist_event:event,admin_artist_booking:booking,
    return_q:'Event x',return_kind:'supplier',return_page:'2',...(inline?{counterparty_save_mode:'inline'}:{})})
   const fields=[...fd]
   const destination=operation==='updateCounterparty'?target+'&q=Event+x&kind=supplier&page=2':target
   const suffix=state==='saved'?'':state==='uncertain'?'&error=unconfirmed':'&error=1'
   await withCounterparty(f,operation,fd,inline?async outcome=>assert.deepEqual(await outcome,expected):expectContactRedirect(destination+suffix))
   assert.deepEqual([...fd],fields)
   assert.deepEqual(f.bookings,[[['id',booking],['event_id',event]]])
   assert.equal(f.calls.length,state==='stale booking'?0:1)
   assert.deepEqual(f.refresh,state==='saved'?[directory,adminDirectory]:[])
  }
 }
})

test('both booked-artist contact editors leave an unacknowledged booking in place and save after confirmed retry',async()=>{
 const event='635fed14-00f9-4add-ae55-000000000209'
 const booking='635fed14-00f9-4add-ae55-000000000210'
 const scope={admin_artist_event:event,admin_artist_booking:booking}
 const target='/events/'+event+'/command?artists=contacts&booking='+booking
 for(const edit of [false,true])for(const error of [undefined,false,0,'']){
  const name=edit?'updateCounterparty':'addCounterparty'
  const f=fixture(confirmContact,true,{data:{id:booking,event_id:event},error})
  const fd=contactForm({...requiredFields,...scope,...(edit?{id:row}:{}),counterparty_save_mode:'inline'})
  const preserved=[...fd]
  await withCounterparty(f,name,fd,async result=>assert.deepEqual(await result,{code:'counterparty_unconfirmed'}))
  assert.deepEqual([...fd],preserved)
  assert.deepEqual(f.calls,[])
  assert.deepEqual(f.refresh,[])
  const native=fixture(confirmContact,true,{data:{id:booking,event_id:event},error})
  await exercise('Main',native,edit,422,'en',true,scope,target)
  assert.deepEqual(native.calls,[])
 }
 for(const edit of [false,true]){
  const signed={data:{id:booking,event_id:event},error:null}
  const f=fixture(confirmContact,true,signed),native=fixture(confirmContact,true,signed)
  await exercise('Next',f,edit,200,'en',true,scope,target)
  await exercise('Main',native,edit,200,'en',true,scope,target)
  assert.equal(f.calls.length,1)
  assert.equal(native.calls.length,1)
 }
})

test('native directory return uses the same strictly numeric page as the original after a confirmed edit',async()=>{
 for(const page of ['2archive','7.5','2e4','+6','-4']){
  const f=fixture(confirmContact)
  await exercise('Main',f,true,200,'en',false,{return_page:page},directory+'?q=abc&kind=both')
  assert.equal(f.calls.length,1)
 }
})
