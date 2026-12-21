import {useRef,useState,type FormEvent} from "react"
import {useSession} from "../lib/session"
import {useLocale} from "../lib/use-locale"
import {usePrivateQuery} from "../lib/use-private-query"
import {ownShifts,type Shift,type ShiftLabel} from "../lib/operational-reads"
import {submitOwnIncident,type IncidentInput} from "../lib/transactional-operations"
import {MIGRATION_WRITES_ENABLED} from "../lib/operational-writes"
import {optionalIncidentLocation} from "../../../lib/optional-incident-location"

const recoveryCopy={
 nl:{event:"Kies opnieuw een evenement",workplace:"Deze werkplek is niet meer beschikbaar",retryEvent:"Je gekozen evenement is niet meer beschikbaar. Kies opnieuw; je tekst blijft bewaard.",retryWorkplace:"Kies een andere werkplek of ga verder zonder werkplek; je tekst blijft bewaard."},
 en:{event:"Choose an event again",workplace:"This workplace is no longer available",retryEvent:"Your selected event is no longer available. Choose again; your text is kept.",retryWorkplace:"Choose a different workplace or continue without one; your text is kept."},
 fr:{event:"Choisir à nouveau un événement",workplace:"Ce poste n’est plus disponible",retryEvent:"L’événement choisi n’est plus disponible. Choisissez à nouveau ; votre texte est conservé.",retryWorkplace:"Choisissez un autre poste ou continuez sans poste ; votre texte est conservé."},
 de:{event:"Veranstaltung erneut auswählen",workplace:"Dieser Arbeitsplatz ist nicht mehr verfügbar",retryEvent:"Die gewählte Veranstaltung ist nicht mehr verfügbar. Wählen Sie erneut; Ihr Text bleibt erhalten.",retryWorkplace:"Wählen Sie einen anderen Arbeitsplatz oder fahren Sie ohne fort; Ihr Text bleibt erhalten."},
} as const

