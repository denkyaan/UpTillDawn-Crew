import Link from "next/link"
import type {createClient} from "@/lib/supabase/crew-server"
import {withRequestDeadline} from "@/lib/request-deadline"

const copy={
 nl:{heading:"Artiesten en contractdossiers",intro:"Beheer je DJ-contracten vanuit het bestaande boekings- en goedkeuringsproces.",add:"Nieuw contract opstellen",empty:"Geen contractdossiers gevonden.",missing:"Het gekozen evenement is niet beschikbaar. Er zijn geen dossiers van een ander evenement geladen.",error:"Contractdossiers konden niet worden geladen.",retry:"Opnieuw proberen",clear:"Alle contractdossiers tonen",events:"Evenement",enquiry:"Aanvraag",negotiating:"Onderhandeling",confirmed:"Bevestigd",cancelled:"Geannuleerd"},
 fr:{heading:"Artistes et dossiers contractuels",intro:"Gérez les contrats DJ dans le processus de réservation et de validation existant.",add:"Créer un contrat",empty:"Aucun dossier contractuel.",missing:"L’événement sélectionné est indisponible. Aucun dossier d’un autre événement n’a été chargé.",error:"Impossible de charger les dossiers.",retry:"Réessayer",clear:"Voir tous les dossiers",events:"Événement",enquiry:"Demande",negotiating:"Négociation",confirmed:"Confirmé",cancelled:"Annulé"},
 en:{heading:"Artists and contract cases",intro:"Manage DJ contracts through the existing booking and approval workflow.",add:"Create contract",empty:"No contract cases found.",missing:"The selected event is unavailable. No cases from a different event were loaded.",error:"Unable to load contract cases.",retry:"Try again",clear:"Show all contract cases",events:"Event",enquiry:"Enquiry",negotiating:"Negotiating",confirmed:"Confirmed",cancelled:"Cancelled"},
 de:{heading:"Künstler und Vertragsakten",intro:"Verwalten Sie DJ-Verträge im bestehenden Buchungs- und Freigabeprozess.",add:"Vertrag erstellen",empty:"Keine Vertragsakten gefunden.",missing:"Die gewählte Veranstaltung ist nicht verfügbar. Es wurden keine Akten einer anderen Veranstaltung geladen.",error:"Vertragsakten konnten nicht geladen werden.",retry:"Erneut versuchen",clear:"Alle Vertragsakten anzeigen",events:"Veranstaltung",enquiry:"Anfrage",negotiating:"Verhandlung",confirmed:"Bestätigt",cancelled:"Storniert"}
} as const
const uuid=/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i

/** The parent establishes signed portal access; the same signed database handles each scoped read. */
export async function ArtistContractRoster({db,locale,requestedEvent,clearHref,createHref,agreementHref}:{
 db:Awaited<ReturnType<typeof createClient>>
 locale:keyof typeof copy
 requestedEvent?:unknown
 clearHref?:string
 createHref:(eventId:string|null)=>string
 agreementHref:(bookingId:string,eventId:string|null)=>string|null
}){
 const c=copy[locale]
 const explicit=requestedEvent!==undefined
 const id=typeof requestedEvent==="string"&&uuid.test(requestedEvent)?requestedEvent.toLowerCase():null
 const event=id?await withRequestDeadline(4500,signal=>db.from("events").select("id,name").eq("id",id)
  .retry(false).abortSignal(signal).maybeSingle()).catch(()=>null):null
 const selected=event?.data
 const eventFailed=id!==null&&(event?.error!==null||(selected!==null&&
  (selected?.id!==id||typeof selected.name!=="string"||!selected.name.trim())))
 const scoped=!eventFailed&&selected&&selected.id===id?selected:null
 const missing=explicit&&!scoped&&!eventFailed
 const canList=!missing&&!eventFailed
 const cases=canList?await withRequestDeadline(4500,signal=>{
  const query=db.from("admin_artist_bookings").select("id,artist_name,status,event_id")
  return (scoped?query.eq("event_id",scoped.id):query).order("created_at",{ascending:false}).order("id").limit(50)
   .retry(false).abortSignal(signal)
 }).catch(()=>null):null
 const observedIds=new Set<string>()
 const rows=cases?.error===null&&Array.isArray(cases.data)&&cases.data.every(item=>{
  if(!item||typeof item.id!=="string"||!uuid.test(item.id)||
   typeof item.artist_name!=="string"||!item.artist_name.trim()||
   typeof item.status!=="string"||!item.status.trim()||
   (item.event_id!==null&&(typeof item.event_id!=="string"||!uuid.test(item.event_id)))||
   (scoped&&item.event_id!==scoped.id))return false
  const key=item.id.toLowerCase()
  if(observedIds.has(key))return false
  observedIds.add(key)
  return true
 })?cases.data:null
 const failed=eventFailed||canList&&rows===null
 const state=failed?"retry":missing?"missing":"ready"
 return <section data-contract-roster-state={state} className="space-y-3 rounded-2xl border bg-card p-5">
  <h2 className="text-lg font-semibold">{c.heading}</h2>
  <p className="text-sm text-muted-foreground">{c.intro}</p>
  {scoped&&<p className="text-sm">{c.events}: <strong>{scoped.name}</strong></p>}
  {canList&&<Link prefetch={false} href={createHref(scoped?.id??null)} className="inline-flex rounded-xl bg-violet-600 px-4 py-2 text-sm font-bold text-white">{c.add}</Link>}
  {failed?<div role="alert" className="space-y-2"><p>{c.error}</p><a href="" className="font-semibold text-violet-400 underline">{c.retry}</a></div>:
   missing?<div role="status" className="space-y-2"><p>{c.missing}</p>{clearHref&&<Link prefetch={false} href={clearHref} className="font-semibold text-violet-400 underline">{c.clear}</Link>}</div>:<>
    {rows?.length?<ul className="divide-y">{rows.map(item=>{const href=agreementHref(item.id,item.event_id);return <li key={item.id} className="flex flex-wrap items-center justify-between gap-2 py-3 text-sm">{href?<Link prefetch={false} href={href} className="font-semibold text-violet-400 hover:underline">{item.artist_name}</Link>:<span className="font-semibold">{item.artist_name}</span>}<span className="text-muted-foreground">{c[item.status as "enquiry"|"negotiating"|"confirmed"|"cancelled"]??item.status}</span></li>})}</ul>:<p className="text-sm text-muted-foreground">{c.empty}</p>}
   </>}
 </section>
}
