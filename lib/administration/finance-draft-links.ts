import {withRequestDeadline} from '../request-deadline.ts'
import {isCreditNoteSource} from './credit-note-source.ts'

type Row={id:string;kind?:string;payment_terms_days?:number}
type LinkReader=(id:string,signal:AbortSignal)=>PromiseLike<{data:Row|null;error:unknown}>
type Links={kind:string;eventId:string;partyId:string;originalId:string}
type LinkResult={status:'ready';terms:number|null}|{status:'invalid'|'unavailable'}

const uuid=/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i

/** Empty terms leave the invoice due date unset; zero means payable today. */
export function financePaymentTerms(form:FormData):number|null|undefined{
 const fields=form.getAll('payment_terms_days')
 if(fields.length===0)return null
 if(fields.length!==1||typeof fields[0]!=='string')return undefined
 const text=fields[0].trim()
 if(!text)return null
 return /^\d{1,3}$/.test(text)&&Number(text)<=365?Number(text):undefined
}

/** Dates must fit the invoice format and the database calendar. */
export function isFinanceCalendarDate(value:unknown):value is string{
 return typeof value==='string'&&/^\d{4}-\d{2}-\d{2}$/.test(value)&&!value.startsWith('0000-')&&
  Number.isFinite(Date.parse(value))&&new Date(value).toISOString().slice(0,10)===value
}

/** Use UTC calendar days, and never write an expanded ISO year into an invoice. */
export function financeDueDate(issue:unknown,terms:unknown):string|null{
 if(!isFinanceCalendarDate(issue)||typeof terms!=='number'||!Number.isInteger(terms)||terms<0||terms>365)return null
 const due=new Date(issue+'T12:00:00Z')
 due.setUTCDate(due.getUTCDate()+terms)
 return due.getUTCFullYear()>9999?null:due.toISOString().slice(0,10)
}

/** All selected links must be confirmed before a draft can be written. */
export async function readFinanceDraftLinks(
 {kind,eventId,partyId,originalId}:Links,
 readers:{event:LinkReader;party:LinkReader;original:LinkReader},
 parent?:AbortSignal,
):Promise<LinkResult>{
 const credit=kind==='credit_note'
 if(eventId&&!uuid.test(eventId)||partyId&&!uuid.test(partyId)||credit&&!uuid.test(originalId))return {status:'invalid'}
 try{
  return await withRequestDeadline<LinkResult>(6500,async signal=>{
   const [event,party,original]=await Promise.all([
    eventId?readers.event(eventId,signal):null,
    partyId?readers.party(partyId,signal):null,
    credit?readers.original(originalId,signal):null,
   ])
   if(signal.aborted||eventId&&event?.error!==null||partyId&&party?.error!==null||credit&&original?.error!==null)return {status:'unavailable'}
   if(event&&event.data?.id!==eventId||party&&party.data?.id!==partyId||
    original&&(original.data?.id!==originalId||!isCreditNoteSource(original.data)))return {status:'invalid'}
   const partyKind=party?.data?.kind
   if(party&&(kind==='sales_invoice'&&partyKind!=='customer'&&partyKind!=='both'||
    kind==='purchase_invoice'&&partyKind!=='supplier'&&partyKind!=='both'))return {status:'invalid'}
   const terms=party?.data?.payment_terms_days
   return {status:'ready',terms:typeof terms==='number'&&Number.isInteger(terms)&&terms>=0&&terms<=365?terms:null}
  },parent)
 }catch{return {status:'unavailable'}}
}
