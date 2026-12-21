import test from 'node:test'
import assert from 'node:assert/strict'
import {decode,encode} from '../../lib/migration/wire.ts'
import app from '../src/api/worker.ts'
import {MAIN_ORIGIN,MAIN_QA_DATABASE} from '../src/api/runtime-scope.ts'

const key=n=>'71000000-0000-4000-8000-'+String(n).padStart(12,'0')
const [actor,event,workplace,other]=[1,2,3,4].map(key)
const start='2026-12-19T20:00:00+01:00',end='2026-12-20T05:30:00+01:00'
const db=new URL(MAIN_QA_DATABASE)
const env={SUPABASE_URL:db.origin,SUPABASE_ANON_KEY:'sb_publishable_route_fixture',UPT_MIGRATION_NATIVE_AUTH_ENABLED:'true',
 UPT_MIGRATION_RUNTIME_TARGET:'main-standalone',UPT_MIGRATION_ALLOW_WRITES:'true'}
const base64=x=>Buffer.from(JSON.stringify(x)).toString('base64url'),exp=Math.floor(Date.now()/1000)+3600
const token=base64({alg:'HS256',typ:'JWT'})+'.'+base64({sub:actor,exp})+'.synthetic'
const user={id:actor,role:'authenticated',app_metadata:{},user_metadata:{}}
const cookie='sb-'+db.hostname.split('.')[0]+'-auth-token=base64-'+base64({access_token:token,refresh_token:'fixture-refresh',expires_at:exp,user})
const routes=[
 ['updateEvent','events',event,{event_id:event,name:'Fixture event',start_at:start,end_at:end,radius:'100'}],
 ['updateWorkplace','workplaces',workplace,{workplace_id:workplace,name:'Fixture workplace',default_shift_start:start,default_shift_end:end}],
]

for(const [action,table,target,fields] of routes){
 test('Main routed '+action+' asks the signed database to return only the changed record ID',async t=>{
  const originalFetch=globalThis.fetch
  t.after(()=>{globalThis.fetch=originalFetch})
  const unconfirmed=409
  for(const [label,receipt,status] of [['no matching row',[],unconfirmed],['other row',[{id:other}],unconfirmed],['exact row',[{id:target}],200]]){
   const patches=[]
   globalThis.fetch=async (input,init)=>{
    const req=new Request(input,init)
    const url=new URL(req.url)
    assert.equal(url.origin,db.origin,'Transport is intercepted; no network fallback')
    assert.equal(req.headers.get('authorization'),'Bearer '+token)
    if(url.pathname==='/auth/v1/user')return Response.json(user)
    if(url.pathname==='/rest/v1/rpc/upt_current_session_context')return Response.json([
     {id:actor,role:'admin',effective_role:'admin',approved:true,account_blocked:false,is_owner:false},
    ])
    if(url.pathname==='/rest/v1/rpc/upt_is_admin')return Response.json(true)
    assert.equal(url.pathname,'/rest/v1/'+table)
    assert.equal(url.searchParams.get('id'),'eq.'+target)
    if(req.method==='GET'){
     assert.equal(table,'workplaces')
     assert.equal(url.searchParams.get('select'),'event_id')
     return Response.json({event_id:event})
    }
    assert.equal(req.method,'PATCH')
    if(table==='workplaces')assert.equal(url.searchParams.get('event_id'),'eq.'+event)
    patches.push({fields:url.searchParams.get('select'),prefer:req.headers.get('prefer'),row:await req.json()})
    return Response.json(receipt)
   }
   const fd=new FormData()
   for(const [k,v] of Object.entries(fields))fd.set(k,v)
   const id='lib/actions/uptilldawn.ts#'+action,body=new FormData()
   body.set('_id',id);body.set('_args',JSON.stringify(encode([fd],body)))
   const res=await app.request(new Request(MAIN_ORIGIN+'/api/migration/actions',{method:'POST',
    headers:{Cookie:cookie,Origin:MAIN_ORIGIN,'Sec-Fetch-Site':'same-origin','X-UpTillDawn-Action-Hint':id},body}),{},env)
   const result=await res.json()
   assert.equal(res.status,status,label+': '+JSON.stringify(result))
   assert.equal(result.refresh===true,status===200,label)
   if(status!==200)assert.equal(result.code,action==='updateEvent'?'event_configuration_unconfirmed':'platform_operation_unknown')
   assert.equal(patches.length,1,label+': single write without replay')
   assert.equal(patches[0].fields,'id')
   assert.match(patches[0].prefer,/return=representation/)
   assert.equal(patches[0].row.name,fields.name)
  }
 })
}

test('Main event template routing preserves a healthy action and a safe retry when authorization stalls',async t=>{
 const schedule=globalThis.setTimeout
 t.mock.method(globalThis,'setTimeout',(fn,ms,...args)=>schedule(fn,ms===3500?35:ms,...args))
 const template=key(5),id='lib/actions/events.ts#captureEventTemplate'
 for(const [mode,status] of [['healthy',200],['denied',422],['stalled',503]]){
  const calls=[]
  let cancelled
  t.mock.method(globalThis,'fetch',async(input,init)=>{
   const req=new Request(input,init),url=new URL(req.url)
   assert.equal(url.origin,db.origin,'Every outbound read or write is a synthetic fixture')
   assert.equal(req.headers.get('authorization'),'Bearer '+token)
   calls.push(url.pathname)
   if(url.pathname==='/auth/v1/user')return Response.json(user)
   if(url.pathname==='/rest/v1/rpc/upt_current_session_context')return Response.json([
    {id:actor,role:'admin',effective_role:'admin',approved:true,account_blocked:false,is_owner:false},
   ])
   if(url.pathname==='/rest/v1/rpc/upt_is_approved')return Response.json(true)
   if(url.pathname==='/rest/v1/rpc/upt_is_admin'){
    if(mode!=='stalled')return Response.json(mode==='healthy')
    cancelled=req.signal
    return new Promise((resolve,reject)=>{
     if(req.signal.aborted)reject(req.signal.reason)
     else req.signal.addEventListener('abort',()=>reject(req.signal.reason),{once:true})
    })
   }
   assert.equal(url.pathname,'/rest/v1/rpc/upt_capture_event_template')
   assert.equal(mode,'healthy')
   assert.deepEqual(await req.json(),{p_event:event,p_name:'Fixture preparation',p_sections:['workplaces']})
   return Response.json(template)
  })
  const fd=new FormData(),body=new FormData()
  for(const [k,v] of Object.entries({event_id:event,template_name:'Fixture preparation',section_workplaces:'on'}))fd.set(k,v)
  body.set('_id',id);body.set('_args',JSON.stringify(encode([fd],body)))
  const result=await app.request(new Request(MAIN_ORIGIN+'/api/migration/actions',{method:'POST',
   headers:{Cookie:cookie+'; uptilldawn-language=en',Origin:MAIN_ORIGIN,'Sec-Fetch-Site':'same-origin','X-UpTillDawn-Action-Hint':id},body}),{},env)
  assert.equal(result.status,status,mode)
  const value=await result.json()
  assert.equal(calls.filter(path=>path.endsWith('/upt_is_admin')).length,1)
  assert.equal(calls.filter(path=>path.endsWith('/upt_capture_event_template')).length,mode==='healthy'?1:0)
  if(mode==='healthy')assert.equal(value.refresh,true)
  else assert.notEqual(value.refresh,true)
  if(mode==='stalled'){
   assert.equal(cancelled?.aborted,true)
   assert.equal(value.code,'catalog_access_unavailable')
   assert.match(value.error,/Nothing was saved/)
  }
 }
})

test('Main routes regular crew and office submissions to their own signed receipts without switching portals',async t=>{
 const seed=key(8)
 const src='lib/actions/uptilldawn.ts#'
 const cases=[
  [src+"completeOperationalChecklistItem",{item_id:other},"upt_set_operational_checklist_item",{p_item:other,p_complete:true},null,409,"checklist_completion_unknown"],
  [src+'markNotificationRead',{notification_id:other},'upt_mark_notification_read',{p_notification:other},null,409,'crew_confirmation_unconfirmed'],
  [src+'confirmShift',{shift_id:workplace},'upt_confirm_shift',{p_shift:workplace},null,409,'shift_plan_unconfirmed'],
  [src+'restockInventoryItem',{item_id:other,quantity:'2',notes:'Fixture restock'},'upt_restock_inventory_item',
   {p_item:other,p_quantity:2,p_notes:'Fixture restock'},null,409,'inventory_write_unconfirmed'],
  [src+'setEventAvailability',{event_id:event,response:'can',setup_available:'yes',breakdown_available:'no',reason:'Fixture availability'},
   'upt_set_event_availability_with_reason',{p_event:event,p_response:'can',p_setup:true,p_breakdown:false,p_reason:'Fixture availability'},null,200,null],
  ['app/(app)/portals/administration/modules/[slug]/page.tsx#markAdministrationNotificationRead',{notification_id:other},
   'upt_mark_notification_read',{p_notification:other},null,409,'crew_confirmation_unconfirmed'],
  [src+'createTask',{event_id:event,user_id:other,title:'Fixture setup',description:'Prepare the entrance'},
   'upt_create_assigned_task',{p_event:event,p_workplace:null,p_user:other,p_title:'Fixture setup',p_description:'Prepare the entrance'},seed,409,'task_save_unconfirmed'],
  ['components/administration/operational-work-queue.tsx#saveCase',{kind:'logistics',title:'Fixture delivery',details:'Confirm crew',deadline:'2026-12-19'},
   'admin_operational_obligations',null,seed,409,'platform_operation_unknown'],
 ]
 const originalFetch=globalThis.fetch
 t.after(()=>{globalThis.fetch=originalFetch})
 for(const [id,fields,target,args,ack,unknownStatus,code] of cases){
  for(const confirmed of [false,true]){
   const writes=[]
   globalThis.fetch=async (input,init)=>{
    const req=new Request(input,init)
    const url=new URL(req.url)
    assert.equal(url.origin,db.origin)
    assert.equal(req.headers.get('authorization'),'Bearer '+token)
    const name=url.pathname.split('/').at(-1)
    if(url.pathname==='/auth/v1/user')return Response.json(user)
    if(name==='upt_current_session_context')return Response.json([
     {id:actor,role:'admin',effective_role:'admin',approved:true,account_blocked:false,is_owner:false},
    ])
    if(name==='upt_current_profile')return Response.json([{approved:true,account_blocked:false,role:'admin'}])
    if(name==='upt_is_approved'||name==='upt_is_admin')return Response.json(true)
    if(name==='upt_current_effective_role')return Response.json('admin')
    if(name==='event_members'||name==='event_availability'){
     assert.equal(req.method,'GET')
     assert.equal(url.searchParams.get('event_id'),'eq.'+event)
     return Response.json([{user_id:other}])
    }
    assert.equal(name,target)
    assert.equal(req.method,'POST')
    const payload=await req.json()
    writes.push(payload)
    if(args){
     assert.deepEqual(payload,args)
     return Response.json(confirmed?ack:{fixture:'incomplete response'})
    }
    const {id:created,created_by,...patch}=payload
    assert.match(created,/^[a-f0-9-]{36}$/)
    assert.equal(created_by,actor)
    assert.deepEqual(patch,{kind:'logistics',title:'Fixture delivery',details:'Confirm crew',event_id:null,
     due_at:'2026-12-19T22:59:59.000Z'})
    return Response.json([{id:confirmed?created:other}])
   }
   const form=new FormData(),body=new FormData()
   for(const [name,value] of Object.entries(fields))form.set(name,value)
   body.set('_id',id);body.set('_args',JSON.stringify(encode([form],body)))
   const res=await app.request(new Request(MAIN_ORIGIN+'/api/migration/actions',{method:'POST',
    headers:{Cookie:cookie,Origin:MAIN_ORIGIN,'Sec-Fetch-Site':'same-origin','X-UpTillDawn-Action-Hint':id},body}),{},env)
   const result=await res.json()
   assert.equal(res.status,confirmed?200:unknownStatus,id+' '+JSON.stringify(result))
   assert.equal(result.refresh===true,confirmed,id)
   assert.equal(result.redirect,undefined)
   if(!confirmed&&code)assert.equal(result.code,code,id)
   assert.equal(writes.length,1,id)
  }
 }
})

test('Main routes Promotion edits with optimistic version and retains the current list on every outcome',async t=>{
 const id='lib/actions/promotion-tasks.ts#editPromotionTask',version='2026-12-19T20:00:00Z'
 const oldFetch=globalThis.fetch
 t.after(()=>{globalThis.fetch=oldFetch})
 for(const adminView of ['0','1']){
  for(const [mode,expected] of [['saved','saved'],['different','unconfirmed'],['changed','conflict'],['rejected','save'],['invalid','invalid']]){
   const writes=[]
   globalThis.fetch=async (input,init)=>{
    const req=new Request(input,init),url=new URL(req.url)
    assert.equal(url.origin,db.origin)
    assert.equal(req.headers.get('authorization'),'Bearer '+token)
    if(url.pathname==='/auth/v1/user')return Response.json(user)
    if(url.pathname.endsWith('/upt_current_session_context'))return Response.json([
     {id:actor,role:'admin',effective_role:'admin',approved:true,account_blocked:false,is_owner:false},
    ])
    assert.equal(url.pathname,'/rest/v1/rpc/upt_admin_update_promotion_task')
    assert.equal(req.method,'POST')
    writes.push(await req.json())
    if(mode==='changed'||mode==='rejected')return Response.json({code:mode==='changed'?'40001':'23514'},{status:409})
    return Response.json(mode==='different'?other:workplace)
   }
   const fields={task_id:workplace,title:'Fixture production meeting',description:'Confirm the schedule',
    expected_updated_at:mode==='invalid'?'':version,admin_view:adminView,return_q:'Fixture crew',return_scope:'event',return_page:'3'}
   const fd=new FormData(),body=new FormData()
   for(const [k,v] of Object.entries(fields))fd.set(k,v)
   body.set('_id',id);body.set('_args',JSON.stringify(encode([fd],body)))
   const res=await app.request(new Request(MAIN_ORIGIN+'/api/migration/actions',{method:'POST',
    headers:{Cookie:cookie,Origin:MAIN_ORIGIN,'Sec-Fetch-Site':'same-origin','X-UpTillDawn-Action-Hint':id},body}),{},env)
   const result=await res.json()
   assert.equal(res.status,200,mode+' '+JSON.stringify(result))
   const redirect=new URL(result.redirect,MAIN_ORIGIN)
   assert.equal(redirect.pathname,adminView==='1'?'/admin/management/promotion-tasks':'/portals/administration/promotion-tasks')
   assert.deepEqual(Object.fromEntries(redirect.searchParams),
    {q:'Fixture crew',scope:'event',page:'3',...(expected==='saved'?{saved:'1'}:{action_error:expected})})
   assert.deepEqual(writes,mode==='invalid'?[]:[{p_task:workplace,p_title:fields.title,p_description:fields.description,p_expected_updated_at:version}])
  }
 }
})

