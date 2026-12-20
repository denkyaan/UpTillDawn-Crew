import test from 'node:test'
import assert from 'node:assert/strict'
import {PostgrestClient} from '@supabase/postgrest-js'
import {encode} from '../../lib/migration/wire.ts'
import {finalAdminDetailsResponse} from '../src/api/native-final-admin-details.ts'
import {MAIN_ORIGIN} from '../src/api/runtime-scope.ts'

const id='40000000-0000-4000-8000-000000000001'
const owner='40000000-0000-4000-8000-000000000002'
const action='app/(app)/portals/administration/modules/artists/[id]/page.tsx#updateBooking'
function post(status='negotiating'){
 const fd=new FormData()
 for(const [key,value] of Object.entries({id,status,rider_notes:'Expected rider'}))fd.set(key,value)
 const body=new FormData()
 body.set('_id',action)
 body.set('_args',JSON.stringify(encode([fd],body)))
 return new Request(MAIN_ORIGIN+'/api/migration/actions',{method:'POST',
  headers:{Origin:MAIN_ORIGIN,'Sec-Fetch-Site':'same-origin'},body})
}
function fixture(readShape,writeShape="exact"){
 const methods=[]
 const rest=new PostgrestClient('http://127.0.0.1:18499/rest/v1',{fetch:async(url,request)=>{
  assert.equal(new URL(url).pathname,'/rest/v1/admin_artist_bookings')
  const search=new URL(url).searchParams
  assert.equal(search.get('id'),'eq.'+id)
  methods.push(request.method)
  const row={id,status:'enquiry',internal_notes:null,agency_contact_id:null,performance_at:null,fee_amount:120}
  if(request.method==='GET'){
   const body=readShape==='array'?[row]:readShape==='empty'?[]:readShape==='multiple'?[row,row]:readShape==='wrong'?{...row,id:owner}:row
   return Response.json(body)
  }
  assert.equal(request.method,'PATCH')
  assert.equal(search.get('status'),'eq.enquiry')
  assert.equal(search.get('internal_notes'),'is.null')
  const patch=JSON.parse(request.body)
  assert.equal(patch.status,'negotiating')
  assert.equal(patch.rider_notes,'Expected rider')
  assert.equal(Object.hasOwn(patch,'internal_notes'),false)
  return Response.json(writeShape==="wrong"?{id:owner}:writeShape==="missing"?[]:{id})
 }})
 const db={
  auth:{getUser:async()=>({data:{user:{id:owner}},error:null})},
  rpc:async(name)=>{
   if(name==='upt_current_session_context')return {data:[{
    id:owner,role:'staff',approved:true,account_blocked:false,is_owner:false,effective_role:'staff'
   }],error:null}
   assert.equal(name,'upt_my_portal_assignments')
   return {data:[{portal:'administration',role:'administrative_staff',approved:true,revoked_at:null}],error:null}
  },
  from:rest.from.bind(rest)
 }
 return {db,methods}
}
for(const shape of ['object','array','empty','multiple','wrong']){
 test('booking update keeps exact signed row guards with '+shape+' read response',async()=>{
  const {db,methods}=fixture(shape)
  const response=await finalAdminDetailsResponse(post(),db,action)
  const valid=['object','array'].includes(shape)
  assert.equal(response.status,valid?200:422)
  assert.deepEqual(methods,valid?['GET','PATCH']:['GET'])
  if(valid)assert.deepEqual(await response.json(),{redirect:'/portals/administration/modules/artists'})
 })
}

for(const shape of ['wrong','missing'])test('booking write acknowledgement must match exactly: '+shape,async()=>{
 const {db,methods}=fixture('object',shape)
 const response=await finalAdminDetailsResponse(post(),db,action)
 assert.equal(response.status,409)
 assert.equal((await response.json()).code,'platform_operation_unknown')
 assert.deepEqual(methods,['GET','PATCH'])
})

