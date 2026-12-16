import {withRequestDeadline} from '../request-deadline.ts'

export const financeContactUnconfirmed={
 nl:'Het opslaan van de relatie is niet bevestigd. Controleer de relatielijst voordat je opnieuw opslaat.',
 fr:'L’enregistrement du contact n’est pas confirmé. Vérifiez la liste des contacts avant de réessayer.',
 en:'Saving the contact could not be confirmed. Check the contact list before trying again.',
 de:'Das Speichern des Kontakts ist nicht bestätigt. Prüfe die Kontaktliste, bevor du es erneut versuchst.',
} as const

export const financeDraftUnconfirmed={
 nl:'Opslaan is niet bevestigd. Controleer de documentenlijst voordat je opnieuw opslaat.',
 fr:'Enregistrement non confirmé. Vérifiez la liste des documents avant de réessayer.',
 en:'The save was not confirmed. Check the document list before trying again.',
 de:'Speichern nicht bestätigt. Prüfe die Dokumentenliste, bevor du es erneut versuchst.',
} as const

export async function confirmFinanceWrite(id:string,write:()=>PromiseLike<{data?:unknown;error?:unknown}>){
 try{
  const result=await withRequestDeadline(8000,write)
  if(result?.error===null&&Array.isArray(result.data)&&result.data.length===1&&result.data[0]?.id===id)return 'saved'
  const code=(result?.error as {code?:unknown}|null)?.code
  if(code==='23505'||code==='23502'||code==='23514'||code==='42501'||code==='22P02')return 'rejected'
 }catch{/* An interrupted response never proves the write failed. */}
 return 'unconfirmed'
}
