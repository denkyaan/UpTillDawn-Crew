import {parseAcceptLanguage,parseUiLocale} from '../locale-preferences.ts'
import {withRequestDeadline} from '../request-deadline.ts'

const copy={
 nl:'De roosterwijziging is niet bevestigd. Controleer het voorstel voordat je het opnieuw probeert.',
 fr:'La modification du planning n’est pas confirmée. Vérifiez la proposition avant de réessayer.',
 en:'The roster change was not confirmed. Check the proposal before trying again.',
 de:'Die Dienstplanänderung ist nicht bestätigt. Prüfe den Vorschlag vor einem erneuten Versuch.',
} as const
const recognizedRejection=new Set(['P0001','42501','22023','23503','23514'])
const uuid=/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i

const reviewCopy={
 nl:'Het roostervoorstel kon niet worden gecontroleerd. Er is niets gewijzigd. Laad het rooster opnieuw.',
 fr:'Impossible de vérifier le projet de planning. Rien n’a été modifié. Rechargez le planning.',
 en:'The roster proposal could not be checked. Nothing changed. Reload the roster.',
 de:'Der Dienstplanvorschlag konnte nicht geprüft werden. Es wurde nichts geändert. Lade den Dienstplan neu.',
} as const

export class RosterReviewUnavailable extends Error{
 constructor(){super(reviewCopy.nl);this.name='RosterReviewUnavailable'}
}
type RosterReviewReceipt={data:{id?:unknown;created_by?:unknown;status?:unknown}|null;error:unknown}
export async function readRosterReview(
 load:(signal:AbortSignal)=>PromiseLike<RosterReviewReceipt>,parent?:AbortSignal,
):Promise<RosterReviewReceipt>{
 try{
  const result=await withRequestDeadline(6500,load,parent)
  if(result?.error===null)return result
 }catch{}
 throw new RosterReviewUnavailable()
}

export class RosterActionUnconfirmed extends Error{
 constructor(){super(copy.nl);this.name='RosterActionUnconfirmed'}
}

type Receipt={data:unknown;error:unknown}
type Operation=PromiseLike<Receipt>&{
 retry?:(enabled:boolean)=>Operation
 abortSignal?:(signal:AbortSignal)=>PromiseLike<Receipt>
}

/** Create returns a proposal UUID; every other roster write returns SQL void. */
export async function confirmRosterAction(
 write:()=>Operation,kind:'create'|'transition',rejected:string,parent?:AbortSignal,
){
 let result:Receipt
 try{
  result=await withRequestDeadline(8000,signal=>{
   const operation=write()
   const once=operation.retry?.(false)??operation
   return once.abortSignal?.(signal)??once
  },parent)
 }catch{throw new RosterActionUnconfirmed()}
 if(result?.error===null&&
   (kind==='create'?typeof result.data==='string'&&uuid.test(result.data):result.data===null))return
 const error=result?.error
 if(error&&typeof error==='object'&&'code' in error&&typeof error.code==='string'&&recognizedRejection.has(error.code))throw Error(rejected)
 throw new RosterActionUnconfirmed()
}

function rosterResponseLocale(request:Request){
 const language=request.headers.get('cookie')?.split(';').map(value=>value.trim())
  .find(value=>value.startsWith('uptilldawn-language='))?.slice('uptilldawn-language='.length)
 return parseUiLocale(language)??parseAcceptLanguage(request.headers.get('accept-language'))??'nl'
}

export function rosterActionUnconfirmedResponse(request:Request){
 return Response.json({code:'roster_action_unconfirmed',error:copy[rosterResponseLocale(request)]},
  {status:409,headers:{'Cache-Control':'private, no-store'}})
}

export function rosterReviewUnavailableResponse(request:Request){
 return Response.json({code:'roster_review_unavailable',error:reviewCopy[rosterResponseLocale(request)]},
  {status:503,headers:{'Cache-Control':'private, no-store'}})
}