test('Main finance contact create and edit retain the submitting portal and distinguish lost receipts',async t=>{
 const oldFetch=globalThis.fetch
 t.after(()=>{globalThis.fetch=oldFetch})
 for(const adminView of [false,true])for(const edit of [false,true]){
  const id='app/(app)/portals/administration/finance/page.tsx#'+(edit?'updateCounterparty':'createCounterparty')
  for(const [mode,query] of [['saved',''],['missing','?contactUnconfirmed=1'],['other','?contactUnconfirmed=1'],['rejected','?error=1'],['invalid','?error=1']]){
   const writes=[]
   globalThis.fetch=async (input,init)=>{
    const req=new Request(input,init),url=new URL(req.url)
    assert.equal(url.origin,db.origin)
    assert.equal(req.headers.get('authorization'),'Bearer '+token)
    if(url.pathname==='/auth/v1/user')return Response.json(user)
    if(url.pathname.endsWith('/upt_current_session_context'))return Response.json([
     {id:actor,role:'admin',effective_role:'admin',approved:true,account_blocked:false,is_owner:false},
    ])
    if(url.pathname.endsWith('/upt_is_admin'))return Response.json(true)
    assert.equal(url.pathname,'/rest/v1/admin_counterparties')
    assert.equal(req.method,edit?'PATCH':'POST')
    assert.equal(url.searchParams.get('id'),edit?'eq.'+workplace:null)
    assert.equal(url.searchParams.get('select'),'id')
    const row=await req.json()
    const {id:created,...fields}=row
    if(edit)assert.equal(created,undefined)
    else assert.match(created,/^[a-f0-9-]{36}$/)
    assert.deepEqual(fields,{name:'Fixture production supplies',kind:'supplier',email:null,street_address:null,
     postal_code:null,city:null,country_code:'BE',iban:null,bic:null,payment_terms_days:null,
     vat_number:null,enterprise_number:null,peppol_endpoint:null})
    writes.push(row)
    if(mode==='rejected')return Response.json({code:'23505'},{status:409})
    return Response.json(mode==='missing'?[]:[{id:mode==='other'?other:edit?workplace:created}])
   }
   const fd=new FormData(),body=new FormData()
   fd.set('name',mode==='invalid'?' ':' Fixture production supplies ')
   fd.set('kind','supplier');fd.set('country_code','be')
   if(edit)fd.set('counterparty_id',workplace)
   if(adminView)fd.set('admin_finance_workspace','admin')
   body.set('_id',id);body.set('_args',JSON.stringify(encode([fd],body)))
   const res=await app.request(new Request(MAIN_ORIGIN+'/api/migration/actions',{method:'POST',
    headers:{Cookie:cookie,Origin:MAIN_ORIGIN,'Sec-Fetch-Site':'same-origin','X-UpTillDawn-Action-Hint':id},body}),{},env)
   const result=await res.json()
   assert.equal(res.status,200,mode+' '+JSON.stringify(result))
   assert.equal(result.redirect,(adminView?'/admin/management/finance':'/portals/administration/finance')+query)
   assert.equal(writes.length,mode==='invalid'?0:1,mode)
  }
 }
})

test('Main routes negotiated artist terms with exact revision and reports save only on the correct booking',async t=>{
 const id='app/(app)/portals/administration/modules/artists/[id]/agreement/page.tsx#saveTerms'
 const revision='2026-12-19T20:00:00.123Z'
 const oldFetch=globalThis.fetch
 t.after(()=>{globalThis.fetch=oldFetch})
 for(const eventContext of [false,true])for(const [mode,status,code] of [
  ['saved',200,null],['stale',422,'action_failed'],['different',503,'agreement_terms_unavailable'],
  ['rejected',422,'action_failed'],['unavailable',503,'agreement_terms_unavailable'],['invalid',422,'action_failed'],
 ]){
  const writes=[],scopeReads=[]
  globalThis.fetch=async (input,init)=>{
   const req=new Request(input,init),url=new URL(req.url)
   assert.equal(url.origin,db.origin)
   assert.equal(req.headers.get('authorization'),'Bearer '+token)
   if(url.pathname==='/auth/v1/user')return Response.json(user)
   if(url.pathname.endsWith('/upt_current_session_context'))return Response.json([
    {id:actor,role:'admin',effective_role:'admin',approved:true,account_blocked:false,is_owner:false},
   ])
   if(url.pathname.endsWith('/upt_is_admin'))return Response.json(true)
   assert.equal(url.pathname,'/rest/v1/admin_artist_bookings')
   assert.equal(url.searchParams.get('id'),'eq.'+workplace)
   assert.equal(url.searchParams.get('event_id'),eventContext?'eq.'+event:null)
   if(req.method==='GET'){
    scopeReads.push(url.searchParams.get('select'))
    return Response.json([{id:workplace,event_id:event}])
   }
   assert.equal(req.method,'PATCH')
   assert.equal(url.searchParams.get('updated_at'),'eq.'+revision)
   assert.equal(url.searchParams.get('status'),'in.(enquiry,negotiating)')
   assert.equal(url.searchParams.get('select'),'id')
   const patch=await req.json()
   const {updated_at,...terms}=patch
   assert.ok(Date.parse(updated_at)>Date.parse(revision))
   assert.deepEqual(terms,{agreement_payment_terms:'Net 30',agreement_cancellation_terms:null,
    agreement_liability_terms:'Supplier clause',agreement_governing_law:'Belgium'})
   writes.push(patch)
   if(mode==='rejected'||mode==='unavailable')return Response.json({code:mode==='rejected'?'23514':'57014'},{status:400})
   return Response.json(mode==='stale'?[]:[{id:mode==='different'?other:workplace}])
  }
  const fields={id:workplace,terms_revision:mode==='invalid'?'':revision,agreement_payment_terms:' Net 30 ',
   agreement_cancellation_terms:' ',agreement_liability_terms:'Supplier clause',agreement_governing_law:'Belgium'}
  if(eventContext)fields.admin_artist_event=event
  const fd=new FormData(),body=new FormData()
  for(const [k,v] of Object.entries(fields))fd.set(k,v)
  body.set('_id',id);body.set('_args',JSON.stringify(encode([fd],body)))
  const res=await app.request(new Request(MAIN_ORIGIN+'/api/migration/actions',{method:'POST',
   headers:{Cookie:cookie,Origin:MAIN_ORIGIN,'Sec-Fetch-Site':'same-origin','X-UpTillDawn-Action-Hint':id},body}),{},env)
  const result=await res.json()
  assert.equal(res.status,status,mode+' '+JSON.stringify(result))
  assert.deepEqual(scopeReads,eventContext&&mode!=='invalid'?['id,event_id']:[])
  assert.equal(writes.length,mode==='invalid'?0:1,mode)
  if(code)assert.equal(result.code,code)
  else assert.equal(result.redirect,eventContext?'/events/'+event+'/command?artists=agreement&booking='+workplace:
   '/portals/administration/modules/artists/'+workplace+'/agreement')
 }
})

test('Main guestlist uploads validate local CSV and reconcile the signed atomic batch without replay',async t=>{
 const oldFetch=globalThis.fetch
 t.after(()=>{globalThis.fetch=oldFetch})
 const header='artiest;plaatsen;drank;backstage\n'
 const valid=header+'Fixture DJ;2;Water;Quiet room\nFixture opener;1;Tea;Stage left\n'
 const confirmed={inserted:1,duplicates:1,supplemented:1}
 const cases=[
  ['confirmed',valid,confirmed,200],['all existing',valid,{inserted:0,duplicates:2,supplemented:0},200],
  ['missing row',valid,{inserted:1,duplicates:0,supplemented:0},502],
  ['impossible supplement',valid,{inserted:1,duplicates:1,supplemented:2},502],
  ['database rejected',valid,{code:'23514'},400],['database uncertain',valid,{code:'57014'},502],
  ['blank template',header,null,400],['invalid quantity',header+'Fixture DJ;0;Water;Room',null,400],
  ['duplicate header','artiest;plaatsen;plaatsen\nFixture DJ;1;2',null,400],
 ]
 for(const [label,csv,receipt,status] of cases){
  const writes=[]
  globalThis.fetch=async (input,init)=>{
   const req=new Request(input,init),url=new URL(req.url)
   assert.equal(url.origin,db.origin)
   assert.equal(req.headers.get('authorization'),'Bearer '+token)
   if(url.pathname==='/auth/v1/user')return Response.json(user)
   if(url.pathname.endsWith('/upt_current_session_context'))return Response.json([
    {id:actor,role:'admin',effective_role:'admin',approved:true,account_blocked:false,is_owner:false},
   ])
   if(url.pathname.endsWith('/upt_is_approved')||url.pathname.endsWith('/upt_is_admin'))return Response.json(true)
   assert.equal(url.pathname,'/rest/v1/rpc/upt_guestlist_import')
   assert.equal(req.method,'POST')
   writes.push(await req.json())
   return Response.json(receipt,{status:receipt?.code?400:200})
  }
  const body=new FormData()
  body.set('event_id',event)
  body.set('file',new File([csv],'fixture guestlist.csv',{type:'text/csv'}))
  const res=await app.request(new Request(MAIN_ORIGIN+'/api/guestlist/import',{method:'POST',
   headers:{Cookie:cookie,Origin:MAIN_ORIGIN,'Sec-Fetch-Site':'same-origin'},body}),{},env)
  const result=await res.json()
  assert.equal(res.status,status,label+' '+JSON.stringify(result))
  assert.equal(res.headers.get('cache-control'),'private, no-store')
  assert.deepEqual(writes,receipt?[{p_event:event,p_source_document:'fixture guestlist.csv',p_entries:[
   {name:'Fixture DJ',type:'artist',spots:'2',notes:'',drinks:'Water',hospitality_notes:'Quiet room'},
   {name:'Fixture opener',type:'artist',spots:'1',notes:'',drinks:'Tea',hospitality_notes:'Stage left'},
  ]}]:[])
  if(status===200)assert.deepEqual(result,receipt)
  else if(status===502)assert.match(result.error,/niet bevestigd/i)
  else assert.ok(result.error,label)
 }
})

test('Main routes stateful archive and restore controls and does not refresh on rejected or uncertain changes',async t=>{
 const oldFetch=globalThis.fetch
 t.after(()=>{globalThis.fetch=oldFetch})
 for(const [command,rpc,reason,force] of [
  ['archive','upt_archive_event',null,false],['archive','upt_force_archive_event','Venue closure',true],
  ['restore','upt_restore_event','Replacement venue confirmed',false],['restore','upt_restore_event',null,false],
 ])for(const [mode,receipt] of [['saved',null],['unconfirmed',{}],['rejected',{code:'23514'}],
  ...['event_id','reason',...(command==='archive'?['force']:[])].flatMap(control=>[[control+':duplicate',null],[control+':file',null]]),
 ]){
  const invalid=mode.includes(':')
  const writes=[]
  globalThis.fetch=async (input,init)=>{
   const req=new Request(input,init),url=new URL(req.url)
   assert.equal(url.origin,db.origin)
   assert.equal(req.headers.get('authorization'),'Bearer '+token)
   if(url.pathname==='/auth/v1/user')return Response.json(user)
   if(url.pathname.endsWith('/upt_current_session_context'))return Response.json([
    {id:actor,role:'admin',effective_role:'admin',approved:true,account_blocked:false,is_owner:false},
   ])
   if(url.pathname.endsWith('/upt_is_admin'))return Response.json(true)
   assert.equal(url.pathname,'/rest/v1/rpc/'+rpc)
   assert.equal(req.method,'POST')
   writes.push(await req.json())
   return Response.json(receipt,{status:mode==='rejected'?400:200})
  }
  const id='lib/actions/events.ts#'+command+'EventWithState'
  const fd=new FormData(),body=new FormData()
  fd.set('event_id',event)
  if(reason)fd.set('reason',' '+reason+' ')
  if(force)fd.set('force','on')
  if(invalid){
   const [control,kind]=mode.split(':')
   if(kind==='file')fd.set(control,new File(['fixture'],'draft.txt'))
   else{
    if(!fd.has(control))fd.set(control,control==='force'?'on':'First explanation')
    fd.append(control,control==='event_id'?other:control==='force'?'off':'Conflicting explanation')
   }
  }
  body.set('_id',id);body.set('_args',JSON.stringify(encode([{error:null},fd],body)))
  const res=await app.request(new Request(MAIN_ORIGIN+'/api/migration/actions',{method:'POST',
   headers:{Cookie:cookie+'; uptilldawn-language=en',Origin:MAIN_ORIGIN,'Sec-Fetch-Site':'same-origin','X-UpTillDawn-Action-Hint':id},body}),{},env)
  const result=await res.json(),value=decode(result.value,new FormData())
  assert.equal(res.status,200,command+' '+JSON.stringify(result))
  assert.equal(result.refresh,mode==='saved')
  assert.equal(result.redirect,undefined)
  assert.deepEqual(writes,invalid?[]:[{p_event:event,...(reason?{p_reason:reason}:{})}])
  if(mode==='saved')assert.deepEqual(value,{error:null})
  else if(mode==='unconfirmed'){
   assert.equal(value.unconfirmed,true)
   assert.match(value.error,/event list/)
  }else{
   assert.equal(value.unconfirmed,undefined)
   assert.match(value.error,/Evenement (archiveren|herstellen) mislukt/)
  }
 }
})

test('Main event task editing and assignment reconcile recovered writes only against the exact task',async t=>{
 const oldFetch=globalThis.fetch
 t.after(()=>{globalThis.fetch=oldFetch})
 const assignment=key(9)
 for(const edit of [false,true])for(const [mode,status] of [
  ['direct',200],['recovered',200],['different',409],['unavailable',409],['rejected',422],
  ...(edit?['task_id','title','description']:['task_id','user_id','operation']).flatMap(control=>[[control+':duplicate',422],[control+':file',422]]),
 ]){
  const invalid=mode.includes(':')
  const calls=[]
  const id='app/(app)/admin/management/event-tasks/page.tsx#'+(edit?'editEventTask':'updateAssignment')
  globalThis.fetch=async (input,init)=>{
   const req=new Request(input,init),url=new URL(req.url)
   assert.equal(url.origin,db.origin)
   assert.equal(req.headers.get('authorization'),'Bearer '+token)
   if(url.pathname==='/auth/v1/user')return Response.json(user)
   if(url.pathname.endsWith('/upt_current_session_context'))return Response.json([
    {id:actor,role:'admin',effective_role:'admin',approved:true,account_blocked:false,is_owner:false},
   ])
   if(url.pathname.endsWith('/upt_is_admin'))return Response.json(true)
   const name=url.pathname.split('/').at(-1)
   calls.push(name)
   if(req.method==='POST'){
    assert.equal(name,edit?'upt_admin_update_event_task':'upt_assign_task')
    assert.deepEqual(await req.json(),edit?{p_task:workplace,p_title:'Prepare signs',p_description:'Stage entrance'}:{p_task:workplace,p_user:other})
    if(mode==='direct')return Response.json(edit?workplace:assignment)
    if(mode==='rejected')return Response.json({code:'23514'},{status:400})
    return Response.json(null)
   }
   assert.equal(req.method,'GET')
   if(name==='tasks'){
    assert.equal(url.searchParams.get('id'),'eq.'+workplace)
    if(!edit)return Response.json([{id:workplace,event_id:event}])
    return Response.json(mode==='unavailable'?[]:[{id:workplace,event_id:event,title:'Prepare signs',
     description:mode==='different'?'Different station':'Stage entrance'}])
   }
   assert.equal(name,'task_assignments')
   assert.equal(url.searchParams.get('task_id'),'eq.'+workplace)
   assert.equal(url.searchParams.get('user_id'),'eq.'+other)
   return Response.json(mode==='unavailable'?[]:[{id:assignment,task_id:workplace,user_id:mode==='different'?actor:other}])
  }
  const fd=new FormData(),body=new FormData()
  for(const [k,v] of Object.entries(edit?{task_id:workplace,title:' Prepare signs ',description:'Stage entrance'}:
   {task_id:workplace,user_id:other,operation:'add'}))fd.set(k,v)
  if(invalid){
   const [control,kind]=mode.split(':')
   if(kind==='file')fd.set(control,new File(['fixture'],'draft.txt'))
   else fd.append(control,control.endsWith('_id')?event:'Conflicting field')
  }
  body.set('_id',id);body.set('_args',JSON.stringify(encode([fd],body)))
  const res=await app.request(new Request(MAIN_ORIGIN+'/api/migration/actions',{method:'POST',
   headers:{Cookie:cookie,Origin:MAIN_ORIGIN,'Sec-Fetch-Site':'same-origin','X-UpTillDawn-Action-Hint':id},body}),{},env)
  const result=await res.json()
  assert.equal(res.status,status,mode+' '+JSON.stringify(result))
  assert.equal(result.redirect,undefined)
  assert.equal(result.refresh===true,status===200)
  if(status===409)assert.equal(result.code,'task_save_unconfirmed')
  if(status===200)assert.deepEqual(decode(result.value,new FormData()),{saved:true})
  const recovered=mode!=='direct'&&mode!=='rejected'
  assert.deepEqual(calls,invalid?[]:edit?['upt_admin_update_event_task',...(recovered?['tasks']:[])]:
   ['tasks','upt_assign_task',...(recovered?['task_assignments']:[])])
 }
})