const revision='2026-12-05T10:00:00.123456+00:00'
const overdue='2001-02-02T13:34:12.123456+00:00'
const selectedAgency='40000000-0000-4000-8000-000000000003'
for(const scenario of ['complete','confirm','admin-required','agency-unavailable','not-a-supplier','stale','finalized','partial','too-large-fee','overdue-unchanged','overdue-moved','overdue-cleared','overdue-omitted','overdue-moved-to-future']){
 test('draft booking details: '+scenario, async()=>{
  const methods=[]
  const status=scenario==='finalized'?'confirmed':'negotiating'
  const rest=new PostgrestClient('http://127.0.0.1:18499/rest/v1',{fetch:async(url,request)=>{
   const uri=new URL(url)
   methods.push(uri.pathname.split('/').pop()+':'+request.method)
   if(uri.pathname.endsWith('/admin_counterparties')){
    assert.equal(uri.searchParams.get('id'),'eq.'+selectedAgency)
    return Response.json(scenario==='agency-unavailable'?[]:{id:selectedAgency,kind:scenario==='not-a-supplier'?'customer':'supplier',email:'qa@example.invalid'})
   }
   assert.equal(uri.searchParams.get('id'),'eq.'+id)
   if(request.method==='GET')return Response.json({id,status,internal_notes:null,agency_contact_id:null,performance_at:null,fee_amount:null,updated_at:revision,follow_up_at:scenario.startsWith('overdue-')?overdue:null})
   assert.equal(uri.searchParams.get('updated_at'),'eq.'+revision)
   assert.equal(uri.searchParams.get('status'),'eq.'+status)
   const patch=JSON.parse(request.body)
   assert.equal(patch.agency_contact_id,selectedAgency)
   assert.equal(patch.performance_at,'2027-07-14T19:30:00.000Z')
   assert.equal(patch.fee_amount,150.25)
   assert.equal(patch.status,scenario==='confirm'?'confirmed':'negotiating')
   if(['overdue-unchanged','overdue-omitted'].includes(scenario))assert.ok(!('follow_up_at' in patch))
   if(scenario==='overdue-cleared')assert.equal(patch.follow_up_at,null)
   if(scenario==='overdue-moved-to-future')assert.equal(patch.follow_up_at,'2090-02-02T13:34:00.000Z')
   return Response.json({id})
  }})
  const admin=scenario==='confirm'
  const actorRole=admin?'admin':'staff'
  const db={
   auth:{getUser:async()=>({data:{user:{id:owner}},error:null})},
   rpc:async(name)=>{
    if(name==='upt_current_session_context')return {data:[{
     id:owner,role:actorRole,approved:true,account_blocked:false,is_owner:false,effective_role:actorRole
    }],error:null}
    if(name==="upt_is_admin")return {data:admin,error:null}
    assert.equal(name,'upt_my_portal_assignments')
    return {data:[{portal:'administration',role:'administrative_staff',approved:true,revoked_at:null}],error:null}
   },
   from:rest.from.bind(rest)
  }
  const input={id,status:['confirm','admin-required','finalized'].includes(scenario)?'confirmed':status,agency_contact_id:selectedAgency,
   performance_at:'2027-07-14T21:30:00+02:00',fee_amount:'150.25',booking_revision:scenario==='stale'?revision.replace('10:00','09:59'):revision}
  if(scenario==='partial')delete input.performance_at
  if(scenario==='too-large-fee')input.fee_amount='999999999.01'
  if(scenario==='overdue-unchanged')input.follow_up_at='2001-02-02T13:34'
  if(scenario==='overdue-moved')input.follow_up_at='2001-02-03T13:34'
  if(scenario==='overdue-cleared')input.follow_up_at=''
  if(scenario==='overdue-moved-to-future')input.follow_up_at='2090-02-02T13:34'
  const fd=new FormData()
  for(const [key,value] of Object.entries(input))fd.set(key,value)
  const body=new FormData()
  body.set('_id',action)
  body.set('_args',JSON.stringify(encode([fd],body)))
  const result=await finalAdminDetailsResponse(new Request(MAIN_ORIGIN+'/api/migration/actions',{method:'POST',
   headers:{Origin:MAIN_ORIGIN,'Sec-Fetch-Site':'same-origin'},body}),db,action)
  const valid=['complete','confirm','overdue-unchanged','overdue-cleared','overdue-omitted','overdue-moved-to-future'].includes(scenario)
  assert.equal(result.status===200,valid)
  assert.deepEqual(methods,['partial','too-large-fee'].includes(scenario)?[]:[
   'admin_artist_bookings:GET',
   ...(valid||['agency-unavailable','not-a-supplier'].includes(scenario))?['admin_counterparties:GET']:[],
   ...valid?['admin_artist_bookings:PATCH']:[]
  ])
  if(valid)assert.deepEqual(await result.json(),{redirect:'/portals/administration/modules/artists/'+id})
 })
}


