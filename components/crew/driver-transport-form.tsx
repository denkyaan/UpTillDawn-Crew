"use client"
import {useEffect,useId,useRef,useState,type FormEvent} from "react"
import {createDriverTransportTask} from "@/lib/actions/uptilldawn"
import {AddressAutocomplete} from "@/components/crew/address-autocomplete"
import {activeUiLocale,LANGUAGE_APPLIED_EVENT,type SupportedUiLocale} from "@/lib/locale-preferences"
import {parseBrusselsRosterTime} from "@/lib/administration/roster-local-time"
import {withRequestDeadline} from "@/lib/request-deadline"
const DRIVER_SAVE_DEADLINE_MS=25_000
const t=(l:SupportedUiLocale,nl:string,en:string,fr:string,de:string)=>({nl,en,fr,de}[l])
export type DriverArtist={id:string;name:string}
export function DriverTransportForm({shiftId,artists=[],artistsUnavailable=false}:{shiftId:string;artists?:DriverArtist[];artistsUnavailable?:boolean}){
 const [l,setL]=useState<SupportedUiLocale>("nl")
 const [artistId,setArtistId]=useState(""),[manualName,setManualName]=useState("")
 const linkedArtist=artists.find(artist=>artist.id===artistId)
 const [onlineRoute,setOnlineRoute]=useState(false)
 const [formRevision,setFormRevision]=useState(0)
 const [saving,setSaving]=useState(false),[notice,setNotice]=useState<'time'|'route'|'unconfirmed'|'saved'|null>(null)
 const pending=useRef(false)
 const id=useId()
 const resetDraft=()=>{setArtistId("");setManualName("");setOnlineRoute(false);setFormRevision(v=>v+1)}
 async function save(e:FormEvent<HTMLFormElement>){
  e.preventDefault()
  if(pending.current)return
  const fields=new FormData(e.currentTarget)
  try{parseBrusselsRosterTime(String(fields.get('scheduled_at')||''))}
  catch{setNotice('time');return}
  pending.current=true;setSaving(true);setNotice(null)
  try{
   // The server may finish after the browser loses the receipt. Keep the
   // draft and report uncertainty; never retry the write automatically.
   const result=await withRequestDeadline(DRIVER_SAVE_DEADLINE_MS,()=>createDriverTransportTask(fields))
   if(result?.code==='driver_route_unavailable'){setOnlineRoute(false);setNotice('route');return}
   resetDraft();setNotice('saved')
  }
  catch{setNotice('unconfirmed')}
  finally{pending.current=false;setSaving(false)}
 }
 useEffect(()=>{const f=()=>setL(activeUiLocale());f();addEventListener(LANGUAGE_APPLIED_EVENT,f);return()=>removeEventListener(LANGUAGE_APPLIED_EVENT,f)},[])
 return <details className="mt-3 rounded-lg border border-violet-500/30 p-3">
  <summary className="cursor-pointer font-semibold">{t(l,"Driver-rit toevoegen","Add driver trip","Ajouter un trajet chauffeur","Fahrerfahrt hinzufügen")}</summary>
  <form key={formRevision} onSubmit={save} aria-busy={saving} className="mt-3">
   <fieldset disabled={saving} className="grid min-w-0 gap-2 md:grid-cols-2">
   <input type="hidden" name="shift_id" value={shiftId}/>
   <div className="grid gap-1 text-sm"><label htmlFor={id+"-direction"}>{t(l,"Ritrichting","Trip direction","Sens du trajet","Fahrtrichtung")}</label>
    <select id={id+"-direction"} name="direction" required defaultValue="pickup" className="rounded-lg border bg-background p-3"><option value="pickup">{t(l,"Ophalen","Pick up","Prendre en charge","Abholen")}</option><option value="dropoff">{t(l,"Afzetten","Drop off","Déposer","Absetzen")}</option></select>
   </div>
   <div className="grid gap-1 text-sm"><label htmlFor={id+"-artist"}>{t(l,"Artiest koppelen (optioneel)","Link artist (optional)","Associer un artiste (facultatif)","Künstler verknüpfen (optional)")}</label>
    <select id={id+"-artist"} name="guestlist_entry_id" value={linkedArtist?.id??""} disabled={artistsUnavailable} onChange={e=>setArtistId(e.target.value)} className="rounded-lg border bg-background p-3">
     <option value="">{t(l,"Andere persoon / geen artiest","Other person / not an artist","Autre personne / pas un artiste","Andere Person / kein Künstler")}</option>
     {artists.map(a=><option key={a.id} value={a.id}>{t(l,"Artiest","Artist","Artiste","Künstler")} · {a.name}</option>)}
    </select>
   </div>
   {artistsUnavailable&&<div data-driver-artist-list-unavailable data-no-translate className="md:col-span-2 text-sm">
    <p role="status">{t(l,"De artiestenlijst is niet beschikbaar. Je kunt de naam wel handmatig invullen.","The artist list could not be loaded. You can still enter the name manually.","La liste des artistes est indisponible. Vous pouvez saisir le nom manuellement.","Die Künstlerliste konnte nicht geladen werden. Du kannst den Namen manuell eingeben.")}</p>
    <a href="" className="underline">{t(l,"Opnieuw proberen","Try again","Réessayer","Erneut versuchen")}</a>
   </div>}
   <label className="grid gap-1 text-sm">{t(l,"Naam persoon","Person name","Nom de la personne","Name der Person")}
    <input name="passenger_name" required maxLength={200} value={linkedArtist?.name??manualName} readOnly={!!linkedArtist} aria-describedby={linkedArtist?id+"-artist-name-help":undefined} onChange={e=>setManualName(e.target.value)} className="rounded-lg border bg-background p-3"/>
   </label>
   {linkedArtist&&<p id={id+"-artist-name-help"} className="text-sm text-muted-foreground md:col-span-2">{t(l,"De naam komt uit de gastenlijst.","The name comes from the guest list.","Le nom vient de la liste des invités.","Der Name stammt aus der Gästeliste.")}</p>}
   <label className="grid gap-1 text-sm">{t(l,"Telefoonnummer","Phone number","Numéro de téléphone","Telefonnummer")}
    <input name="passenger_phone" required maxLength={60} type="tel" className="rounded-lg border bg-background p-3"/>
   </label>
   <div className="md:col-span-2"><AddressAutocomplete name="address" required label={t(l,"Ophaal-/afzetadres","Pickup/drop-off address","Adresse de prise en charge/dépôt","Abhol-/Absetzadresse")}/></div>
   <label className="flex items-center gap-2 text-sm md:col-span-2"><input name="use_online_route" type="checkbox" checked={onlineRoute} onChange={e=>setOnlineRoute(e.target.checked)}/>{t(l,"Online route en afstand laten berekenen (optioneel, Geoapify)","Calculate route and distance online (optional, Geoapify)","Calculer l’itinéraire en ligne (facultatif, Geoapify)","Route und Entfernung online berechnen (optional, Geoapify)")}</label>
   <fieldset hidden={onlineRoute} disabled={onlineRoute} className={onlineRoute?"hidden":"grid gap-2 sm:grid-cols-2 md:col-span-2"}><label className="grid gap-1 text-sm">{t(l,"Geschatte reistijd (minuten)","Estimated travel time (minutes)","Temps de trajet estimé (minutes)","Geschätzte Fahrzeit (Minuten)")}<input required type="number" name="manual_travel_minutes" min={1} max={1440} inputMode="numeric" className="rounded-lg border bg-background p-3"/></label><label className="grid gap-1 text-sm">{t(l,"Geschatte afstand (km)","Estimated distance (km)","Distance estimée (km)","Geschätzte Entfernung (km)")}<input required type="number" name="manual_route_km" min={0.01} max={2000} step={0.01} inputMode="decimal" className="rounded-lg border bg-background p-3"/></label></fieldset>
   <label className="grid gap-1 text-sm font-semibold md:col-span-2">{t(l,"Gewenst tijdstip (Brussel)","Required time (Brussels)","Heure souhaitée (Bruxelles)","Gewünschte Uhrzeit (Brüssel)")}<input name="scheduled_at" required type="datetime-local" className="rounded-lg border bg-background p-3"/></label>
   <p className="text-xs text-muted-foreground md:col-span-2">{t(l,"Standaard zonder route-API: controleer je eigen schatting. De Driver krijgt 15 minuten vóór de berekende vertrektijd een melding.","No route API by default: verify your estimate. The Driver is notified 15 minutes before the computed departure time.","Sans API d’itinéraire par défaut : vérifiez votre estimation. Le chauffeur reçoit une notification 15 minutes avant le départ prévu.","Standardmäßig ohne Routing-API: Schätzung prüfen. Der Fahrer wird 15 Minuten vor der berechneten Abfahrt benachrichtigt.")}</p>
   {notice&&<p className="md:col-span-2" role={notice==='saved'?'status':'alert'}>{notice==='saved'
    ?t(l,"Rit opgeslagen.","Trip saved.","Trajet enregistré.","Fahrt gespeichert.")
    :notice==='time'
     ?t(l,"Kies een geldig, eenduidig tijdstip in Brussel.","Choose a valid, unambiguous Brussels time.","Choisissez une heure valide et sans ambiguïté à Bruxelles.","Wähle eine gültige, eindeutige Brüsseler Uhrzeit.")
     :notice==='route'
      ?t(l,"Online route niet beschikbaar. Er is geen rit opgeslagen. Vul reistijd en afstand handmatig in.","Online route unavailable. No trip was saved. Enter the travel time and distance manually.","Itinéraire en ligne indisponible. Aucun trajet n’a été enregistré. Saisissez la durée et la distance manuellement.","Online-Route nicht verfügbar. Es wurde keine Fahrt gespeichert. Gib Fahrzeit und Entfernung manuell ein.")
      :t(l,"Opslag niet bevestigd. Controleer Taken vóór je opnieuw probeert.","Save unconfirmed. Check Tasks before retrying.","Enregistrement non confirmé. Vérifiez les tâches avant de réessayer.","Speichern nicht bestätigt. Prüfe die Aufgaben vor einem neuen Versuch.")}</p>}
   <button className="rounded-lg bg-violet-600 p-3 font-bold text-white disabled:opacity-70 md:col-span-2">{saving?t(l,"Opslaan…","Saving…","Enregistrement…","Wird gespeichert…"):t(l,"RIT TOEVOEGEN","ADD TRIP","AJOUTER LE TRAJET","FAHRT HINZUFÜGEN")}</button>
   </fieldset>
  </form>
 </details>
}