test('Main signed view registry restores ordinary portal choice and keeps malformed view requests isolated',async t=>{
 const oldFetch=globalThis.fetch
 t.after(()=>{globalThis.fetch=oldFetch})
 const reads=[]
 globalThis.fetch=async (input,init)=>{
  const req=new Request(input,init),url=new URL(req.url)
  assert.equal(url.origin,db.origin)
  assert.equal(req.headers.get('authorization'),'Bearer '+token)
  reads.push(url.pathname)
  if(url.pathname==='/auth/v1/user')return Response.json(user)
  assert.equal(url.pathname,'/rest/v1/rpc/upt_current_session_context')
  return Response.json([{id:actor,role:'admin',effective_role:'admin',approved:true,account_blocked:false,is_owner:false}])
 }
 for(const [stored,body,status,expected] of [
  ['events',{id:'portal-preference',args:[]},200,'events'],
  ['promotion',{id:'portal-preference',args:[]},200,'promotion'],
  ['administration',{id:'portal-preference',args:[]},200,'administration'],
  ['retired',{id:'portal-preference',args:[]},200,null],
  [null,{id:'portal-preference',args:[]},200,null],
  ['events',{id:'retired-view',args:[]},404,null],
  ['events',{id:'portal-preference'},400,null],
  ['events',{id:'portal-preference',args:{}},400,null],
  ['events',[],400,null],
 ]){
  reads.length=0
  const headers={Cookie:cookie+(stored?'; uptilldawn-last-portal='+stored:''),Origin:MAIN_ORIGIN,
   'Sec-Fetch-Site':'same-origin','Content-Type':'application/json'}
  const res=await app.request(new Request(MAIN_ORIGIN+'/api/migration/view-data',{method:'POST',
   headers,body:JSON.stringify(body)}),{},env)
  assert.equal(res.status,status,JSON.stringify(body))
  assert.equal(res.headers.get('cache-control'),'private, no-store')
  assert.deepEqual(await res.json(),status===200?{value:{lastPortal:expected}}:{error:'view_data_unavailable'})
  assert.deepEqual(reads,['/rest/v1/rpc/upt_current_session_context'])
 }
})

test('Main ticketing settings keep independent local choice reads across an incomplete catalogue and retry',async t=>{
 const oldFetch=globalThis.fetch
 t.after(()=>{globalThis.fetch=oldFetch})
 for(const mode of ['unavailable','incomplete','confirmed-empty','confirmed']){
  const reads=[]
  globalThis.fetch=async (input,init)=>{
   const req=new Request(input,init),url=new URL(req.url)
   assert.equal(url.origin,db.origin)
   assert.equal(req.headers.get('authorization'),'Bearer '+token)
   const name=url.pathname.split('/').at(-1)
   reads.push(name)
   if(name==='upt_current_session_context')return Response.json([
    {id:actor,role:'admin',effective_role:'admin',approved:true,account_blocked:false,is_owner:false},
   ])
   if(name==='upt_can_manage_integrations')return Response.json(true)
   if(name==='upt_integration_credentials'){
    assert.deepEqual(await req.json(),{p_action:'list',p_provider:null,p_ciphertext:null})
    return Response.json([{provider:'sumup',updated_at:'2026-12-19T13:00:00Z'}])
   }
   assert.equal(name,'events')
   assert.equal(req.method,'GET')
   assert.equal(url.searchParams.get('select'),'id,name')
   assert.match(req.headers.get('prefer'),/count=exact/)
   assert.match(url.searchParams.get('order'),/start_at\.desc\.nullslast,id\.asc/)
   if(mode==='unavailable')return Response.json({code:'57014'},{status:400})
   if(mode==='confirmed-empty')return Response.json([],{headers:{'content-range':'*/0'}})
   return Response.json([{id:event,name:'Fixture event'}],{headers:{'content-range':mode==='incomplete'?'0-0/2':'0-0/1'}})
  }
  const res=await app.request(new Request(MAIN_ORIGIN+'/api/migration/view-data',{method:'POST',
   headers:{Cookie:cookie,Origin:MAIN_ORIGIN,'Sec-Fetch-Site':'same-origin','Content-Type':'application/json'},
   body:JSON.stringify({id:'external-services-view',args:[[{id:'weeztix'},{id:'sumup'}]]})}),{},env)
  assert.equal(res.status,200,mode)
  assert.equal(res.headers.get('cache-control'),'private, no-store')
  const {value}=await res.json()
  assert.deepEqual(value.lookup,{available:true,rows:[{provider:'sumup'}]})
  assert.deepEqual(value.events,mode==='confirmed'?{data:[{id:event,name:'Fixture event'}],error:null}:
   mode==='confirmed-empty'?{data:[],error:null}:{data:null,error:true})
  assert.equal(value.weeztixReady,false)
  assert.deepEqual(value.oauthReady,{sumup:false,peppol:false})
  assert.deepEqual(reads.slice(0,2),['upt_current_session_context','upt_can_manage_integrations'])
  assert.deepEqual(reads.slice(2).sort(),['events','upt_integration_credentials'])
 }
})

test('Main routes checklist lifecycle and inventory settlement to exact receipts without confusing missing or rejected saves',async t=>{
 const oldFetch=globalThis.fetch
 t.after(()=>{globalThis.fetch=oldFetch})
 const src='lib/actions/uptilldawn.ts#'
 const cases=[
  ['closeOperationalChecklist','upt_close_operational_checklist',{checklist_id:workplace},{p_checklist:workplace},null,'checklist_lifecycle_unconfirmed','action_failed'],
  ['reopenOperationalChecklist','upt_reopen_operational_checklist',{checklist_id:workplace},{p_checklist:workplace},null,'checklist_lifecycle_unconfirmed','action_failed'],
  ['addOperationalChecklistItem','upt_add_operational_checklist_item',{checklist_id:workplace,label:' Fixture radio ',required:'on'},
   {p_checklist:workplace,p_label:'Fixture radio',p_required:true,p_requires_photo:false},other,'checklist_creation_unconfirmed','action_failed'],
  ['requestInventorySettlement','upt_request_inventory_settlement',{issue_id:workplace,condition:'missing',quantity:'2',notes:' Missing cables '},
   {p_issue:workplace,p_condition:'missing',p_quantity:2,p_notes:'Missing cables'},other,'inventory_write_unconfirmed','action_failed'],
  ['decideInventorySettlement','upt_decide_inventory_settlement',{request_id:other,decision:'rejected',note:' Stock returned '},
   {p_request:other,p_decision:'rejected',p_note:'Stock returned'},null,'inventory_write_unconfirmed','inventory_decision_rejected'],
  ['cancelInventorySettlement','upt_cancel_inventory_settlement',{request_id:other},
   {p_request:other},null,'inventory_write_unconfirmed','action_failed'],
 ]
 for(const [action,target,fields,args,ack,unknown,rejected] of cases){
  const lifecycle=target==='upt_close_operational_checklist'||target==='upt_reopen_operational_checklist'
  for(const [mode,status] of [['saved',200],['unconfirmed',409],['rejected',422],
   ...(lifecycle?[['duplicate selection',422],['file instead of selection',422]]:[])]){
   const invalid=mode==='duplicate selection'||mode==='file instead of selection'
   const writes=[]
   globalThis.fetch=async (input,init)=>{
    const req=new Request(input,init),url=new URL(req.url)
    assert.equal(url.origin,db.origin)
    assert.equal(req.headers.get('authorization'),'Bearer '+token)
    const name=url.pathname.split('/').at(-1)
    if(url.pathname==='/auth/v1/user')return Response.json(user)
    if(name==='upt_current_session_context')return Response.json([
     {id:actor,role:'admin',effective_role:'admin',approved:true,account_blocked:false,is_owner:false},
    ])
    if(name==='upt_current_profile')return Response.json([{approved:true,account_blocked:false,role:'admin'}])
    if(name==='upt_current_effective_role')return Response.json('admin')
    assert.equal(name,target)
    assert.equal(req.method,'POST')
    writes.push(await req.json())
    if(mode==='rejected')return Response.json({code:'23514'},{status:400})
    return Response.json(mode==='unconfirmed'?{unconfirmed:true}:ack)
   }
   const form=new FormData(),body=new FormData(),id=src+action
   for(const [key,value] of Object.entries(fields))form.set(key,value)
   if(mode==='duplicate selection')form.append('checklist_id',other)
   if(mode==='file instead of selection')form.set('checklist_id',new File(['fixture'],'draft.txt'))
   body.set('_id',id);body.set('_args',JSON.stringify(encode([form],body)))
   const res=await app.request(new Request(MAIN_ORIGIN+'/api/migration/actions',{method:'POST',
    headers:{Cookie:cookie+'; uptilldawn-language=en',Origin:MAIN_ORIGIN,'Sec-Fetch-Site':'same-origin','X-UpTillDawn-Action-Hint':id},body}),{},env)
   const result=await res.json(),label=action+': '+mode+' '+JSON.stringify(result)
   assert.equal(res.status,status,label)
   assert.equal(result.refresh===true,status===200,label)
   assert.equal(result.redirect,undefined)
   assert.deepEqual(writes,invalid?[]:[args],label)
   if(mode==='unconfirmed')assert.equal(result.code,unknown,label)
   if(status===422)assert.equal(result.code,rejected,label)
  }
 }
})

test('Main roster proposal controls require one clear selection and refresh only on confirmed transitions',async t=>{
 const oldFetch=globalThis.fetch
 t.after(()=>{globalThis.fetch=oldFetch})
 const src='app/(app)/portals/administration/rosters/page.tsx#'
 const cases=[
  ['createProposal','upt_admin_roster_create',{event,title:' Fixture staffing ',details:'Fixture handover',
   start:'2026-12-19T20:00',end:'2026-12-19T21:00'},
   {p_event:event,p_title:'Fixture staffing',p_details:'Fixture handover',p_start:'2026-12-19T19:00:00.000Z',p_end:'2026-12-19T20:00:00.000Z'},workplace],
  ['shiftAction','upt_admin_roster_target',{id:workplace,action:'target',shift:other},{p_id:workplace,p_shift:other},null],
  ['shiftAction','upt_admin_roster_apply',{id:workplace,action:'apply'},{p_id:workplace},null],
  ['planNewShift','upt_admin_roster_plan_new',{id:workplace,workplace:event,staff:other,role:' Fixture setup ',kind:'setup',overlap:'on'},
   {p_id:workplace,p_workplace:event,p_user:other,p_role_name:'Fixture setup',p_shift_kind:'setup',p_overlap_allowed:true},null],
  ['planNewShift','upt_admin_roster_plan_new',{id:workplace,workplace:event,staff:other,role:' Fixture breakdown ',kind:'breakdown',overlap:'off'},
   {p_id:workplace,p_workplace:event,p_user:other,p_role_name:'Fixture breakdown',p_shift_kind:'breakdown',p_overlap_allowed:false},null],
  ['changeStatus','upt_admin_roster_submit',{id:workplace,action:'submit'},{p_id:workplace},null],
  ['changeStatus','upt_admin_roster_review',{id:workplace,action:'reject',note:' Fixture overlap '},
   {p_id:workplace,p_approve:false,p_note:'Fixture overlap'},null],
 ]
 for(const [command,target,fields,args,ack] of cases){
  for(const [mode,status,ambiguousField] of [['saved',200],['unconfirmed',409],['rejected',422],
   ...Object.keys(fields).flatMap(field=>[['duplicate',422,field],['file',422,field]]),
   ...(target==='upt_admin_roster_review'?[['review unavailable',503],['already reviewed',422]]:[]),
   ...(target==='upt_admin_roster_plan_new'?[['invalid overlap',422]]:[])]){
   const invalid=mode==='duplicate'||mode==='file'||mode==='invalid overlap'
   const writes=[],review=[]
   globalThis.fetch=async (input,init)=>{
    const req=new Request(input,init),url=new URL(req.url)
    assert.equal(url.origin,db.origin)
    assert.equal(req.headers.get('authorization'),'Bearer '+token)
    const name=url.pathname.split('/').at(-1)
    if(url.pathname==='/auth/v1/user')return Response.json(user)
    if(name==='upt_current_session_context')return Response.json([
     {id:actor,role:'admin',effective_role:'admin',approved:true,account_blocked:false,is_owner:false},
    ])
    if(name==='upt_is_admin')return Response.json(true)
    if(name==='admin_roster_proposals'){
     assert.equal(req.method,'GET')
     assert.equal(url.searchParams.get('id'),'eq.'+workplace)
     assert.equal(url.searchParams.get('select'),'id,created_by,status')
     review.push(name)
     if(mode==='review unavailable')return Response.json({code:'57014'},{status:400})
     return Response.json([{id:workplace,created_by:other,status:mode==='already reviewed'?'approved':'submitted'}])
    }
    assert.equal(name,target)
    assert.equal(req.method,'POST')
    writes.push(await req.json())
    if(mode==='rejected')return Response.json({code:'23514'},{status:400})
    return Response.json(mode==='unconfirmed'?{unknown:true}:ack)
   }
   const form=new FormData(),body=new FormData(),id=src+command
   for(const [key,value] of Object.entries(fields))form.set(key,value)
   if(mode==='duplicate')form.append(ambiguousField,'Conflicting choice')
   if(mode==='file')form.set(ambiguousField,new File(['fixture'],'draft.txt'))
   if(mode==='invalid overlap')form.set('overlap','unexpected')
   body.set('_id',id);body.set('_args',JSON.stringify(encode([form],body)))
   const res=await app.request(new Request(MAIN_ORIGIN+'/api/migration/actions',{method:'POST',
    headers:{Cookie:cookie+'; uptilldawn-language=en',Origin:MAIN_ORIGIN,'Sec-Fetch-Site':'same-origin','X-UpTillDawn-Action-Hint':id},body}),{},env)
   const result=await res.json(),label=target+' '+mode+' '+(ambiguousField??'')+' '+JSON.stringify(result)
   assert.equal(res.status,status,label)
   assert.equal(result.refresh===true,status===200,label)
   assert.equal(result.redirect,undefined)
   assert.deepEqual(writes,invalid||mode==='review unavailable'||mode==='already reviewed'?[]:[args],label)
   assert.equal(review.length,target==='upt_admin_roster_review'&&!invalid?1:0,label)
   if(status!==200)assert.equal(result.code,status===409?'roster_action_unconfirmed':status===503?'roster_review_unavailable':'action_failed',label)
  }
 }
})

