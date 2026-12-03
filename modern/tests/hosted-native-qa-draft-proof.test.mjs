import {test} from 'node:test'
import assert from 'node:assert/strict'
import {MAIN_ORIGIN} from '../src/api/runtime-scope.ts'
import {qaDraftScope,inspectQaDraftRequest,inspectQaBookingRequest,qaArtistName,qaBookingCreate,qaBookingUpdate,qaRider} from './hosted-native-qa-draft-boundary.mjs'
import {cleanHostedQaDraft,inspectHostedQaDraft} from './hosted-native-qa-draft-proof.mjs'
const userId='40000000-0000-4000-8000-000000000001',id='40000000-0000-4000-8000-000000000002',cookie='fixture-cookie=value'
const scope=qaDraftScope({run:'19',attempt:'1',userId,start:'2026-12-10T00:00:00.000Z'})
function fixture({wrongUpdate=false,books=false}={}){
 let row=null,booking=null,num=0
 const lookupOwnedDraft=async filters=>{
  assert.equal(filters.created_by,userId)
  return row&&Object.entries(filters).every(([k,v])=>row[k]===v)?row:null
 }
 const lookupOwnedBooking=async filters=>booking&&Object.entries(filters).every(([k,v])=>booking[k]===v)?booking:null
 const binding={fetch:async request=>{
  assert.equal(new URL(request.url).origin,MAIN_ORIGIN)
  assert.equal(request.headers.get('cookie'),cookie)
  if(books&&request.headers.get('x-uptilldawn-action-hint')?.includes('artists/')){
   assert.equal(await inspectQaBookingRequest(request,scope,{id:userId,role:'staff',is_owner:false},lookupOwnedDraft,lookupOwnedBooking),true)
   if(request.headers.get('x-uptilldawn-action-hint')===qaBookingCreate){
    booking={id:'40000000-0000-4000-8000-000000000003',event_id:id,created_by:userId,
     artist_name:qaArtistName(scope),fee_amount:120,status:'enquiry',rider_notes:null,internal_notes:null,agency_contact_id:null}
   }else{booking={...booking,status:'negotiating',rider_notes:qaRider}}
   return Response.json({redirect:'/portals/administration/modules/artists'})
  }
  assert.equal(await inspectQaDraftRequest(request,scope,{id:userId,role:'staff',is_owner:false},lookupOwnedDraft),true)
  row={id,created_by:userId,status:'draft',name:++num===1||wrongUpdate?scope.name:scope.edited}
  return Response.json({redirect:'/portals/administration/modules/events'})
 }}
 return {binding,scope,cookie,lookupOwnedDraft,...(books?{lookupOwnedBooking}:{})}
}
test('real action transport must persist both halves under the same signed draft owner',async()=>{
 assert.deepEqual(await inspectHostedQaDraft(fixture()),{nativeDraftCreated:true,nativeDraftEdited:true,remainingUnpublished:true})
 await assert.rejects(inspectHostedQaDraft(fixture({wrongUpdate:true})),/UPDATE_NOT_PERSISTED/)
})

test('the exact signed administration actor persists and negotiates only its owned booking',async()=>{
 assert.deepEqual(await inspectHostedQaDraft(fixture({books:true})),{
  nativeDraftCreated:true,nativeDraftEdited:true,remainingUnpublished:true,
  nativeBookingCreated:true,nativeBookingNegotiated:true})
})

test('cleanup deletes only one exact named unpublished draft; refuses a published match',async()=>{
 for(const draftStatus of ['draft','published']){
  let row={id,name:scope.edited,created_by:userId,status:draftStatus},deleted=0
  const service={from:table=>{
   if(table==='admin_artist_bookings')return {select:()=>({eq:(name,event)=>{assert.equal(name,'event_id');assert.equal(event,id);return {data:[]}}})}
   assert.equal(table,'events')
   let deleteRequest=false;const filters={}
   const query={select:()=>query,in:(k,v)=>{filters[k]=v;return query},eq:(k,v)=>{filters[k]=v;return query},
    delete:()=>{deleteRequest=true;return query},then(resolve){
     if(deleteRequest){assert.deepEqual(filters,{id,name:scope.edited,status:'draft',created_by:userId});deleted++;row=null;resolve({data:[{id}]})}
     else {assert.deepEqual(filters,{name:[scope.name,scope.edited],created_by:userId});resolve({data:row?[row]:[]})}
    }};return query
  }}
  if(draftStatus==='draft'){assert.equal(await cleanHostedQaDraft(service,scope),true);assert.equal(deleted,1)}
  else{await assert.rejects(cleanHostedQaDraft(service,scope),/CLEANUP_SCOPE/);assert.equal(deleted,0)}
 }
})

test('cleanup verifies no booking children and deletes its own booking before the event',async()=>{
 for(const unexpected of [false,true]){
  const bookingId='40000000-0000-4000-8000-000000000003'
  const state={events:[{id,name:scope.edited,created_by:userId,status:'draft'}],
   admin_artist_bookings:[{id:bookingId,event_id:id,created_by:userId,artist_name:qaArtistName(scope),
    status:'negotiating',agency_contact_id:null,internal_notes:null}],
   admin_artist_booking_communications:unexpected?[{id:'unexpected',booking_id:bookingId}]:[],
   admin_artist_booking_note_audit:[]}
  const removed=[]
  const service={from:table=>{
   let removing=false;const filters=[]
   const query={select:()=>query,eq:(key,value)=>{filters.push(row=>row[key]===value);return query},
    in:(key,values)=>{filters.push(row=>values.includes(row[key]));return query},delete:()=>{removing=true;return query},
    then(resolve){
     assert.ok(Object.hasOwn(state,table))
     const data=state[table].filter(row=>filters.every(fn=>fn(row)))
     if(removing){assert.equal(data.length,1);removed.push(table);state[table]=state[table].filter(row=>!data.includes(row))}
     resolve({data})
    }}
   return query
  }}
  if(unexpected){await assert.rejects(cleanHostedQaDraft(service,scope),/CLEANUP_BOOKING_CHILDREN/);assert.deepEqual(removed,[])}
  else{assert.equal(await cleanHostedQaDraft(service,scope),true);assert.deepEqual(removed,['admin_artist_bookings','events'])}
 }
})

test('booking errors identify the actual stage, status and fixed source without retaining the body',async()=>{
 const config=fixture({books:true}),original=config.binding.fetch
 config.binding.fetch=async request=>request.headers.get('x-uptilldawn-action-hint')===qaBookingCreate?
  Response.json({error:'private_qa_scope_denied',private:'do not print'},{status:403}): original(request)
 await assert.rejects(inspectHostedQaDraft(config),{message:'HOSTED_NATIVE_DRAFT_BOOKING_CREATE_HTTP_403_SCOPE'})
})

test('native application update failure uses the machine code, not the display text',async()=>{
 const config=fixture({books:true}),original=config.binding.fetch
 config.binding.fetch=async request=>request.headers.get('x-uptilldawn-action-hint')===qaBookingUpdate?
  Response.json({code:'action_failed',error:'Unrelated display text'},{status:422}):original(request)
 await assert.rejects(inspectHostedQaDraft(config),{message:'HOSTED_NATIVE_DRAFT_BOOKING_UPDATE_HTTP_422_APP'})
})
