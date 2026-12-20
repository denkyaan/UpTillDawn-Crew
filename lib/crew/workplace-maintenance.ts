import type {SupportedUiLocale} from '../locale-preferences.ts'
import {confirmPlatformRow,PlatformOperationFailure} from '../administration/platform-operation-receipts.ts'
import {withRequestDeadline} from '../request-deadline.ts'

const copy={
 nl:['Inactieve werkplekken','Bewerk of heractiveer een werkplek. Inactieve werkplekken staan apart van de planning.','Inactieve werkplekken konden niet worden geladen.','Werkplek opgeslagen.','Opslag niet bevestigd. Controleer de werkplek voordat je opnieuw opslaat.','Werkplekken opnieuw laden','Controleer de naam, uren en bezetting.','Het einduur moet na het startuur liggen.','De bezetting moet voldoen aan minimum ≤ doel ≤ maximum.','De wijziging is niet opgeslagen. Controleer of de werkplek nog beschikbaar is.'],
 fr:['Postes inactifs','Modifiez ou réactivez un poste. Les postes inactifs sont séparés de la planification.','Impossible de charger les postes inactifs.','Poste enregistré.','Enregistrement non confirmé. Vérifiez le poste avant de réessayer.','Recharger les postes','Vérifiez le nom, les heures et les effectifs.','L’heure de fin doit suivre l’heure de début.','Respectez le minimum ≤ objectif ≤ maximum.','La modification n’a pas été enregistrée. Vérifiez que le poste est toujours disponible.'],
 en:['Inactive workplaces','Edit or reactivate a workplace. Inactive workplaces are listed separately from scheduling.','Inactive workplaces could not be loaded.','Workplace saved.','Save not confirmed. Check the workplace before trying again.','Reload workplaces','Check the name, times and staffing.','The end time must be after the start time.','Staffing must satisfy minimum ≤ target ≤ maximum.','The change was not saved. Check that the workplace is still available.'],
 de:['Inaktive Arbeitsplätze','Bearbeite oder reaktiviere einen Arbeitsplatz. Inaktive Arbeitsplätze sind getrennt von der Planung aufgeführt.','Inaktive Arbeitsplätze konnten nicht geladen werden.','Arbeitsplatz gespeichert.','Speichern nicht bestätigt. Prüfe den Arbeitsplatz vor einem neuen Versuch.','Arbeitsplätze neu laden','Prüfe Namen, Zeiten und Besetzung.','Die Endzeit muss nach der Startzeit liegen.','Für die Besetzung muss Minimum ≤ Ziel ≤ Maximum gelten.','Die Änderung wurde nicht gespeichert. Prüfe, ob der Arbeitsplatz noch verfügbar ist.'],
} as const

export function workplaceMaintenanceCopy(locale:SupportedUiLocale){
 const [title,help,failed,saved,unknown,refresh,invalid,dates,capacity,rejected]=copy[locale]
 return {title,help,failed,saved,unknown,refresh,errors:{
  workplace_edit_invalid:invalid,workplace_edit_dates:dates,workplace_edit_capacity:capacity,workplace_edit_rejected:rejected,
 }}
}

type Lookup={data?:{event_id?:unknown}|null;error?:unknown}
type Receipt={data?:unknown;error?:unknown}
const identifier=/^[a-f\d]{8}(?:-[a-f\d]{4}){3}-[a-f\d]{12}$/i

/** A failed lookup starts no write; after a write starts, only an exact receipt
 * or a definite database rejection is enough to enable another submission. */
export async function saveWorkplace(
 id:string,read:(signal:AbortSignal)=>PromiseLike<Lookup>,
 update:(id:string,eventId:string,signal:AbortSignal)=>PromiseLike<Receipt>,
 parent?:AbortSignal,
){
 let eventId:unknown
 try{
  const result=await withRequestDeadline(3500,read,parent)
  if(result?.error===null)eventId=result.data?.event_id
 }catch{/* No write has started. */}
 if(typeof eventId!=='string'||!identifier.test(eventId)||parent?.aborted)return {code:'workplace_edit_rejected'} as const
 const verifiedEventId=eventId
 try{
  await confirmPlatformRow(id,(id,signal)=>update(id,verifiedEventId,parent?AbortSignal.any([signal,parent]):signal))
 }catch(error){
  if(error instanceof PlatformOperationFailure&&error.kind==='rejected')return {code:'workplace_edit_rejected'} as const
  throw error
 }
 return {saved:true} as const
}

type WorkplaceOrder={data?:{sort_order?:unknown}|null;error?:unknown}

/** Existing display order is a precondition, not an excuse to guess or to
 * start another insert after the connection to the first write was lost. */
export async function insertWorkplace(
 order:number|null,read:(signal:AbortSignal)=>PromiseLike<WorkplaceOrder>,
 insert:(id:string,order:number,signal:AbortSignal)=>PromiseLike<Receipt>,
 parent?:AbortSignal,
){
 let next=order
 if(next===null){
  try{
   const result=await withRequestDeadline(3500,read,parent)
   if(result?.error===null){
    const previous=result.data===null?-10:result.data?.sort_order
    if(typeof previous==='number'&&Number.isInteger(previous)&&previous>=-10&&previous<=10000)
     next=Math.min(10000,previous+10)
   }
  }catch{/* No insert has started. */}
 }
 if(next===null||parent?.aborted)return {code:'workplace_edit_rejected'} as const
 const verifiedOrder=next
 try{
  await confirmPlatformRow(crypto.randomUUID(),(id,signal)=>insert(id,verifiedOrder,parent?AbortSignal.any([signal,parent]):signal))
 }catch(error){
  if(error instanceof PlatformOperationFailure&&error.kind==='rejected')return {code:'workplace_edit_rejected'} as const
  throw error
 }
 return {saved:true} as const
}