test('Main finance draft payment terms use exact current document and contact, keeping same-portal recovery',async t=>{
 const oldFetch=globalThis.fetch
 t.after(()=>{globalThis.fetch=oldFetch})
 const contact=key(24),issue='2028-02-28',due='2028-02-29'
 for(const adminView of [false,true])for(const updateDates of [false,true]){
  const id='app/(app)/portals/administration/finance/page.tsx#'+(updateDates?'updateInvoiceDates':'updateDraftCounterparty')
  for(const [mode,query] of [['saved',''],['unconfirmed','?draftUnconfirmed=1'],['rejected','?error=1'],
   ['closed draft','?error=1'],['wrong contact','?error=1'],['missing terms','?error=1'],['manual','']]){
   const reads=[],writes=[]
   const automatic=mode!=='manual'
   globalThis.fetch=async (input,init)=>{
    const req=new Request(input,init),url=new URL(req.url)
    assert.equal(url.origin,db.origin)
    assert.equal(req.headers.get('authorization'),'Bearer '+token)
    const name=url.pathname.split('/').at(-1)
    if(url.pathname==='/auth/v1/user')return Response.json(user)
    if(name==='upt_current_session_context')return Response.json([
     {id:actor,role:'admin',effective_role:'admin',approved:true,account_blocked:false,is_owner:false},
    ])
    if(name==='upt_is_admin')return Response.json(true)
    if(req.method==='GET'){
     reads.push(name)
     if(name==='admin_financial_documents'){
      assert.equal(url.searchParams.get('id'),'eq.'+workplace)
      return Response.json([{id:workplace,status:mode==='closed draft'?'issued':'draft',
       kind:'sales_invoice',counterparty_id:contact,issue_date:issue}])
     }
     assert.equal(name,'admin_counterparties')
     assert.equal(url.searchParams.get('id'),'eq.'+contact)
     return Response.json([{id:mode==='wrong contact'?other:contact,kind:'customer',
      payment_terms_days:mode==='missing terms'?null:1}])
    }
    assert.equal(req.method,'PATCH')
    assert.equal(name,'admin_financial_documents')
    assert.equal(url.searchParams.get('id'),'eq.'+workplace)
    assert.equal(url.searchParams.get('status'),'eq.draft')
    assert.equal(url.searchParams.get('select'),'id')
    assert.equal(url.searchParams.get('kind'),automatic?'eq.sales_invoice':null)
    assert.equal(url.searchParams.get('issue_date'),automatic&&!updateDates?'eq.'+issue:null)
    assert.equal(url.searchParams.get('counterparty_id'),automatic&&updateDates?'eq.'+contact:null)
    writes.push(await req.json())
    if(mode==='rejected')return Response.json({code:'23514'},{status:400})
    return Response.json(mode==='unconfirmed'?[]:[{id:workplace}])
   }
   const fd=new FormData(),body=new FormData()
   fd.set('document_id',workplace)
   if(updateDates){fd.set('issue_date',issue);fd.set('due_date',automatic?'':'2028-03-02')}
   else fd.set('counterparty_id',automatic?contact:'')
   if(automatic)fd.set('use_payment_terms','on')
   if(adminView)fd.set('admin_finance_workspace','admin')
   body.set('_id',id);body.set('_args',JSON.stringify(encode([fd],body)))
   const res=await app.request(new Request(MAIN_ORIGIN+'/api/migration/actions',{method:'POST',
    headers:{Cookie:cookie,Origin:MAIN_ORIGIN,'Sec-Fetch-Site':'same-origin','X-UpTillDawn-Action-Hint':id},body}),{},env)
   const result=await res.json(),label=mode+' '+id+' '+JSON.stringify(result)
   assert.equal(res.status,200,label)
   assert.equal(result.redirect,(adminView?'/admin/management/finance':'/portals/administration/finance')+query,label)
   assert.deepEqual(reads,mode==='manual'?(updateDates?[]:['admin_financial_documents']):
    ['admin_financial_documents',...(mode==='closed draft'?[]:['admin_counterparties'])],label)
   const expectedWrite=['saved','unconfirmed','rejected','manual'].includes(mode)
   assert.deepEqual(writes,expectedWrite?[updateDates?{issue_date:issue,due_date:automatic?due:'2028-03-02'}:
    automatic?{counterparty_id:contact,due_date:due}:{counterparty_id:null}]:[],label)
  }
 }
})

test('Main handover and emergency records keep actual roles, exact receipts and localized recovery',async t=>{
 const oldFetch=globalThis.fetch
 t.after(()=>{globalThis.fetch=oldFetch})
 const src='lib/actions/uptilldawn.ts#'
 const cases=[
  ['saveShiftHandover','upt_save_shift_handover','responsible_lead',
   {event_id:event,workplace_id:workplace,incoming_user_id:other,mark_ready:'true',equipment_notes:' Radio returned ',notes:' Check spare battery '},
   {p_event:event,p_workplace:workplace,p_incoming:other,p_equipment_notes:'Radio returned',p_notes:'Check spare battery',p_mark_ready:true},
   other,'handover_write_unconfirmed','action_failed','workplace_id'],
  ['acceptShiftHandover','upt_accept_shift_handover','responsible_lead',
   {handover_id:other},{p_handover:other},null,'handover_write_unconfirmed','action_failed','handover_id'],
  ['updateEventEmergencyInformation','upt_upsert_event_emergency_information','admin',
   {event_id:event,emergency_number:' 112 ',first_aid_contact:' Crew ',security_contact:' Security ',assembly_point:' Entrance ',procedure:' Follow staff directions '},
   {p_event:event,p_emergency_number:'112',p_first_aid_contact:'Crew',p_security_contact:'Security',p_assembly_point:'Entrance',p_procedure:'Follow staff directions'},
   null,'emergency_save_unconfirmed','emergency_save_rejected','event_id'],
 ]
 for(const [command,target,role,fields,args,ack,unknown,rejected,ambiguousField] of cases){
  const copyByLocale={
   en:command==='updateEventEmergencyInformation'?/emergency/i:/shift handover/i,
   nl:command==='updateEventEmergencyInformation'?/noodinformatie/i:/shiftoverdracht/i,
   fr:command==='updateEventEmergencyInformation'?/urgence/i:/passation de service/i,
   de:command==='updateEventEmergencyInformation'?/notfall/i:/schichtübergabe/i,
  }
  for(const [mode,status,locale] of [
   ['saved',200,'en'],['rejected',422,'en'],['duplicate selection',422,'en'],['incomplete input',422,'en'],
   ...Object.keys(copyByLocale).flatMap(locale=>[['wrong receipt',409,locale],['transport interruption',409,locale]]),
  ]){
   const invalid=mode==='duplicate selection'||mode==='incomplete input'
   const writes=[]
   globalThis.fetch=async (input,init)=>{
    const req=new Request(input,init),url=new URL(req.url)
    assert.equal(url.origin,db.origin)
    assert.equal(req.headers.get('authorization'),'Bearer '+token)
    const name=url.pathname.split('/').at(-1)
    if(url.pathname==='/auth/v1/user')return Response.json(user)
    if(name==='upt_current_session_context')return Response.json([
     {id:actor,role,effective_role:role,approved:true,account_blocked:false,is_owner:false},
    ])
    if(name==='upt_is_approved'||name==='upt_is_admin')return Response.json(true)
    if(name==='upt_current_profile')return Response.json([{approved:true,account_blocked:false,role}])
    if(name==='upt_current_effective_role')return Response.json(role)
    assert.equal(name,target)
    assert.equal(req.method,'POST')
    writes.push(await req.json())
    if(mode==='transport interruption')throw new TypeError('Fixture lost the database reply')
    if(mode==='rejected')return Response.json({code:'23514'},{status:400})
    return Response.json(mode==='wrong receipt'?{unknown:true}:ack)
   }
   const form=new FormData(),body=new FormData(),id=src+command
   for(const [key,value] of Object.entries(fields))form.set(key,value)
   if(mode==='duplicate selection')form.append(ambiguousField,actor)
   if(mode==='incomplete input')form.delete(ambiguousField)
   body.set('_id',id);body.set('_args',JSON.stringify(encode([form],body)))
   const res=await app.request(new Request(MAIN_ORIGIN+'/api/migration/actions',{method:'POST',
    headers:{Cookie:cookie+'; uptilldawn-language='+locale,Origin:MAIN_ORIGIN,'Sec-Fetch-Site':'same-origin','X-UpTillDawn-Action-Hint':id},body}),{},env)
   const result=await res.json(),label=target+' '+mode+' '+locale+' '+JSON.stringify(result)
   assert.equal(res.status,status,label)
   assert.equal(result.refresh===true,status===200,label)
   assert.equal(result.redirect,undefined)
   assert.equal(res.headers.get('cache-control'),'private, no-store')
   assert.deepEqual(writes,invalid?[]:[args],label)
   if(status!==200)assert.equal(result.code,status===409?unknown:invalid?'action_failed':rejected,label)
   if(status===409)assert.match(result.error,copyByLocale[locale],label)
  }
 }
})

test('Main publishes scoped training articles and QR references only after exact local confirmation',async t=>{
 const oldFetch=globalThis.fetch
 t.after(()=>{globalThis.fetch=oldFetch})
 for(const qr of [false,true]){
  const id='lib/actions/platform.ts#'+(qr?'createQrResource':'createKnowledgeArticle')
  for(const [mode,status] of [
   ['selected',200],['inferred event',200],['general',200],['wrong event',422],['workplace missing',422],
   ['workplace unavailable',422],['write rejected',422],['write ambiguous',409],['invalid input',422],
  ]){
   const reads=[],writes=[]
   const hasWorkplace=mode!=='general'
   const selectedEvent=!['inferred event','general'].includes(mode)
   const scopeRejection=['wrong event','workplace missing','workplace unavailable'].includes(mode)
   globalThis.fetch=async (input,init)=>{
    const req=new Request(input,init),url=new URL(req.url)
    assert.equal(url.origin,db.origin)
    assert.equal(req.headers.get('authorization'),'Bearer '+token)
    const name=url.pathname.split('/').at(-1)
    if(url.pathname==='/auth/v1/user')return Response.json(user)
    if(name==='upt_current_session_context')return Response.json([
     {id:actor,role:'admin',effective_role:'admin',approved:true,account_blocked:false,is_owner:false},
    ])
    if(name==='upt_is_admin')return Response.json(true)
    if(req.method==='GET'){
     assert.equal(name,'workplaces')
     assert.equal(url.searchParams.get('id'),'eq.'+workplace)
     assert.equal(url.searchParams.get('select'),'id,event_id')
     reads.push(name)
     if(mode==='workplace unavailable')return Response.json({code:'57014'},{status:400})
     return Response.json(mode==='workplace missing'?[]:[{id:workplace,event_id:mode==='wrong event'?other:event}])
    }
    assert.equal(req.method,'POST')
    assert.equal(name,qr?'upt_create_qr_resource':'knowledge_articles')
    const row=await req.json()
    writes.push(row)
    if(mode==='write rejected')return Response.json({code:'23514'},{status:400})
    if(qr)return Response.json(mode==='write ambiguous'?'not yet confirmed':'0123456789abcdefabcd')
    assert.equal(url.searchParams.get('select'),'id')
    return Response.json({id:mode==='write ambiguous'?other:row.id})
   }
   const form=new FormData(),body=new FormData()
   form.set('title',mode==='invalid input'?' ':' Fixture opening instructions ')
   if(qr){form.set('resource_type','knowledge');form.set('route','/knowledge')}
   else{form.set('body',' Ask the shift lead for keys ');form.set('category',' Operations ');form.set('offline_critical','on')}
   if(hasWorkplace)form.set('workplace_id',workplace)
   if(selectedEvent)form.set('event_id',event)
   body.set('_id',id);body.set('_args',JSON.stringify(encode([form],body)))
   const res=await app.request(new Request(MAIN_ORIGIN+'/api/migration/actions',{method:'POST',
    headers:{Cookie:cookie+'; uptilldawn-language=en',Origin:MAIN_ORIGIN,'Sec-Fetch-Site':'same-origin','X-UpTillDawn-Action-Hint':id},body}),{},env)
   const result=await res.json(),label=mode+' '+id+' '+JSON.stringify(result)
   assert.equal(res.status,status,label)
   assert.equal(result.refresh===true,status===200,label)
   assert.equal(result.redirect,undefined)
   assert.deepEqual(reads,hasWorkplace&&mode!=='invalid input'?['workplaces']:[],label)
   const eventId=mode==='general'?null:event
   if(scopeRejection||mode==='invalid input')assert.deepEqual(writes,[],label)
   else if(qr)assert.deepEqual(writes,[{p_event:eventId,p_workplace:hasWorkplace?workplace:null,p_resource_type:'knowledge',
    p_resource_id:null,p_title:'Fixture opening instructions',p_route:'/knowledge'}],label)
   else{
    assert.equal(writes.length,1,label)
    const [{id:created,...row}]=writes
    assert.match(created,/^[a-f0-9-]{36}$/)
    assert.deepEqual(row,{event_id:eventId,workplace_id:hasWorkplace?workplace:null,title:'Fixture opening instructions',
     body:'Ask the shift lead for keys',category:'Operations',offline_critical:true,is_published:true,created_by:actor},label)
   }
   if(status===409)assert.equal(result.code,qr?'qr_registration_unknown':'platform_operation_unknown',label)
   if(status===422)assert.equal(result.code,qr?(mode==='workplace unavailable'?'qr_registration_read':'qr_registration_rejected'):'platform_operation_rejected',label)
  }
 }
})

test('Main local CSV imports distinguish confirmed rejection from an interrupted commit reply without replay',async t=>{
 const oldFetch=globalThis.fetch
 t.after(()=>{globalThis.fetch=oldFetch})
 const importId=key(32)
 for(const invoice of [false,true]){
  const path=invoice?'/api/administration/finance/invoice-lines/import':'/api/administration/ticketing/import'
  const rpc=invoice?'upt_admin_import_invoice_lines_csv':'upt_import_ticket_sales'
  const receipt=invoice?{documentId:workplace,inserted:1,skipped:0}:{id:importId,inserted:1,skipped:0,replayed:false}
  for(const [mode,code,status,error] of [
   ['saved',null,200,null],['replay',null,200,null],['invalid counts',null,503,'invalid_import_result'],
   ['business rejected',invoice?'22023':'P0001',422,'import_rejected'],
   ['conflict','23505',409,invoice?'conflicting_import':'conflicting_sale'],
   ['permission','42501',403,invoice?'access_denied':'import_rejected'],
   ['unavailable','57014',503,'invalid_import_result'],
   ['DB interrupted','08006',503,'invalid_import_result'],
   ['network reply lost',null,503,'invalid_import_result'],
   ['invalid rows',null,422,invoice?'invalid_invoice_lines':'invalid_rows'],
  ]){
   const writes=[]
   globalThis.fetch=async (input,init)=>{
    const req=new Request(input,init),url=new URL(req.url)
    assert.equal(url.origin,db.origin)
    assert.equal(req.headers.get('authorization'),'Bearer '+token)
    const name=url.pathname.split('/').at(-1)
    if(name==='upt_current_session_context')return Response.json([
     {id:actor,role:'admin',effective_role:'admin',approved:true,account_blocked:false,is_owner:false},
    ])
    if(name==='upt_can_manage_administration')return Response.json(true)
    assert.equal(name,rpc)
    assert.equal(req.method,'POST')
    writes.push(await req.json())
    if(mode==='network reply lost')throw new TypeError('Fixture lost the import response')
    if(code)return Response.json({code},{status:400})
    if(mode==='invalid counts')return Response.json({...receipt,inserted:0})
    return Response.json(mode==='replay'?{...receipt,inserted:0,skipped:1,...(invoice?{}:{replayed:true})}:receipt)
   }
   const form=new FormData()
   const csv=invoice?'description,quantity,unit_price,vat_rate\nFixture workshop hire,'+(mode==='invalid rows'?'0':'1')+',20.00,21':
    'external_id,event_id,quantity,gross_amount,currency,sold_at\nfixture-sale,'+event+','+
    (mode==='invalid rows'?'0':'2')+',15.25,EUR,2026-03-17T20:00:00+01:00'
   form.set('file',new File([csv],'fixture.csv',{type:'text/csv'}))
   if(invoice){form.set('documentId',workplace);form.set('requestId',importId)}
   else{form.set('eventId',event);form.set('source','manual')}
   const res=await app.request(new Request(MAIN_ORIGIN+path,{method:'POST',
    headers:{Cookie:cookie,Origin:MAIN_ORIGIN,'Sec-Fetch-Site':'same-origin'},body:form}),{},env)
   const result=await res.json(),label=rpc+' '+mode+' '+JSON.stringify(result)
   assert.equal(res.status,status,label)
   assert.equal(writes.length,mode==='invalid rows'?0:1,label)
   if(writes.length){
    const [{p_sha256:recordDigest,...fields}]=writes
    assert.match(recordDigest,/^[a-f0-9]{64}$/)
    assert.deepEqual(fields,invoice?{p_request:importId,p_document:workplace,p_source_name:'fixture.csv',
     p_rows:[{description:'Fixture workshop hire',quantity:'1',unitPrice:'20.00',vatRate:'21'}]}:
     {p_event:event,p_source:'manual',p_rows:[{externalId:'fixture-sale',eventId:event,quantity:2,
      grossCents:1525,currency:'EUR',soldAt:'2026-03-17T19:00:00.000Z'}]},label)
   }
   if(error)assert.equal(result.error,error,label)
   else{
    const expected=mode==='replay'?{...receipt,inserted:0,skipped:1,...(invoice?{}:{replayed:true})}:receipt
    assert.deepEqual(result,invoice?{...expected,preview:{netCents:2000,taxCents:420}}:{result:expected},label)
   }
  }
 }
})

