import test from 'node:test'
import assert from 'node:assert/strict'
import {PostgrestClient} from '@supabase/postgrest-js'
import {encode} from '../lib/migration/wire.ts'
import {finalAdminDetailsResponse} from '../modern/src/api/native-final-admin-details.ts'
import {MAIN_ORIGIN} from '../modern/src/api/runtime-scope.ts'

const key=n=>'91000000-0000-4000-8000-'+String(n).padStart(12,'0')
const [actor,event,agency,booking]=[1,2,3,4].map(key)
const base='/portals/administration/modules/artists'
const create= 'app/(app)/portals/administration/modules/artists/new/page.tsx#createBooking'
const communication= 'app/(app)/portals/administration/modules/artists/[id]/page.tsx#recordCommunication'
const due='2026-04-04T09:00:00Z'
function request(action,fields){
 const form=new FormData()
 for(const [name,value] of Object.entries(fields))form.set(name,value)
 const body=new FormData()
 body.set('_id',action)
 body.set('_args',JSON.stringify(encode([form],body)))
 return new Request(MAIN_ORIGIN+'/api/migration/actions',{method:'POST',
  headers:{origin:MAIN_ORIGIN,'sec-fetch-site':'same-origin'},body})
}
const record={id:booking,event_id:event,status:'negotiating',follow_up_at:due}
function fixture({source=record,eventLookup=[{id:event}],contact=[{id:agency,kind:'both'}],reminder='confirmed',role='admin'}={}){
 const calls=[]
 const p=new PostgrestClient('http://127.0.0.1:18499/rest/v1',{retry:false,fetch:async(url,request)=>{
  const uri=new URL(url)
  assert.equal(uri.hostname,'127.0.0.1')
  const table=uri.pathname.split('/').at(-1)
  const data=request.body?JSON.parse(request.body):undefined
  calls.push({table,method:request.method,data,params:Object.fromEntries(uri.searchParams)})
  if(table==='events')return Response.json(eventLookup)
  if(table==='admin_counterparties')return Array.isArray(contact)?Response.json(contact):Response.json({message:'Temporary directory read failure'},{status:503})
  if(table==='admin_artist_bookings'&&request.method==='GET')return Response.json(source?[source]:[])
  if(request.method==='PATCH'){
   if(reminder==='pending')return Response.json([{id:booking,follow_up_at:due}])
   if(reminder==='error')return Response.json({message:'Lost confirmation'},{status:503})
   return Response.json([{id:booking,follow_up_at:null}])
  }
  assert.ok(['admin_artist_bookings','admin_artist_booking_communications'].includes(table))
  assert.equal(request.method,'POST')
  assert.match(data.id,/^[a-f0-9-]{36}$/)
  return Response.json([{id:data.id}])
 }})
 return {calls,db:{
  auth:{getUser:async()=>({data:{user:{id:actor}},error:null})},
  rpc:async name=>{
   if(name==='upt_current_session_context')return {data:[{id:actor,approved:true,account_blocked:false,is_owner:false,role,effective_role:role}],error:null}
   if(name==='upt_is_admin')return {data:true,error:null}
   assert.equal(name,'upt_my_portal_assignments')
   return {data:[{portal:'administration',role:'administrative_staff',approved:true,revoked_at:null}],error:null}
  },
  from:p.from.bind(p),
 }}
}

test('booking preparation creates a precise draft and returns to the chosen existing workspace',async()=>{
 for(const [scope,where] of [
  [{},base],
  [{contract_context:'1'},id=>base+'/'+id+'/agreement'],
  [{admin_artist_register:'admin'},'/admin/management/artists'],
  [{admin_artist_register:'admin',contract_context:'1'},id=>'/events/'+event+'/command?artists=agreement&booking='+id],
  [{admin_artist_event:event},id=>'/events/'+event+'/command?artists=agreement&booking='+id],
 ]){
  const desk=fixture({role:scope.admin_artist_event||scope.admin_artist_register?'admin':'staff'})
  const result=await finalAdminDetailsResponse(request(create,{artist_name:' Fixture set ',event_id:event.toUpperCase(),
   agency_contact_id:agency,performance_at:'2026-12-11T22:30:00+01:00',fee_amount:'125.50',
   rider_notes:' Water ',internal_notes:' Call on arrival ',...scope}),desk.db,create)
  assert.equal(result.status,200)
  assert.deepEqual(desk.calls.map(c=>[c.table,c.method]),[['events','GET'],['admin_counterparties','GET'],['admin_artist_bookings','POST']])
  const id=desk.calls[2].data.id
  assert.deepEqual(desk.calls[2].data,{id,event_id:event,artist_name:'Fixture set',agency_contact_id:agency,
   rider_notes:'Water',internal_notes:'Call on arrival',fee_amount:125.5,performance_at:'2026-12-11T21:30:00.000Z',
   status:'enquiry',currency:'EUR'})
  assert.deepEqual(await result.json(),{redirect:typeof where==='function'?where(id):where})
 }
})

