'use client'

import {useId,useState} from 'react'
import {staffCashReturn} from './staff-cash-return-copy'

const copy={
 nl:['De vorige ontvangststap is onderbroken. Maak geen nieuwe bestelling tot je weet wat je hebt ontvangen.','Geen bonnetjes ontvangen of bonnetjes teruggegeven','Vrijgeven','Deze stap kon niet worden vrijgegeven. Als de vorige tab nog open is, rond het daar af. Probeer anders opnieuw.'],
 en:['The previous tender step was interrupted. Do not start a new order until you know what you took.','No vouchers taken or vouchers returned','Release register','This step could not be released. If the previous tab is still open, finish there. Otherwise try again.'],
 fr:['L’étape de réception précédente a été interrompue. Ne commencez pas de nouvelle commande avant de vérifier ce que vous avez reçu.','Aucun bon reçu ou bons rendus','Libérer la caisse','Impossible de libérer cette étape. Si l’onglet précédent est encore ouvert, terminez dans cet onglet. Sinon, réessayez.'],
 de:['Die vorherige Entgegennahme wurde unterbrochen. Beginne keine neue Bestellung, bis klar ist, was du angenommen hast.','Keine Bons angenommen oder Bons zurückgegeben','Kasse freigeben','Dieser Schritt konnte nicht freigegeben werden. Schließe ihn im vorigen Tab ab, falls er noch offen ist. Versuche es sonst erneut.'],
} as const

export function StaffInterruptedTender({locale,paper,busy,resolve}:{
 locale:keyof typeof copy;paper:boolean;busy:boolean;resolve:(confirmed:boolean)=>Promise<boolean|undefined>;
}){
 const id=useId()
 const [returned,setReturned]=useState(false)
 const [failed,setFailed]=useState(false)
 const [message,paperReturned,release,error]=copy[locale]
 return <div data-staff-interrupted-tender className="space-y-2 rounded border p-3">
  <p id={id} role="alert">{message}</p>
  <label className="flex items-start gap-2">
   <input type="checkbox" checked={returned} disabled={busy} onChange={event=>setReturned(event.target.checked)} aria-describedby={id}/>
   {paper?paperReturned:staffCashReturn[locale][0]}
  </label>
  <button type="button" className="rounded border px-3 py-2" disabled={!returned||busy} onClick={()=>{
   setFailed(false)
   void resolve(returned).then(ok=>{if(!ok)setFailed(true)})
  }}>{release}</button>
  {failed&&<p role="status">{error}</p>}
 </div>
}
