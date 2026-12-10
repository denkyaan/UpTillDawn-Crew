'use client'

import {useId,useRef,useState,type FormEvent} from 'react'
import {parseBrusselsRosterTime,RosterTimeError,type BrusselsClockOccurrence} from '@/lib/administration/roster-local-time'
import type {DrawerDesk,DrawerWindow} from '@/lib/sales/ordinary-drawer-closeout'

const copy={
 nl:['Kasvenster plannen','Kies een actieve Tokens- of Merch-kassa. Gebruik Brusselse tijd en plan vooraf, binnen de looptijd van het evenement.','Werkplek kiezen','Begintijd','Eindtijd','Kies welke keer dit tijdstip voorkomt','Eerste keer (zomertijd)','Tweede keer (wintertijd)','Dit tijdstip bestaat niet door het ingaan van de zomertijd. Kies een ander tijdstip.','Kies een geldige begin- en eindtijd. De eindtijd moet na de begintijd liggen.','Kasvenster opslaan','Kasvenster ingepland','Er is geen actieve eigen Tokens- of Merch-kassa in deze selectie.','Dit kasvenster overlapt met een bestaande periode. Kies andere tijden.','Opslag niet bevestigd. Controleer dezelfde aanvraag opnieuw; dit kan geen tweede venster aanmaken.','De periode moet nog beginnen en binnen het evenement passen.','De kassa is niet meer beschikbaar. Laad de kasvensters opnieuw.','Dezelfde aanvraag opnieuw controleren'],
 en:['Schedule drawer period','Choose an active Tokens or Merchandise register. Use Brussels time and schedule ahead, within the event dates.','Choose workplace','Start time','End time','Choose which occurrence of this time to use','First occurrence (summer time)','Second occurrence (winter time)','This time does not exist when the clocks move forward. Choose a different time.','Enter valid start and end times. The end must be after the start.','Save drawer period','Drawer period scheduled','There is no active own Tokens or Merchandise register in this selection.','This drawer period overlaps an existing one. Choose different times.','Save not verified. Retry the same request; this cannot create a second drawer period.','The period must start in the future and fit within the event.','The register is no longer available. Reload the drawer periods.','Recheck the same request'],
 fr:['Planifier une période de caisse','Choisissez une caisse active pour les jetons ou les produits dérivés. Utilisez l’heure de Bruxelles et planifiez avant le début de la période, dans les dates de l’événement.','Choisir un poste','Heure de début','Heure de fin','Choisir laquelle des deux occurrences utiliser','Première occurrence (heure d’été)','Deuxième occurrence (heure d’hiver)','Cette heure n’existe pas lors du passage à l’heure d’été. Choisissez une autre heure.','Saisissez des dates et heures valides. La fin doit suivre le début.','Enregistrer la période de caisse','Période de caisse planifiée','Cette sélection ne comporte aucune caisse interne active pour les jetons ou les produits dérivés.','Cette période chevauche une période existante. Choisissez d’autres horaires.','Enregistrement non vérifié. Réessayez la même demande : elle ne peut pas créer une deuxième période.','La période doit commencer dans le futur et respecter les dates de l’événement.','La caisse n’est plus disponible. Rechargez les périodes de caisse.','Vérifier à nouveau la même demande'],
 de:['Kassenzeitraum planen','Wähle eine aktive Token- oder Merch-Kasse. Verwende Brüsseler Ortszeit und plane im Voraus innerhalb der Veranstaltungszeiten.','Arbeitsplatz wählen','Beginn','Ende','Wähle, welches Auftreten dieser Uhrzeit gemeint ist','Erstes Auftreten (Sommerzeit)','Zweites Auftreten (Winterzeit)','Diese Uhrzeit entfällt bei der Umstellung auf Sommerzeit. Wähle eine andere Uhrzeit.','Gib gültige Start- und Endzeiten ein. Das Ende muss nach dem Beginn liegen.','Kassenzeitraum speichern','Kassenzeitraum geplant','In dieser Auswahl ist keine eigene Token- oder Merch-Kasse aktiv.','Dieser Zeitraum überschneidet sich mit einem bestehenden Zeitraum. Wähle andere Zeiten.','Speichern nicht bestätigt. Wiederhole dieselbe Anfrage, um keinen zweiten Zeitraum anzulegen.','Der Zeitraum muss in der Zukunft beginnen und innerhalb der Veranstaltung liegen.','Die Kasse ist nicht mehr verfügbar. Lade die Kassenzeiträume erneut.','Dieselbe Anfrage erneut prüfen'],
} as const

type WallTime={time:string;repeated:''|BrusselsClockOccurrence}
type PlanOutcome='saved'|'overlap'|'invalid'|'unavailable'|'unverified'