test('Main address readiness separates short input, temporary reads and cooldown without contacting an address service',async t=>{
 const oldFetch=globalThis.fetch
 t.after(()=>{globalThis.fetch=oldFetch})
 for(const [mode,query,status,retryAfter] of [
  ['short',' X ',200,null],['empty',' ',200,null],['long','é'.repeat(201),400,null],
  ['session unavailable','Leuven',503,null],['approval unavailable','Liège',503,null],
  ['approval incomplete','Gent',503,null],['limiter unavailable','Leuven',503,null],
  ['limiter incomplete','Bruxelles',503,null],['cooldown','Leuven',429,'11'],
  ['unspecified cooldown','Gent',429,'60'],['invalid cooldown','Bruxelles',429,'60'],
  ['exact max length','a'.repeat(200),429,'11'],
 ]){
  const calls=[]
  globalThis.fetch=async (input,init)=>{
   const req=new Request(input,init),url=new URL(req.url)
   assert.equal(url.origin,db.origin,'These decisions precede any provider fetch')
   assert.equal(req.headers.get('authorization'),'Bearer '+token)
   const name=url.pathname.split('/').at(-1)
   calls.push(name)
   switch(name){
    case 'upt_current_session_context':
     if(mode==='session unavailable')return Response.json({code:'57014'},{status:400})
     return Response.json([{id:actor,role:'staff',approved:true,account_blocked:false,is_owner:false}])
    case 'upt_is_approved':
     if(mode==='approval unavailable')return Response.json({code:'57014'},{status:400})
     return Response.json(mode==='approval incomplete'?null:true)
    case 'upt_geoapify_rate_limit':
     if(mode==='limiter unavailable')return Response.json({code:'57014'},{status:400})
     if(mode==='limiter incomplete')return Response.json({retry_after:11})
     return Response.json({allowed:false,...(mode==='unspecified cooldown'?{}:{retry_after:mode==='invalid cooldown'?1.5:11})})
    default:return assert.fail('Unexpected database call '+name)
   }
  }
  const route=MAIN_ORIGIN+'/api/geocode/autocomplete?'+new URLSearchParams({q:query,lang:'fr'})
  const res=await app.request(new Request(route,{headers:{Cookie:cookie}}),{},env)
  const result=await res.json(),label=mode+' '+JSON.stringify(result)
  assert.equal(res.status,status,label)
  assert.equal(res.headers.get('retry-after'),retryAfter,label)
  assert.equal(res.headers.get('location'),null)
  assert.deepEqual(calls,['upt_current_session_context',...(mode==='session unavailable'?[]:['upt_is_approved']),
   ...(mode.startsWith('limiter')||mode.includes('cooldown')||mode==='exact max length'?['upt_geoapify_rate_limit']:[])],label)
  if(status===200)assert.deepEqual(result,{results:[]},label)
  else{
   assert.equal(result.results,undefined,label)
   assert.equal(typeof result.error,'string')
  }
 }
})

test('Main cancels superseded local address lookups during approval or cooldown reads and processes only the new request',async t=>{
 const oldFetch=globalThis.fetch
 t.after(()=>{globalThis.fetch=oldFetch})
 for(const step of ['upt_is_approved','upt_geoapify_rate_limit']){
  const started=Promise.withResolvers(),release=Promise.withResolvers(),calls=[]
  const aborter=new AbortController()
  let block=true
  globalThis.fetch=async (input,init)=>{
   const req=new Request(input,init),url=new URL(req.url)
   assert.equal(url.origin,db.origin)
   assert.equal(req.headers.get('authorization'),'Bearer '+token)
   const name=url.pathname.split('/').at(-1)
   calls.push(name)
   if(name==='upt_current_session_context')return Response.json([{id:actor,role:'staff',approved:true,account_blocked:false,is_owner:false}])
   if(block&&name===step){started.resolve(req.signal);await release.promise}
   if(name==='upt_is_approved')return Response.json(true)
   assert.equal(name,'upt_geoapify_rate_limit')
   return Response.json(block?{allowed:true}:{allowed:false,retry_after:8})
  }
  const route=MAIN_ORIGIN+'/api/geocode/autocomplete?q=Leuven'
  const pending=app.request(new Request(route,{headers:{Cookie:cookie},signal:aborter.signal}),{},env)
  try{
   const transport=await started.promise
   aborter.abort()
   const cancelled=await pending
   assert.equal(cancelled.status,503)
   assert.equal(transport.aborted,true)
   assert.deepEqual(await cancelled.json(),{error:'Locatiezoeker tijdelijk niet beschikbaar.'})
   release.resolve()
   await new Promise(resolve=>setImmediate(resolve))
   assert.deepEqual(calls,['upt_current_session_context','upt_is_approved',
    ...(step==='upt_geoapify_rate_limit'?[step]:[])])
   block=false
   const response=await app.request(new Request(route,{headers:{Cookie:cookie}}),{},env)
   assert.equal(response.status,429)
   assert.equal(response.headers.get('retry-after'),'8')
   assert.deepEqual(calls.slice(-3),['upt_current_session_context','upt_is_approved','upt_geoapify_rate_limit'])
  }finally{release.resolve()}
 }
})

test('Main responsible workplace task creation and removal stay scoped and distinguish incomplete writes',async t=>{
 const oldFetch=globalThis.fetch
 t.after(()=>{globalThis.fetch=oldFetch})
 const task=key(32),assignment=key(33)
 const cases=[
  ['createTask','saved',200],['createTask','inactive workplace',422],['createTask','other event',422],
  ['createTask','feature off',422],['createTask','member lookup unavailable',503],
  ['createTask','no longer available',422],['createTask','moved to another workplace',422],
  ['createTask','rejected',422],['createTask','unconfirmed',409],
  ['removeTaskAssignment','saved',200],['removeTaskAssignment','assignment missing',422],
  ['removeTaskAssignment','unscoped task',422],['removeTaskAssignment','scope changed',422],
  ['removeTaskAssignment','feature off',422],['removeTaskAssignment','rejected',422],['removeTaskAssignment','unconfirmed',409],
  ['removeTaskAssignment','assignment lookup unavailable',503],['removeTaskAssignment','workplace lookup unavailable',503],
  ['removeTaskAssignment','feature lookup unavailable',503],['removeTaskAssignment','stale removal form',422],
 ]
 for(const [command,mode,status] of cases){
  const creating=command==='createTask',target=creating?'upt_create_assigned_task':'upt_remove_task_assignment'
  const reads=[],writes=[]
  globalThis.fetch=async (input,init)=>{
   const req=new Request(input,init),url=new URL(req.url)
   assert.equal(url.origin,db.origin)
   assert.equal(req.headers.get('authorization'),'Bearer '+token)
   const name=url.pathname.split('/').at(-1)
   if(url.pathname==='/auth/v1/user')return Response.json(user)
   if(name==='upt_current_session_context')return Response.json([{id:actor,role:'responsible_lead',
    effective_role:'responsible_lead',approved:true,account_blocked:false,is_owner:false}])
   if(name===target){
    assert.equal(req.method,'POST')
    writes.push(await req.json())
    if(mode==='rejected')return Response.json({code:'23514'},{status:400})
    return Response.json(mode==='unconfirmed'?{unknown:true}:creating?task:null)
   }
   reads.push(name)
   const param=(name,value)=>assert.equal(url.searchParams.get(name),value)
   if(name==='upt_feature_allowed'){
    assert.deepEqual(await req.json(),{p_feature:'tasks',p_event:event,p_workplace:workplace})
    if(mode==='feature lookup unavailable')return Response.json({code:'57014'},{status:400})
    return Response.json(mode!=='feature off')
   }
   assert.equal(req.method,'GET')
   if(name==='workplaces'){
    param('id','eq.'+workplace)
    param('select','event_id,is_active')
    return Response.json({event_id:mode==='other event'?other:event,is_active:mode!=='inactive workplace'})
   }
   if(name==='task_assignments'){
    param('id','eq.'+assignment)
    param('select','id,tasks(event_id,workplace_id)')
    if(mode==='assignment missing')return Response.json([])
    if(mode==='assignment lookup unavailable')return Response.json({code:'57014'},{status:400})
    return Response.json({id:assignment,tasks:{event_id:event,workplace_id:mode==='unscoped task'?null:workplace}})
   }
   param('event_id','eq.'+event)
   if(name==='responsible_assignments'){
    param('workplace_id','eq.'+workplace)
    param('user_id','eq.'+actor)
    if(mode==='workplace lookup unavailable')return Response.json({code:'57014'},{status:400})
    return Response.json(mode==='scope changed'?[]:[{workplace_id:workplace}])
   }
   param('user_id','in.('+other+')')
   param('select','user_id')
   if(name==='event_members'){
    if(mode==='member lookup unavailable')return Response.json({code:'57014'},{status:400})
    return Response.json([{user_id:other}])
   }
   if(name==='event_availability'){
    param('response','eq.can')
    return Response.json(mode==='no longer available'?[]:[{user_id:other}])
   }
   assert.equal(name,'shifts')
   param('workplace_id','eq.'+workplace)
   param('status','neq.cancelled')
   return Response.json(mode==='moved to another workplace'?[]:[{user_id:other}])
  }
  const id='lib/actions/uptilldawn.ts#'+command,fd=new FormData(),body=new FormData()
  for(const [k,v] of Object.entries(creating?{event_id:event,workplace_id:workplace,user_id:other,
   title:' Fixture setup ',description:'Stage signs'}:{assignment_id:assignment}))fd.set(k,v)
  if(mode==='stale removal form')fd.append('assignment_id',key(34))
  body.set('_id',id);body.set('_args',JSON.stringify(encode([fd],body)))
  const response=await app.request(new Request(MAIN_ORIGIN+'/api/migration/actions',{method:'POST',
   headers:{Cookie:cookie+'; uptilldawn-language=en',Origin:MAIN_ORIGIN,'Sec-Fetch-Site':'same-origin','X-UpTillDawn-Action-Hint':id},body}),{},env)
  const result=await response.json(),label=command+' '+mode+' '+JSON.stringify(result)
  assert.equal(response.status,status,label)
  assert.equal(result.refresh===true,status===200,label)
  assert.equal(result.redirect,undefined)
  const preflight=['saved','rejected','unconfirmed'].includes(mode)
  assert.deepEqual(writes,preflight?[creating?{p_event:event,p_workplace:workplace,p_user:other,
   p_title:'Fixture setup',p_description:'Stage signs'}:{p_assignment:assignment}]:[],label)
  const expectedReads=creating?['workplaces']:mode==='stale removal form'?[]:['task_assignments']
  if(expectedReads.length>0&&!['inactive workplace','other event','assignment missing','unscoped task','assignment lookup unavailable'].includes(mode))expectedReads.push('responsible_assignments')
  if(expectedReads.length>1&&!['scope changed','workplace lookup unavailable'].includes(mode))expectedReads.push('upt_feature_allowed')
  if(!creating&&status===503){
   assert.equal(result.code,'task_removal_check_unavailable',label)
   assert.match(result.error,/No assignment was removed/,label)
  }
  if(creating&&expectedReads.length===3&&mode!=='feature off')expectedReads.push('event_members','event_availability')
  if(creating&&(preflight||mode==='moved to another workplace'))expectedReads.push('shifts')
  assert.deepEqual([...reads].sort(),expectedReads.sort(),label)
  if(status===409)assert.equal(result.code,creating?'task_save_unconfirmed':'task_removal_unconfirmed',label)
 }
})

test('Main organisation billing saves and approvals use the loaded revision and never confuse an unknown receipt with approval',async t=>{
 const oldFetch=globalThis.fetch
 t.after(()=>{globalThis.fetch=oldFetch})
 const version='2035-09-10T12:00:00.123456Z'
 const profile={singleton:true,updated_at:version,name:'Fixture organisation',street_address:'Fixture street 1',
  postal_code:'1000',city:'Fixture city',country_code:'BE',enterprise_number:'0123456749',
  vat_number:'BE0123456749',peppol_endpoint:'0208:0123456749',iban:'',tax_registration:''}
 const input={name:' Fixture organisation ',street_address:' Fixture street 1 ',postal_code:' 1000 ',
  city:' Fixture city ',country_code:' be ',enterprise_number:' 0123.456.749 ',vat_number:' be 0123.456.749 ',
  peppol_endpoint:' 0208:0123456749 ',iban:' ',tax_registration:' '}
 for(const adminView of [false,true])for(const approving of [false,true]){
  const id='components/administration/billing-profile.tsx#'+(approving?'approve':'save')
  const workspace=adminView?'/admin/management/finance/billing':'/portals/administration/modules/settings'
  for(const [mode,status,outcome] of [
   ['exact',200,'refresh'],['stale revision',200,'rejected'],['read unavailable',409,'unknown'],
   ['missing receipt',409,'unknown'],['different singleton',409,'unknown'],['stored rejection',200,'rejected'],
   ...(approving?[['no record',200,'rejected'],['incomplete profile',200,'rejected']]:
    [['first creation',200,'refresh'],['invalid form',200,'rejected']]),
  ]){
   const reads=[],writes=[]
   globalThis.fetch=async (input,init)=>{
    const req=new Request(input,init),url=new URL(req.url)
    assert.equal(url.origin,db.origin)
    assert.equal(req.headers.get('authorization'),'Bearer '+token)
    const name=url.pathname.split('/').at(-1)
    if(url.pathname==='/auth/v1/user')return Response.json(user)
    if(name==='upt_current_session_context')return Response.json([{id:actor,role:'admin',effective_role:'admin',
     approved:true,account_blocked:false,is_owner:false}])
    if(name==='upt_is_admin')return Response.json(true)
    assert.equal(name,'admin_billing_profile')
    if(req.method==='GET'){
     assert.equal(url.searchParams.get('select'),approving?'*':'singleton,updated_at')
     assert.equal(url.searchParams.get('singleton'),'eq.true')
     reads.push(name)
     if(mode==='read unavailable')return Response.json({code:'57014'},{status:400})
     if(mode==='first creation'||mode==='no record')return Response.json([])
     const read=approving?(mode==='incomplete profile'?{...profile,peppol_endpoint:''}:profile):
      {singleton:true,updated_at:version}
     return Response.json([read])
    }
    const creating=mode==='first creation',row=await req.json()
    writes.push(row)
    assert.equal(req.method,creating?'POST':'PATCH')
    assert.equal(url.searchParams.get('singleton'),creating?null:'eq.true')
    assert.equal(url.searchParams.get('updated_at'),creating?null:'eq.'+version)
    assert.equal(url.searchParams.get('select'),'singleton')
    if(mode==='stored rejection')return Response.json({code:'23514'},{status:400})
    return Response.json(mode==='missing receipt'?[]:[{singleton:mode!=='different singleton'}])
   }
   const fd=new FormData(),body=new FormData()
   fd.set('version',mode==='first creation'?'':mode==='stale revision'?'2035-09-10T12:00:00Z':version)
   if(adminView)fd.set('admin_finance_workspace','admin')
   if(!approving)for(const [k,v] of Object.entries(input))fd.set(k,mode==='invalid form'&&k==='city'?'Old city\nOther city':v)
   body.set('_id',id);body.set('_args',JSON.stringify(encode([fd],body)))
   const res=await app.request(new Request(MAIN_ORIGIN+'/api/migration/actions',{method:'POST',
    headers:{Cookie:cookie,Origin:MAIN_ORIGIN,'Sec-Fetch-Site':'same-origin','X-UpTillDawn-Action-Hint':id},body}),{},env)
   const result=await res.json(),label=mode+' '+id+' '+JSON.stringify(result)
   assert.equal(res.status,status,label)
   assert.equal(result.redirect,outcome==='rejected'?workspace+'?billing=error':undefined,label)
   assert.equal(result.refresh===true,outcome==='refresh',label)
   assert.deepEqual(reads,mode==='invalid form'?[]:['admin_billing_profile'],label)
   if(['exact','missing receipt','different singleton','stored rejection','first creation'].includes(mode)){
    assert.equal(writes.length,1,label)
    if(approving){
     assert.deepEqual(Object.keys(writes[0]),['approved_by','approved_at'])
     assert.equal(writes[0].approved_by,actor)
     assert.ok(Number.isFinite(Date.parse(writes[0].approved_at)))
    }else{
     const fields=Object.fromEntries(Object.entries(profile).filter(([key])=>key!=="singleton"&&key!=="updated_at"))
     assert.deepEqual(writes[0],{...fields,...(mode==='first creation'?{singleton:true}:{})},label)
    }
   }else assert.deepEqual(writes,[],label)
   if(outcome==='unknown')assert.equal(result.code,'platform_operation_unknown',label)
  }
 }
})

