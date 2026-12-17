"use client"

import {operationalClock} from '@/lib/events/operational-clock'
import {confirmedStaffCapacity} from '@/lib/events/staff-capacity'
import {observeEventEmergencyRead} from '@/lib/events/emergency-observation'
import {withRequestDeadline} from '@/lib/request-deadline'

import {browserTimeoutSignal} from '@/lib/browser-timeout-signal'
import {useEffect,useMemo,useRef,useState,type FormEvent} from "react"
import Link from "next/link"
import {useRouter} from "next/navigation"
import {createClient} from "@/lib/supabase/crew-client"
import {boundedQueries} from "@/lib/administration/bounded-queries"
import {setEventAvailability} from "@/lib/actions/uptilldawn"
import {EmergencyInformationPanel} from "@/components/crew/emergency-information-panel"
import {activeUiLocale,LANGUAGE_APPLIED_EVENT,type SupportedUiLocale} from "@/lib/locale-preferences"

type EventRow={id:string;name:string;venue:string|null;address:string|null;start_at:string;end_at:string;registration_deadline:string|null;max_joiners:number|null;status:string}
type Availability={event_id:string;response:string;setup_available:boolean|null;breakdown_available:boolean|null}
type EmergencyState={key:string;rows:ReturnType<typeof observeEventEmergencyRead>}
type Document={id:string;title:string;kind:string;description:string|null;file_name:string;file_size_bytes:number|null;storage_path:string;offline_critical:boolean;audience:string;workplace_id:string|null}
const textCopy={
 nl:{linkUnavailable:"Documentlink niet beschikbaar. Probeer opnieuw.",linkLoading:"Documentlink laden…",title:"Evenementen",subtitle:"Bekijk evenementen, bevestig je beschikbaarheid en open briefings en documenten.",loading:"Evenementen laden…",retry:"Opnieuw proberen",error:"Evenementen konden niet worden geladen.",none:"Geen evenementen beschikbaar.",unknown:"Locatie nog niet ingesteld",future:"Toekomstig",ongoing:"LOPEND",assigned:"Toegewezen",deadline:"Aanmelddeadline",expired:"Aanmelddeadline verstreken. Je kunt dit evenement nog bekijken, maar niet meer joinen.",capacityLimit:"Maximaal {limit} bevestigde deelnemers",capacity:"Maximum aantal bevestigde deelnemers bereikt. Als er een plaats vrijkomt, krijgt de wachtlijst voorrang.",availability:"Beschikbaarheid bevestigen",event:"Evenement",setup:"Opbouw",breakdown:"Afbouw",yes:"Ja",no:"Nee",save:"BESCHIKBAARHEID OPSLAAN",cancel:"IK KAN TOCH NIET",cancelQuestion:"Kun je toch niet meer deelnemen? Afmelden blijft mogelijk na de aanmelddeadline.",cancelReason:"Reden van afmelding",reasonHint:"Geef kort aan waarom je niet meer kunt deelnemen.",briefing:"Briefing",chat:"Chats openen",timesheets:"Werkstaten",command:"COMMAND CENTER",emergency:"Noodinformatie",docs:"Documenten",noDocs:"Geen toegankelijke documenten voor dit evenement.",open:"OPENEN",offline:"OFFLINE BELANGRIJK",loadDocs:"Documenten laden…",docError:"Documenten konden niet worden geladen.",recheck:"Vernieuwen",closedChat:"Na afloop blijft de eventchat beschikbaar tot",saveFailed:"Beschikbaarheid kon niet worden opgeslagen.",saving:"Opslaan…"},
 fr:{linkUnavailable:"Lien du document indisponible. Réessayez.",linkLoading:"Chargement du lien du document…",title:"Événements",subtitle:"Consultez les événements, confirmez vos disponibilités et ouvrez briefings et documents.",loading:"Chargement des événements…",retry:"Réessayer",error:"Impossible de charger les événements.",none:"Aucun événement disponible.",unknown:"Lieu à définir",future:"À venir",ongoing:"EN COURS",assigned:"Affecté",deadline:"Date limite d'inscription",expired:"La date limite est passée. Vous pouvez consulter l'événement, mais plus vous inscrire.",capacityLimit:"Maximum de {limit} participants confirmés",capacity:"Nombre maximum de participants confirmé. La liste d'attente est prioritaire.",availability:"Confirmer les disponibilités",event:"Événement",setup:"Montage",breakdown:"Démontage",yes:"Oui",no:"Non",save:"ENREGISTRER LA DISPONIBILITÉ",cancel:"JE NE PEUX PLUS",cancelQuestion:"Vous ne pouvez plus participer ? Le désistement reste possible.",cancelReason:"Motif du désistement",reasonHint:"Expliquez brièvement votre désistement.",briefing:"Briefing",chat:"Ouvrir les chats",timesheets:"Feuilles de temps",command:"CENTRE DE COMMANDE",emergency:"Informations d'urgence",docs:"Documents",noDocs:"Aucun document accessible pour cet événement.",open:"OUVRIR",offline:"IMPORTANT HORS LIGNE",loadDocs:"Chargement des documents…",docError:"Impossible de charger les documents.",recheck:"Actualiser",closedChat:"Le chat reste disponible jusqu'au",saveFailed:"Impossible d'enregistrer la disponibilité.",saving:"Enregistrement…"},
 en:{linkUnavailable:"Document link unavailable. Try again.",linkLoading:"Loading document link…",title:"Events",subtitle:"See events, confirm availability and open briefings and documents.",loading:"Loading events…",retry:"Try again",error:"Could not load events.",none:"No events available.",unknown:"Venue not set",future:"Upcoming",ongoing:"LIVE",assigned:"Assigned",deadline:"Registration deadline",expired:"Registration deadline has passed. You can still view this event, but cannot join.",capacityLimit:"Up to {limit} confirmed participants",capacity:"Maximum confirmed participants reached. The waitlist takes priority.",availability:"Confirm availability",event:"Event",setup:"Setup",breakdown:"Breakdown",yes:"Yes",no:"No",save:"SAVE AVAILABILITY",cancel:"I CANNOT ATTEND",cancelQuestion:"No longer able to attend? You can still cancel after the deadline.",cancelReason:"Cancellation reason",reasonHint:"Briefly explain why you cannot attend.",briefing:"Briefing",chat:"Open chats",timesheets:"Timesheets",command:"COMMAND CENTER",emergency:"Emergency information",docs:"Documents",noDocs:"No accessible documents for this event.",open:"OPEN",offline:"OFFLINE IMPORTANT",loadDocs:"Loading documents…",docError:"Could not load documents.",recheck:"Refresh",closedChat:"Event chat stays available until",saveFailed:"Could not save availability.",saving:"Saving…"},
 de:{linkUnavailable:"Dokumentlink nicht verfügbar. Versuche es erneut.",linkLoading:"Dokumentlink wird geladen…",title:"Veranstaltungen",subtitle:"Veranstaltungen ansehen, Verfügbarkeit bestätigen und Briefings und Dokumente öffnen.",loading:"Veranstaltungen werden geladen…",retry:"Erneut versuchen",error:"Veranstaltungen konnten nicht geladen werden.",none:"Keine Veranstaltungen verfügbar.",unknown:"Ort noch nicht festgelegt",future:"Bevorstehend",ongoing:"LÄUFT",assigned:"Zugewiesen",deadline:"Anmeldefrist",expired:"Die Anmeldefrist ist abgelaufen. Du kannst das Event noch sehen, dich aber nicht mehr anmelden.",capacityLimit:"Höchstens {limit} bestätigte Teilnehmende",capacity:"Maximale Teilnehmerzahl erreicht. Die Warteliste hat Vorrang.",availability:"Verfügbarkeit bestätigen",event:"Veranstaltung",setup:"Aufbau",breakdown:"Abbau",yes:"Ja",no:"Nein",save:"VERFÜGBARKEIT SPEICHERN",cancel:"ICH KANN DOCH NICHT",cancelQuestion:"Du kannst nicht mehr teilnehmen? Eine Absage bleibt möglich.",cancelReason:"Absagegrund",reasonHint:"Erkläre kurz, warum du nicht teilnehmen kannst.",briefing:"Briefing",chat:"Chats öffnen",timesheets:"Stundenzettel",command:"KOMMANDOZENTRALE",emergency:"Notfallinformationen",docs:"Dokumente",noDocs:"Keine zugänglichen Dokumente für diese Veranstaltung.",open:"ÖFFNEN",offline:"OFFLINE WICHTIG",loadDocs:"Dokumente werden geladen…",docError:"Dokumente konnten nicht geladen werden.",recheck:"Aktualisieren",closedChat:"Eventchat verfügbar bis",saveFailed:"Verfügbarkeit konnte nicht gespeichert werden.",saving:"Speichern…"},
} as const

