import {withRequestDeadline} from "@/lib/request-deadline"
import {readArtistBookingOptions} from "@/lib/administration/artist-booking-options"
import {administrationPageAccess} from "@/lib/administration/page-access"
import {AdministrationUnavailable} from "@/components/administration/administration-unavailable"
import Link from "next/link"
import {DateInput} from "@/components/crew/date-input"
import {adminArtistRegisterField,adminArtistRegisterPath,adminContractRegisterPath,eventArtistFormEvent,eventArtistId,eventArtistContextField,eventArtistWorkspacePath,wantsAdminArtistRegister} from "@/lib/events/event-artist-workspace"
import {confirmPlatformInsert,PlatformOperationFailure} from "@/lib/administration/platform-operation-receipts"
import {bookingPerformanceTime} from "@/lib/administration/booking-performance-time"
import { revalidatePath } from "next/cache"
import { redirect } from "next/navigation"
import { requestUiLocale } from "@/lib/server-locale"

const path="/portals/administration/modules/artists"
async function authorizedDb(adminEvent:string|null,adminTool=false){
 const access=await administrationPageAccess("effective")
 if(!access.ok){
  if(access.status===503)throw Error("Administration access temporarily unavailable")
  redirect(adminTool?(access.status===401?"/login":"/unauthorized"):(access.status===401?"/login/administration":"/portals"))
 }
 if(adminTool&&(access.user.role!=="admin"||access.user.account_blocked||(!access.user.isOwner&&(!access.user.realIsAdmin||!access.user.approved))))redirect("/unauthorized")
 if(adminEvent&&!access.user.realIsAdmin&&!access.user.isOwner)throw new Error("Admin event workspace required")
 return access.db
}
async function createBooking(form:FormData){
 "use server"
 const adminEvent=eventArtistFormEvent(form)
 const adminTool=wantsAdminArtistRegister(form)
 const db=await authorizedDb(adminEvent,adminTool)
 const artist_name=String(form.get("artist_name")??"").trim()
 const event_id=eventArtistId(form.get("event_id"))
 if(!event_id||adminEvent&&adminEvent!==event_id)throw new Error("Event unavailable")
 const agencyInput=form.get("agency_contact_id")
 const agency_contact_id=eventArtistId(agencyInput)
 const rider_notes=String(form.get("rider_notes")??"").trim()
 const internal_notes=String(form.get("internal_notes")??"").trim()
 const rawFee=String(form.get("fee_amount")??"").trim()
 const fee_amount=rawFee===""?null:Number(rawFee)
 const performance=String(form.get("performance_at")??"")
 const performanceDate=bookingPerformanceTime(performance)
 if(!artist_name||artist_name.length>180||rider_notes.length>5000||internal_notes.length>5000||(agencyInput!==null&&agencyInput!==""&&!agency_contact_id)||fee_amount!==null&&(!Number.isFinite(fee_amount)||fee_amount<0||fee_amount>999999999)||performanceDate===undefined)throw new Error("Invalid booking details")
 const {data:event,error:eventError}=await withRequestDeadline(3500,signal=>db.from("events").select("id").eq("id",event_id).retry(false).abortSignal(signal).maybeSingle())
 if(eventError||event?.id!==event_id)throw new Error("Event unavailable")
 if(agency_contact_id){
  const {data:agency,error:agencyError}=await withRequestDeadline(3500,signal=>db.from("admin_counterparties").select("id,kind").eq("id",agency_contact_id).retry(false).abortSignal(signal).maybeSingle())
  if(agencyError||agency?.id!==agency_contact_id||!["supplier","both"].includes(agency.kind))throw new Error("Agency unavailable")
 }
 let booking:string
 try{
  booking=await confirmPlatformInsert((id,signal)=>db.from("admin_artist_bookings").insert({
   id,artist_name,event_id,agency_contact_id,
   fee_amount,performance_at:performanceDate,
   rider_notes:rider_notes||null,internal_notes:internal_notes||null,
   status:"enquiry",currency:"EUR"
  }).select("id").retry(false).abortSignal(signal).maybeSingle())
 }catch(error){
  if(error instanceof PlatformOperationFailure&&error.kind==="unknown")throw error
  throw new Error("Booking could not be saved")
 }
 revalidatePath(path)
 revalidatePath("/portals/administration/modules/contracts")
 revalidatePath(adminArtistRegisterPath)
 revalidatePath(adminContractRegisterPath)
 if(adminEvent)redirect(eventArtistWorkspacePath(adminEvent,{view:"agreement",bookingId:booking}))
 if(adminTool)redirect(form.get("contract_context")==="1"?eventArtistWorkspacePath(event_id,{view:"agreement",bookingId:booking}):adminArtistRegisterPath)
 if(form.get("contract_context")==="1")redirect(path+"/"+booking+"/agreement")
 redirect(path)
}
export const dynamic="force-dynamic"
export default async function NewArtistBooking({params:routeParams,searchParams,adminTool=false}:{params?:Promise<{adminArtistEvent?:string}>;searchParams?:Promise<{contract?:string;event?:string}>;adminTool?:boolean}){
 const params=await searchParams
 const route=await routeParams
 const adminEvent=eventArtistId(route?.adminArtistEvent)
 const contractContext=!!adminEvent||params?.contract==='1'
 const requestedEvent=adminEvent??(typeof params?.event==='string'?params.event:null)
 const scope=eventArtistId(requestedEvent)
 const access=await administrationPageAccess("effective")
 if(!access.ok){
  if(access.status===503)return <AdministrationUnavailable locale={await requestUiLocale()}/>
  redirect(adminTool?(access.status===401?"/login":"/unauthorized"):(access.status===401?"/login/administration":"/portals"))
 }
 if(adminTool&&(access.user.role!=="admin"||access.user.account_blocked||(!access.user.isOwner&&(!access.user.realIsAdmin||!access.user.approved))))redirect("/unauthorized")
 if(adminEvent&&!access.user.realIsAdmin&&!access.user.isOwner)redirect("/events")
 const {db}=access
 const locale=await requestUiLocale()
 const l=({
  nl: {title:"DJ-boeking toevoegen",artist:"Artiest / DJ",event:"Evenement",agency:"Agentschap (optioneel)",none:"Geen agentschap",date:"Optreden (datum en uur)",fee:"Vergoeding (EUR)",rider:"Rider / afspraken",notes:"Interne notities",save:"Aanvraag registreren",back:"Terug naar boekingen",empty:"Maak eerst een evenement aan."},
  fr: {title:"Ajouter une réservation DJ",artist:"Artiste / DJ",event:"Événement",agency:"Agence (facultatif)",none:"Aucune agence",date:"Prestation (date et heure)",fee:"Cachet (EUR)",rider:"Rider / accords",notes:"Notes internes",save:"Enregistrer la demande",back:"Retour aux réservations",empty:"Créez d’abord un événement."},
  en: {title:"Add DJ booking",artist:"Artist / DJ",event:"Event",agency:"Agency (optional)",none:"No agency",date:"Performance (date and time)",fee:"Fee (EUR)",rider:"Rider / agreements",notes:"Internal notes",save:"Register enquiry",back:"Back to bookings",empty:"Create an event first."},
  de: {title:"DJ-Buchung hinzufügen",artist:"Künstler / DJ",event:"Veranstaltung",agency:"Agentur (optional)",none:"Keine Agentur",date:"Auftritt (Datum und Uhrzeit)",fee:"Gage (EUR)",rider:"Rider / Vereinbarungen",notes:"Interne Notizen",save:"Anfrage erfassen",back:"Zurück zu Buchungen",empty:"Erstellen Sie zuerst eine Veranstaltung."}
 } as const)[locale]
 const recovery=({
  nl:{unavailable:"Het gekozen evenement is niet beschikbaar. Kies een ander evenement.",temporary:"De boekingsgegevens konden niet worden geladen.",retry:"Opnieuw proberen",choose:"Ander evenement kiezen"},
  fr:{unavailable:"L’événement sélectionné est indisponible. Choisissez un autre événement.",temporary:"Impossible de charger les données de réservation.",retry:"Réessayer",choose:"Choisir un autre événement"},
  en:{unavailable:"The selected event is unavailable. Choose another event.",temporary:"Booking details could not be loaded.",retry:"Try again",choose:"Choose another event"},
  de:{unavailable:"Die gewählte Veranstaltung ist nicht verfügbar. Wähle eine andere Veranstaltung.",temporary:"Die Buchungsdaten konnten nicht geladen werden.",retry:"Erneut versuchen",choose:"Andere Veranstaltung wählen"},
 } as const)[locale]
 const failedRead={data:null,error:true} as const
 const observe=<T,>(load:(signal:AbortSignal)=>PromiseLike<T>)=>withRequestDeadline(4200,load).catch(()=>failedRead)
 const selectedEvent=scope?await observe(signal=>db.from("events").select("id,name").eq("id",scope).limit(1)
  .retry(false).abortSignal(signal)):null
 const events=requestedEvent&&!scope?{data:[],error:null}:selectedEvent
  ?selectedEvent.error||!Array.isArray(selectedEvent.data)||selectedEvent.data.length>1
   ||selectedEvent.data.some(row=>eventArtistId(row?.id)!==scope||typeof row?.name!=="string")
   ?failedRead:selectedEvent
  :await readArtistBookingOptions(db,"event")
 const [agencies,bookings]=!events.error&&events.data?.length?await Promise.all([
  readArtistBookingOptions(db,"agency"),
  observe(signal=>db.from("admin_artist_bookings").select("id").limit(1).retry(false).abortSignal(signal)),
 ]):[null,null]
 const localPath=adminTool?adminArtistRegisterPath:path
 const contractPath=adminTool?adminContractRegisterPath:"/portals/administration/modules/contracts"
 const contractQuery=scope?"?event="+encodeURIComponent(scope):""
 const temporary=Boolean(events.error||agencies?.error||bookings&&(bookings.error||!Array.isArray(bookings.data)))
 const state=temporary?"retry":events.data?.length?"ready":requestedEvent?"event-unavailable":"no-events"
 const backHref=adminEvent?eventArtistWorkspacePath(adminEvent,{view:"list"}):
  contractContext||scope?contractPath+contractQuery:localPath
 const backLabel=contractContext&&!adminEvent?({nl:"Terug naar contracten",fr:"Retour aux contrats",en:"Back to contracts",de:"Zurück zu Verträgen"} as const)[locale]:l.back
 const eventDraft=({nl:"Evenement aanmaken",fr:"Créer un événement",en:"Create an event",de:"Veranstaltung erstellen"} as const)[locale]
 return <main data-booking-create={contractContext?"contract":"booking"} data-booking-create-state={state} className="mx-auto w-full max-w-3xl space-y-5 p-4 sm:p-6">
  <Link href={backHref} data-booking-create-back className="text-sm font-semibold text-violet-400">← {backLabel}</Link>
  <h1 className="text-2xl font-bold">{contractContext?({nl:"Nieuw DJ-contract",fr:"Nouveau contrat DJ",en:"New DJ contract",de:"Neuer DJ-Vertrag"} as const)[locale]:l.title}</h1>
  {contractContext&&<p className="text-sm text-muted-foreground">{({nl:"Leg de boekingsgegevens vast. Daarna opent automatisch het contractconcept voor voorwaarden en goedkeuring.",fr:"Enregistrez la réservation, puis complétez le projet de contrat.",en:"Save the booking details, then complete the agreement draft for approval.",de:"Buchungsdaten speichern, danach den Vertragsentwurf vervollständigen."} as const)[locale]}</p>}
  {temporary?<div role="alert" className="space-y-2 rounded-xl border p-4"><p>{recovery.temporary}</p><a href="" className="font-semibold text-violet-400">{recovery.retry}</a></div>:
  !events.data?.length?requestedEvent?<div role="status" className="space-y-2 rounded-xl border p-4"><p>{recovery.unavailable}</p><Link href={adminEvent?"/events":localPath+"/new"+(contractContext?"?contract=1":"")} className="font-semibold text-violet-400">{recovery.choose}</Link></div>:
  <div role="status" className="space-y-2 rounded-xl border p-4"><p>{l.empty}</p><Link href={adminTool?"/events#event-aanmaken":"/portals/administration/modules/events?create=1#administration-event-draft"} className="font-semibold text-violet-400">{eventDraft}</Link></div>:
  <form action={createBooking} className="grid gap-4 rounded-2xl border bg-card p-5 sm:grid-cols-2">
   {contractContext&&<input type="hidden" name="contract_context" value="1"/>}
   {adminTool&&<input type="hidden" name={adminArtistRegisterField} value="admin"/>}
   {adminEvent&&<input type="hidden" name={eventArtistContextField} value={adminEvent}/>}
   <label className="text-sm font-semibold">{l.artist}<input required name="artist_name" maxLength={180} className="mt-1 w-full rounded-lg border bg-background p-3"/></label>
   <label className="text-sm font-semibold">{l.event}<select required name="event_id" defaultValue={scope??undefined} className="mt-1 w-full rounded-lg border bg-background p-3">{events.data.map(event=><option key={event.id} value={event.id}>{event.name}</option>)}</select></label>
   <label className="text-sm font-semibold">{l.agency}<select name="agency_contact_id" className="mt-1 w-full rounded-lg border bg-background p-3"><option value="">{l.none}</option>{(agencies?.data??[]).map(agency=><option key={agency.id} value={agency.id}>{agency.name}</option>)}</select></label>
   <DateInput name="performance_at" label={l.date} required={false} timeZoneLabel={({nl:"Tijdzone van je toestel",fr:"Fuseau horaire de votre appareil",en:"Your device’s time zone",de:"Zeitzone deines Geräts"} as const)[locale]}/>
   <label className="text-sm font-semibold">{l.fee}<input type="number" name="fee_amount" min="0" max="999999999" step="0.01" className="mt-1 w-full rounded-lg border bg-background p-3"/></label>
   <label className="text-sm font-semibold sm:col-span-2">{l.rider}<textarea name="rider_notes" maxLength={5000} rows={3} className="mt-1 w-full rounded-lg border bg-background p-3"/></label>
   <label className="text-sm font-semibold sm:col-span-2">{l.notes}<textarea name="internal_notes" maxLength={5000} rows={3} className="mt-1 w-full rounded-lg border bg-background p-3"/></label>
   <button className="rounded-xl bg-violet-600 px-4 py-3 font-semibold text-white sm:col-span-2">{contractContext?({nl:"Contractdossier aanmaken",fr:"Créer le dossier",en:"Create contract case",de:"Vertragsakte erstellen"} as const)[locale]:l.save}</button>
  </form>}
 </main>
}
