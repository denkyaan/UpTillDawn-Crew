'use client'

import {useActionState} from 'react'
import {withRequestDeadline} from '@/lib/request-deadline'
import {eventArtistContextField} from '@/lib/events/event-artist-workspace'
import {matchesSigningObservation,signingStatusTransportMs,type SigningObservation} from '@/lib/administration/contract-signing-observation'
import type {SupportedUiLocale} from '@/lib/locale-preferences'

const copy={
 nl:{check:'Status vernieuwen',checking:'Status controleren…',provider:'Status bij ondertekeningsdienst',outage:'Status tijdelijk niet beschikbaar. Probeer opnieuw.',different:'De dienststatus verschilt van de opgeslagen status. Het dossier is niet gewijzigd.',states:{draft:'Concept',sent:'Wacht op ondertekening',completed:'Ondertekend',rejected:'Geweigerd',cancelled:'Geannuleerd'}},
 fr:{check:'Actualiser le statut',checking:'Vérification du statut…',provider:'Statut chez le service de signature',outage:'Statut temporairement indisponible. Réessayez.',different:'Le statut du service diffère du statut enregistré. Le dossier n’a pas été modifié.',states:{draft:'Brouillon',sent:'En attente de signature',completed:'Signé',rejected:'Refusé',cancelled:'Annulé'}},
 en:{check:'Refresh status',checking:'Checking status…',provider:'Signing provider status',outage:'Status temporarily unavailable. Try again.',different:'The provider status differs from the saved status. The record was not changed.',states:{draft:'Draft',sent:'Awaiting signature',completed:'Signed',rejected:'Rejected',cancelled:'Cancelled'}},
 de:{check:'Status aktualisieren',checking:'Status wird geprüft…',provider:'Status beim Signaturdienst',outage:'Status vorübergehend nicht verfügbar. Bitte erneut versuchen.',different:'Der Dienststatus weicht vom gespeicherten Status ab. Der Datensatz wurde nicht geändert.',states:{draft:'Entwurf',sent:'Unterschrift ausstehend',completed:'Unterzeichnet',rejected:'Abgelehnt',cancelled:'Storniert'}},
} as const

export function SigningStatusCheck({refreshAction,locale,bookingId,versionId,version,adminEvent}:{
 refreshAction:(form:FormData)=>Promise<unknown>;locale:SupportedUiLocale
 bookingId:string;versionId:string;version:number;adminEvent?:string|null
}){
 const text=copy[locale]
 const [value,action,pending]=useActionState<SigningObservation|'unavailable'|null,FormData>(async(_,form)=>{
  try{
   const next=await withRequestDeadline(signingStatusTransportMs,()=>refreshAction(form))
   if(matchesSigningObservation(next,{bookingId,versionId,version}))return next
  }catch{/* Leave the signed document alone; status can be checked again. */}
  return 'unavailable'
 },null)
 const current=matchesSigningObservation(value,{bookingId,versionId,version})?value:null
 return <form action={action} className="mt-2 space-y-2">
  <input type="hidden" name="booking_id" value={bookingId}/>
  <input type="hidden" name="version_id" value={versionId}/>
  <input type="hidden" name="version" value={version}/>
  {adminEvent&&<input type="hidden" name={eventArtistContextField} value={adminEvent}/>}
  <button type="submit" disabled={pending} className="rounded-lg border px-3 py-2 font-semibold">{pending?text.checking:text.check}</button>
  {!pending&&value==='unavailable'&&<p role="alert">{text.outage}</p>}
  {!pending&&current&&<p role="status">{text.provider}: {text.states[current.remoteState]}. {current.requiresReconciliation&&text.different}</p>}
 </form>
}