const emergencyReadCopy={
 nl:['Noodinformatie laden…','Noodinformatie kon niet worden geladen.'],
 fr:['Chargement des informations d’urgence…','Impossible de charger les informations d’urgence.'],
 en:['Loading emergency information…','Emergency information could not be loaded.'],
 de:['Notfallinformationen werden geladen…','Notfallinformationen konnten nicht geladen werden.'],
} as const

const availabilityUnconfirmedCopy={
 nl:['Opslaan kon niet worden bevestigd. Controleer je beschikbaarheid voordat je opnieuw opslaat.','Beschikbaarheid controleren'],
 fr:['L’enregistrement n’a pas pu être confirmé. Vérifiez votre disponibilité avant de réessayer.','Vérifier la disponibilité'],
 en:['Saving could not be confirmed. Check your availability before trying again.','Check availability'],
 de:['Das Speichern konnte nicht bestätigt werden. Prüfe deine Verfügbarkeit vor einem erneuten Versuch.','Verfügbarkeit prüfen'],
} as const

const documentLinkTtlSeconds=600
const documentLinkExpiryBufferMs=5000

function EventDocuments({eventId,locale}:{eventId:string;locale:SupportedUiLocale}){
 const db=useMemo(()=>createClient(),[])
 const t=textCopy[locale]
 const [rows,setRows]=useState<Document[]|null>(null)
 const [urls,setUrls]=useState<Record<string,string>>({})
 const [error,setError]=useState(false)
 const [version,setVersion]=useState(0)
 const [signing,setSigning]=useState(false)
 const [missingLinks,setMissingLinks]=useState(false)
 const [expiresAt,setExpiresAt]=useState<number|null>(null)
 const reload=()=>{setError(false);setRows(null);setUrls({});setExpiresAt(null);setMissingLinks(false);setVersion(x=>x+1)}
 useEffect(()=>{
  if(expiresAt===null)return
  const clearIfExpired=()=>{
   if(Date.now()<expiresAt)return
   setUrls({});setExpiresAt(null);setMissingLinks(true)
  }
  const timer=window.setTimeout(clearIfExpired,Math.max(0,expiresAt-Date.now()))
  window.addEventListener("focus",clearIfExpired)
  document.addEventListener("visibilitychange",clearIfExpired)
  return()=>{
   window.clearTimeout(timer)
   window.removeEventListener("focus",clearIfExpired)
   document.removeEventListener("visibilitychange",clearIfExpired)
  }
 },[expiresAt])
 const guardLink=(event:React.MouseEvent<HTMLAnchorElement>)=>{
  if(expiresAt!==null&&Date.now()>=expiresAt){
   event.preventDefault()
   setUrls({});setExpiresAt(null);setMissingLinks(true)
  }
 }
 useEffect(()=>{
  let alive=true
  void(async()=>{
   try{
    const result=await db.from("event_documents").select("id,title,kind,description,file_name,file_size_bytes,storage_path,offline_critical,audience,workplace_id").eq("event_id",eventId).eq("is_active",true).order("created_at",{ascending:false}).abortSignal(browserTimeoutSignal(12_000))
    if(result.error||!Array.isArray(result.data)||result.data.some(row=>
     !row||typeof row.id!=="string"||!row.id||typeof row.title!=="string"||typeof row.kind!=="string"||
     typeof row.file_name!=="string"||typeof row.storage_path!=="string"||!row.storage_path||
     (row.description!==null&&typeof row.description!=="string")||
     (row.file_size_bytes!==null&&(!Number.isSafeInteger(row.file_size_bytes)||row.file_size_bytes<0))||
     typeof row.offline_critical!=="boolean"
    ))throw Error('Document list unavailable')
    const data=result.data as Document[]
    if(!alive)return
    setRows(data);setError(false);setMissingLinks(false);setSigning(true)
    const paths=[...new Set(data.map(x=>x.storage_path).filter(Boolean))]
    const signed:Record<string,string>={}
    let earliestExpiry:number|null=null
    for(let i=0;i<paths.length&&alive;i+=80){
     const batch=paths.slice(i,i+80)
     let timeout:number|undefined
     try{
      const requestedAt=Date.now()
      const response=await Promise.race([
       db.storage.from("work-media").createSignedUrls(batch,documentLinkTtlSeconds),
       new Promise<null>(resolve=>{timeout=window.setTimeout(()=>resolve(null),8000)}),
      ])
      if(!response||response.error)continue
      for(const item of response.data??[]){
       if(item.path&&item.signedUrl&&batch.includes(item.path)){
        signed[item.path]=item.signedUrl
        const safeExpiry=requestedAt+documentLinkTtlSeconds*1000-documentLinkExpiryBufferMs
        earliestExpiry=earliestExpiry===null?safeExpiry:Math.min(earliestExpiry,safeExpiry)
       }
      }
     }catch{/* An unavailable document stays closed and can be retried. */}
     finally{window.clearTimeout(timeout)}
    }
    if(alive){
     const current=earliestExpiry===null||Date.now()<earliestExpiry
     setUrls(current?signed:{})
     setExpiresAt(current?earliestExpiry:null)
     setMissingLinks(data.some(doc=>!current||!signed[doc.storage_path]))
     setSigning(false)
    }
   }catch{if(alive){setError(true);setSigning(false)}}
  })()
  return()=>{alive=false}
 },[db,eventId,version])
 return <section className="space-y-3 rounded-xl border p-3">
  <h3 className="font-bold">{t.docs}</h3>
  {rows===null&&!error?<p role="status">{t.loadDocs}</p>:null}
  {error?<p role="alert">{t.docError} <button type="button" className="underline" onClick={reload}>{t.retry}</button></p>:null}
  {missingLinks&&!error?<p role="status">{t.linkUnavailable} <button type="button" className="underline" onClick={reload}>{t.retry}</button></p>:null}
  {rows!==null&&!rows.length?<p className="text-sm text-muted-foreground">{t.noDocs}</p>:null}
  {rows?.map(doc=><article key={doc.id} className="rounded-xl border p-3">
   <div className="flex flex-wrap items-start justify-between gap-3"><div className="min-w-0">
    <p className="font-semibold">{doc.title} · {doc.kind}</p>
    {doc.description?<p className="whitespace-pre-wrap text-sm text-muted-foreground">{doc.description}</p>:null}
    <p className="text-xs text-muted-foreground">{doc.file_name} · {doc.file_size_bytes?Math.ceil(doc.file_size_bytes/1024)+" KB":""}</p>
    {doc.offline_critical?<span className="text-xs font-semibold text-amber-500">{t.offline}</span>:null}
   </div>
   {urls[doc.storage_path]?<a href={urls[doc.storage_path]} target="_blank" rel="noreferrer" onClick={guardLink} onAuxClick={guardLink} className="rounded-lg border px-3 py-2 text-sm font-bold">{t.open}</a>:signing?<span role="status" className="text-xs text-muted-foreground">{t.linkLoading}</span>:null}
   </div>
  </article>)}
 </section>
}

