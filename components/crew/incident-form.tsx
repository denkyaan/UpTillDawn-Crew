'use client'

import { useRef, useState } from 'react'
import { useRouter } from 'next/navigation'
import { enqueue, enqueueIncidentPhoto } from '@/lib/crew-queue'

import { optionalIncidentLocation } from '@/lib/optional-incident-location'

type EventOption = { id: string; name: string }
type WorkplaceContext = {
  event_id: string
  workplace_id: string
  event_name: string
  workplace_name: string
}

const fieldLabels={
 nl:{heading:'Urgent melden',event:'Evenement',selectEvent:'Selecteer evenement',noEvent:'Er is geen beschikbaar evenement voor deze melding.',workplace:'Werkplek (optioneel)',noWorkplace:'Geen specifieke werkplek',people:'Betrokken personen (optioneel)',message:'Wat is er aan de hand?',category:'Categorie',categories:['Algemeen','Medisch','Veiligheid','Beveiliging','Materiaal','Technisch','Personeel'],urgency:'Urgentie',priorities:['Normaal','Hoog','Urgent'],media:'Optionele foto of video',removeMedia:'Bijlage verwijderen',limits:'Foto maximaal 10 MB · video maximaal 50 MB.',saving:'Bewaren…',send:'Urgent versturen',required:'Beschrijf eerst wat er aan de hand is.',saved:'Melding op dit toestel bewaard. Bekijk de wachtrij voor de verzendstatus.',failed:'De melding kon niet worden bewaard. Controleer of verwijder de bijlage, als je er een hebt toegevoegd, en probeer opnieuw.'},
 fr:{heading:'Signaler en urgence',event:'Événement',selectEvent:'Choisir un événement',noEvent:'Aucun événement n’est disponible pour ce signalement.',workplace:'Poste de travail (facultatif)',noWorkplace:'Aucun poste précis',people:'Personnes impliquées (facultatif)',message:'Que se passe-t-il ?',category:'Catégorie',categories:['Général','Médical','Sécurité','Sûreté','Matériel','Technique','Personnel'],urgency:'Urgence',priorities:['Normale','Élevée','Urgente'],media:'Photo ou vidéo facultative',removeMedia:'Retirer la pièce jointe',limits:'Photo : 10 Mo max. · Vidéo : 50 Mo max.',saving:'Enregistrement…',send:'Envoyer en urgence',required:'Décrivez d’abord ce qui se passe.',saved:'Signalement enregistré sur cet appareil. Consultez la file d’attente pour connaître son état d’envoi.',failed:'Le signalement n’a pas pu être enregistré. Vérifiez ou retirez la pièce jointe, le cas échéant, puis réessayez.'},
 en:{heading:'Urgent report',event:'Event',selectEvent:'Select an event',noEvent:'No event is available for this report.',workplace:'Workplace (optional)',noWorkplace:'No specific workplace',people:'People involved (optional)',message:'What is happening?',category:'Category',categories:['General','Medical','Safety','Security','Equipment','Technical','Staff'],urgency:'Urgency',priorities:['Normal','High','Urgent'],media:'Optional photo or video',removeMedia:'Remove attachment',limits:'Photo up to 10 MB · video up to 50 MB.',saving:'Saving…',send:'Send urgent report',required:'Describe what is happening first.',saved:'Report saved on this device. Check the queue for delivery status.',failed:'The report could not be saved. Check or remove the attachment, if any, and try again.'},
 de:{heading:'Dringende Meldung',event:'Veranstaltung',selectEvent:'Veranstaltung auswählen',noEvent:'Für diese Meldung ist keine Veranstaltung verfügbar.',workplace:'Arbeitsplatz (optional)',noWorkplace:'Kein bestimmter Arbeitsplatz',people:'Beteiligte Personen (optional)',message:'Was ist passiert?',category:'Kategorie',categories:['Allgemein','Medizinisch','Arbeitssicherheit','Sicherheitsdienst','Material','Technik','Personal'],urgency:'Dringlichkeit',priorities:['Normal','Hoch','Dringend'],media:'Optionales Foto oder Video',removeMedia:'Anhang entfernen',limits:'Foto bis zu 10 MB · Video bis zu 50 MB.',saving:'Wird gespeichert…',send:'Dringende Meldung senden',required:'Beschreibe zuerst, was passiert ist.',saved:'Meldung auf diesem Gerät gespeichert. Prüfe den Versandstatus in der Warteschlange.',failed:'Die Meldung konnte nicht gespeichert werden. Prüfe oder entferne gegebenenfalls den Anhang und versuche es erneut.'},
} as const
const incidentFieldHelp={
 nl:{unavailableWorkplace:'Werkplek niet meer beschikbaar',chooseWorkplace:'Kies een andere werkplek of ga verder zonder werkplek. Je melding is niet verstuurd.',message:'Beschrijf kort wat er is gebeurd (maximaal 4.000 tekens).',people:'Vermeld alleen noodzakelijke gegevens (maximaal 2.000 tekens).'},
 en:{unavailableWorkplace:'Workplace no longer available',chooseWorkplace:'Choose another workplace or continue without one. Your report was not sent.',message:'Briefly describe what happened (up to 4,000 characters).',people:'Include only necessary information (up to 2,000 characters).'},
 fr:{unavailableWorkplace:'Poste indisponible',chooseWorkplace:'Choisissez un autre poste ou continuez sans poste. Votre signalement n’a pas été envoyé.',message:'Décrivez brièvement les faits (4 000 caractères maximum).',people:'Indiquez uniquement les informations nécessaires (2 000 caractères maximum).'},
 de:{unavailableWorkplace:'Arbeitsplatz nicht mehr verfügbar',chooseWorkplace:'Wähle einen anderen Arbeitsplatz oder fahre ohne fort. Deine Meldung wurde nicht gesendet.',message:'Beschreibe kurz den Vorfall (bis zu 4.000 Zeichen).',people:'Gib nur notwendige Informationen an (bis zu 2.000 Zeichen).'},
} as const
const categories=['general','medical','safety','security','equipment','technical','staff'] as const
const priorities=['normal','high','urgent'] as const

