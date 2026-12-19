import {withRequestDeadline} from '../request-deadline.ts'
import {isCreditNoteSource} from './credit-note-source.ts'

type Row={id:string;kind?:string;payment_terms_days?:number}
type LinkReader=(id:string,signal:AbortSignal)=>PromiseLike<{data:Row|null;error:unknown}>
type Links={kind:string;eventId:string;partyId:string;originalId:string}
type LinkResult={status:'ready';terms:number|null}|{status:'invalid'|'unavailable'}

const uuid=/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i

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