function AvailabilityForm({event,previous,member,locale,onSaved,nowMs,ready}:{event:EventRow;previous:Availability|undefined;member:boolean;locale:SupportedUiLocale;onSaved:()=>void;nowMs:number;ready:boolean}){
 const t=textCopy[locale]
 const [saving,setSaving]=useState(false)
 const [failure,setFailure]=useState(false)
 const [unconfirmed,setUnconfirmed]=useState(false)
 const inFlight=useRef(false)
 const [declining,setDeclining]=useState(previous?.response==="cannot")
 const requiresReason=member||previous?.response==="can"
 const registrationDeadline=event.registration_deadline||event.start_at
 const registrationOpen=nowMs>0&&nowMs<Date.parse(registrationDeadline)
 const canCancel=nowMs>0&&nowMs<Date.parse(event.end_at)&&requiresReason
 const reasonField=<label className="grid gap-2 text-sm">{t.cancelReason}<textarea name="reason" minLength={3} maxLength={1000} required disabled={saving||unconfirmed} placeholder={t.reasonHint} className="rounded-lg border bg-background p-3"/></label>
 const submit=async(e:FormEvent<HTMLFormElement>)=>{
  e.preventDefault()
  if(inFlight.current||!ready)return
  const fd=new FormData(e.currentTarget)
  const reason=e.currentTarget.elements.namedItem("reason")
  if(reason instanceof HTMLTextAreaElement&&reason.value.trim().length<3){
   reason.setCustomValidity(t.reasonHint);reason.reportValidity();reason.setCustomValidity("");return
  }
  inFlight.current=true
  setSaving(true);setFailure(false)
  try{
   await withRequestDeadline(11_000,async()=>{await setEventAvailability(fd)})
   onSaved()
  }catch(error){
   if(error instanceof DOMException&&error.name==="TimeoutError")setUnconfirmed(true)
   else{inFlight.current=false;setFailure(true)}
  }finally{setSaving(false)}
 }
 return <section className="space-y-3">
  <p className="text-sm">{t.deadline}: {operationalClock(registrationDeadline,locale)}</p>
  {registrationOpen?<form onSubmit={submit} className="grid gap-3 rounded-xl border p-3 md:grid-cols-3">
   <input type="hidden" name="event_id" value={event.id}/>
   {([
    ["response",t.event,previous?.response==="can",previous?.response==="cannot","can","cannot"],
    ["setup_available",t.setup,previous?.setup_available===true,previous?.setup_available===false,"yes","no"],
    ["breakdown_available",t.breakdown,previous?.breakdown_available===true,previous?.breakdown_available===false,"yes","no"],
   ] as const).map(([name,label,yes,no,yesValue,noValue])=><fieldset key={name} disabled={saving||unconfirmed} className="space-y-2" onChange={name==="response"?e=>setDeclining(e.target instanceof HTMLInputElement&&e.target.value==="cannot"):undefined}>
    <legend className="text-sm font-semibold">{label}</legend>
    <label className="flex gap-2"><input required type="radio" name={name} value={yesValue} defaultChecked={yes}/>{t.yes}</label>
    <label className="flex gap-2"><input required type="radio" name={name} value={noValue} defaultChecked={no}/>{t.no}</label>
   </fieldset>)}
   {requiresReason&&declining?reasonField:null}
   <button disabled={saving||unconfirmed||!ready} className="rounded-lg bg-violet-600 p-3 font-bold text-white md:col-span-3">{saving?t.saving:t.save}</button>
  </form>:<p className="text-sm text-amber-500">{t.expired}</p>}
  {!registrationOpen&&canCancel?<form onSubmit={submit} className="space-y-2 rounded-xl border p-3">
    <input type="hidden" name="event_id" value={event.id}/>
    <input type="hidden" name="response" value="cannot"/>
    <input type="hidden" name="setup_available" value="no"/>
    <input type="hidden" name="breakdown_available" value="no"/>
    <p className="text-sm">{t.cancelQuestion}</p>
    {reasonField}
    <button disabled={saving||unconfirmed||!ready} className="rounded-lg border border-red-500/60 px-4 py-3 font-bold">{t.cancel}</button>
  </form>:null}
  {failure?<p role="alert" className="text-red-500">{t.saveFailed}</p>:null}
  {unconfirmed&&<div data-no-translate className="space-y-2 rounded-xl border p-3">
   <p role="alert">{availabilityUnconfirmedCopy[locale][0]}</p>
   <button type="button" data-availability-verify disabled={!ready} className="underline" onClick={onSaved}>{availabilityUnconfirmedCopy[locale][1]}</button>
  </div>}
 </section>
}