const categories=["general","medical","safety","security","equipment","technical","staff"] as const
const urgency=["normal","high","urgent"] as const
const incidentCopy={
 nl:{
  urgencyLabel:"Urgentie",
  invalidMessage:"Gebruik na het weglaten van spaties 3 tot 4.000 tekens voor je melding.",
  invalidPeople:"Gebruik maximaal 2.000 tekens voor betrokken personen.",
  title:"Urgent incident melden",
  eventLabel:"Evenement",
  workplaceLabel:"Werkplek",
  noWorkplace:"Geen specifieke werkplek",
  category:"Categorie",
  urgency:["Normaal", "Hoog", "Urgent"],
  people:"Betrokken personen",
  message:"Wat is er gebeurd?",
  submitting:"Verzenden…",
  submit:"Incident indienen",
  hold:"Nieuwe incidenten zijn hier nog geblokkeerd.",
  onlineFailure:"Geen serverbevestiging. Je tekst blijft bewaard. Probeer opnieuw; de melding wordt niet dubbel geregistreerd.",
  offline:"Offline: Nog niet verzonden. Je tekst blijft bewaard zolang dit formulier open is.",
  sent:"Incident door de server bevestigd. De verantwoordelijke kan het nu behandelen.",
  hint:"De server moet je melding bevestigen. Het formulier verstuurt niets automatisch.",
  help:"Beschrijf kort wat er is gebeurd en vermeld alleen noodzakelijke gegevens.",
  unavailable:"Je shifts konden niet worden geladen.",
  retry:"Opnieuw proberen",
  empty:"Geen beschikbare evenementen voor je shifts.",
  loading:"Shifts laden…",
  categories:["Algemeen", "Medisch", "Veiligheid", "Beveiliging", "Materiaal", "Technisch", "Personeel"],
 },
 en:{
  urgencyLabel:"Urgency",
  invalidMessage:"Enter at least 3 and at most 4,000 characters, not counting spaces at the beginning or end.",
  invalidPeople:"Use no more than 2,000 characters for people involved.",
  title:"Report an urgent incident",
  eventLabel:"Event",
  workplaceLabel:"Workplace",
  noWorkplace:"No specific workplace",
  category:"Category",
  urgency:["Normal", "High", "Urgent"],
  people:"People involved",
  message:"What happened?",
  submitting:"Sending…",
  submit:"Submit incident",
  hold:"New incidents cannot yet be reported here.",
  onlineFailure:"No server confirmation. Your text is kept. Try again; the incident will not be recorded twice.",
  offline:"Offline: Not sent yet. Your text is kept while this form is open.",
  sent:"Incident confirmed by the server. Your supervisor can now handle it.",
  hint:"The server must confirm your report. This form does not send anything automatically.",
  help:"Briefly describe what happened and include only necessary information.",
  unavailable:"Could not load your shifts.",
  retry:"Try again",
  empty:"No available events for your shifts.",
  loading:"Loading shifts…",
  categories:["General", "Medical", "Safety", "Security", "Equipment", "Technical", "Staff"],
 },
 fr:{
  urgencyLabel:"Urgence",
  invalidMessage:"Saisissez entre 3 et 4 000 caractères, sans compter les espaces au début ou à la fin.",
  invalidPeople:"Utilisez au maximum 2 000 caractères pour les personnes concernées.",
  title:"Signaler un incident urgent",
  eventLabel:"Événement",
  workplaceLabel:"Poste",
  noWorkplace:"Aucun poste précis",
  category:"Catégorie",
  urgency:["Normale", "Élevée", "Urgente"],
  people:"Personnes concernées",
  message:"Que s’est-il passé ?",
  submitting:"Envoi…",
  submit:"Envoyer le signalement",
  hold:"Il n’est pas encore possible de signaler un incident ici.",
  onlineFailure:"Aucune confirmation du serveur. Votre texte est conservé. Réessayez : le signalement ne sera pas enregistré deux fois.",
  offline:"Hors ligne : Pas encore envoyé. Votre texte est conservé tant que ce formulaire reste ouvert.",
  sent:"Signalement confirmé par le serveur. Le responsable peut maintenant le traiter.",
  hint:"Le serveur doit confirmer votre signalement. Ce formulaire n’envoie rien automatiquement.",
  help:"Décrivez brièvement les faits et indiquez uniquement les informations nécessaires.",
  unavailable:"Impossible de charger vos services.",
  retry:"Réessayer",
  empty:"Aucun événement disponible pour vos services.",
  loading:"Chargement des services…",
  categories:["Général", "Médical", "Sécurité", "Sûreté", "Matériel", "Technique", "Personnel"],
 },
 de:{
  urgencyLabel:"Dringlichkeit",
  invalidMessage:"Gib zwischen 3 und 4.000 Zeichen ein. Leerzeichen am Anfang und Ende zählen nicht.",
  invalidPeople:"Verwende höchstens 2.000 Zeichen für beteiligte Personen.",
  title:"Dringenden Vorfall melden",
  eventLabel:"Veranstaltung",
  workplaceLabel:"Arbeitsplatz",
  noWorkplace:"Kein bestimmter Arbeitsplatz",
  category:"Kategorie",
  urgency:["Normal", "Hoch", "Dringend"],
  people:"Beteiligte Personen",
  message:"Was ist passiert?",
  submitting:"Wird gesendet…",
  submit:"Vorfall melden",
  hold:"Neue Vorfälle können hier noch nicht gemeldet werden.",
  onlineFailure:"Keine Bestätigung vom Server. Dein Text bleibt erhalten. Versuche es erneut; die Meldung wird nicht doppelt erfasst.",
  offline:"Offline: Noch nicht gesendet. Dein Text bleibt erhalten, solange dieses Formular geöffnet ist.",
  sent:"Der Vorfall wurde vom Server bestätigt. Die zuständige Person kann ihn jetzt bearbeiten.",
  hint:"Der Server muss deine Meldung bestätigen. Dieses Formular sendet nichts automatisch.",
  help:"Beschreibe kurz den Vorfall und gib nur notwendige Informationen an.",
  unavailable:"Deine Schichten konnten nicht geladen werden.",
  retry:"Erneut versuchen",
  empty:"Keine verfügbaren Veranstaltungen für deine Schichten.",
  loading:"Schichten werden geladen…",
  categories:["Allgemein", "Medizinisch", "Sicherheit", "Sicherheitsdienst", "Ausrüstung", "Technik", "Personal"],
 },
} as const