export function IncidentForm({
  userId,
  events,
  contexts,
  defaultEventId,
  defaultWorkplaceId,
  locale='nl',
}: {
  userId: string
  events: EventOption[]
  contexts: WorkplaceContext[]
  defaultEventId?: string
  defaultWorkplaceId?: string
  locale?: keyof typeof fieldLabels
}) {
  const [busy,setBusy]=useState(false)
  const submitting=useRef(false)
  const [status,setStatus]=useState('')
  const [eventId,setEventId]=useState(defaultEventId||'')
  const [workplaceId,setWorkplaceId]=useState(contexts.some(context=>context.event_id===defaultEventId&&context.workplace_id===defaultWorkplaceId)?defaultWorkplaceId||'':'')
  const [file,setFile]=useState<File|null>(null)
  const fileInput=useRef<HTMLInputElement>(null)
  const router=useRouter()
  const labels=fieldLabels[locale]
  const help=incidentFieldHelp[locale]
  const staleWorkplace=Boolean(eventId&&workplaceId&&!contexts.some(context=>context.event_id===eventId&&context.workplace_id===workplaceId))

  return <form data-no-translate className="space-y-3 rounded-2xl border border-red-500 p-5" onSubmit={async e=>{
    e.preventDefault()
    if(submitting.current)return
    const form=e.currentTarget
    const fd=new FormData(form)
    const selectedEvent=String(fd.get('event')||'')
    const workplaceValue=String(fd.get('workplace')||'')
    const selectedWorkplace=contexts.find(context=>context.event_id===selectedEvent&&context.workplace_id===workplaceValue)?.workplace_id
    const message=String(fd.get('message')||'').trim()
    const category=String(fd.get('category')||'general')
    const urgency=String(fd.get('urgency')||'normal')
    const peopleInvolved=String(fd.get('people_involved')||'').trim()
    if(!events.some(event=>event.id===selectedEvent)){setStatus(events.length?labels.selectEvent:labels.noEvent);return}
    if(workplaceValue&&!selectedWorkplace){setStatus(help.chooseWorkplace);return}
    if(!message){setStatus(labels.required);return}
    if(message.length>4000){setStatus(help.message);return}
    if(peopleInvolved.length>2000){setStatus(help.people);return}
    submitting.current=true
    setBusy(true);setStatus('')
    try{
      const location=await optionalIncidentLocation()
      const payload={
        event_id:selectedEvent,
        ...(selectedWorkplace?{workplace_id:selectedWorkplace}:{}),
        message,
        category,
        urgency,
        people_involved:peopleInvolved,
        ...(location||{}),
      }
      if(file)await enqueueIncidentPhoto(userId,payload,file)
      else await enqueue(userId,'incident',payload)
    }catch{
      setStatus(labels.failed)
      return
    }finally{submitting.current=false;setBusy(false)}
    form.reset()
    setFile(null)
    setStatus(labels.saved)
    router.refresh()
  }}>
    <h2 className="text-xl font-black text-red-400">{labels.heading}</h2>
    {!events.length&&<p role="status">{labels.noEvent}</p>}
    <fieldset disabled={busy||!events.length} className="space-y-3">
    <label className="grid gap-1 text-sm">
      <span>{labels.event}</span>
    <select name="event" required value={eventId} onChange={e=>{
      const next=e.target.value
      setEventId(next)
      if(!contexts.some(context=>context.event_id===next&&context.workplace_id===workplaceId))setWorkplaceId('')
    }} className="w-full rounded-lg border bg-background p-3">
      <option value="">{labels.selectEvent}</option>
      {events.map(e=><option key={e.id} value={e.id}>{e.name}</option>)}
    </select>
    </label>
    <label className="grid gap-1 text-sm">
      <span data-no-translate>{labels.workplace}</span>
    <select name="workplace" value={workplaceId} onChange={e=>setWorkplaceId(e.target.value)} className="w-full rounded-lg border bg-background p-3">
      <option value="">{labels.noWorkplace}</option>
      {staleWorkplace&&<option value={workplaceId}>{help.unavailableWorkplace}</option>}
      {contexts.filter(context=>!eventId||context.event_id===eventId).map(context=>
        <option key={`${context.event_id}:${context.workplace_id}`} value={context.workplace_id}>{context.workplace_name}</option>
      )}
    </select>
    </label>
    <div className="grid gap-2 md:grid-cols-2">
      <label className="grid gap-1 text-sm">{labels.category}
        <select name="category" defaultValue="general" className="rounded-lg border bg-background p-3">
          {categories.map((code,index)=><option key={code} value={code}>{labels.categories[index]}</option>)}
        </select>
      </label>
      <label className="grid gap-1 text-sm">{labels.urgency}
        <select name="urgency" defaultValue="normal" className="rounded-lg border bg-background p-3">
          {priorities.map((code,index)=><option key={code} value={code}>{labels.priorities[index]}</option>)}
        </select>
      </label>
    </div>
    <label className="grid gap-1 text-sm">
      <span data-no-translate>{labels.people}</span>
      <input name="people_involved" maxLength={2000} aria-describedby="original-incident-people-help" className="w-full rounded-lg border bg-background p-3"/>
      <span className="text-xs text-muted-foreground" id="original-incident-people-help">{help.people}</span>
    </label>
    <label className="grid gap-1 text-sm">
      <span data-no-translate>{labels.message}</span>
      <textarea name="message" required maxLength={4000} aria-describedby="original-incident-message-help" className="min-h-28 w-full rounded-lg border bg-background p-3"/>
      <span className="text-xs text-muted-foreground" id="original-incident-message-help">{help.message}</span>
    </label>
    <label className="block text-sm">{labels.media}
      <input ref={fileInput} type="file" accept="image/jpeg,image/png,image/webp,video/mp4,video/webm,video/quicktime" onChange={e=>setFile(e.target.files?.[0]||null)} className="mt-1 block w-full rounded-lg border bg-background p-3"/>
      <span className="mt-1 block text-xs text-muted-foreground">{labels.limits}</span>
    </label>
    {file&&<button type="button" className="rounded-lg border px-3 py-2" onClick={()=>{
      if(!fileInput.current)return
      fileInput.current.value=''
      setFile(null)
      fileInput.current.focus()
    }}>{labels.removeMedia}</button>}
    <button data-action="incident-submit" disabled={busy} className="w-full rounded-xl bg-red-600 p-4 font-black text-white">{busy?labels.saving:labels.send}</button>
    </fieldset>
    {status&&<p role="status">{status}</p>}
  </form>
}
