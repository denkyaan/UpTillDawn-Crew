import {postgresJsonTimestamp} from '../postgres-json-timestamp.ts'
import {bookingCreationFee} from './booking-performance-time.ts'

type Read={data:unknown;error:unknown}
const record=(value:unknown):value is Record<string,unknown>=>Boolean(value)&&typeof value==='object'&&!Array.isArray(value)
const nonblank=(value:unknown):value is string=>typeof value==='string'&&value.trim().length>0
const email=/^[^\s@]+@[^\s@]+\.[^\s@]+$/

export function completeArtistAgreementTerms(booking:Record<string,unknown>){
 const raw=booking.fee_amount
 const amount=typeof raw==='number'||typeof raw==='string'?bookingCreationFee(String(raw)):null
 return amount!=null&&[
  'artist_name','event_id','agency_contact_id','performance_at','currency','rider_notes',
  'agreement_payment_terms','agreement_cancellation_terms','agreement_liability_terms','agreement_governing_law',
 ].every(field=>nonblank(booking[field]))
}

/** A snapshot must refer to the exact agency, event and booking revision that were read. */
export function confirmedArtistSnapshotSources(booking:{id:unknown;event_id:unknown;agency_contact_id:unknown;performance_at:unknown},
 agency:Read,event:Read,latest:Read){
 if(agency.error!==null||event.error!==null||latest.error!==null)return null
 const a=agency.data,e=event.data,previous=latest.data
 if(!record(a)||a.id!==booking.agency_contact_id||!nonblank(a.name)||!nonblank(a.email)||!email.test(a.email.trim())||
    !record(e)||e.id!==booking.event_id||!nonblank(e.name)||!nonblank(e.start_at)||!postgresJsonTimestamp(e.start_at)||
    !postgresJsonTimestamp(booking.performance_at))return null
 let version=1
 if(previous!==null){
  if(!record(previous)||previous.booking_id!==booking.id||typeof previous.version_number!=='number'||
     !Number.isSafeInteger(previous.version_number)||previous.version_number<1||
     previous.version_number===Number.MAX_SAFE_INTEGER)return null
  version=previous.version_number+1
 }
 return {version,fields:{agency_name:a.name,agency_email:a.email,event_name:e.name,event_start_at:e.start_at}}
}