function shiftOptionLabels(ids:readonly string[],relations:readonly (ShiftLabel|null|undefined)[],fallback:string){
 const names=new Map<string,Set<string>>()
 const wanted=new Set(ids)
 for(const relation of relations){
  if(!relation||!wanted.has(relation.id)||typeof relation.name!=="string")continue
  const name=relation.name.trim()
  if(!name)continue
  const known=names.get(relation.id)??new Set<string>()
  known.add(name)
  names.set(relation.id,known)
 }
 const titles=new Map<string,string>(),counts=new Map<string,number>(),prefixCounts=new Map<string,number>()
 for(const id of ids){
  const values=names.get(id)
  const title=values?.size===1?[...values][0]:fallback
  titles.set(id,title)
  const key=title.toLowerCase(),prefix=id.slice(0,8)
  counts.set(key,(counts.get(key)??0)+1)
  prefixCounts.set(prefix,(prefixCounts.get(prefix)??0)+1)
 }
 return (id:string)=>{
  const title=titles.get(id)??fallback
  if(names.get(id)?.size===1&&counts.get(title.toLowerCase())===1)return title
  const prefix=id.slice(0,8)
  return title+" · "+(prefixCounts.get(prefix)===1?prefix:id)
 }
}
type Pending={signature:string;operationId:string;position:IncidentInput["position"]}
export default function IncidentReport({onSubmitted}:{onSubmitted?:()=>void}){
 const uid=useSession().identity!.id
 const {locale}=useLocale()
 const copy=recoveryCopy[locale]
 const text=incidentCopy[locale]
 const shifts=usePrivateQuery<Shift[]>(uid,"incident-assigned-shifts",signal=>ownShifts(uid,signal,true))
 const rows=shifts.data??[]
 const events=[...new Set(rows.map(x=>x.event_id))]
 const eventName=shiftOptionLabels(events,rows.map(row=>row.events),text.eventLabel)
 const [eventId,setEventId]=useState("")
 const [workplace,setWorkplace]=useState("")
 const [busy,setBusy]=useState(false)
 const [notice,setNotice]=useState("")
 const submission=useRef<Pending|null>(null)
 const submitting=useRef(false)
 const selectedEvent=(eventId?(events.includes(eventId)?eventId:""):events[0])||""
 // Pin an event when starting a draft or submission. Before someone starts
 // editing, the unused form can still follow a refreshed default event.
 function pinDraftEvent(){
  if(!eventId&&selectedEvent&&!shifts.loading&&!shifts.error)setEventId(selectedEvent)
 }
 const eventRows=rows.filter(x=>x.event_id===selectedEvent&&x.workplace_id)
 const workplaces=[...new Set(eventRows.map(x=>x.workplace_id!))]
 const workplaceName=shiftOptionLabels(workplaces,eventRows.map(row=>row.workplaces),text.workplaceLabel)
 const selectedWorkplace=workplaces.includes(workplace)?workplace:""
 const shiftsConfirmed=!shifts.loading&&!shifts.error
 const missingEvent=Boolean(shiftsConfirmed&&eventId&&!selectedEvent)
 const missingWorkplace=Boolean(shiftsConfirmed&&selectedEvent&&workplace&&!selectedWorkplace)
 async function submit(e:FormEvent<HTMLFormElement>){
  e.preventDefault()
  if(!MIGRATION_WRITES_ENABLED||submitting.current||shifts.loading||shifts.error||!selectedEvent||missingWorkplace)return
  pinDraftEvent()
  const form=e.currentTarget
  const fields=new FormData(form)
  const input={
   eventId:selectedEvent,workplaceId:selectedWorkplace||null,
   message:String(fields.get("message")||"").trim(),
   category:String(fields.get("category")||"general"),
   urgency:String(fields.get("urgency")||"normal"),
   peopleInvolved:String(fields.get("people")||"").trim(),
  }
  const invalid=input.message.length<3||input.message.length>4000?"message":
   input.peopleInvolved.length>2000?"people":null
  if(invalid){
   setNotice(invalid==="message"?text.invalidMessage:text.invalidPeople)
   const field=form.elements.namedItem(invalid)
   if(field&&"focus" in field&&typeof field.focus==="function")field.focus()
   return
  }
  const signature=JSON.stringify(input)
  submitting.current=true
  setBusy(true);setNotice("")
  try{
   // Preserve operation UUID AND coordinates across retry on ambiguous network
   // failures. A new payload always gets a new operation UUID.
   const previous=submission.current
   const next:Pending=previous?.signature===signature?previous:{
    signature,operationId:crypto.randomUUID(),position:await optionalIncidentLocation()
   }
   submission.current=next
   await submitOwnIncident({...input,operationId:next.operationId,position:next.position})
  }catch{
   setNotice(navigator.onLine?text.onlineFailure:text.offline)
   return
  }finally{submitting.current=false;setBusy(false)}
  submission.current=null
  setNotice(text.sent)
  // This receipt is final even if clearing local inputs or refreshing fails.
  try{form.reset()}catch{}
  try{onSubmitted?.()}catch{}
 }
 if(!MIGRATION_WRITES_ENABLED){
  return <p className="notice">{text.hold}</p>
 }
 return <section className="card" style={{borderColor:"#a74f4f"}}><h2>{text.title}</h2>
  <form onInput={pinDraftEvent} onSubmit={e=>void submit(e)}>
   <label>{text.eventLabel}<select required disabled={shifts.loading||Boolean(shifts.error)}
    value={selectedEvent} onChange={e=>{setEventId(e.target.value);setWorkplace("")}}>
     {!selectedEvent&&<option value="" disabled>{copy.event}</option>}
     {events.map(event=><option key={event} value={event}>{eventName(event)}</option>)}
    </select></label>
   <label>{text.workplaceLabel}<select disabled={!shiftsConfirmed||!selectedEvent} value={missingWorkplace?workplace:selectedWorkplace} onChange={e=>setWorkplace(e.target.value)}>
    {missingWorkplace&&<option value={workplace} disabled>{copy.workplace}</option>}
    <option value="">{text.noWorkplace}</option>
    {workplaces.map(id=><option key={id} value={id}>{workplaceName(id)}</option>)}
   </select></label>
   <label>{text.category}<select name="category">
    {categories.map((x,index)=><option key={x} value={x}>{text.categories[index]}</option>)}
   </select></label>
   <label><span id="worker-incident-urgency-label">{text.urgencyLabel}</span><select name="urgency" aria-labelledby="worker-incident-urgency-label">
    {urgency.map((x,index)=><option key={x} value={x}>{text.urgency[index]}</option>)}
   </select></label>
   <label>{text.people}<input name="people" maxLength={2000}/></label>
   <label>{text.message}<textarea aria-describedby="incident-message-help" name="message" minLength={3} maxLength={4000} required/></label>
   <p className="muted" id="incident-message-help">{text.help}</p>
   <button className="primary" disabled={busy||shifts.loading||Boolean(shifts.error)||!selectedEvent||missingWorkplace}>{busy?text.submitting:text.submit}</button>
  </form>
  {missingEvent||missingWorkplace?<p role="status">{missingEvent?copy.retryEvent:copy.retryWorkplace}</p>:notice&&<p role="status">{notice}</p>}
  {shifts.loading?<p role="status">{text.loading}</p>:shifts.error?<div><p role="alert">{text.unavailable}</p>
   <button type="button" onClick={shifts.refresh}>{text.retry}</button></div>:!events.length&&!missingEvent?<p role="status">{text.empty}</p>:null}
  <p className="muted">{text.hint}</p>
 </section>
}
