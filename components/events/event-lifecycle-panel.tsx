'use client'

import {useRef,useState} from 'react'
import {createClient} from '@/lib/supabase/crew-client'
import {requestQueryOnce,withRequestDeadline,type CancellableQuery} from '@/lib/request-deadline'
import {observeEventLifecycleReceipt,type LifecycleReply} from '@/lib/events/event-lifecycle-receipt'
import {eventSteps,lifecycleProgress,phases,suggestedLocalDay,type automaticEventSteps,type EventConfirmations,type EventStep,type StepState} from '@/lib/events/event-lifecycle-checklist'
import {phaseTitles,pickLifecycle,stepLabels,type LifecycleLocale} from '@/lib/events/event-lifecycle-copy'
import type {EventCommandWorkspace} from '@/lib/events/event-command-navigation'
import {eventLifecycleDestination} from '@/lib/events/event-lifecycle-navigation'

const ui={
 title:['Checklist van A tot Z','A–Z checklist','Checklist de A à Z','Checkliste von A bis Z'],
 advisory:['Dit is een opvolglijst. Afvinken publiceert niets, opent geen deuren en voert geen betalingen uit.','This is a tracking list. Checking a step does not publish, open gates or make payments.','Cette liste sert au suivi. Cocher une étape ne publie rien, n’ouvre pas les portes et ne paie rien.','Diese Liste dient der Nachverfolgung. Abhaken veröffentlicht nichts, öffnet keine Türen und löst keine Zahlungen aus.'],
 perArtist:['Controleer dit voor elke artiest in het boekingsdossier.','Verify each artist in their booking dossier.','Vérifiez chaque artiste dans son dossier de réservation.','Jeden Künstler in der zugehörigen Buchungsakte prüfen.'],
 preparation:['Voorbereiding','Preparation','Préparation','Vorbereitung'],
 eventDay:['Eventdag','Event day','Jour J','Veranstaltungstag'],
 after:['Na het evenement','After the event','Après l’événement','Nach der Veranstaltung'],
 next:['Volgende stap','Next step','Prochaine étape','Nächster Schritt'],
 all:['Alle stappen zijn verwerkt.','All steps handled.','Toutes les étapes sont traitées.','Alle Schritte sind erledigt.'],
 auto:['Automatische controle','Automatic check','Contrôle automatique','Automatische Prüfung'],
 unknown:['Niet bevestigd','Unverified','Non confirmé','Nicht bestätigt'],
 evidence:['Niet alle controles konden worden bevestigd. Vernieuw de pagina om opnieuw te controleren.','Not all checks could be confirmed. Refresh the page to check again.','Certains contrôles n’ont pas pu être confirmés. Actualisez la page pour réessayer.','Nicht alle Prüfungen konnten bestätigt werden. Lade die Seite für eine erneute Prüfung neu.'],
 manual:['Manuele bevestiging','Manual confirmation','Confirmation manuelle','Manuelle Bestätigung'],
 readOnly:['Alleen-lezen','Read only','Lecture seule','Schreibgeschützt'],
 open:['Open','Open','À faire','Offen'],
 complete:['In orde','Done','En ordre','Erledigt'],
 blocked:['Geblokkeerd','Blocked','Bloqué','Blockiert'],
 not_applicable:['Niet van toepassing','Not applicable','Non applicable','Nicht zutreffend'],
 deadline:['Richtdatum','Suggested date','Date indicative','Richtdatum'],
 organizer:['Organisator','Organizer','Organisateur','Organisation'],
 finance:['Administratie','Administration','Administration','Verwaltung'],
 operations:['Eventverantwoordelijke','Event lead','Responsable événement','Veranstaltungsleitung'],
 crew:['Crewplanning','Crew planning','Planning équipe','Teamplanung'],
 cash:['Kassaverantwoordelijke','Register lead','Responsable caisse','Kassenleitung'],
 unavailable:['Bevestigingen konden niet worden geladen. Vernieuw de pagina.','Confirmations could not be loaded. Refresh the page.','Impossible de charger les confirmations. Actualisez la page.','Bestätigungen konnten nicht geladen werden. Seite neu laden.'],
 failure:['Niet opgeslagen. Probeer opnieuw.','Not saved. Try again.','Non enregistré. Réessayez.','Nicht gespeichert. Erneut versuchen.'],
 unconfirmed:['Opslaan niet bevestigd. Controleer eerst de status.','Save not confirmed. Check its status first.','Enregistrement non confirmé. Vérifiez d’abord son statut.','Speichern nicht bestätigt. Prüfe zuerst den Status.'],
 check:['Status controleren','Check status','Vérifier le statut','Status prüfen'],
 checked:['Status gecontroleerd. Er is niets opnieuw opgeslagen.','Status checked. No change was saved again.','Statut vérifié. Aucune modification n’a été enregistrée à nouveau.','Status geprüft. Es wurde nichts erneut gespeichert.'],
 retry:['Opnieuw proberen','Try again','Réessayer','Erneut versuchen'],
 saved:['Opgeslagen.','Saved.','Enregistré.','Gespeichert.'],
 local:['Open onderdeel','Open section','Ouvrir la rubrique','Bereich öffnen'],
} as const

