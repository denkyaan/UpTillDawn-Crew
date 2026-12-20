import {useRef,useState,type FormEvent} from "react"
import {useSession} from "../lib/session"
import {useLocale} from "../lib/use-locale"
import {usePrivateQuery} from "../lib/use-private-query"
import {ownShifts,type Shift} from "../lib/operational-reads"
import {submitOwnIncident,type IncidentInput} from "../lib/transactional-operations"
import {MIGRATION_WRITES_ENABLED} from "../lib/operational-writes"
import {optionalIncidentLocation} from "../../../lib/optional-incident-location"

const recoveryCopy={
 nl:{event:"Kies opnieuw een evenement",workplace:"Deze werkplek is niet meer beschikbaar",retryEvent:"Je gekozen evenement is niet meer beschikbaar. Kies opnieuw; je tekst blijft bewaard.",retryWorkplace:"Kies een andere werkplek of ga verder zonder werkplek; je tekst blijft bewaard."},
 en:{event:"Choose an event again",workplace:"This workplace is no longer available",retryEvent:"Your selected event is no longer available. Choose again; your text is kept.",retryWorkplace:"Choose a different workplace or continue without one; your text is kept."},
 fr:{event:"Choisir à nouveau un événement",workplace:"Ce poste n’est plus disponible",retryEvent:"L’événement choisi n’est plus disponible. Choisissez à nouveau ; votre texte est conservé.",retryWorkplace:"Choisissez un autre poste ou continuez sans poste ; votre texte est conservé."},
 de:{event:"Veranstaltung erneut auswählen",workplace:"Dieser Arbeitsplatz ist nicht mehr verfügbar",retryEvent:"Die gewählte Veranstaltung ist nicht mehr verfügbar. Wählen Sie erneut; Ihr Text bleibt erhalten.",retryWorkplace:"Wählen Sie einen anderen Arbeitsplatz oder fahren Sie ohne fort; Ihr Text bleibt erhalten."},
} as const

type Pending={signature:string;operationId:string;position:IncidentInput["position"]}
export default function IncidentReport({onSubmitted}:{onSubmitted?:()=>void}){
 const uid=useSession().identity!.id
 const copy=recoveryCopy[useLocale().locale]
 const shifts=usePrivateQuery<Shift[]>(uid,"incident-assigned-shifts",signal=>ownShifts(uid,signal))
 const events=[...new Set((shifts.data||[]).map(x=>x.event_id))]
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
 const workplaces=[...new Set((shifts.data||[]).filter(x=>x.event_id===selectedEvent&&x.workplace_id).map(x=>x.workplace_id!))]
 const selectedWorkplace=workplaces.includes(workplace)?workplace:""
 const missingEvent=Boolean(eventId&&!selectedEvent)
 const missingWorkplace=Boolean(selectedEvent&&workplace&&!selectedWorkplace)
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
   setNotice(navigator.onLine
    ?"Geen serverbevestiging. Je melding blijft in het formulier; opnieuw proberen gebruikt dezelfde operatiecode."
    :"Offline: melding is nog NIET verzonden. De tekst blijft in dit formulier zolang het open is.")
   return
  }finally{submitting.current=false;setBusy(false)}
  submission.current=null
  setNotice("Incident door de server bevestigd. De verantwoordelijke kan het nu behandelen.")
  // This receipt is final even if clearing local inputs or refreshing fails.
  try{form.reset()}catch{}
  try{onSubmitted?.()}catch{}
 }
 if(!MIGRATION_WRITES_ENABLED){
  return <p className="notice">Urgente meldingen worden in de bestaande app verwerkt. Nieuwe incidenten zijn hier nog geblokkeerd.</p>
 }
 return <section className="card" style={{borderColor:"#a74f4f"}}><h2>Urgent incident melden</h2>
  <form onInput={pinDraftEvent} onSubmit={e=>void submit(e)}>
   <label>Evenement<select required disabled={shifts.loading||Boolean(shifts.error)}
    value={selectedEvent} onChange={e=>{setEventId(e.target.value);setWorkplace("")}}>
     {!selectedEvent&&<option value="" disabled>{copy.event}</option>}
     {events.map(event=><option key={event} value={event}>{event.slice(0,8)}</option>)}
    </select></label>
   <label>Werkplek<select value={missingWorkplace?workplace:selectedWorkplace} onChange={e=>setWorkplace(e.target.value)}>
    {missingWorkplace&&<option value={workplace} disabled>{copy.workplace}</option>}
    <option value="">Geen specifieke werkplek</option>
    {workplaces.map(id=><option key={id} value={id}>{id.slice(0,8)}</option>)}
   </select></label>
   <label>Categorie<select name="category">
    {["general","medical","safety","security","equipment","technical","staff"].map(x=><option key={x} value={x}>{x}</option>)}
   </select></label>
   <label>Urgentie<select name="urgency">
    <option value="normal">Normaal</option><option value="high">Hoog</option><option value="urgent">Urgent</option>
   </select></label>
   <label>Betrokken personen<input name="people" maxLength={2000}/></label>
   <label>Wat is er gebeurd?<textarea name="message" minLength={3} maxLength={4000} required/></label>
   <button className="primary" disabled={busy||shifts.loading||Boolean(shifts.error)||!selectedEvent||missingWorkplace}>{busy?"Verzenden…":"Incident indienen"}</button>
  </form>
  {missingEvent||missingWorkplace?<p role="status">{missingEvent?copy.retryEvent:copy.retryWorkplace}</p>:notice&&<p role="status">{notice}</p>}
  <p className="muted">Onlineverificatie is vereist. Foto&apos;s, video en duurzame offline wachtrij worden pas ingeschakeld na de upload-/malwarescantests. Geen onbevestigde melding wordt als verwerkt gemarkeerd.</p>
 </section>
}