test('Main manual Driver booking confirms the exact trip and keeps uncertain transport reports recoverable',async t=>{
 const oldFetch=globalThis.fetch
 t.after(()=>{globalThis.fetch=oldFetch})
 const id='lib/actions/uptilldawn.ts#createDriverTransportTask',trip=key(41)
 const fields={shift_id:workplace,direction:'pickup',passenger_name:' Fixture artist ',passenger_phone:' 0000 ',
  address:' Fixture venue ',scheduled_at:'2035-09-10T20:30',manual_travel_minutes:'40',manual_route_km:'35.50'}
 for(const [mode,status,patch,ambiguousField] of [
  ['confirmed',200,{}],['confirmed lower boundary',200,{manual_travel_minutes:'1',manual_route_km:'0.01'}],
  ['confirmed upper boundary',200,{direction:'dropoff',guestlist_entry_id:other,manual_travel_minutes:'1440',manual_route_km:'2000'}],
  ['recovered exact',200,{}],['different route recovered',409,{}],['creation unconfirmed',409,{}],
  ['creation rejected',422,{}],['details rejected exact removal',422,{}],['details rejected removal not found',409,{}],
  ['details rejected other task removal',409,{}],['details rejected removal unavailable',409,{}],
  ['recovered no row',409,{}],['recovered wrong time',409,{}],['recovered invalid response',409,{}],
  ['recovered unavailable',409,{}],['confirmed winter',200,{scheduled_at:'2035-01-10T20:30'}],
  ['invalid calendar spring clock gap',422,{scheduled_at:'2035-03-25T02:30'}],
  ['invalid calendar autumn repeated hour',422,{scheduled_at:'2035-10-28T02:30'}],
  ['invalid calendar empty',422,{scheduled_at:''}],['invalid calendar spaced',422,{scheduled_at:' 2035-09-10T20:30 '}],
  ['shift unavailable',503,{}],['missing shift',422,{}],['wrong shift',422,{}],['cancelled shift',422,{}],['declined shift',422,{}],
  ['confirmed pending shift',200,{}],['missing shift response',503,{}],['unknown shift response',503,{}],
  ['missing shift status',503,{}],['unknown shift status',503,{}],
  ['not a driver shift',422,{}],['missing event',422,{}],['online lacks event location',200,{use_online_route:'on'}],
  ['decimal time',422,{manual_travel_minutes:'40.5'}],['excess duration',422,{manual_travel_minutes:'1441'}],
  ['zero distance',422,{manual_route_km:'0'}],['excess distance',422,{manual_route_km:'2000.01'}],
  ['invalid calendar',422,{scheduled_at:'2035-09-31T20:30'}],
  ...[...Object.keys(fields),'use_online_route','guestlist_entry_id'].flatMap(field=>[
   ['duplicate',422,{},field],['file',422,{},field],
  ]),
 ]){
  const values={...fields,...patch},reads=[],writes=[]
  const minutes=Number(values.manual_travel_minutes),km=Number(values.manual_route_km)
  const scheduled=mode==='confirmed winter'?'2035-01-10T19:30:00.000Z':'2035-09-10T18:30:00.000Z'
  const notify=new Date(Date.parse(scheduled)-(minutes+15)*60000).toISOString()
  globalThis.fetch=async (input,init)=>{
   const req=new Request(input,init),url=new URL(req.url)
   assert.equal(url.origin,db.origin,'Manual route and missing location never contact a service')
   assert.equal(req.headers.get('authorization'),'Bearer '+token)
   const name=url.pathname.split('/').at(-1)
   if(url.pathname==='/auth/v1/user')return Response.json(user)
   if(name==='upt_current_session_context')return Response.json([{id:actor,role:'admin',effective_role:'admin',
    approved:true,account_blocked:false,is_owner:false}])
   if(name==='upt_is_admin')return Response.json(true)
   if(req.method==='GET'){
    reads.push(name)
    if(name==='shifts'){
     assert.equal(url.searchParams.get('id'),'eq.'+workplace)
     assert.match(url.searchParams.get('select'),/status,response_status,workplaces\(name\),events\(address,latitude,longitude\)/)
     if(mode==='shift unavailable')return Response.json({code:'57014'},{status:400})
     if(mode==='missing shift')return Response.json([])
     const shift={id:mode==='wrong shift'?other:workplace,event_id:event,workplace_id:workplace,user_id:other,
      status:mode==='cancelled shift'?'cancelled':mode==='missing shift status'?undefined:mode==='unknown shift status'?'unconfirmed':'scheduled',
      response_status:mode==='declined shift'?'declined':mode==='confirmed pending shift'?'pending':mode==='missing shift response'?undefined:mode==='unknown shift response'?'awaiting':'accepted',workplaces:{name:mode==='not a driver shift'?'Bar':'Driver'},
      events:mode==='missing event'?null:{address:'',latitude:null,longitude:null}}
     return Response.json([shift])
    }
    assert.equal(name,'driver_task_details')
    assert.equal(url.searchParams.get('task_id'),'eq.'+trip)
    if(mode==='recovered no row')return Response.json([])
    if(mode==='recovered unavailable')return Response.json({code:'57014'},{status:400})
    if(mode==='recovered invalid response')return Response.json([null])
    return Response.json([{task_id:trip,direction:values.direction,guestlist_entry_id:values.guestlist_entry_id??null,
     scheduled_at:mode==='recovered wrong time'?'2035-09-10T20:31:00+02:00':'2035-09-10T20:30:00+02:00',notify_at:notify,
     estimated_drive_minutes:minutes,expected_km:String(mode==='different route recovered'?km+1:km)}])
   }
   if(req.method==='DELETE'){
    writes.push(name)
    assert.equal(name,'tasks')
    assert.equal(url.searchParams.get('id'),'eq.'+trip)
    assert.equal(url.searchParams.get('select'),'id')
    if(mode==='details rejected removal unavailable')return Response.json({code:'57014'},{status:400})
    if(mode==='details rejected removal not found')return Response.json(null)
    return Response.json({id:mode==='details rejected other task removal'?other:trip})
   }
   assert.equal(req.method,'POST')
   const payload=await req.json()
   writes.push(name)
   if(name==='upt_create_assigned_task'){
    assert.deepEqual({...payload,p_description:undefined},{p_event:event,p_workplace:workplace,p_user:other,
     p_title:(values.direction==='pickup'?'Ophalen':'Afzetten')+' · Fixture artist',p_description:undefined})
    assert.match(payload.p_description,/^0000 · Fixture venue · /)
    if(mode==='creation rejected')return Response.json({code:'23514'},{status:400})
    return Response.json(mode==='creation unconfirmed'?null:trip)
   }
   assert.equal(name,'upt_set_driver_task_details')
   assert.deepEqual(payload,{p_task:trip,p_direction:values.direction,p_passenger_name:'Fixture artist',p_passenger_phone:'0000',
    p_address:'Fixture venue',p_scheduled_at:scheduled,p_estimated_drive_minutes:minutes,p_notify_at:notify,
    p_expected_km:km,p_guestlist_entry:values.guestlist_entry_id??null})
   if(mode.startsWith('details rejected'))return Response.json({code:'23514'},{status:400})
   return Response.json(mode.includes('recovered')?{unconfirmed:true}:null)
  }
  const fd=new FormData(),body=new FormData()
  for(const [k,v] of Object.entries(values))fd.set(k,v)
  if(mode==='file')fd.set(ambiguousField,new File(['fixture'],'draft.txt'))
  if(mode==='duplicate'){
   if(!fd.has(ambiguousField))fd.set(ambiguousField,ambiguousField==='use_online_route'?'off':other)
   fd.append(ambiguousField,ambiguousField==='use_online_route'?'on':'Conflicting driver detail')
  }
  body.set('_id',id);body.set('_args',JSON.stringify(encode([fd],body)))
  const response=await app.request(new Request(MAIN_ORIGIN+'/api/migration/actions',{method:'POST',
   headers:{Cookie:cookie+'; uptilldawn-language=en',Origin:MAIN_ORIGIN,'Sec-Fetch-Site':'same-origin','X-UpTillDawn-Action-Hint':id},body}),{},env)
  const result=await response.json(),label=mode+' '+(ambiguousField??'')+' '+JSON.stringify(result)
  assert.equal(response.status,status,label)
  assert.equal(result.redirect,undefined)
  assert.equal(result.refresh===true,status===200&&mode!=='online lacks event location',label)
  assert.deepEqual(reads,mode.startsWith('invalid calendar')||ambiguousField?[]:['shifts',...(mode.includes('recovered')?['driver_task_details']:[])],label)
  assert.deepEqual(writes,mode.startsWith('creation ')?['upt_create_assigned_task']:
   mode.startsWith('details rejected')?['upt_create_assigned_task','upt_set_driver_task_details','tasks']:
   mode.startsWith('confirmed')||mode.includes('recovered')?['upt_create_assigned_task','upt_set_driver_task_details']:[],label)
  if(mode==='online lacks event location')assert.deepEqual(decode(result.value,new FormData()),{code:'driver_route_unavailable'})
  if(status===409)assert.equal(result.code,'driver_trip_unconfirmed',label)
 }
})

test('Main contact directory saves exact fields in its originating page or inline editor and refuses contradictory controls',async t=>{
 const oldFetch=globalThis.fetch
 t.after(()=>{globalThis.fetch=oldFetch})
 const prefix='app/(app)/portals/administration/counterparties/page.tsx#'
 const fields={name:' Fixture supplier ',kind:'supplier',vat_number:' ',enterprise_number:' ',
  email:' office@example.invalid ',street_address:' Fixture road 10 ',postal_code:' 1000 ',city:' Fixture city ',country_code:' be '}
 const expected={name:'Fixture supplier',kind:'supplier',vat_number:null,enterprise_number:null,email:'office@example.invalid',
  street_address:'Fixture road 10',postal_code:'1000',city:'Fixture city',country_code:'BE'}
 for(const create of [false,true])for(const context of ['office','admin','inline']){
  const id=prefix+(create?'addCounterparty':'updateCounterparty')
  const controls=[...Object.keys(fields),...(create?[]:['id'])]
  for(const [mode,status,control] of [
   ['saved',200],['unconfirmed',409],['conflicting row',409],['rejected',422],['invalid address',422],
   ...controls.flatMap(key=>[['duplicate',422,key],['file',422,key]]),
  ]){
   const invalid=mode==='invalid address'||Boolean(control),writes=[]
   globalThis.fetch=async (input,init)=>{
    const req=new Request(input,init),url=new URL(req.url)
    assert.equal(url.origin,db.origin)
    assert.equal(req.headers.get('authorization'),'Bearer '+token)
    const name=url.pathname.split('/').at(-1)
    if(url.pathname==='/auth/v1/user')return Response.json(user)
    if(name==='upt_current_session_context')return Response.json([{id:actor,role:'admin',effective_role:'admin',
     approved:true,account_blocked:false,is_owner:false}])
    if(name==='upt_is_admin')return Response.json(true)
    assert.equal(name,'admin_counterparties')
    assert.equal(req.method,create?'POST':'PATCH')
    assert.equal(url.searchParams.get('id'),create?null:'eq.'+workplace)
    assert.equal(url.searchParams.get('select'),'id')
    const {id:created,...row}=await req.json()
    if(create)assert.match(created,/^[a-f0-9-]{36}$/)
    else assert.equal(created,undefined)
    writes.push(row)
    if(mode==='rejected')return Response.json({code:'23514'},{status:400})
    if(mode==='unconfirmed')return Response.json(null)
    return Response.json({id:mode==='conflicting row'?other:create?created:workplace})
   }
   const fd=new FormData(),body=new FormData()
   for(const [key,value] of Object.entries(fields))fd.set(key,value)
   if(mode==='invalid address')fd.set('country_code','BEL')
   if(!create)fd.set('id',workplace)
   if(context==='admin')fd.set('admin_counterparty_workspace','admin')
   if(context==='inline')fd.set('counterparty_save_mode','inline')
   fd.set('return_q',' Fixture supplier ');fd.set('return_page','3');fd.set('return_kind','supplier')
   if(mode==='duplicate')fd.append(control,control==='id'?other:'Conflicting value')
   if(mode==='file')fd.set(control,new File(['fixture'],'draft.txt'))
   body.set('_id',id);body.set('_args',JSON.stringify(encode([fd],body)))
   const res=await app.request(new Request(MAIN_ORIGIN+'/api/migration/actions',{method:'POST',
    headers:{Cookie:cookie,Origin:MAIN_ORIGIN,'Sec-Fetch-Site':'same-origin','X-UpTillDawn-Action-Hint':id},body}),{},env)
   const result=await res.json(),label=[id,context,mode,control,JSON.stringify(result)].join(' ')
   assert.equal(res.status,status,label)
   assert.deepEqual(writes,invalid?[]:[expected],label)
   if(status!==200){assert.notEqual(result.refresh,true,label);assert.equal(result.redirect,undefined,label)}
   else if(context==='inline'){
    assert.equal(result.refresh,true,label)
    assert.deepEqual(decode(result.value,new FormData()),{saved:true},label)
   }
   else assert.equal(result.redirect,(context==='admin'?'/admin/management/counterparties':'/portals/administration/counterparties')+
    (create?'':'?q=Fixture+supplier&kind=supplier&page=3'),label)
   if(status===409)assert.equal(result.code,'platform_operation_unknown',label)
  }
 }
})

test('Main work queue uses exact case revisions, recovers unavailable review reads and rejects conflicting form controls',async t=>{
 const oldFetch=globalThis.fetch
 t.after(()=>{globalThis.fetch=oldFetch})
 const version='2035-09-10T12:00:00.123456Z'
 const id='components/administration/operational-work-queue.tsx#saveCase'
 const patch={title:'Fixture stage plan',details:'Check entry',due_at:'2026-03-29T21:59:59.000Z'}
 const base={kind:'permits',id:workplace,status:'open',updated_at:version}
 for(const [command,fields,expected] of [
  ['create',{kind:'logistics',title:' Fixture stage plan ',details:' Check entry ',deadline:'2026-03-29',event},{...patch,event_id:event,created_by:actor,kind:'logistics'}],
  ['edit',{...base,status:'rejected',action:'edit',title:' Fixture stage plan ',details:' Check entry ',deadline:'2026-03-29'},patch],
  ['submitted',{...base,action:'submitted'},{status:'submitted'}],
  ['approved',{...base,status:'submitted',action:'approved'},{status:'approved'}],
  ['rejected',{...base,status:'submitted',action:'rejected',note:' Fixture attachment pending '},{status:'rejected',review_note:'Fixture attachment pending'}],
  ['completed',{...base,status:'approved',action:'completed'},{status:'completed'}],
 ]){
  const review=command==='approved'||command==='rejected'
  for(const [mode,status,control] of [
   ['saved',200],['unknown',409],['mismatch',409],['rejected',422],
   ...(review?[['review temporarily unavailable',503],['malformed review',503],['missing review',422]]:[]),
   ...Object.keys(fields).flatMap(key=>[['duplicate',422,key],['file',422,key]]),
  ]){
   const reads=[],writes=[]
   globalThis.fetch=async (input,init)=>{
    const req=new Request(input,init),url=new URL(req.url)
    assert.equal(url.origin,db.origin)
    assert.equal(req.headers.get('authorization'),'Bearer '+token)
    const name=url.pathname.split('/').at(-1)
    if(url.pathname==='/auth/v1/user')return Response.json(user)
    if(name==='upt_current_session_context')return Response.json([{id:actor,role:'admin',effective_role:'admin',
     approved:true,account_blocked:false,is_owner:false}])
    if(name==='upt_is_admin')return Response.json(true)
    assert.equal(name,'admin_operational_obligations')
    const param=(name,value)=>assert.equal(url.searchParams.get(name),value)
    if(req.method==='GET'){
     param('id','eq.'+workplace);param('kind','eq.permits');param('status','eq.submitted');param('select','created_by')
     reads.push(name)
     if(mode==='review temporarily unavailable')return Response.json({code:'57014'},{status:400})
     if(mode==='missing review')return Response.json([])
     return Response.json([{created_by:mode==='malformed review'?null:other}])
    }
    assert.equal(req.method,command==='create'?'POST':'PATCH')
    const updating=command!=='create'
    param('id',updating?'eq.'+workplace:null);param('kind',updating?'eq.permits':null)
    param('status',updating?'eq.'+fields.status:null);param('updated_at',updating?'eq.'+version:null);param('select','id')
    const {id:created,...row}=await req.json()
    if(updating)assert.equal(created,undefined)
    else assert.match(created,/^[a-f0-9-]{36}$/)
    writes.push(row)
    if(mode==='rejected')return Response.json({code:'23514'},{status:400})
    if(mode==='unknown')return Response.json(null)
    return Response.json({id:mode==='mismatch'?other:updating?workplace:created})
   }
   const fd=new FormData(),body=new FormData()
   for(const [key,value] of Object.entries(fields))fd.set(key,value)
   if(mode==='duplicate')fd.append(control,control==='id'||control==='event'?other:'Conflicting value')
   if(mode==='file')fd.set(control,new File(['fixture'],'draft.txt'))
   body.set('_id',id);body.set('_args',JSON.stringify(encode([fd],body)))
   const res=await app.request(new Request(MAIN_ORIGIN+'/api/migration/actions',{method:'POST',
    headers:{Cookie:cookie,Origin:MAIN_ORIGIN,'Sec-Fetch-Site':'same-origin','X-UpTillDawn-Action-Hint':id},body}),{},env)
   const result=await res.json(),label=[command,mode,control,JSON.stringify(result)].join(' ')
   assert.equal(res.status,status,label)
   assert.equal(result.redirect,undefined,label)
   assert.equal(result.refresh===true,status===200,label)
   assert.deepEqual(reads,review&&!control?['admin_operational_obligations']:[],label)
   assert.deepEqual(writes,control||['review temporarily unavailable','malformed review','missing review'].includes(mode)?[]:[expected],label)
   if(status!==200)assert.equal(result.code,status===409?'platform_operation_unknown':status===503?'action_unavailable':'action_failed',label)
  }
 }
})

