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
const update= 'app/(app)/portals/administration/modules/artists/[id]/page.tsx#updateBooking'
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

test('existing booking status, notes, reminder and draft revision stay consistent through saves and refused transitions',async()=>{
 const revision='2026-04-04T08:00:00Z'
 const performance='2035-09-10T20:30:00+02:00'
 const old={...record,updated_at:revision,agency_contact_id:agency,performance_at:performance,fee_amount:0,internal_notes:null}
 const newAgency=key(5),history='[2026-04-04T08:00:00Z] [email_sent] ['+booking+'] Reminder sent'
 const details={booking_revision:revision,agency_contact_id:agency,performance_at:performance,fee_amount:'0'}
 const contact=[{id:agency,kind:'both',email:'booking@example.test'}]
 const form={id:booking,status:'negotiating'}
 for(const row of [
  {name:'no fields erased by older client',write:{},absent:['internal_notes','follow_up_at','agency_contact_id']},
  {name:'clearing a visible note preserves history',patch:{internal_notes:' '},source:{internal_notes:'Old note\n'+history},write:{internal_notes:history}},
  {name:'adding an internal note preserves history',patch:{internal_notes:' Staff follow-up '},source:{internal_notes:history},write:{internal_notes:'Staff follow-up\n'+history}},
  {name:'keep reminder with an unchanged minute',write:{},patch:{follow_up_at:due.slice(0,16)},absent:['follow_up_at']},
  {name:'empty reminder clears existing date',patch:{follow_up_at:' '},write:{follow_up_at:null},filters:{follow_up_at:'eq.'+due}},
  {name:'empty reminder is no-op when already clear',write:{},patch:{follow_up_at:' '},source:{follow_up_at:null},absent:['follow_up_at']},
  {name:'new reminder uses an empty-date guard',patch:{follow_up_at:'2099-12-31T21:15'},source:{follow_up_at:null},write:{follow_up_at:'2099-12-31T21:15:00.000Z'},filters:{follow_up_at:'is.null'}},
  {name:'new reminder uses an existing-date guard',patch:{follow_up_at:'2099-12-31T21:15'},write:{follow_up_at:'2099-12-31T21:15:00.000Z'},filters:{follow_up_at:'eq.'+due}},
  {name:'confirm a free booking in the event workspace',patch:{status:'confirmed',admin_artist_event:event},write:{status:'confirmed',follow_up_at:null},filters:{updated_at:'eq.'+revision,event_id:'eq.'+event},reads:['admin_counterparties'],location:'/events/'+event+'/command?artists=booking&booking='+booking},
  {name:'close enquiry and remove the reminder',patch:{status:'cancelled'},source:{status:'enquiry'},write:{status:'cancelled',follow_up_at:null},filters:{status:'eq.enquiry'}},
  {name:'edit the draft and clear optional fields',patch:{...details,agency_contact_id:'',performance_at:'',fee_amount:''},write:{agency_contact_id:null,performance_at:null,fee_amount:null},location:base+'/'+booking,filters:{updated_at:'eq.'+revision}},
  {name:'switch to a verified supplier',patch:{...details,agency_contact_id:newAgency},contact:[{id:newAgency,kind:'supplier'}],write:{agency_contact_id:newAgency,performance_at:'2035-09-10T18:30:00.000Z',fee_amount:0},location:base+'/'+booking,reads:['admin_counterparties']},
  {name:'invalid status',patch:{status:'done'},beforeRead:true},
  {name:'partial form',patch:{performance_at:performance},beforeRead:true},
  {name:'invalid notes',patch:{rider_notes:'x'.repeat(5001)},beforeRead:true},
  {name:'outdated revision',patch:{...details,booking_revision:'2026-04-04T07:59:00Z'}},
  {name:'already closed cannot be reopened',source:{status:'cancelled'}},
  {name:'confirmed booking is no longer a draft',source:{status:'confirmed'},patch:{...details,status:'confirmed'}},
  {name:'unavailable lookup',missing:true},
  {name:'booking belongs to a different event',patch:{admin_artist_event:event},source:{event_id:key(6)}},
  {name:'new reminder cannot be in the past',patch:{follow_up_at:'2000-12-31T12:30'}},
  {name:'invalid calendar date',patch:{follow_up_at:'2099-02-29T12:30'}},
  {name:'confirmation requires selected agency',patch:{status:'confirmed'},source:{agency_contact_id:null}},
  {name:'confirmation requires scheduled performance',patch:{status:'confirmed'},source:{performance_at:null}},
  {name:'confirmation requires fee to be stated',patch:{status:'confirmed'},source:{fee_amount:null}},
  {name:'confirmation requires a current revision',patch:{status:'confirmed'},source:{updated_at:null}},
  {name:'confirmation requires verified contact email',patch:{status:'confirmed'},contact:[{id:agency,kind:'supplier',email:null}],reads:['admin_counterparties']},
  {name:'confirmation rejects invalid contact email',patch:{status:'confirmed'},contact:[{id:agency,kind:'supplier',email:'not an email'}],reads:['admin_counterparties']},
  {name:'agency removed between edits',patch:{...details,agency_contact_id:newAgency},contact:[],reads:['admin_counterparties']},
  {name:'customer cannot serve as selected agency',patch:{...details,agency_contact_id:newAgency},contact:[{id:newAgency,kind:'customer'}],reads:['admin_counterparties']},
 ]){
  const desk=fixture({source:row.missing?null:{...old,...row.source},contact:row.contact??contact})
  const response=await finalAdminDetailsResponse(request(update,{...form,...row.patch}),desk.db,update)
  assert.equal(response.status,row.write?200:422,row.name)
  assert.deepEqual(desk.calls.filter(c=>c.method==='GET').map(c=>c.table),
   row.beforeRead?[]:['admin_artist_bookings',...row.reads??[]],row.name)
  const writes=desk.calls.filter(c=>c.method==='PATCH')
  assert.equal(writes.length,row.write?1:0,row.name)
  if(row.write){
   const [{data,params}]=writes
   for(const [key,value] of Object.entries(row.write))assert.deepEqual(data[key],value,row.name+': '+key)
   for(const key of row.absent??[])assert.equal(Object.hasOwn(data,key),false,row.name+': '+key)
   for(const [key,value] of Object.entries(row.filters??{}))assert.equal(params[key],value,row.name+': '+key)
   assert.equal(params.internal_notes,row.source?.internal_notes?'eq.'+row.source.internal_notes:'is.null',row.name)
   assert.deepEqual(await response.json(),{redirect:row.location??base},row.name)
  }
 }
})
