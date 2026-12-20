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
function fixture(receipt,admin=false){
 const calls=[],refresh=[],transport=[]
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
 return {db,user,calls,refresh,transport}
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