test('Main finance document review, approval, issue and void keep the exact current status and reject conflicting controls',async t=>{
 const oldFetch=globalThis.fetch
 t.after(()=>{globalThis.fetch=oldFetch})
 const id='app/(app)/portals/administration/finance/page.tsx#updateFinancialStatus'
 for(const adminView of [false,true])for(const [current,next] of [
  ['draft','review'],['review','approved'],['approved','issued'],['issued','void'],
 ]){
  const destination=adminView?'/admin/management/finance':'/portals/administration/finance'
  for(const [mode,query,control] of [
   ['saved',''],['conflicting returned row','?draftUnconfirmed=1'],['wrong returned status','?draftUnconfirmed=1'],
   ['missing receipt','?draftUnconfirmed=1'],['rejection','?error=1'],
   ['document temporarily unavailable','?error=1'],['invalid transition','?conflict=1'],
   ...['document_id','status'].flatMap(field=>[['duplicate','?error=1',field],['file','?error=1',field]]),
  ]){
   const reads=[],writes=[]
   globalThis.fetch=async (input,init)=>{
    const req=new Request(input,init),url=new URL(req.url)
    assert.equal(url.origin,db.origin)
    assert.equal(req.headers.get('authorization'),'Bearer '+token)
    const name=url.pathname.split('/').at(-1)
    if(url.pathname==='/auth/v1/user')return Response.json(user)
    if(name==='upt_current_session_context')return Response.json([{id:actor,role:'admin',effective_role:'admin',
     approved:true,account_blocked:false,is_owner:false}])
    if(name==='upt_is_admin')return Response.json(true)
    assert.equal(name,'admin_financial_documents')
    assert.equal(url.searchParams.get('id'),'eq.'+workplace)
    assert.equal(url.searchParams.get('select'),'id,status')
    if(req.method==='GET'){
     reads.push(name)
     if(mode==='document temporarily unavailable')return Response.json({code:'57014'},{status:400})
     return Response.json([{id:workplace,status:mode==='invalid transition'?'void':current}])
    }
    assert.equal(req.method,'PATCH')
    assert.equal(url.searchParams.get('status'),'eq.'+current)
    const row=await req.json()
    writes.push(row)
    if(mode==='rejection')return Response.json({code:'23514'},{status:400})
    if(mode==='missing receipt')return Response.json([])
    return Response.json([{id:mode==='conflicting returned row'?other:workplace,status:mode==='wrong returned status'?current:next}])
   }
   const fd=new FormData(),body=new FormData()
   fd.set('document_id',workplace);fd.set('status',next)
   if(adminView)fd.set('admin_finance_workspace','admin')
   if(mode==='duplicate')fd.append(control,control==='document_id'?other:'review')
   if(mode==='file')fd.set(control,new File(['fixture'],'draft.txt'))
   body.set('_id',id);body.set('_args',JSON.stringify(encode([fd],body)))
   const res=await app.request(new Request(MAIN_ORIGIN+'/api/migration/actions',{method:'POST',
    headers:{Cookie:cookie,Origin:MAIN_ORIGIN,'Sec-Fetch-Site':'same-origin','X-UpTillDawn-Action-Hint':id},body}),{},env)
   const result=await res.json(),label=[current,next,mode,control,JSON.stringify(result)].join(' ')
   assert.equal(res.status,200,label)
   assert.equal(result.redirect,destination+query,label)
   assert.deepEqual(reads,control?[]:['admin_financial_documents'],label)
   const noWrite=control||mode==='document temporarily unavailable'||mode==='invalid transition'
   if(noWrite)assert.deepEqual(writes,[],label)
   else{
    assert.equal(writes.length,1,label)
    assert.equal(writes[0].status,next,label)
    if(next==='approved'){
     assert.equal(writes[0].approved_by,actor,label)
     assert.ok(Number.isFinite(Date.parse(writes[0].approved_at)),label)
    }else assert.deepEqual(writes[0],{status:next},label)
   }
  }
 }
})

test('Main event Promotion task assignment, classification and removal keep the selected work scope and exact receipts',async t=>{
 const oldFetch=globalThis.fetch
 t.after(()=>{globalThis.fetch=oldFetch})
 const source='app/(app)/portals/administration/promotion-tasks/page.tsx#'
 const cases=[
  ['assignPromotionTask','upt_admin_assign_event_promotion_task',{task_id:workplace,user_id:other},
   {p_task:workplace,p_user:other},key(83)],
  ['assignPromotionTask','upt_admin_classify_event_task_assignment',{operation:'classify',assignment_id:workplace,portal_scope:'promotion'},
   {p_assignment:workplace,p_scope:'promotion'},workplace],
  ['assignPromotionTask','upt_admin_classify_event_task_assignment',{operation:'classify',assignment_id:workplace,portal_scope:'event_operations'},
   {p_assignment:workplace,p_scope:'event_operations'},workplace],
  ['removePromotionAssignment','upt_remove_task_assignment',{assignment_id:workplace},{p_assignment:workplace},null],
 ]
 for(const [command,target,fields,args,ack] of cases){
  const assign=target==='upt_admin_assign_event_promotion_task',remove=target==='upt_remove_task_assignment'
  for(const [mode,status,control] of [
   ['saved',200],['unconfirmed',409],['rejected',422],
   ...(assign?[['no current membership',422],['profile unavailable',503],['general task',422]]:[]),
   ...(remove?[['scope moved',422],['general task',422],['ordinary promotion-only task',200],['assignment read unavailable',503],['removed task read unavailable',503]]:[]),
   ...Object.keys(fields).flatMap(key=>[['duplicate',422,key],['file',422,key]]),
  ]){
   const reads=[],writes=[]
   const localTask=remove?key(84):workplace
   globalThis.fetch=async (input,init)=>{
    const req=new Request(input,init),url=new URL(req.url)
    assert.equal(url.origin,db.origin)
    assert.equal(req.headers.get('authorization'),'Bearer '+token)
    const name=url.pathname.split('/').at(-1)
    if(url.pathname==='/auth/v1/user')return Response.json(user)
    if(name==='upt_current_session_context')return Response.json([{id:actor,role:'admin',effective_role:'admin',
     approved:true,account_blocked:false,is_owner:false}])
    if(name==='upt_is_admin')return Response.json(true)
    if(name===target){
     assert.equal(req.method,'POST')
     writes.push(await req.json())
     if(mode==='rejected')return Response.json({code:'23514'},{status:400})
     return Response.json(mode==='unconfirmed'?(target==='upt_admin_classify_event_task_assignment'?other:{unknown:true}):ack)
    }
    reads.push(name)
    if(name==='upt_admin_profiles'){
     assert.equal(req.method,'POST')
     assert.equal(url.searchParams.get('id'),'eq.'+other)
     assert.equal(url.searchParams.get('approved'),'eq.true')
     if(mode==='profile unavailable')return Response.json({code:'57014'},{status:400})
     return Response.json({id:other})
    }
    assert.equal(req.method,'GET')
    if(name==='task_assignments'){
     if(mode==='assignment read unavailable')return Response.json({code:'57014'},{status:400})
     assert.equal(url.searchParams.get('id'),'eq.'+workplace)
     return Response.json([{id:workplace,task_id:localTask,portal_scope:mode==='scope moved'?'event_operations':'promotion'}])
    }
    if(name==='tasks'){
     if(mode==='removed task read unavailable')return Response.json({code:'57014'},{status:400})
     assert.equal(url.searchParams.get('id'),'eq.'+localTask)
     return Response.json([{id:localTask,event_id:['general task','ordinary promotion-only task'].includes(mode)?null:event,
      promotion_only:mode==='ordinary promotion-only task'}])
    }
    assert.equal(name,'event_members')
    assert.equal(url.searchParams.get('event_id'),'eq.'+event)
    assert.equal(url.searchParams.get('user_id'),'eq.'+other)
    return Response.json(mode==='no current membership'?[]:[{user_id:other}])
   }
   const fd=new FormData(),body=new FormData(),id=source+command
   for(const [key,value] of Object.entries(fields))fd.set(key,value)
   if(mode==='duplicate')fd.append(control,control.endsWith('_id')?actor:'Conflicting value')
   if(mode==='file')fd.set(control,new File(['fixture'],'draft.txt'))
   body.set('_id',id);body.set('_args',JSON.stringify(encode([fd],body)))
   const res=await app.request(new Request(MAIN_ORIGIN+'/api/migration/actions',{method:'POST',
    headers:{Cookie:cookie+'; uptilldawn-language=en',Origin:MAIN_ORIGIN,'Sec-Fetch-Site':'same-origin','X-UpTillDawn-Action-Hint':id},body}),{},env)
   const result=await res.json(),label=[target,mode,control,JSON.stringify(result)].join(' ')
   assert.equal(res.status,status,label)
   assert.equal(result.redirect,undefined,label)
   assert.equal(result.refresh===true,status===200,label)
   assert.deepEqual(writes,['saved','unconfirmed','rejected','ordinary promotion-only task'].includes(mode)?[args]:[],label)
   const expectedReads=control?[]:assign?['tasks',...(mode==='general task'?[]:['event_members','upt_admin_profiles'])]:
    remove?['task_assignments',...(['scope moved','assignment read unavailable'].includes(mode)?[]:['tasks'])]:[]
   assert.deepEqual(reads.sort(),expectedReads.sort(),label)
   if(status===503)assert.equal(result.code,'promotion_task_read_unconfirmed',label)
   if(status===409)assert.equal(result.code,remove?'task_removal_unconfirmed':'task_save_unconfirmed',label)
  }
 }
})

test('Main artist communication preserves the saved note independently of reminder cleanup and keeps its workspace',async t=>{
 const oldFetch=globalThis.fetch
 t.after(()=>{globalThis.fetch=oldFetch})
 const action='app/(app)/portals/administration/modules/artists/[id]/page.tsx#recordCommunication'
 const reminder='2037-01-02T18:45:00+01:00'
 for(const scoped of [false,true]){
  const fields={id:workplace,kind:'follow_up',details:' Fictieve afspraak voor opbouw ',...(scoped?{admin_artist_event:event}:{})}
  for(const [mode,edits] of [
   ['confirmed follow-up',{}],['confirmed follow-up',{bookingStatus:'negotiating'}],
   ['no follow-up',{kind:'email_sent'}],['no follow-up',{kind:'reply_received'}],
   ['no follow-up',{bookingStatus:'confirmed'}],['no follow-up',{noReminder:true}],
   ['unconfirmed clear',{clear:'missing'}],['unconfirmed clear',{clear:'wrong'}],
   ['unconfirmed clear',{clear:'still scheduled'}],['unconfirmed clear',{clear:'timeout'}],
   ['unconfirmed insert',{write:'missing'}],['unconfirmed insert',{write:'wrong'}],
   ['unconfirmed insert',{write:'timeout'}],['rejected insert',{write:'rejected'}],
   ['invalid read',{read:'missing'}],['invalid read',{read:'wrong'}],['invalid read',{read:'timeout'}],
   ...(scoped?[['invalid read',{read:'wrong event'}]]:[]),
   ['invalid form',{kind:'telephone'}],['invalid form',{details:'aa'}],['invalid form',{details:'n'.repeat(1501)}],
   ...Object.keys(fields).map(field=>['invalid form',{duplicate:field}]),
  ]){
   const label=mode+' '+JSON.stringify(edits)+' '+scoped, ops=[]
   let noteId
   globalThis.fetch=async (input,init)=>{
    const req=new Request(input,init),url=new URL(req.url)
    assert.equal(url.origin,db.origin)
    assert.equal(req.headers.get('authorization'),'Bearer '+token)
    const name=url.pathname.split('/').at(-1)
    if(url.pathname==='/auth/v1/user')return Response.json(user)
    if(name==='upt_current_session_context')return Response.json([{id:actor,role:'admin',effective_role:'admin',
     approved:true,account_blocked:false,is_owner:false}])
    if(name==='upt_is_admin')return Response.json(true)
    ops.push(req.method+' '+name)
    if(name==='admin_artist_bookings'){
     assert.equal(url.searchParams.get('id'),'eq.'+workplace)
     assert.equal(url.searchParams.get('event_id'),scoped?'eq.'+event:null)
     if(req.method==='GET'){
      if(edits.read==='timeout')return Response.json({code:'57014'},{status:400})
      return Response.json(edits.read==='missing'?[]:[{id:edits.read==='wrong'?other:workplace,
       event_id:edits.read==='wrong event'?other:event,status:edits.bookingStatus??'enquiry',follow_up_at:edits.noReminder?null:reminder}])
     }
     assert.equal(req.method,'PATCH')
     assert.equal(url.searchParams.get('follow_up_at'),'eq.'+reminder)
     assert.equal(url.searchParams.get('status'),'in.(enquiry,negotiating)')
     assert.equal(url.searchParams.get('select'),'id,follow_up_at')
     const changes=await req.json()
     assert.equal(changes.follow_up_at,null)
     assert.ok(!Number.isNaN(Date.parse(changes.updated_at)))
     if(edits.clear==='timeout')return Response.json({code:'57014'},{status:400})
     return Response.json(edits.clear==='missing'?null:{id:edits.clear==='wrong'?other:workplace,
      follow_up_at:edits.clear==='still scheduled'?reminder:null})
    }
    assert.equal(name,'admin_artist_booking_communications')
    assert.equal(req.method,'POST')
    assert.equal(url.searchParams.get('select'),'id')
    const note=await req.json()
    noteId=note.id
    assert.match(noteId,/^[a-f0-9-]{36}$/)
    assert.deepEqual(note,{id:noteId,booking_id:workplace,kind:edits.kind??fields.kind,details:fields.details.trim()})
    if(edits.write==='timeout'||edits.write==='rejected')
     return Response.json({code:edits.write==='timeout'?'57014':'23514'},{status:400})
    return Response.json(edits.write==='missing'?null:{id:edits.write==='wrong'?other:noteId})
   }
   const fd=new FormData(),body=new FormData()
   for(const [k,v] of Object.entries(fields))fd.set(k,edits[k]??v)
   if(edits.duplicate)fd.append(edits.duplicate,other)
   body.set('_id',action);body.set('_args',JSON.stringify(encode([fd],body)))
   const res=await app.request(new Request(MAIN_ORIGIN+'/api/migration/actions',{method:'POST',
    headers:{Cookie:cookie+'; uptilldawn-language=en',Origin:MAIN_ORIGIN,'Sec-Fetch-Site':'same-origin','X-UpTillDawn-Action-Hint':action},body}),{},env)
   const result=await res.json(),desc=label+' '+JSON.stringify(result)
   const saved=!mode.startsWith('invalid')&&!edits.write
   const cleared=saved&&mode!=='no follow-up'
   const returnTo=scoped?'/events/'+event+'/command?artists=booking&booking='+workplace+'&':
    '/portals/administration/modules/artists/'+workplace+'?'
   assert.equal(res.status,saved?200:mode==='unconfirmed insert'?409:422,desc)
   assert.equal(result.redirect,saved?returnTo+'communicationSaved='+noteId+(edits.clear?'&reminderUnconfirmed=1':''):undefined,desc)
   assert.deepEqual(ops,[
    ...(mode==='invalid form'?[]:['GET admin_artist_bookings']),
    ...(mode.startsWith('invalid')?[]:['POST admin_artist_booking_communications']),
    ...(cleared?['PATCH admin_artist_bookings']:[]),
   ],desc)
  }
 }
})