for(const mode of ['supplier','both','customer','wrong-agency','stale-booking'])test('confirmation of an existing agency: '+mode,async()=>{
 const calls=[]
 const rest=new PostgrestClient('http://127.0.0.1:18499/rest/v1',{fetch:async(url,request)=>{
  const uri=new URL(url)
  const table=uri.pathname.split('/').pop()
  calls.push([table,request.method,uri.searchParams.get('updated_at')])
  if(table==='admin_counterparties'){
   assert.equal(uri.searchParams.get('id'),'eq.'+selectedAgency)
   return Response.json({id:mode==='wrong-agency'?owner:selectedAgency,kind:['customer','both'].includes(mode)?mode:'supplier',email:'qa@example.invalid'})
  }
  assert.equal(table,'admin_artist_bookings')
  assert.equal(uri.searchParams.get('id'),'eq.'+id)
  if(request.method==='GET')return Response.json({id,status:'negotiating',internal_notes:null,agency_contact_id:selectedAgency,performance_at:'2027-07-14T19:30:00Z',fee_amount:120,updated_at:revision})
  assert.equal(JSON.parse(request.body).status,'confirmed')
  return Response.json(mode==='stale-booking'&&uri.searchParams.has('updated_at')?[]:{id})
 }})
 const db={
  auth:{getUser:async()=>({data:{user:{id:owner}},error:null})},
  rpc:async(name)=>{
   if(name==='upt_current_session_context')return {data:[{id:owner,role:'admin',approved:true,account_blocked:false,is_owner:false,effective_role:'admin'}],error:null}
   if(name==='upt_is_admin')return {data:true,error:null}
   assert.equal(name,'upt_my_portal_assignments')
   return {data:[],error:null}
  },
  from:rest.from.bind(rest)
 }
 const response=await finalAdminDetailsResponse(post('confirmed'),db,action)
 const eligible=!['customer','wrong-agency'].includes(mode)
 assert.equal(response.status,mode==='stale-booking'?409:eligible?200:422)
 assert.deepEqual(calls,[
  ['admin_artist_bookings','GET',null],['admin_counterparties','GET',null],
  ...(eligible?[['admin_artist_bookings','PATCH','eq.'+revision]]:[])
 ])
})

const createAction='app/(app)/portals/administration/modules/artists/new/page.tsx#createBooking'
const eventId='40000000-0000-4000-8000-000000000004'
const revisionOwner='40000000-0000-4000-8000-000000000005'
function submitBooking(action,values){
 const fd=new FormData()
 for(const [key,value] of Object.entries(values)){
  for(const entry of Array.isArray(value)?value:[value])fd.append(key,entry)
 }
 const body=new FormData()
 body.set('_id',action)
 body.set('_args',JSON.stringify(encode([fd],body)))
 return new Request(MAIN_ORIGIN+'/api/migration/actions',{method:'POST',
  headers:{Origin:MAIN_ORIGIN,'Sec-Fetch-Site':'same-origin'},body})
}
function officeRest(fetch,admin=false){
 const rest=new PostgrestClient('http://127.0.0.1:18499/rest/v1',{fetch})
 const role=admin?'admin':'staff'
 return {from:rest.from.bind(rest),
  auth:{getUser:async()=>({data:{user:{id:owner}},error:null})},
  rpc:async(name)=>{
   if(name==='upt_current_session_context')return {data:[{
    id:owner,role,effective_role:role,approved:true,account_blocked:false,is_owner:false,
   }],error:null}
   if(name==='upt_is_admin')return {data:admin,error:null}
   assert.equal(name,'upt_my_portal_assignments')
   return {data:[{portal:'administration',role:'administrative_staff',approved:true,revoked_at:null}],error:null}
  },
 }
}

test('office can open a booking agreement for a saved draft with optional details deliberately blank',async()=>{
 const base={event_id:eventId,artist_name:' Fixture Artist ',contract_context:'1'}
 for(const fields of [base,{...base,agency_contact_id:'',performance_at:' ',fee_amount:' '}]){
  const calls=[]
  const db=officeRest(async(url,request)=>{
   const uri=new URL(url)
   calls.push([uri.pathname,request.method])
   if(uri.pathname.endsWith('/events')){
    assert.equal(uri.searchParams.get('id'),'eq.'+eventId)
    return Response.json({id:eventId})
   }
   assert.equal(uri.pathname,'/rest/v1/admin_artist_bookings')
   const row=JSON.parse(request.body)
   assert.deepEqual({...row,id:undefined},{id:undefined,event_id:eventId,artist_name:'Fixture Artist',
    agency_contact_id:null,fee_amount:null,performance_at:null,status:'enquiry',currency:'EUR',
    rider_notes:null,internal_notes:null})
   return Response.json({id:row.id})
  })
  const response=await finalAdminDetailsResponse(submitBooking(createAction,fields),db,createAction)
  assert.equal(response.status,200)
  assert.deepEqual(calls,[['/rest/v1/events','GET'],['/rest/v1/admin_artist_bookings','POST']])
  assert.match((await response.json()).redirect,/^\/portals\/administration\/modules\/artists\/[0-9a-f-]{36}\/agreement$/)
 }
 for(const fields of [
  {...base,performance_at:'2030-07-14T20:30'}, {...base,performance_at:'2030-02-29T20:30:00Z'},
  {...base,fee_amount:new File(['15.25'],'old-draft.txt')},{...base,fee_amount:'1e2'},
  {...base,agency_contact_id:'No agency selected'},
 ]){
  const db=officeRest(()=>assert.fail('an incomplete draft must not read or write a booking'))
  const response=await finalAdminDetailsResponse(submitBooking(createAction,fields),db,createAction)
  assert.equal(response.status,422)
  assert.equal((await response.json()).code,'action_failed')
 }
})