function interpret(input:WallTime){
 if(!input.time)return {instant:null,reason:null}
 try{return {instant:parseBrusselsRosterTime(input.time,input.repeated||undefined),reason:null}}
 catch(error){return {instant:null,reason:error instanceof RosterTimeError?error.reason:'invalid'}}
}
export function OrdinaryDrawerPlanner({desks,locale,names,busy,plan,onPending}:{
 desks:DrawerDesk[];locale:keyof typeof copy;names:Record<string,string>;busy:boolean
 plan:(window:DrawerWindow)=>Promise<PlanOutcome>;onPending:(pending:boolean)=>void
}){
 const text=copy[locale],id=useId(),inFlight=useRef(false),attempt=useRef<DrawerWindow|null>(null)
 const [desk,setDesk]=useState(''),[start,setStart]=useState<WallTime>({time:'',repeated:''})
 const [end,setEnd]=useState<WallTime>({time:'',repeated:''}),[outcome,setOutcome]=useState<PlanOutcome|null>(null)
 const [retry,setRetry]=useState(false)
 const a=interpret(start),b=interpret(end),selected=desks.find(d=>d.workplaceId===desk)
 const ordered=Boolean(a.instant&&b.instant&&a.instant.getTime()<b.instant.getTime())
 function change(){if(!retry)setOutcome(null)}
 async function save(event:FormEvent<HTMLFormElement>){
  event.preventDefault()
  if(busy||inFlight.current)return
  let window=attempt.current
  if(!window){
   if(!selected||!a.instant||!b.instant||!ordered)return
   window={...selected,id:crypto.randomUUID(),startsAt:a.instant.toISOString(),endsAt:b.instant.toISOString()}
   attempt.current=window
  }
  inFlight.current=true;onPending(true);setOutcome(null)
  let result:PlanOutcome
  try{result=await plan(window)}catch{result='unverified'}
  finally{inFlight.current=false}
  if(result!=='unverified'){attempt.current=null;onPending(false)}
  setRetry(result==='unverified');setOutcome(result)
  if(result==='saved'){setStart({time:'',repeated:''});setEnd({time:'',repeated:''})}
 }
 function field(label:string,input:WallTime,state:ReturnType<typeof interpret>,set:(v:WallTime)=>void,key:string){
  return <div className="min-w-0 space-y-1">
   <label className="grid gap-1">{label}<input type="datetime-local" value={input.time} required aria-describedby={id+'-planning-help'}
    aria-invalid={state.reason==='invalid'||state.reason==='missing'} className="min-w-0 rounded border bg-background p-2"
    onChange={event=>{set({time:event.target.value,repeated:''});change()}}/></label>
   {(state.reason==='ambiguous'||input.repeated!=='')&&<label className="grid gap-1">{label}: {text[5]}
    <select value={input.repeated} className="rounded border bg-background p-2" required
     onChange={event=>{const value=event.target.value;set({...input,repeated:value==='earlier'||value==='later'?value:''});change()}}>
     <option value="">{text[5]}</option><option value="earlier">{text[6]}</option><option value="later">{text[7]}</option>
    </select>
   </label>}
   {state.reason==='missing'&&<p role="alert" data-drawer-time-gap={key}>{text[8]}</p>}
  </div>
 }
 return <form className="space-y-2 rounded border p-3" data-drawer-planner onSubmit={save} aria-labelledby={id+'-planning'}>
  <h3 id={id+'-planning'} className="font-bold">{text[0]}</h3>
  <p id={id+'-planning-help'}>{text[1]}</p>
  {!desks.length?<p role="status">{text[12]}</p>:<>
   <fieldset disabled={busy||retry} className="min-w-0 space-y-2">
    <select value={desk} aria-label={text[2]} required aria-describedby={id+'-planning-help'} className="max-w-full rounded border bg-background p-2"
     onChange={event=>{setDesk(event.target.value);change()}}>
     <option value="">{text[2]}</option>{desks.map(item=><option key={item.workplaceId} value={item.workplaceId}>{names[item.workplaceId]??item.workplaceId}</option>)}
    </select>
    <div className="grid gap-2 sm:grid-cols-2">{field(text[3],start,a,setStart,'start')}{field(text[4],end,b,setEnd,'end')}</div>
    {(a.reason==='invalid'||b.reason==='invalid'||(a.instant&&b.instant&&!ordered))&&<p role="alert">{text[9]}</p>}
   </fieldset>
   <button type="submit" disabled={busy||(!retry&&(!selected||!ordered))} className="rounded border px-3 py-2">{text[retry?17:10]}</button>
  </>}
  {outcome==='saved'&&<p role="status">{text[11]}</p>}
  {outcome&&outcome!=='saved'&&<p role="alert">{text[{overlap:13,unverified:14,invalid:15,unavailable:16}[outcome]]}</p>}
 </form>
}