test('Main event enrollment validates all selected crew before one exact membership write',async t=>{
 const oldFetch=globalThis.fetch
 t.after(()=>{globalThis.fetch=oldFetch})
 for(const bulk of [false,true]){
  const action='lib/actions/uptilldawn.ts#'+(bulk?'addAvailableEventMembers':'addEventMember')
  const people=bulk?[other,workplace]:[other]
  const profiles=people.map((id,i)=>({id,approved:true,role:i===0?'staff':'responsible_lead'}))
  const rows=people.map((user_id,i)=>({event_id:event,user_id,event_role:i===0?'employee':'responsible_lead'}))
  for(const [mode,status] of [
   ['exact',200],['changed event control',422],...(!bulk?[['changed employee control',422]]:[['same member twice',200]]),
   ['wrong event receipt',409],['wrong role receipt',409],['missing row receipt',409],['duplicate row receipt',409],
   ['write rejected',422],['write unavailable',409],['profile unavailable',503],['availability unavailable',503],
   ['staff not approved',422],['staff withdrawn',422],['corrected availability',200],
  ]){
   const reads=[],writes=[]
   globalThis.fetch=async (input,init)=>{
    const req=new Request(input,init),url=new URL(req.url)
    assert.equal(url.origin,db.origin)
    assert.equal(req.headers.get('authorization'),'Bearer '+token)
    const name=url.pathname.split('/').at(-1)
    if(url.pathname==='/auth/v1/user')return Response.json(user)
    if(name==='upt_current_session_context')return Response.json([{id:actor,role:'admin',effective_role:'admin',
     approved:true,account_blocked:false,is_owner:false}])
    if(name==='upt_is_admin')return Response.json(true)
    if(name==='upt_admin_profiles'){
     reads.push(name)
     assert.equal(req.method,'POST')
     if(mode==='profile unavailable')return Response.json({code:'57014'},{status:400})
     if(bulk){
      assert.equal(url.searchParams.get('id'),'in.('+people.join(',')+')')
      assert.equal(url.searchParams.get('approved'),'eq.true')
      return Response.json(mode==='staff not approved'?profiles.slice(0,-1):profiles)
     }
     assert.equal(url.searchParams.get('id'),'eq.'+other)
     return Response.json({...profiles[0],approved:mode!=='staff not approved'})
    }
    if(name==='event_availability'){
     reads.push(name)
     assert.equal(req.method,'GET')
     assert.equal(url.searchParams.get('event_id'),'eq.'+event)
     if(mode==='availability unavailable')return Response.json({code:'57014'},{status:400})
     if(bulk){
      assert.equal(url.searchParams.get('user_id'),'in.('+people.join(',')+')')
      assert.equal(url.searchParams.get('response'),'eq.can')
      return Response.json((mode==='staff withdrawn'?people.slice(0,-1):people).map(user_id=>({user_id})))
     }
     assert.equal(url.searchParams.get('user_id'),'eq.'+other)
     return Response.json([{response:mode==='staff withdrawn'?'cannot':'can'}])
    }
    assert.equal(name,'event_members')
    assert.equal(req.method,'POST')
    assert.equal(url.searchParams.get('on_conflict'),'event_id,user_id')
    assert.equal(url.searchParams.get('select'),'event_id,user_id,event_role')
    writes.push(await req.json())
    if(mode==='write unavailable'||mode==='write rejected')return Response.json({code:mode==='write unavailable'?'57014':'23514'},{status:400})
    if(mode==='missing row receipt')return Response.json(rows.slice(0,-1))
    if(mode==='duplicate row receipt')return Response.json([...rows,rows[0]])
    if(mode==='wrong event receipt')return Response.json(rows.map(r=>({...r,event_id:key(33)})))
    if(mode==='wrong role receipt')return Response.json(rows.map(r=>({...r,event_role:'admin'})))
    return Response.json([...rows].reverse())
   }
   const fd=new FormData(),body=new FormData()
   fd.set('event_id',event)
   for(const person of people)fd.append('user_id',person)
   if(mode==='changed event control')fd.append('event_id',key(33))
   if(mode==='changed employee control')fd.append('user_id',key(34))
   if(mode==='same member twice')fd.append('user_id',other)
   body.set('_id',action);body.set('_args',JSON.stringify(encode([fd],body)))
   const res=await app.request(new Request(MAIN_ORIGIN+'/api/migration/actions',{method:'POST',
    headers:{Cookie:cookie,Origin:MAIN_ORIGIN,'Sec-Fetch-Site':'same-origin','X-UpTillDawn-Action-Hint':action},body}),{},env)
   const result=await res.json(),label=mode+' bulk '+bulk+' '+JSON.stringify(result)
   assert.equal(res.status,status,label)
   assert.equal(result.redirect,undefined,label)
   assert.equal(result.refresh===true,status===200,label)
   assert.deepEqual(reads.sort(),mode.startsWith('changed')?[]:['event_availability','upt_admin_profiles'],label)
   assert.deepEqual(writes,status===200||status===409||mode==='write rejected'?[bulk?rows:rows[0]]:[],label)
  }
 }
})

test('Main creates an artist enquiry only after confirming its selected event, agency and exact booking',async t=>{
 const oldFetch=globalThis.fetch
 t.after(()=>{globalThis.fetch=oldFetch})
 const action='app/(app)/portals/administration/modules/artists/new/page.tsx#createBooking'
 const artists='/portals/administration/modules/artists'
 for(const [workspaceName,context] of [
  ['office',{}],['office agreement',{contract_context:'1'}],['admin list',{admin_artist_register:'admin'}],
  ['admin agreement',{admin_artist_register:'admin',contract_context:'1'}],['event command',{admin_artist_event:event}],
 ]){
  const valid={event_id:event,artist_name:' Fictieve artiest ',agency_contact_id:other,rider_notes:' Water ',
   internal_notes:' Achteringang ',fee_amount:'0.00',performance_at:'2037-01-02T18:45:00.123456+01:00',...context}
  for(const [mode,edits] of [
   ['exact',{}],['no optional details',{agency_contact_id:'',rider_notes:'',internal_notes:'',fee_amount:'',performance_at:''}],
   ['invalid fields',{fee_amount:'1.234'}],['invalid fields',{performance_at:'2037-02-29T18:45:00+01:00'}],
   ['invalid event',{eventRead:'missing'}],['invalid event',{eventRead:'wrong'}],['invalid event',{eventRead:'unavailable'}],
   ['invalid agency',{agencyRead:'wrong'}],['invalid agency',{agencyRead:'customer'}],['invalid agency',{agencyRead:'unavailable'}],
   ['confirmed shared contact',{agencyRead:'both'}],
   ['rejected write',{write:'rejected'}],['unconfirmed write',{write:'missing'}],['unconfirmed write',{write:'wrong'}],
   ['unconfirmed write',{write:'unavailable'}],
   ...Object.keys(valid).map(field=>['duplicate control',{duplicate:field}]),
  ]){
   const fields={...valid,...edits},ops=[]
   let saved
   globalThis.fetch=async (input,init)=>{
    const req=new Request(input,init),url=new URL(req.url)
    assert.equal(url.origin,db.origin)
    assert.equal(req.headers.get('authorization'),'Bearer '+token)
    const name=url.pathname.split('/').at(-1)
    if(url.pathname==='/auth/v1/user')return Response.json(user)
    if(name==='upt_current_session_context')return Response.json([{id:actor,role:'admin',effective_role:'admin',
     approved:true,account_blocked:false,is_owner:false}])
    if(name==='upt_is_admin')return Response.json(true)
    ops.push(req.method+' '+name)
    if(name==='events'){
     assert.equal(req.method,'GET')
     assert.equal(url.searchParams.get('id'),'eq.'+event)
     if(edits.eventRead==='unavailable')return Response.json({code:'57014'},{status:400})
     return Response.json(edits.eventRead==='missing'?[]:[{id:edits.eventRead==='wrong'?workplace:event}])
    }
    if(name==='admin_counterparties'){
     assert.equal(req.method,'GET')
     assert.equal(url.searchParams.get('id'),'eq.'+other)
     if(edits.agencyRead==='unavailable')return Response.json({code:'57014'},{status:400})
     return Response.json([{id:edits.agencyRead==='wrong'?workplace:other,
      kind:edits.agencyRead==='customer'?'customer':edits.agencyRead==='both'?'both':'supplier'}])
    }
    assert.equal(name,'admin_artist_bookings')
    assert.equal(req.method,'POST')
    assert.equal(url.searchParams.get('select'),'id')
    saved=await req.json()
    assert.match(saved.id,/^[a-f0-9-]{36}$/)
    assert.deepEqual(saved,{id:saved.id,artist_name:'Fictieve artiest',event_id:event,
     agency_contact_id:fields.agency_contact_id||null,rider_notes:fields.rider_notes.trim()||null,
     internal_notes:fields.internal_notes.trim()||null,fee_amount:fields.fee_amount===''?null:0,
     performance_at:fields.performance_at?'2037-01-02T17:45:00.123456Z':null,status:'enquiry',currency:'EUR'})
    if(edits.write==='rejected'||edits.write==='unavailable')
     return Response.json({code:edits.write==='rejected'?'23514':'57014'},{status:400})
    return Response.json(edits.write==='missing'?null:{id:edits.write==='wrong'?workplace:saved.id})
   }
   const fd=new FormData(),body=new FormData()
   for(const k of Object.keys(valid))fd.set(k,fields[k])
   if(edits.duplicate)fd.append(edits.duplicate,key(55))
   body.set('_id',action);body.set('_args',JSON.stringify(encode([fd],body)))
   const res=await app.request(new Request(MAIN_ORIGIN+'/api/migration/actions',{method:'POST',
    headers:{Cookie:cookie+'; uptilldawn-language=en',Origin:MAIN_ORIGIN,'Sec-Fetch-Site':'same-origin','X-UpTillDawn-Action-Hint':action},body}),{},env)
   const result=await res.json(),label=workspaceName+' '+mode+' '+JSON.stringify(edits)+' '+JSON.stringify(result)
   const ok=['exact','no optional details','confirmed shared contact'].includes(mode)
   const enteredReads=mode!=='invalid fields'&&mode!=='duplicate control'
   assert.equal(res.status,ok?200:mode==='unconfirmed write'?409:422,label)
   const link=()=>context.admin_artist_event||context.admin_artist_register&&context.contract_context?
    '/events/'+event+'/command?artists=agreement&booking='+saved.id:
    context.admin_artist_register?'/admin/management/artists':
    context.contract_context?artists+'/'+saved.id+'/agreement':artists
   assert.equal(result.redirect,ok?link():undefined,label)
   assert.deepEqual(ops,[
    ...(enteredReads?['GET events']:[]),
    ...(enteredReads&&mode!=='invalid event'&&fields.agency_contact_id?['GET admin_counterparties']:[]),
    ...(ok||edits.write?['POST admin_artist_bookings']:[]),
   ],label)
  }
 }
})

test('Main event planner keeps shift and workplace responsibility changes tied to the selected crew',async t=>{
 const oldFetch=globalThis.fetch
 t.after(()=>{globalThis.fetch=oldFetch})
 for(const name of ['assignAvailableCrewShift','assignResponsible','demoteResponsibleToStaff']){
  const shift=name==='assignAvailableCrewShift', action='lib/actions/uptilldawn.ts#'+name
  const rpc=shift?'upt_assign_available_crew_shift':'upt_admin_set_responsible_assignment'
  const fields={workplace_id:workplace,user_id:other,...(shift?{event_id:event,start,end,role_name:'Inkom',shift_kind:'setup',overlap_allowed:'off'}:{})}
  for(const [mode,status,overrides,field] of [
   ['saved',200],['unconfirmed',409],['transport interruption',409],['rejected',422],
   ...(shift?[
    ['saved',200,{shift_kind:'breakdown',overlap_allowed:'on'}],['defaults',200],
    ['invalid date order',422,{start:end}],['invalid shift phase',422,{shift_kind:'unknown'}],
    ['capacity',422],['unconfirmed zero id',409],
   ]:[['overlap conflict',422]]),
   ...Object.keys(fields).flatMap(control=>[['duplicate control',422,{},control],['file control',422,{},control]]),
  ]){
   const values={...fields,...overrides},writes=[]
   if(mode==='defaults')for(const k of ['role_name','shift_kind','overlap_allowed'])delete values[k]
   globalThis.fetch=async (input,init)=>{
    const req=new Request(input,init),url=new URL(req.url)
    assert.equal(url.origin,db.origin)
    assert.equal(req.headers.get('authorization'),'Bearer '+token)
    const endpoint=url.pathname.split('/').at(-1)
    if(url.pathname==='/auth/v1/user')return Response.json(user)
    if(endpoint==='upt_current_session_context')return Response.json([{id:actor,role:'admin',effective_role:'admin',
     approved:true,account_blocked:false,is_owner:false}])
    if(endpoint==='upt_is_admin')return Response.json(true)
    assert.equal(endpoint,rpc)
    assert.equal(req.method,'POST')
    writes.push(await req.json())
    if(mode==='rejected')return Response.json({code:'22023'},{status:400})
    if(mode==='transport interruption')return Response.json({code:'57014'},{status:400})
    if(mode==='overlap conflict')return Response.json({code:'P0001',message:'Deze persoon is al verantwoordelijk op een andere werkplek'},{status:400})
    if(mode==='capacity')return Response.json({code:'P0001',message:'Maximumbezetting van deze werkplek wordt overschreden.'},{status:400})
    if(mode==='unconfirmed zero id')return Response.json('00000000-0000-0000-0000-000000000000')
    if(mode==='unconfirmed')return Response.json({fixture:'not a confirmation'})
    return Response.json(shift?key(56):null)
   }
   const fd=new FormData(),body=new FormData()
   for(const [k,v] of Object.entries(values))fd.set(k,v)
   if(mode==='duplicate control')fd.append(field,'Conflicting choice')
   if(mode==='file control')fd.set(field,new File(['fixture'],'selection.txt'))
   body.set('_id',action);body.set('_args',JSON.stringify(encode([fd],body)))
   const res=await app.request(new Request(MAIN_ORIGIN+'/api/migration/actions',{method:'POST',
    headers:{Cookie:cookie+'; uptilldawn-language=en',Origin:MAIN_ORIGIN,'Sec-Fetch-Site':'same-origin','X-UpTillDawn-Action-Hint':action},body}),{},env)
   const result=await res.json(),label=name+' '+mode+' '+(field??'')+' '+JSON.stringify(result)
   assert.equal(res.status,status,label)
   assert.equal(result.redirect,undefined,label)
   assert.equal(result.refresh===true,status===200,label)
   if(status===409)assert.equal(result.code,shift?'shift_plan_unconfirmed':'responsible_assignment_unknown',label)
   if(mode==='overlap conflict')assert.equal(result.code,'responsible_assignment_conflict',label)
   if(mode==='capacity')assert.equal(result.code,'workplace_capacity_exceeded',label)
   if(field||mode.startsWith('invalid'))assert.deepEqual(writes,[],label)
   else assert.deepEqual(writes,[shift?{p_event:event,p_workplace:workplace,p_user:other,p_role_name:values.role_name??'Personeel',
    p_start:start,p_end:end,p_overlap_allowed:values.overlap_allowed==='on',p_shift_kind:values.shift_kind??'event'}:
    {p_workplace:workplace,p_user:other,p_assign:name==='assignResponsible'}],label)
  }
 }
})