test('office scheduling protects existing communication notes and the precise reminder observed during update',async()=>{
 const oldNote='[2026-12-05T10:00:00Z] [follow_up] ['+revisionOwner+'] Sent a reminder'
 const save={id,status:'negotiating',internal_notes:' New preparation note ',rider_notes:' ',
  follow_up_at:'2090-02-02T13:34'}
 for(const [reminder,expected] of [
  [null,'is.null'],['2030-01-01T10:30:00.123456+00:00','eq.2030-01-01T10:30:00.123456+00:00'],
 ]){
  const calls=[]
  const db=officeRest(async(url,request)=>{
   const query=new URL(url)
   assert.equal(query.pathname,'/rest/v1/admin_artist_bookings')
   calls.push(request.method)
   if(request.method==='GET')return Response.json({id,event_id:eventId,status:'negotiating',
    internal_notes:'Old preparation note\n'+oldNote,follow_up_at:reminder,updated_at:revision})
   assert.equal(query.searchParams.get('status'),'eq.negotiating')
   assert.equal(query.searchParams.get('follow_up_at'),expected)
   assert.equal(query.searchParams.get('internal_notes'),'eq.Old preparation note\n'+oldNote)
   const change=JSON.parse(request.body)
   assert.equal(change.follow_up_at,'2090-02-02T13:34:00.000Z')
   assert.equal(change.internal_notes,'New preparation note\n'+oldNote)
   assert.equal(change.rider_notes,null)
   return Response.json({id})
  })
  const response=await finalAdminDetailsResponse(submitBooking(action,save),db,action)
  assert.equal(response.status,200)
  assert.deepEqual(await response.json(),{redirect:'/portals/administration/modules/artists'})
  assert.deepEqual(calls,['GET','PATCH'])
 }
 for(const follow_up_at of ['2090-02-02','2090-02-02T13:34:00Z','2090-02-30T13:34',new File(['draft'],'old-notes.txt')]){
  let reads=0
  const db=officeRest(async(url,request)=>{
   assert.equal(request.method,'GET','invalid reminder must not overwrite an existing note')
   reads++
   return Response.json({id,event_id:eventId,status:'negotiating',internal_notes:oldNote,follow_up_at:null,updated_at:revision})
  })
  const response=await finalAdminDetailsResponse(submitBooking(action,{...save,follow_up_at}),db,action)
  assert.equal(response.status,422)
  assert.equal(reads,1)
 }
})

test('status updates preserve omitted booking notes, while explicit clears keep the communication history',async()=>{
 const log='[2026-12-05T10:00:00Z] [follow_up] ['+revisionOwner+'] Sent a reminder'
 const initial={id,event_id:eventId,status:'negotiating',internal_notes:'Prior text\n'+log,rider_notes:'Prior rider',follow_up_at:null,updated_at:revision}
 for(const [fields,want] of [[{},{}],[{internal_notes:' ',rider_notes:' '},{internal_notes:log,rider_notes:null}],
  [{rider_notes:' Updated rider '},{rider_notes:'Updated rider'}]]){
  const calls=[]
  const db=officeRest(async(url,request)=>{
   calls.push(request.method)
   if(request.method==='GET')return Response.json(initial)
   const change=JSON.parse(request.body)
   assert.deepEqual(Object.fromEntries(Object.entries(change).filter(([name])=>name.endsWith('_notes'))),want)
   return Response.json({id})
  })
  const response=await finalAdminDetailsResponse(submitBooking(action,{id,status:'negotiating',...fields}),db,action)
  assert.equal(response.status,200)
  assert.deepEqual(calls,['GET','PATCH'])
 }
 for(const fields of [{internal_notes:new File(['draft'],'notes.txt')},{rider_notes:'x'.repeat(5001)}]){
  const db=officeRest(async()=>assert.fail('invalid note must not query or change a booking'))
  const response=await finalAdminDetailsResponse(submitBooking(action,{id,status:'negotiating',...fields}),db,action)
  assert.equal(response.status,422)
 }
})
