import {postgresJsonTimestamp} from '../postgres-json-timestamp.ts'
import {bookingCreationFee} from './booking-performance-time.ts'

type Read={data:unknown;error:unknown}
const record=(value:unknown):value is Record<string,unknown>=>Boolean(value)&&typeof value==='object'&&!Array.isArray(value)
const nonblank=(value:unknown):value is string=>typeof value==='string'&&value.trim().length>0
const email=/^[^\s@]+@[^\s@]+\.[^\s@]+$/

const agreementTermsFields=[
 'agreement_payment_terms','agreement_cancellation_terms','agreement_liability_terms','agreement_governing_law',
] as const
const bookingIdPattern=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

/** Agreement controls represent a single confirmed choice, never the first of several. */
export function artistAgreementField(form:FormData,name:string){
 const values=form.getAll(name)
 return values.length===1&&typeof values[0]==='string'?values[0]:null
}

/** Missing, repeated or non-text controls must not overwrite previously saved terms. */
export function parseArtistAgreementTerms(form:FormData){
 const text=(name:string)=>artistAgreementField(form,name)
 const id=text('id')
 if(id===null||!bookingIdPattern.test(id))return {ok:false,reason:'booking'} as const
 const revision=postgresJsonTimestamp(text('terms_revision'))
 if(!revision)return {ok:false,reason:'revision'} as const
 const values:Partial<Record<(typeof agreementTermsFields)[number],string|null>>={}
 for(const field of agreementTermsFields){
  const value=text(field)
  if(value===null)return {ok:false,reason:'fields'} as const
  const trimmed=value.trim()
  if(trimmed.length>3000)return {ok:false,reason:'length'} as const
  values[field]=trimmed||null
 }
 return {ok:true,id,revision,values} as const
}

export function artistAgreementFee(raw:unknown){
 return typeof raw==='number'||typeof raw==='string'?bookingCreationFee(String(raw)):null
}

export function completeArtistAgreementTerms(booking:Record<string,unknown>){
 const amount=artistAgreementFee(booking.fee_amount)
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