type Rpc=(name:'upt_admin_event_lifecycle_set'|'upt_admin_event_lifecycle_get',args:{
 p_event:string;p_step?:EventStep;p_state?:StepState
})=>CancellableQuery<LifecycleReply>
type Attempt={step:EventStep;state:StepState}

export function EventLifecyclePanel({event,locale,automatic,initial,unavailable,workspace='crew'}:{event:{id:string;status:string;startAt:string;endAt:string};
 locale:LifecycleLocale;automatic:ReturnType<typeof automaticEventSteps>;initial:EventConfirmations;unavailable:boolean;workspace?:EventCommandWorkspace}){
 const [manual,setManual]=useState(initial)
 const [pending,setPending]=useState<EventStep|null>(null)
 const [result,setResult]=useState<{step:EventStep;message:'saved'|'failure'|'unconfirmed'|'checked'}|null>(null)
 const busy=useRef(false)
 const held=useRef<Attempt|null>(null)
 const t=(key:keyof typeof ui)=>pickLifecycle(ui[key],locale)
 const text=(step:EventStep)=>pickLifecycle(stepLabels[step],locale)
 const viewOnly=event.status==='archived'||event.status==='cancelled'||unavailable
 const progress=lifecycleProgress(automatic,manual,unavailable)
 const unverifiedAutomatic=progress.entries.some(x=>x.source==='automatic'&&x.state==='unknown')
 const unknown=progress.entries.some(x=>x.state==='unknown')
 const nextPhase=progress.next?eventSteps[progress.next].phase:null
 function ask(name:Parameters<Rpc>[0],args:Parameters<Rpc>[1]){
  return withRequestDeadline(8000,signal=>requestQueryOnce((createClient().rpc as unknown as Rpc)(name,args),signal))
 }
 function hold(attempt:Attempt){
  held.current=attempt
  setResult({step:attempt.step,message:'unconfirmed'})
 }
 async function setStep(step:EventStep,state:StepState){
  if(viewOnly||busy.current||held.current||eventSteps[step].source!=='manual')return
  busy.current=true;setPending(step);setResult(null)
  const attempt={step,state}
  try{
   const response=await ask('upt_admin_event_lifecycle_set',{p_event:event.id,p_step:step,p_state:state})
   const observed=observeEventLifecycleReceipt(response,attempt)
   if(observed.kind==='rejected'){setResult({step,message:'failure'});return}
   if(observed.kind==='unconfirmed'){hold(attempt);return}
   setManual(observed.confirmations);setResult({step,message:'saved'})
  }catch{hold(attempt)}
  finally{busy.current=false;setPending(null)}
 }
 async function recheck(){
  const attempt=held.current
  if(!attempt||busy.current)return
  busy.current=true;setPending(attempt.step)
  try{
   const observed=observeEventLifecycleReceipt(await ask('upt_admin_event_lifecycle_get',{p_event:event.id}))
   if(observed.kind!=='confirmed')return
   setManual(observed.confirmations)
   held.current=null
   setResult({step:attempt.step,message:(observed.confirmations[attempt.step]?.state??'open')===attempt.state?'saved':'checked'})
  }catch{/* Leave the same retry action available without replaying the save. */}
  finally{busy.current=false;setPending(null)}
 }
 return <section aria-labelledby="event-checklist-title" className="space-y-4 rounded-2xl border p-4 sm:p-5" data-event-lifecycle>
  <div className="flex flex-wrap justify-between gap-2">
   <h2 id="event-checklist-title" className="text-xl font-black">{t('title')}</h2>
   <span className="font-bold">{unknown?t('unknown'):progress.done+'/'+progress.total}{viewOnly?' · '+t('readOnly'):''}</span>
  </div>
  <p className="text-sm text-muted-foreground">{t('advisory')}</p>
  {unavailable&&<p role="alert">{t('unavailable')}</p>}
  {unverifiedAutomatic&&<p role="alert">{t('evidence')}</p>}
  {(unavailable||unverifiedAutomatic)&&<a href="" className="inline-flex rounded-lg border px-3 py-2 text-sm font-semibold">{t('retry')}</a>}
  {progress.next?<a href={'#event-step-'+progress.next} className="block rounded-xl border p-3 font-semibold">{t('next')}: {text(progress.next)}</a>:<p>{t('all')}</p>}
  {phases.map((phase,index)=>{
   const entries=progress.entries.filter(x=>x.phase===phase)
   const applicable=entries.filter(x=>x.state!=='not_applicable')
   const group=phase==='create'?'preparation':phase==='opening'?'eventDay':phase==='closing'?'after':null
   return <div key={phase} className="space-y-2">
    {group&&<h3 className="pt-2 text-base font-bold">{t(group)}</h3>}
    <details open={phase===nextPhase||undefined} className="rounded-xl border">
    <summary className="flex cursor-pointer flex-wrap items-center justify-between gap-2 p-3 font-semibold">
     <span>{index+1}. {pickLifecycle(phaseTitles[phase],locale)}</span>
     <span className="text-sm">{applicable.some(x=>x.state==='unknown')?t('unknown'):applicable.filter(x=>x.state==='complete').length+'/'+applicable.length}</span>
    </summary>
    {phase==='artists'&&<p className="px-3 pb-3 text-sm text-muted-foreground">{t('perArtist')}</p>}
    <ul className="divide-y border-t">
     {entries.map(x=>{
      const due=suggestedLocalDay(x.anchor==='end'?event.endAt:event.startAt,x.days)
      const href=eventLifecycleDestination(workspace,x.id,event.id)
      const title=text(x.id)
      return <li id={'event-step-'+x.id} key={x.id} className="flex flex-wrap items-center justify-between gap-3 p-3 scroll-mt-24">
       <div className="min-w-0">
        <p className="font-semibold">{title}</p>
        <p className="text-xs text-muted-foreground">{t(x.owner)} · {t(x.source==='automatic'?'auto':'manual')}{due?' · '+t('deadline')+' '+due:''}</p>
        {href&&<a href={href} className="text-xs font-semibold underline">{t('local')}</a>}
        {result?.step===x.id&&<div className="space-y-1">
         <p role={result.message==='saved'||result.message==='checked'?'status':'alert'} className="text-sm">{t(result.message)}</p>
         {result.message==='unconfirmed'&&<button type="button" disabled={pending!==null} onClick={()=>void recheck()}
          className="rounded-lg border px-3 py-2 text-sm font-semibold">{t('check')}</button>}
        </div>}
       </div>
       {x.source==='manual'&&!viewOnly?<select aria-label={title} value={x.state} disabled={pending!==null||result?.message==='unconfirmed'} className="rounded-lg border bg-background p-2"
        onChange={event=>void setStep(x.id,event.currentTarget.value as StepState)}>
        {(['open','complete','blocked',...(x.optional?['not_applicable']:[])] as StepState[]).map(state=><option key={state} value={state}>{t(state)}</option>)}
       </select>:<span className="rounded-lg border px-3 py-1 text-sm font-semibold">{t(x.state)}</span>}
      </li>
     })}
    </ul>
   </details></div>
  })}
 </section>
}
