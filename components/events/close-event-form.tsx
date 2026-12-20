"use client"

import {useId,useRef,useState,type FormEvent} from 'react'
import {useRouter} from 'next/navigation'
import {closeEvent} from '@/lib/actions/events'
import {withRequestDeadline} from '@/lib/request-deadline'

const closeEventCopy={
 nl:{heading:'Post-event afsluiting',summary:'Verwerk eerst de werkuren, sluitchecklists, incidenten en voorraadafwijkingen.',force:'Geforceerd afsluiten',reason:'Reden voor geforceerd afsluiten',help:'Minstens 5 tekens. Leg uit waarom je het evenement afsluit terwijl er nog werk openstaat.',submit:'Evenement afsluiten',pending:'Evenement wordt afgesloten…',check:'Status opnieuw laden',unknown:'De afsluiting kon niet worden bevestigd. Controleer de status op deze pagina voordat je opnieuw afsluit.'},
 fr:{heading:'Clôture de l’événement',summary:'Traitez d’abord les heures de travail, les listes de fermeture, les incidents et les écarts de stock.',force:'Forcer la clôture',reason:'Motif de la clôture forcée',help:'Au moins 5 caractères. Expliquez pourquoi vous clôturez l’événement alors que des tâches restent à faire.',submit:'Clôturer l’événement',pending:'Clôture en cours…',check:'Recharger le statut',unknown:'La clôture n’a pas pu être confirmée. Vérifiez le statut sur cette page avant de réessayer.'},
 en:{heading:'Post-event closure',summary:'First resolve work hours, closing checklists, incidents, and inventory discrepancies.',force:'Force closure',reason:'Reason for forced closure',help:'At least 5 characters. Explain why you are closing the event with outstanding work.',submit:'Close event',pending:'Closing event…',check:'Reload event status',unknown:'Closure could not be confirmed. Check the status on this page before trying again.'},
 de:{heading:'Veranstaltungsabschluss',summary:'Bearbeite zuerst die Arbeitszeiten, Abschlusschecklisten, Vorfälle und Bestandsabweichungen.',force:'Abschluss erzwingen',reason:'Grund für den erzwungenen Abschluss',help:'Mindestens 5 Zeichen. Erkläre, warum du die Veranstaltung trotz offener Aufgaben abschließt.',submit:'Veranstaltung abschließen',pending:'Veranstaltung wird abgeschlossen…',check:'Status neu laden',unknown:'Der Abschluss konnte nicht bestätigt werden. Prüfe den Status auf dieser Seite vor einem erneuten Versuch.'},
} as const

export function CloseEventForm({eventId,locale}:{eventId:string;locale:keyof typeof closeEventCopy}){
 const copy=closeEventCopy[locale]
 const router=useRouter()
 const descriptionId=useId()
 const locked=useRef(false)
 const [forced,setForced]=useState(false)
 const [reason,setReason]=useState('')
 const [state,setState]=useState<'ready'|'pending'|'sent'|'uncertain'>('ready')

 async function submit(event:FormEvent<HTMLFormElement>){
  event.preventDefault()
  if(locked.current||(forced&&reason.trim().length<5))return
  const body=new FormData(event.currentTarget)
  locked.current=true
  setState('pending')
  try{
   await withRequestDeadline(11_000,()=>closeEvent(body))
   setState('sent')
   router.refresh()
  }catch{setState('uncertain')}
 }

 return <section className="space-y-3 rounded-2xl border border-amber-500/30 p-5" data-event-close data-no-translate>
  <div><h2 className="text-xl font-black">{copy.heading}</h2><p className="text-sm text-muted-foreground">{copy.summary}</p></div>
  <form onSubmit={submit} aria-busy={state==='pending'}>
   <input type="hidden" name="event_id" value={eventId}/>
   <fieldset disabled={state!=='ready'} className="space-y-3">
    <label className="flex items-center gap-2"><input type="checkbox" name="force" checked={forced} onChange={event=>setForced(event.currentTarget.checked)}/> {copy.force}</label>
    {forced&&<div className="space-y-1">
     <label className="block font-semibold">{copy.reason}<textarea name="reason" required minLength={5} maxLength={1000} aria-describedby={descriptionId} value={reason} onChange={event=>setReason(event.currentTarget.value)} className="mt-1 block w-full rounded-xl border bg-background p-3"/></label>
     <p id={descriptionId} className="text-sm text-muted-foreground">{copy.help}</p>
    </div>}
    <button disabled={forced&&reason.trim().length<5} className="rounded-xl bg-violet-600 px-4 py-3 font-bold text-white disabled:opacity-50">{state==='pending'?copy.pending:copy.submit}</button>
   </fieldset>
  </form>
  {state==='uncertain'&&<p role="alert" className="text-sm text-amber-500">{copy.unknown}</p>}
  {(state==='uncertain'||state==='sent')&&<button type="button" onClick={()=>window.location.reload()} className="rounded-xl border px-4 py-2 font-semibold">{copy.check}</button>}
 </section>
}
