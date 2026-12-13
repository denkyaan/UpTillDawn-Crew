'use client'

import { useRef, useState } from 'react'
import { useRouter } from 'next/navigation'
import { enqueue, enqueueIncidentPhoto } from '@/lib/crew-queue'

type IncidentLocation = {latitude:number;longitude:number;accuracy:number}
const LOCATION_BUDGET_MS=2500

function optionalIncidentLocation():Promise<IncidentLocation|null>{
  if(!navigator.onLine||!navigator.geolocation)return Promise.resolve(null)
  return new Promise(resolve=>{
    // The browser's own position timeout does not bound a permission dialog.
    // Finish the urgent report even if the device never calls back.
    const timer=setTimeout(()=>resolve(null),LOCATION_BUDGET_MS)
    const finish=(location:IncidentLocation|null)=>{clearTimeout(timer);resolve(location)}
    try{
      navigator.geolocation.getCurrentPosition(
        ({coords})=>finish({latitude:coords.latitude,longitude:coords.longitude,accuracy:coords.accuracy}),
        ()=>finish(null),
        {timeout:LOCATION_BUDGET_MS,maximumAge:0,enableHighAccuracy:true},
      )
    }catch{finish(null)}
  })
}

type EventOption = { id: string; name: string }
type WorkplaceContext = {
  event_id: string
  workplace_id: string
  event_name: string
  workplace_name: string
}

const fieldLabels={
 nl:{event:'Evenement',workplace:'Werkplek (optioneel)',people:'Betrokken personen (optioneel)',message:'Wat is er aan de hand?'},
 fr:{event:'Événement',workplace:'Poste de travail (facultatif)',people:'Personnes impliquées (facultatif)',message:'Que se passe-t-il ?'},
 en:{event:'Event',workplace:'Workplace (optional)',people:'People involved (optional)',message:'What is happening?'},
 de:{event:'Veranstaltung',workplace:'Arbeitsplatz (optional)',people:'Beteiligte Personen (optional)',message:'Was ist passiert?'},
} as const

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
  const [workplaceId,setWorkplaceId]=useState(defaultWorkplaceId||'')
  const [file,setFile]=useState<File|null>(null)
  const [fileKey,setFileKey]=useState(0)
  const router=useRouter()
  const labels=fieldLabels[locale]

  return <form className="space-y-3 rounded-2xl border border-red-500 p-5" onSubmit={async e=>{
    e.preventDefault()
    if(submitting.current)return
    submitting.current=true
    setBusy(true);setStatus('')
    const fd=new FormData(e.currentTarget)
    const selectedEvent=String(fd.get('event')||'')
    const selectedWorkplace=String(fd.get('workplace')||'')
    const message=String(fd.get('message')||'').trim()
    const category=String(fd.get('category')||'general')
    const urgency=String(fd.get('urgency')||'normal')
    const peopleInvolved=String(fd.get('people_involved')||'').trim()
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
      if(file){
        await enqueueIncidentPhoto(userId,payload,file)
        setFile(null);setFileKey(k=>k+1)
        setStatus(navigator.onLine
          ? 'URGENT melding en media zijn bewaard voor serververwerking.'
          : 'URGENT melding en media zijn lokaal bewaard en worden automatisch verzonden zodra je online bent.')
      }else{
        await enqueue(userId,'incident',payload)
        setStatus('Melding bewaard. Alleen serverbevestigde incidenten gelden als gesynchroniseerd.')
      }
      router.refresh()
    }catch(error){
      setStatus(error instanceof Error?error.message:'Melding kon niet worden bewaard. Probeer opnieuw.')
    }finally{submitting.current=false;setBusy(false)}
  }}>
    <h2 className="text-xl font-black text-red-400">URGENT MELDEN</h2>
    <label className="grid gap-1 text-sm">
      <span data-no-translate>{labels.event}</span>
    <select name="event" required value={eventId} onChange={e=>{
      const next=e.target.value
      setEventId(next)
      if(!contexts.some(context=>context.event_id===next&&context.workplace_id===workplaceId))setWorkplaceId('')
    }} className="w-full rounded-lg border bg-background p-3">
      <option value="">Selecteer evenement</option>
      {events.map(e=><option key={e.id} value={e.id}>{e.name}</option>)}
    </select>
    </label>
    <label className="grid gap-1 text-sm">
      <span data-no-translate>{labels.workplace}</span>
    <select name="workplace" value={workplaceId} onChange={e=>setWorkplaceId(e.target.value)} className="w-full rounded-lg border bg-background p-3">
      <option value="">Geen specifieke werkplek</option>
      {contexts.filter(context=>!eventId||context.event_id===eventId).map(context=>
        <option key={`${context.event_id}:${context.workplace_id}`} value={context.workplace_id}>{context.workplace_name}</option>
      )}
    </select>
    </label>
    <div className="grid gap-2 md:grid-cols-2">
      <label className="grid gap-1 text-sm">Categorie
        <select name="category" defaultValue="general" className="rounded-lg border bg-background p-3">
          <option value="general">Algemeen</option><option value="medical">Medisch</option><option value="safety">Veiligheid</option><option value="security">Security</option><option value="equipment">Materiaal</option><option value="technical">Technisch</option><option value="staff">Personeel</option>
        </select>
      </label>
      <label className="grid gap-1 text-sm">Urgentie
        <select name="urgency" defaultValue="normal" className="rounded-lg border bg-background p-3">
          <option value="normal">Normaal</option><option value="high">Hoog</option><option value="urgent">Urgent</option>
        </select>
      </label>
    </div>
    <label className="grid gap-1 text-sm">
      <span data-no-translate>{labels.people}</span>
      <input name="people_involved" maxLength={2000} className="w-full rounded-lg border bg-background p-3"/>
    </label>
    <label className="grid gap-1 text-sm">
      <span data-no-translate>{labels.message}</span>
      <textarea name="message" required maxLength={4000} className="min-h-28 w-full rounded-lg border bg-background p-3"/>
    </label>
    <label className="block text-sm">Optionele foto of video
      <input key={fileKey} type="file" accept="image/jpeg,image/png,image/webp,video/mp4,video/webm,video/quicktime" onChange={e=>setFile(e.target.files?.[0]||null)} className="mt-1 block w-full rounded-lg border bg-background p-3"/>
      <span className="mt-1 block text-xs text-muted-foreground">Foto maximaal 10 MB · video maximaal 50 MB.</span>
    </label>
    <button data-action="incident-submit" disabled={busy} className="w-full rounded-xl bg-red-600 p-4 font-black text-white">{busy?'BEWAREN…':'URGENT VERSTUREN'}</button>
    {status&&<p role="status">{status}</p>}
  </form>
}