test('incomplete preparation fails before creating a booking, and an omitted agency or fee remains unset',async()=>{
 const required={artist_name:'Fixture artist',event_id:event}
 for(const [patch,database,reads] of [
  [{artist_name:' '},{},[]],
  [{performance_at:'next Friday'},{},[]],
  [{fee_amount:'2.25.0'},{},[]],
  [{agency_contact_id:'outdated selection'},{},[]],
  [{},{eventLookup:[]},['events']],
  [{agency_contact_id:agency},{contact:[]},['events','admin_counterparties']],
  [{agency_contact_id:agency},{contact:[{id:agency,kind:'customer'}]},['events','admin_counterparties']],
  [{agency_contact_id:agency},{contact:null},['events','admin_counterparties']],
 ]){
  const desk=fixture(database)
  const result=await finalAdminDetailsResponse(request(create,{...required,...patch}),desk.db,create)
  assert.equal(result.status,422)
  assert.deepEqual(desk.calls.map(c=>c.table),reads)
  assert.ok(desk.calls.every(c=>c.method==='GET'))
 }
 const desk=fixture()
 assert.equal((await finalAdminDetailsResponse(request(create,required),desk.db,create)).status,200)
 const saved=desk.calls.at(-1).data
 assert.deepEqual([saved.agency_contact_id,saved.fee_amount,saved.performance_at,saved.rider_notes,saved.internal_notes],[null,null,null,null,null])
})

test('confirmed booking communication is not lost or repeated when follow-up reminder cleanup lacks confirmation',async()=>{
 for(const [scope,kind,fixtureOptions,expectClear,showNotice] of [
  [{},'email_sent',{},false,false],
  [{},'follow_up',{source:{...record,follow_up_at:null}},false,false],
  [{},'follow_up',{source:{...record,status:'confirmed'}},false,false],
  [{admin_artist_event:event},'follow_up',{},true,false],
  [{admin_artist_event:event},'follow_up',{reminder:'pending'},true,true],
  [{},'follow_up',{reminder:'error'},true,true],
 ]){
  const desk=fixture(fixtureOptions)
  const result=await finalAdminDetailsResponse(request(communication,{id:booking,details:' Test communication ',kind,...scope}),desk.db,communication)
  assert.equal(result.status,200)
  assert.deepEqual(desk.calls.map(c=>c.method),['GET','POST',...(expectClear?['PATCH']:[])])
  if(scope.admin_artist_event)assert.equal(desk.calls[0].params.event_id,'eq.'+event)
  const {id}=desk.calls[1].data
  assert.deepEqual(desk.calls[1].data,{id,booking_id:booking,kind,details:'Test communication'})
  if(expectClear){
   assert.equal(desk.calls[2].params.follow_up_at,'eq.'+due)
   assert.equal(desk.calls[2].params.status,'in.(enquiry,negotiating)')
   assert.equal(desk.calls[2].data.follow_up_at,null)
  }
  const redirect=scope.admin_artist_event?'/events/'+event+'/command?artists=booking&booking='+booking+'&':base+'/'+booking+'?'
  assert.deepEqual(await result.json(),{redirect:redirect+'communicationSaved='+id+(showNotice?'&reminderUnconfirmed=1':'')})
 }
})

test('invalid communication input or a booking removed before save starts no mutation',async()=>{
 for(const [patch,options,reads] of [
  [{details:'?'},{},[]],
  [{kind:'unknown'},{},[]],
  [{},{source:null},['GET']],
 ]){
  const desk=fixture(options)
  const result=await finalAdminDetailsResponse(request(communication,{id:booking,kind:'follow_up',details:'Fixture note',...patch}),desk.db,communication)
  assert.equal(result.status,422)
  assert.deepEqual(desk.calls.map(c=>c.method),reads)
 }
})
