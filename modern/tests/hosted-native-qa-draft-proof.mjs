import {MAIN_ORIGIN} from '../src/api/runtime-scope.ts'
import {qaDraftAction,qaDraftBody,qaArtistName,qaBookingBody,qaBookingCreate,qaBookingUpdate,qaRider} from './hosted-native-qa-draft-boundary.mjs'
const uuid=/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i
const check=(condition,tag)=>{if(!condition)throw Error('HOSTED_NATIVE_DRAFT_'+tag)}
export async function inspectHostedQaDraft({binding,scope,cookie,lookupOwnedDraft,lookupOwnedBooking}){
 async function apply(eventId){
  const res=await binding.fetch(new Request(MAIN_ORIGIN+'/api/migration/actions',{
   method:'POST',redirect:'manual',headers:{Origin:MAIN_ORIGIN,'Sec-Fetch-Site':'same-origin',
    Cookie:cookie,'X-UpTillDawn-Action-Hint':qaDraftAction},body:qaDraftBody(scope,eventId)
  }))
  check(res.status===200,'ACTION_HTTP')
  const result=await res.json()
  check(result?.redirect==='/portals/administration/modules/events'||result?.refresh===true,'ACTION_RESULT')
 }
 check(await lookupOwnedDraft({name:scope.name,created_by:scope.userId})===null,'ALREADY_EXISTS')
 await apply()
 const initial=await lookupOwnedDraft({name:scope.name,created_by:scope.userId})
 check(uuid.test(initial?.id??'')&&initial.created_by===scope.userId&&initial.status==='draft'&&initial.name===scope.name,'CREATE_NOT_PERSISTED')
 await apply(initial.id)
 const edited=await lookupOwnedDraft({id:initial.id,created_by:scope.userId})
 check(edited?.id===initial.id&&edited.created_by===scope.userId&&edited.status==='draft'&&edited.name===scope.edited,'UPDATE_NOT_PERSISTED')
 if(!lookupOwnedBooking)return {nativeDraftCreated:true,nativeDraftEdited:true,remainingUnpublished:true}
 const filters={event_id:initial.id,created_by:scope.userId,artist_name:qaArtistName(scope)}
 async function bookingAction(action,id){
  const res=await binding.fetch(new Request(MAIN_ORIGIN+'/api/migration/actions',{
   method:'POST',redirect:'manual',headers:{Origin:MAIN_ORIGIN,'Sec-Fetch-Site':'same-origin',
    Cookie:cookie,'X-UpTillDawn-Action-Hint':action},body:qaBookingBody(scope,initial.id,id)
  }))
  const stage=action===qaBookingCreate?'BOOKING_CREATE':'BOOKING_UPDATE'
  if(res.status!==200){
   const problem=await res.json().catch(()=>null)
   const code=problem?.code??problem?.error
   // Keep HTTP status and fixed source categories only, never raw responses.
   const source=code==='private_qa_scope_denied'?'SCOPE':code==='action_failed'?'APP':
    code==='authentication_required'?'AUTH':'OTHER'
   throw Error('HOSTED_NATIVE_DRAFT_'+stage+'_HTTP_'+res.status+'_'+source)
  }
  const result=await res.json()
  check(result?.redirect==='/portals/administration/modules/artists'||result?.refresh===true,'BOOKING_RESULT')
 }
 check(await lookupOwnedBooking(filters)===null,'BOOKING_ALREADY_EXISTS')
 await bookingAction(qaBookingCreate)
 const booking=await lookupOwnedBooking(filters)
 check(uuid.test(booking?.id??'')&&booking.status==='enquiry'&&booking.event_id===initial.id&&
  booking.created_by===scope.userId&&booking.artist_name===filters.artist_name&&Number(booking.fee_amount)===120,'BOOKING_CREATE_NOT_PERSISTED')
 await bookingAction(qaBookingUpdate,booking.id)
 const negotiated=await lookupOwnedBooking({...filters,id:booking.id})
 check(negotiated?.id===booking.id&&negotiated.status==='negotiating'&&negotiated.rider_notes===qaRider&&
  negotiated.internal_notes===null&&negotiated.agency_contact_id===null,'BOOKING_UPDATE_NOT_PERSISTED')
 return {nativeDraftCreated:true,nativeDraftEdited:true,remainingUnpublished:true,
  nativeBookingCreated:true,nativeBookingNegotiated:true}
}

// CI control-plane cleanup, never executed from either hosted Worker. Scope
// and predicates require this exact owner, unpublished draft and fixture name.
export async function cleanHostedQaDraft(service,scope){
 const names=[scope.name,scope.edited]
 const find=()=>service.from('events').select('id,created_by,status,name').in('name',names).eq('created_by',scope.userId)
 const before=await find()
 check(!before.error&&Array.isArray(before.data)&&before.data.length<=1,'CLEANUP_SCOPE')
 for(const row of before.data){
  check(uuid.test(row.id)&&row.created_by===scope.userId&&row.status==='draft'&&names.includes(row.name),'CLEANUP_SCOPE')
  const bookings=()=>service.from('admin_artist_bookings').select('id,event_id,created_by,status,artist_name,agency_contact_id,internal_notes').eq('event_id',row.id)
  const linked=await bookings()
  check(!linked.error&&Array.isArray(linked.data)&&linked.data.length<=1,'CLEANUP_BOOKING_SCOPE')
  for(const booking of linked.data){
   check(uuid.test(booking.id)&&booking.event_id===row.id&&booking.created_by===scope.userId&&
    booking.artist_name===qaArtistName(scope)&&['enquiry','negotiating'].includes(booking.status)&&
    booking.agency_contact_id===null&&booking.internal_notes===null,'CLEANUP_BOOKING_SCOPE')
   for(const table of ['admin_artist_booking_communications','admin_artist_booking_note_audit']){
    const children=await service.from(table).select('id').eq('booking_id',booking.id)
    check(!children.error&&children.data?.length===0,'CLEANUP_BOOKING_CHILDREN')
   }
   const removed=await service.from('admin_artist_bookings').delete().eq('id',booking.id)
    .eq('event_id',row.id).eq('created_by',scope.userId).eq('artist_name',booking.artist_name).eq('status',booking.status).select('id')
   check(!removed.error&&removed.data?.length===1&&removed.data[0].id===booking.id,'CLEANUP_BOOKING_FAILED')
  }
  const remainingBookings=await bookings()
  check(!remainingBookings.error&&remainingBookings.data?.length===0,'CLEANUP_BOOKING_RESIDUAL')
  const gone=await service.from('events').delete().eq('id',row.id).eq('name',row.name)
   .eq('status','draft').eq('created_by',scope.userId).select('id')
  check(!gone.error&&gone.data?.length===1&&gone.data[0].id===row.id,'CLEANUP_FAILED')
 }
 const residual=await find()
 check(!residual.error&&residual.data?.length===0,'CLEANUP_RESIDUAL')
 return true
}