export function StaffEventsClient({userId,focusEvent}:{userId:string;focusEvent?:string}){
 const db=useMemo(()=>createClient(),[])
 const router=useRouter()
 const [locale,setLocale]=useState<SupportedUiLocale>("nl")
 const [nowMs,setNowMs]=useState(0)
 const [events,setEvents]=useState<EventRow[]>([])
 const [assigned,setAssigned]=useState<Map<string,boolean>>(new Map())
 const [availability,setAvailability]=useState<Availability[]>([])
 const [emergency,setEmergency]=useState<EmergencyState|null>(null)
 const [emergencyRetry,setEmergencyRetry]=useState(0)
 const [counts,setCounts]=useState<Map<string,number>>(new Map())
 const [loading,setLoading]=useState(true)
 const [error,setError]=useState(false)
 const [revision,setRevision]=useState(0)
 const [expanded,setExpanded]=useState<Map<string,boolean>>(new Map())
 useEffect(()=>{const update=()=>setLocale(activeUiLocale());update();window.addEventListener(LANGUAGE_APPLIED_EVENT,update);return()=>window.removeEventListener(LANGUAGE_APPLIED_EVENT,update)},[])
 useEffect(()=>{const refreshClock=()=>setNowMs(Date.now());const first=window.setTimeout(refreshClock,0);const tick=window.setInterval(refreshClock,60_000);return()=>{window.clearTimeout(first);window.clearInterval(tick)}},[])
 useEffect(()=>{
  let alive=true
  void(async()=>{
   try{
    const signal=browserTimeoutSignal(14_000)
    // These remain per-user RLS-protected requests: no elevated API keys and
    // no route-specific Worker SSR, only the verified server layout.
    const [ev,mem,sh,avail]=await boundedQueries([
     db.from("events").select("id,name,venue,address,start_at,end_at,registration_deadline,max_joiners,status").order("start_at").abortSignal(signal),
     db.from("event_members").select("event_id").eq("user_id",userId).abortSignal(signal),
     db.from("shifts").select("event_id").eq("user_id",userId).neq("status","cancelled").neq("response_status","declined").abortSignal(signal),
     db.from("event_availability").select("event_id,response,setup_available,breakdown_available").eq("user_id",userId).abortSignal(signal),
    ],2)
    if(ev.error||mem.error||sh.error||avail.error||
     !Array.isArray(ev.data)||!Array.isArray(mem.data)||!Array.isArray(sh.data)||
     !Array.isArray(avail.data))throw Error("RLS events unavailable")
    if(!alive)return
    const m=new Map([...(sh.data??[]).map(x=>[x.event_id,false] as const),...(mem.data??[]).map(x=>[x.event_id,true] as const)])
    const n=Date.now()
    const visible=(ev.data??[]).filter(e=>e.status!=="archived"&&(Date.parse(e.end_at)>=n||(m.has(e.id)&&n<=Date.parse(e.end_at)+3*86400_000)))
    setEvents(visible)
    setAssigned(m)
    setCounts(new Map())
    setAvailability(avail.data??[])
    setLoading(false);setError(false)
    // An unavailable aggregate does not block the rest of Events, and is
    // deliberately not shown as zero. Load all limited cards in one request.
    const limited=visible.filter(e=>e.max_joiners!==null).map(e=>e.id)
    if(limited.length){
     try{
      const result=await db.rpc("upt_event_staff_capacity",{p_event_ids:limited}).abortSignal(browserTimeoutSignal(6000))
      if(alive&&!result.error)setCounts(confirmedStaffCapacity(limited,result.data))
     }catch{/* Leave the limit visible without inventing a confirmed total. */}
    }
   }catch{if(alive){setError(true);setLoading(false)}}
  })()
  return()=>{alive=false}
 },[db,userId,revision])
 const emergencyKey=JSON.stringify([userId,revision,emergencyRetry])
 const essentialReady=!loading&&!error&&events.length>0
 useEffect(()=>{
  if(!essentialReady)return
  const controller=new AbortController()
  void withRequestDeadline(6000,async signal=>{
   const result=await db.from("event_emergency_information")
    .select("event_id,emergency_number,first_aid_contact,security_contact,assembly_point,procedure,updated_at").abortSignal(signal)
   return observeEventEmergencyRead(result)
  },controller.signal).then(rows=>{
   if(!controller.signal.aborted)setEmergency({key:emergencyKey,rows})
  }).catch(()=>{
   if(!controller.signal.aborted)setEmergency({key:emergencyKey,rows:null})
  })
  return()=>controller.abort()
 },[db,emergencyKey,essentialReady])
 const emergencyResult=essentialReady&&emergency?.key===emergencyKey?emergency:undefined
 const t=textCopy[locale]
 const sorted=useMemo(()=>[...events].sort((a,b)=>Number(b.id===focusEvent)-Number(a.id===focusEvent)||Date.parse(a.start_at)-Date.parse(b.start_at)),[events,focusEvent])
 const date=(iso:string)=>operationalClock(iso,locale)
 return <main id="eventbeheer" className="space-y-5 p-4 pb-24 md:p-8">
  <header><h1 className="text-3xl font-black">{t.title}</h1><p className="mt-1 text-sm text-muted-foreground">{t.subtitle}</p></header>
  {loading?<p role="status">{t.loading}</p>:null}
  {error?<p role="alert">{t.error} <button type="button" className="underline" onClick={()=>{setLoading(true);setError(false);setRevision(x=>x+1)}}>{t.retry}</button></p>:null}
  {!loading&&!error&&!sorted.length?<p>{t.none}</p>:null}
  {sorted.map(event=>{
   const assignedToEvent=assigned.has(event.id)
   const started=nowMs>0&&nowMs>=Date.parse(event.start_at)
   const ended=nowMs>0&&nowMs>Date.parse(event.end_at)
   const isExpanded=expanded.get(event.id)??(event.id===focusEvent)
   const info=emergencyResult?.rows?.get(event.id.toLowerCase())
   const confirmed=counts.get(event.id)
   return <details key={event.id} open={isExpanded} onToggle={e=>{
      const open=e.currentTarget.open
      if(open!==isExpanded)setExpanded(prev=>new Map(prev).set(event.id,open))
     }} className="rounded-2xl border bg-card">
    <summary className="cursor-pointer p-4"><span className="text-lg font-semibold">{event.name}</span><span className="ml-2 text-xs text-muted-foreground">{started&&!ended?t.ongoing:!started?t.future:""}</span>
     <p className="text-sm text-muted-foreground">{event.venue||t.unknown} · {date(event.start_at)}</p>
     {event.address?<p className="text-xs text-muted-foreground">{event.address}</p>:null}
     {event.max_joiners!==null?<p className="text-xs">{confirmed===undefined?t.capacityLimit.replace("{limit}",String(event.max_joiners)):`${confirmed}/${event.max_joiners}`}</p>:null}
     {assignedToEvent?<span className="text-xs font-semibold">{t.assigned}</span>:null}
    </summary>
    {isExpanded?<div className="space-y-4 border-t p-4">
     <nav className="flex flex-wrap gap-2">
      <Link prefetch={false} href={"/events/"+event.id+"/command"} className="rounded-lg bg-violet-600 px-3 py-2 font-semibold text-white">{t.command}</Link>
      {assigned.get(event.id)===true?<Link prefetch={false} href={"/timesheets?event="+encodeURIComponent(event.id)} className="rounded-lg border px-3 py-2">{t.timesheets}</Link>:null}
      {assignedToEvent?<Link prefetch={false} href={"/briefings?event="+encodeURIComponent(event.id)} className="rounded-lg border px-3 py-2">{t.briefing}</Link>:null}
     </nav>
     {emergencyResult?.rows?<EmergencyInformationPanel compact canEdit={false} locale={locale} info={{
       eventId:event.id,eventName:event.name,eventAddress:event.address||"",
       emergencyNumber:info?.emergency_number||"",firstAidContact:info?.first_aid_contact||null,
       securityContact:info?.security_contact||null,assemblyPoint:info?.assembly_point||null,
       procedure:info?.procedure||null,updatedAt:info?.updated_at||null,
     }}/>:<section className="space-y-2 rounded-xl border p-3" data-no-translate>
      <p role="status">{emergencyReadCopy[locale][emergencyResult?1:0]}</p>
      {emergencyResult&&<button type="button" className="underline" onClick={()=>setEmergencyRetry(n=>n+1)}>{t.retry}</button>}
     </section>}
     <EventDocuments eventId={event.id} locale={locale}/>
     <AvailabilityForm key={event.id+revision} event={event} nowMs={nowMs} ready={!error&&!loading} member={assigned.get(event.id)===true}
       previous={availability.find(a=>a.event_id===event.id)} locale={locale}
       onSaved={()=>{setLoading(true);setRevision(n=>n+1);router.refresh()}}/>
     {!ended&&event.max_joiners!==null&&confirmed!==undefined&&confirmed>=event.max_joiners?<p className="text-sm text-amber-500">{t.capacity}</p>:null}
     {started&&assignedToEvent?<p className="text-sm">{t.closedChat} {date(new Date(Date.parse(event.end_at)+3*86400_000).toISOString())}. <Link prefetch={false} href="/chat" className="underline">{t.chat}</Link></p>:null}
    </div>:null}
   </details>
  })}
 </main>
}
