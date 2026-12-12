"use client"

import {withRequestDeadline} from '@/lib/request-deadline'
import {useEffect,useState} from "react"
import type {SupportedUiLocale} from "@/lib/locale-preferences"
type Mapping={id:string;provider:"eventix"|"sumup"|"eventpay";external_event_id:string;event_id:string;enabled:boolean}
type EventChoice={id:string;name:string}
const providerNames={eventix:"Eventix",sumup:"SumUp",eventpay:"EventPay"} as const
const copy={
 nl:{title:"Evenementkoppelingen beheren",event:"Evenement",external:"Extern evenement-ID",provider:"Provider",add:"Koppeling toevoegen",enable:"Activeren",disable:"Uitschakelen",empty:"Geen koppelingen",loading:"Koppelingen laden…",approval:"Alleen bevoegde Admin- of Administratiegebruikers kunnen koppelingen activeren.",error:"Bewerking mislukt. Controleer je rechten en de database.",notice:"Een actieve koppeling start nog geen automatische synchronisatie.",readError:"Koppelingen konden niet worden bevestigd.",retry:"Koppelingen opnieuw laden"},
 fr:{title:"Gérer les associations d’événements",event:"Événement",external:"ID événement externe",provider:"Fournisseur",add:"Ajouter l’association",enable:"Activer",disable:"Désactiver",empty:"Aucune association",loading:"Chargement…",approval:"Seuls les utilisateurs autorisés Admin ou Administration peuvent activer les associations.",error:"Échec de l’opération. Vérifiez vos droits et la base de données.",notice:"Une association active ne lance pas encore la synchronisation automatique.",readError:"Impossible de confirmer les associations.",retry:"Recharger les associations"},
 en:{title:"Manage event mappings",event:"Event",external:"External event ID",provider:"Provider",add:"Add mapping",enable:"Enable",disable:"Disable",empty:"No mappings",loading:"Loading mappings…",approval:"Only authorized Admin or Administration users can activate mappings.",error:"Operation failed. Check your permissions and database.",notice:"Enabling a mapping does not start automatic synchronization yet.",readError:"Mappings could not be confirmed.",retry:"Reload mappings"},
 de:{title:"Ereigniszuordnungen verwalten",event:"Ereignis",external:"Externe Ereignis-ID",provider:"Anbieter",add:"Zuordnung hinzufügen",enable:"Aktivieren",disable:"Deaktivieren",empty:"Keine Zuordnungen",loading:"Zuordnungen laden…",approval:"Nur berechtigte Admin- oder Verwaltungsbenutzer können Zuordnungen aktivieren.",error:"Vorgang fehlgeschlagen. Prüfen Sie Rechte und Datenbank.",notice:"Eine aktive Zuordnung startet noch keine automatische Synchronisierung.",readError:"Zuordnungen konnten nicht bestätigt werden.",retry:"Zuordnungen neu laden"}
} as const
async function getMappings(signal:AbortSignal){
 const response=await fetch("/api/administration/provider-mappings",{cache:"no-store",signal})
 if(!response.ok)throw Error()
 const data=await response.json()
 if(!Array.isArray(data.mappings))throw Error()
 return data
}
export default function ProviderMappingManager({locale,events}:{locale:SupportedUiLocale;events:EventChoice[]}){
 const t=copy[locale], [mappings,setMappings]=useState<Mapping[]>([]),[provider,setProvider]=useState<"eventix"|"sumup"|"eventpay">("eventix"),[eventId,setEventId]=useState(events[0]?.id??""),[externalEventId,setExternalEventId]=useState(""),[busy,setBusy]=useState(false),[loading,setLoading]=useState(true),[error,setError]=useState(false),[readFailed,setReadFailed]=useState(false),[canActivate,setCanActivate]=useState(false)
 async function refresh(){
  setLoading(true)
  try{
   const data=await withRequestDeadline(12000,getMappings)
   setMappings(data.mappings);setCanActivate(data.canActivate===true);setReadFailed(false);setError(false)
   return true
  }catch{setReadFailed(true);setCanActivate(false);return false}
  finally{setLoading(false)}
 }
 useEffect(()=>{
  const controller=new AbortController()
  void withRequestDeadline(12000,getMappings,controller.signal).then(data=>{
   if(controller.signal.aborted)return
   setMappings(data.mappings);setCanActivate(data.canActivate===true);setReadFailed(false)
  }).catch(()=>{if(!controller.signal.aborted)setReadFailed(true)})
   .finally(()=>{if(!controller.signal.aborted)setLoading(false)})
  return ()=>controller.abort()
 },[])
 async function add(e:React.FormEvent){e.preventDefault();if(busy||loading||readFailed||!events.some(event=>event.id===eventId))return;setBusy(true);setError(false);try{const response=await fetch("/api/administration/provider-mappings",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({provider,eventId,externalEventId})});if(!response.ok)throw Error();if(await refresh())setExternalEventId("")}catch{setError(true);setReadFailed(true)}finally{setBusy(false)}}
 async function toggle(mapping:Mapping){if(busy||!canActivate)return;if(loading||readFailed)return;setBusy(true);setError(false);try{const response=await fetch("/api/administration/provider-mappings/"+encodeURIComponent(mapping.id),{method:"PATCH",headers:{"Content-Type":"application/json"},body:JSON.stringify({enabled:!mapping.enabled})});if(!response.ok)throw Error();await refresh()}catch{setError(true);setReadFailed(true)}finally{setBusy(false)}}
 return <section className="space-y-3 rounded-2xl border bg-card p-5"><h2 className="text-lg font-semibold">{t.title}</h2><p className="text-sm text-muted-foreground">{t.notice}</p>
 <form onSubmit={add} className="flex flex-wrap items-end gap-3">
 <label className="flex flex-col gap-1 text-sm">{t.provider}<select className="rounded border bg-background p-2" value={provider} onChange={e=>setProvider(e.target.value as "eventix"|"sumup"|"eventpay")}><option value="eventix">{providerNames.eventix}</option><option value="sumup">{providerNames.sumup}</option><option value="eventpay">{providerNames.eventpay}</option></select></label>
 <label className="flex flex-col gap-1 text-sm">{t.event}<select className="rounded border bg-background p-2" required value={eventId} onChange={e=>setEventId(e.target.value)}>{events.map(event=><option key={event.id} value={event.id}>{event.name}</option>)}</select></label>
 <label className="flex flex-col gap-1 text-sm">{t.external}<input className="rounded border bg-background p-2" required maxLength={160} pattern="[A-Za-z0-9][A-Za-z0-9_.:-]*" value={externalEventId} onChange={e=>setExternalEventId(e.target.value)}/></label>
 <button className="rounded bg-primary px-3 py-2 text-primary-foreground disabled:opacity-50" disabled={busy||loading||readFailed||!events.some(event=>event.id===eventId)} type="submit">{t.add}</button></form>
 {!canActivate&&!loading&&!readFailed&&<p className="text-sm text-muted-foreground">{t.approval}</p>}
 {error&&<p role="alert" className="text-sm text-destructive">{t.error}</p>}
 {loading?<p role="status">{t.loading}</p>:readFailed?<div><p role="alert">{t.readError}</p><button type="button" className="rounded border px-3 py-1 text-sm" disabled={busy} onClick={()=>void refresh()}>{t.retry}</button></div>:mappings.length===0?<p>{t.empty}</p>:<ul className="space-y-2">{mappings.map(m=><li key={m.id} className="flex flex-wrap items-center justify-between gap-2 rounded border p-3"><span className="text-sm">{m.provider} · {m.external_event_id} · {events.find(e=>e.id===m.event_id)?.name??m.event_id}</span><button type="button" disabled={busy||!canActivate} onClick={()=>void toggle(m)} className="rounded border px-3 py-1 text-sm disabled:opacity-50">{m.enabled?t.disable:t.enable}</button></li>)}</ul>}
 </section>
}
