import {confirmPlatformInsert,confirmPlatformRow} from "@/lib/administration/platform-operation-receipts"
import {withRequestDeadline} from "@/lib/request-deadline"
import {BookingCommunicationHistory} from "@/components/administration/booking-communication-history"
import {bookingCommunicationPage} from "@/lib/administration/booking-communication-pages"
import {readArtistBooking} from "@/lib/administration/artist-booking-read"
import {readArtistBookingOptions} from "@/lib/administration/artist-booking-options"
import {eventArtistFormEvent,eventArtistId,eventArtistContextField,eventArtistWorkspacePath} from "@/lib/events/event-artist-workspace"
import {administrationPageAccess} from "@/lib/administration/page-access"
import {AdministrationUnavailable} from "@/components/administration/administration-unavailable"
import Link from "next/link"
import { DateInput } from "@/components/crew/date-input"
import { bookingDraftDetails, bookingFollowUpUpdate, bookingNoteFields } from "@/lib/administration/booking-performance-time"
import { revalidatePath } from "next/cache"
import { notFound, redirect } from "next/navigation"
import { getCurrentUser } from "@/lib/actions/auth"
import { requestUiLocale } from "@/lib/server-locale"
import type {Database} from "@/types/crew-database"
import {postgresJsonTimestamp} from "@/lib/postgres-json-timestamp"

const base="/portals/administration/modules/artists"
type ArtistDossier=Pick<Database["public"]["Tables"]["admin_artist_bookings"]["Row"],
 "id"|"artist_name"|"status"|"rider_notes"|"internal_notes"|"event_id"|"agency_contact_id"|"performance_at"|"fee_amount"|"currency"|"follow_up_at"|"updated_at">
function canPresentArtistDossier(booking:ArtistDossier){
 const optionalTime=(value:unknown)=>value===null||postgresJsonTimestamp(value)!==null
 const optionalText=(value:unknown)=>value===null||typeof value==="string"
 return typeof booking.artist_name==="string"&&Boolean(booking.artist_name.trim())&&
  ["enquiry","negotiating","confirmed","cancelled"].includes(booking.status)&&
  (booking.agency_contact_id===null||eventArtistId(booking.agency_contact_id)!==null)&&
  optionalTime(booking.performance_at)&&optionalTime(booking.follow_up_at)&&postgresJsonTimestamp(booking.updated_at)!==null&&
  (booking.fee_amount===null||typeof booking.fee_amount==="number"&&Number.isFinite(booking.fee_amount))&&
  typeof booking.currency==="string"&&optionalText(booking.internal_notes)&&optionalText(booking.rider_notes)
}
async function access(adminEvent:string|null){
 const pageAccess=await administrationPageAccess("effective")
 if(!pageAccess.ok){
  if(pageAccess.status===503)throw Error("Administration access temporarily unavailable")
  redirect(pageAccess.status===401?"/login/administration":"/portals")
 }
 if(adminEvent&&!pageAccess.user.realIsAdmin&&!pageAccess.user.isOwner)throw new Error("Admin event workspace required")
 return pageAccess.db
}
async function recordCommunication(form:FormData){
 "use server"
 const adminEvent=eventArtistFormEvent(form)
 const db=await access(adminEvent)
 const id=eventArtistId(form.get("id"))
 const kind=String(form.get("kind")??"")
 const details=String(form.get("details")??"").trim()
 if(!id||!["email_sent","reply_received","follow_up"].includes(kind)||details.length<3||details.length>1500)throw new Error("Invalid communication record")
 const bookingQuery=db.from("admin_artist_bookings").select("id,event_id,status,follow_up_at").eq("id",id)
 const {data:booking,error}=await withRequestDeadline(3500,signal=>(adminEvent?bookingQuery.eq("event_id",adminEvent):bookingQuery).retry(false).abortSignal(signal).maybeSingle())
 if(error!==null)throw new Error("Booking could not be loaded")
 if(booking?.id!==id||adminEvent&&booking.event_id!==adminEvent)notFound()
 const receipt=await confirmPlatformInsert((noteId,signal)=>db.from("admin_artist_booking_communications").insert({
  id:noteId,booking_id:id,kind,details
 }).select("id").retry(false).abortSignal(signal).maybeSingle())
 const returnTo=adminEvent?eventArtistWorkspacePath(adminEvent,{view:"booking",bookingId:id}):`${base}/${id}`
 let reminderUnconfirmed=false
 // Do not clear a newly scheduled reminder from another editor.
 if(kind==="follow_up"&&booking.follow_up_at&&["enquiry","negotiating"].includes(booking.status)){
  const clear=db.from("admin_artist_bookings").update({follow_up_at:null,updated_at:new Date().toISOString()})
   .eq("id",id).eq("follow_up_at",booking.follow_up_at).in("status",["enquiry","negotiating"])
  const clearReply=await withRequestDeadline(3500,signal=>(adminEvent?clear.eq("event_id",adminEvent):clear).retry(false).abortSignal(signal).select("id,follow_up_at").maybeSingle()).catch(()=>null)
  reminderUnconfirmed=clearReply?.error!==null||clearReply.data?.id!==id||clearReply.data.follow_up_at!==null
 }
 revalidatePath(base)
 revalidatePath(`${base}/${id}`)
 redirect(returnTo+(adminEvent?"&":"?")+"communicationSaved="+receipt+(reminderUnconfirmed?"&reminderUnconfirmed=1":""))
}
async function updateBooking(form:FormData){
 "use server"
 const adminEvent=eventArtistFormEvent(form)
 const db=await access(adminEvent)
 const operator=await getCurrentUser()
 const id=eventArtistId(form.get("id"))
 const status=String(form.get("status")??"")
 const noteFields=bookingNoteFields(form)
 if(!id||!["enquiry","negotiating","confirmed","cancelled"].includes(status)||!noteFields)throw new Error("Invalid booking update")
 const edit=bookingDraftDetails(form)
 if(edit===undefined)throw new Error("Invalid booking details")
 const bookingQuery=db.from("admin_artist_bookings").select("id,event_id,status,internal_notes,agency_contact_id,performance_at,fee_amount,updated_at,follow_up_at").eq("id",id)
 const {data:booking,error:readError}=await withRequestDeadline(3500,signal=>(adminEvent?bookingQuery.eq("event_id",adminEvent):bookingQuery).abortSignal(signal).maybeSingle())
 if(readError)throw new Error("Booking could not be loaded")
 if(booking?.id!==id||adminEvent&&booking.event_id!==adminEvent)notFound()
 const transitions:Record<string,string[]>={enquiry:["enquiry","negotiating","cancelled"],negotiating:["negotiating","confirmed","cancelled"],confirmed:["confirmed","cancelled"],cancelled:["cancelled"]}
 if(status!==booking.status&&(["confirmed","cancelled"].includes(status)||["confirmed","cancelled"].includes(booking.status))&&!operator?.realIsAdmin&&!operator?.isOwner)throw new Error("Admin required")
 if(!transitions[booking.status]?.includes(status))throw new Error("Invalid booking status transition")
 if(edit&&(!["enquiry","negotiating"].includes(booking.status)||edit.revision!==booking.updated_at))throw new Error("Booking was already finalized or edited")
 const followUp=bookingFollowUpUpdate(form.get("follow_up_at"),booking.follow_up_at,Date.now(),["confirmed","cancelled"].includes(status))
 if(!followUp)throw new Error("Invalid follow-up date")
 const details=edit?.values??booking
 const confirming=status==="confirmed"&&booking.status!=="confirmed"
 if(confirming&&(!details.agency_contact_id||!details.performance_at||details.fee_amount===null||!booking.updated_at))throw new Error("Complete the agency, performance date and agreed fee before confirming")
 if(details.agency_contact_id&&(confirming||edit&&details.agency_contact_id!==booking.agency_contact_id)){
  const {data:agency,error:agencyError}=await withRequestDeadline(3500,signal=>db.from("admin_counterparties").select("id,email,kind").eq("id",details.agency_contact_id!).retry(false).abortSignal(signal).maybeSingle())
  if(agencyError||agency?.id!==details.agency_contact_id||!["supplier","both"].includes(agency.kind)||confirming&&(!agency.email||!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(agency.email)))throw new Error("A valid agency is required")
 }

 const history=(booking.internal_notes??"").split("\n").filter(line=>/^\[\d{4}-\d{2}-\d{2}T.*\] \[(email_sent|reply_received|follow_up)\] \[[0-9a-f-]{36}\] /.test(line))
 if("internal_notes" in noteFields)noteFields.internal_notes=[noteFields.internal_notes,...history].filter(Boolean).join("\n")||null
 let updateQuery=db.from("admin_artist_bookings").update({...edit?.values,status,...noteFields,...followUp,updated_at:new Date().toISOString()}).eq("id",id).eq("status",booking.status)
 if(adminEvent)updateQuery=updateQuery.eq("event_id",adminEvent)
 if(edit||confirming)updateQuery=updateQuery.eq("updated_at",edit?.revision??booking.updated_at)
 else if("follow_up_at" in followUp&&!["confirmed","cancelled"].includes(status))updateQuery=booking.follow_up_at===null?updateQuery.is("follow_up_at",null):updateQuery.eq("follow_up_at",booking.follow_up_at)
 await confirmPlatformRow(id,(_rowId,signal)=>(booking.internal_notes===null?updateQuery.is("internal_notes",null):updateQuery.eq("internal_notes",booking.internal_notes))
  .select("id").retry(false).abortSignal(signal).maybeSingle())
 revalidatePath(base)
 revalidatePath(`${base}/${id}`)
 redirect(adminEvent?eventArtistWorkspacePath(adminEvent,{view:"booking",bookingId:id}):edit?`${base}/${id}`:base)
}
export const dynamic="force-dynamic"
export default async function BookingDetail({params,searchParams}:{params:Promise<{id:string;adminArtistEvent?:string}>;searchParams?:Promise<{historyPage?:string;communicationSaved?:string;reminderUnconfirmed?:string}>}){
 const {id:requestedBookingId,adminArtistEvent}=await params
 const id=eventArtistId(requestedBookingId),adminEvent=eventArtistId(adminArtistEvent)
 if(!id)notFound()
 const pageAccess=await administrationPageAccess("effective")
 if(!pageAccess.ok){
  if(pageAccess.status===503)return <AdministrationUnavailable locale={await requestUiLocale()} inAdmin={Boolean(adminEvent)}/>
  redirect(pageAccess.status===401?"/login/administration":"/portals")
 }
 const {db,user:operator}=pageAccess
 if(adminEvent&&!operator.realIsAdmin&&!operator.isOwner)notFound()
 const bookingQuery=db.from("admin_artist_bookings").select("id,artist_name,status,rider_notes,internal_notes,event_id,agency_contact_id,performance_at,fee_amount,currency,follow_up_at,updated_at").eq("id",id)
 const bookingRead=await readArtistBooking<ArtistDossier>(signal=>(adminEvent?bookingQuery.eq("event_id",adminEvent):bookingQuery)
  .retry(false).abortSignal(signal).maybeSingle(),id,adminEvent)
 if(bookingRead.kind==="unavailable")return <AdministrationUnavailable locale={await requestUiLocale()} inAdmin={Boolean(adminEvent)}/>
 if(bookingRead.kind!=="ready")notFound()
 const booking=bookingRead.booking
 if(!canPresentArtistDossier(booking))return <AdministrationUnavailable locale={await requestUiLocale()} inAdmin={Boolean(adminEvent)}/>
 const editableDetails=["enquiry","negotiating"].includes(booking.status)
 const agencyId=booking.agency_contact_id
 const unavailable={data:null,error:true} as const
 const [eventResult,agencyResult,availableAgencies]=await Promise.all([
  withRequestDeadline(4200,signal=>db.from("events").select("id,name").eq("id",booking.event_id).retry(false).abortSignal(signal).maybeSingle()).catch(()=>unavailable),
  agencyId?withRequestDeadline(4200,signal=>db.from("admin_counterparties").select("id,name,email").eq("id",agencyId).retry(false).abortSignal(signal).maybeSingle()).catch(()=>unavailable):{data:null,error:null},
  editableDetails?readArtistBookingOptions(db,"agency"):null,
 ])
 const eventRow=eventResult.data,agencyRow=agencyResult.data
 const event=eventResult.error===null&&eventRow?.id===booking.event_id&&typeof eventRow.name==="string"&&eventRow.name.trim()?eventRow:null
 const agency=agencyResult.error===null&&agencyRow?.id===agencyId&&typeof agencyRow.name==="string"&&agencyRow.name.trim()&&
  (agencyRow.email===null||typeof agencyRow.email==="string")?agencyRow:null
 // A confirmed absent agency can be added in Contacts. Incomplete metadata
 // is different: keep the current booking open, but do not build an email draft.
 const communicationUnavailable=!event||agencyResult.error!==null||(agencyRow!==null&&!agency)
 const query=await searchParams
 const historyPage=bookingCommunicationPage(query?.historyPage)
 const communicationReceipt=eventArtistId(query?.communicationSaved)
 const historyRoot=adminEvent?eventArtistWorkspacePath(adminEvent,{view:"booking",bookingId:id}):base+"/"+id
 const locale=await requestUiLocale()
 const agencyOptions=new Map((availableAgencies?.data??[]).map(row=>[row.id,row.name]))
 const detailLabels=({
  nl:{agency:"Agentschap (optioneel)",none:"Geen agentschap",time:"Optreden (datum en uur)",zone:"Tijdzone van je toestel",fee:"Afgesproken vergoeding (EUR)",hint:"Bijvoorbeeld 150,00. Laat leeg zolang er geen vergoeding is afgesproken.",unavailable:"De agentschappen konden niet worden geladen. Herlaad om boekingsgegevens te wijzigen.",retry:"Opnieuw proberen"},
  fr:{agency:"Agence (facultatif)",none:"Aucune agence",time:"Prestation (date et heure)",zone:"Fuseau horaire de votre appareil",fee:"Cachet convenu (EUR)",hint:"Par exemple 150,00. Laissez vide si aucun cachet n’a été convenu.",unavailable:"Impossible de charger les agences. Rechargez pour modifier la réservation.",retry:"Réessayer"},
  en:{agency:"Agency (optional)",none:"No agency",time:"Performance (date and time)",zone:"Your device’s time zone",fee:"Agreed fee (EUR)",hint:"For example 150.00. Leave blank until a fee is agreed.",unavailable:"Agencies could not be loaded. Reload to edit the booking details.",retry:"Try again"},
  de:{agency:"Agentur (optional)",none:"Keine Agentur",time:"Auftritt (Datum und Uhrzeit)",zone:"Zeitzone deines Geräts",fee:"Vereinbarte Gage (EUR)",hint:"Zum Beispiel 150,00. Lasse das Feld frei, solange keine Gage vereinbart wurde.",unavailable:"Die Agenturen konnten nicht geladen werden. Lade die Seite neu, um die Buchung zu bearbeiten.",retry:"Erneut versuchen"}
 } as const)[locale]
 if(booking.agency_contact_id&&!agencyOptions.has(booking.agency_contact_id))agencyOptions.set(booking.agency_contact_id,agency?.name??booking.agency_contact_id)
 const labels=({
 nl:{followUp:"Opvolging gepland op (UTC)",history:"Communicatie registreren",kind:"Type contact",details:"Beschrijving of samenvatting",sent:"E-mail verzonden",reply:"Antwoord ontvangen",followup:"Opvolging",record:"Registratie bewaren",communication:"Communicatie met artiest / agentschap",recipient:"Ontvanger",contacts:"Contacten",noEmail:"Geen e-mailadres bij het agentschap. Voeg dit toe bij Contacten.",draft:"E-mailconcept openen",review:"Controleer de gegevens en verstuur de e-mail zelf vanuit je mailapp. Er wordt niets automatisch verzonden.",back:"Terug naar boekingen",status:"Boekingsstatus",rider:"Rider en afspraken",notes:"Interne notities",save:"Wijzigingen opslaan",enquiry:"Aanvraag",negotiating:"Onderhandeling",confirmed:"Bevestigd",cancelled:"Geannuleerd"},
 fr:{followUp:"Suivi prévu le (UTC)",history:"Enregistrer la communication",kind:"Type de contact",details:"Description ou résumé",sent:"E-mail envoyé",reply:"Réponse reçue",followup:"Suivi",record:"Enregistrer",communication:"Communication avec l’artiste / l’agence",recipient:"Destinataire",contacts:"Contacts",noEmail:"Aucune adresse e-mail pour cette agence. Ajoutez-la dans Contacts.",draft:"Ouvrir le brouillon",review:"Vérifiez les informations et envoyez le message depuis votre messagerie. Aucun envoi automatique.",back:"Retour aux réservations",status:"Statut de réservation",rider:"Rider et accords",notes:"Notes internes",save:"Enregistrer les modifications",enquiry:"Demande",negotiating:"Négociation",confirmed:"Confirmé",cancelled:"Annulé"},
 en:{followUp:"Follow-up scheduled for (UTC)",history:"Record communication",kind:"Contact type",details:"Description or summary",sent:"Email sent",reply:"Reply received",followup:"Follow-up",record:"Save record",communication:"Artist / agency communication",recipient:"Recipient",contacts:"Contacts",noEmail:"No email address for this agency. Add one in Contacts.",draft:"Open email draft",review:"Review the details and send the email yourself from your mail app. Nothing is sent automatically.",back:"Back to bookings",status:"Booking status",rider:"Rider and agreements",notes:"Internal notes",save:"Save changes",enquiry:"Enquiry",negotiating:"Negotiating",confirmed:"Confirmed",cancelled:"Cancelled"},
 de:{followUp:"Nachverfolgung geplant am (UTC)",history:"Kommunikation erfassen",kind:"Kontaktart",details:"Beschreibung oder Zusammenfassung",sent:"E-Mail gesendet",reply:"Antwort erhalten",followup:"Nachverfolgung",record:"Eintrag speichern",communication:"Kommunikation mit Künstler / Agentur",recipient:"Empfänger",contacts:"Kontakte",noEmail:"Keine E-Mail-Adresse für diese Agentur. Ergänzen Sie diese unter Kontakte.",draft:"E-Mail-Entwurf öffnen",review:"Prüfen Sie die Angaben und senden Sie die E-Mail selbst. Es wird nichts automatisch versendet.",back:"Zurück zu Buchungen",status:"Buchungsstatus",rider:"Rider und Vereinbarungen",notes:"Interne Notizen",save:"Änderungen speichern",enquiry:"Anfrage",negotiating:"Verhandlung",confirmed:"Bestätigt",cancelled:"Storniert"}
 } as const)[locale]
 const date=booking.performance_at?new Intl.DateTimeFormat(({nl:"nl-BE",fr:"fr-BE",en:"en-GB",de:"de-DE"} as const)[locale],{dateStyle:"full",timeStyle:"short",timeZone:"Europe/Brussels"}).format(new Date(booking.performance_at)):null
 const subject=`Up Till Dawn — ${booking.artist_name} — ${event?.name??""} — ${labels[booking.status as "enquiry"|"negotiating"|"confirmed"|"cancelled"]}`
 const body=[`${booking.artist_name} — ${event?.name??""}`,date??"",`${labels.status}: ${labels[booking.status as "enquiry"|"negotiating"|"confirmed"|"cancelled"]}`,booking.fee_amount!=null?`${booking.fee_amount} ${booking.currency}`:"",booking.rider_notes??""].filter(Boolean).join("\n\n")
 const mailto=!communicationUnavailable&&agency?.email&&/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(agency.email)?`mailto:${encodeURIComponent(agency.email)}?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(body)}`:null
 const logEntries=(booking.internal_notes??"").split("\n").filter(line=>/^\[\d{4}-\d{2}-\d{2}T.*\] \[(email_sent|reply_received|follow_up)\] \[[0-9a-f-]{36}\] /.test(line))
 const editableNotes=(booking.internal_notes??"").split("\n").filter(line=>!logEntries.includes(line)).join("\n")
 const allowed:Record<string,("enquiry"|"negotiating"|"confirmed"|"cancelled")[]>={enquiry:["enquiry","negotiating","cancelled"],negotiating:["negotiating","confirmed","cancelled"],confirmed:["confirmed","cancelled"],cancelled:["cancelled"]}
 return <main className="mx-auto w-full max-w-3xl space-y-5 p-4 sm:p-6">
  <Link href={adminEvent?eventArtistWorkspacePath(adminEvent,{view:"list"}):base} className="text-sm font-semibold text-violet-400">← {labels.back}</Link>
  <h1 className="text-2xl font-bold">{booking.artist_name}</h1>
  <section className="space-y-3 rounded-2xl border bg-card p-5">
   <h2 className="text-lg font-semibold">{labels.communication}</h2>
   <p className="text-sm">{labels.recipient}: {agency?.name??"—"} · {agency?.email??"—"}</p>
   {communicationUnavailable?<div role="status" className="text-sm"><p>{({
    nl:"De evenement- of contactgegevens konden niet worden geladen.",
    fr:"Impossible de charger les données de l’événement ou du contact.",
    en:"Event or contact details could not be loaded.",
    de:"Veranstaltungs- oder Kontaktdaten konnten nicht geladen werden.",
   } as const)[locale]}</p><a href="" className="text-violet-400 underline">{detailLabels.retry}</a></div>:mailto?<a href={mailto} className="inline-flex rounded-xl bg-violet-600 px-4 py-3 text-sm font-semibold text-white">{labels.draft}</a>:<p className="text-sm text-muted-foreground">{labels.noEmail} <Link href={adminEvent?eventArtistWorkspacePath(adminEvent,{view:"contacts",bookingId:booking.id}):"/portals/administration/contacts"} className="text-violet-400 underline">{labels.contacts}</Link></p>}
   <p className="text-xs text-muted-foreground">{labels.review}</p>
   <Link href={adminEvent?eventArtistWorkspacePath(adminEvent,{view:"notes",bookingId:booking.id}):`/portals/administration/modules/ai?bookingId=${booking.id}`} className="inline-flex rounded-xl border px-4 py-3 text-sm font-semibold">{({nl:"Notities met AI-werkruimte bewerken",fr:"Modifier les notes dans l’espace IA",en:"Edit notes in AI workspace",de:"Notizen im KI-Arbeitsbereich bearbeiten"} as const)[locale]}</Link>
   <Link href={adminEvent?eventArtistWorkspacePath(adminEvent,{view:"agreement",bookingId:booking.id}):`${base}/${booking.id}/agreement`} className="inline-flex rounded-xl border px-4 py-3 text-sm font-semibold">{({nl:"Boekingsafspraak voorbereiden",fr:"Préparer l’accord de réservation",en:"Prepare booking agreement",de:"Buchungsvereinbarung vorbereiten"} as const)[locale]}</Link>
  </section>
  <form action={recordCommunication} className="grid gap-3 rounded-2xl border bg-card p-5">
   <h2 className="text-lg font-semibold">{labels.history}</h2>
   {communicationReceipt&&query?.reminderUnconfirmed==="1"&&<p role="status" className="rounded-lg border border-amber-500 p-3 text-sm">{({
    nl:"De opvolging staat in de historiek. Controleer de bestaande herinnering voordat je die aanpast. Registreer deze opvolging niet opnieuw.",
    fr:"Le suivi figure dans l’historique. Vérifiez le rappel existant avant de le modifier. Ne réenregistrez pas ce suivi.",
    en:"The follow-up is in the history. Check the existing reminder before changing it. Do not record this follow-up again.",
    de:"Die Nachverfolgung steht im Verlauf. Prüfe die vorhandene Erinnerung vor einer Änderung. Erfasse diese Nachverfolgung nicht erneut.",
   } as const)[locale]}</p>}
   <BookingCommunicationHistory key={booking.id+":"+historyPage+":"+communicationReceipt} id={booking.id} locale={locale}
    page={historyPage} root={historyRoot} legacy={logEntries}
    kinds={{email_sent:labels.sent,reply_received:labels.reply,follow_up:labels.followup}}/>
   <input type="hidden" name="id" value={booking.id}/>
   {adminEvent&&<input type="hidden" name={eventArtistContextField} value={adminEvent}/>}
   <label className="text-sm font-semibold">{labels.kind}<select name="kind" className="mt-1 w-full rounded-lg border bg-background p-3"><option value="email_sent">{labels.sent}</option><option value="reply_received">{labels.reply}</option><option value="follow_up">{labels.followup}</option></select></label>
   <label className="text-sm font-semibold">{labels.details}<textarea name="details" required minLength={3} maxLength={1500} rows={3} className="mt-1 w-full rounded-lg border bg-background p-3"/></label>
   <button className="rounded-xl border px-4 py-3 font-semibold">{labels.record}</button>
  </form>
  <form action={updateBooking} className="grid gap-4 rounded-2xl border bg-card p-5">
   <input type="hidden" name="id" value={booking.id}/>
   {adminEvent&&<input type="hidden" name={eventArtistContextField} value={adminEvent}/>}
   {booking.status!=="confirmed"&&booking.status!=="cancelled"&&<p className="rounded-lg border p-3 text-sm text-muted-foreground">{({nl:"Voor bevestiging zijn een agentschap met geldig e-mailadres, een optreedtijdstip en een overeengekomen vergoeding verplicht. Bevestiging verstuurt geen e-mail of contract automatisch.",fr:"La confirmation exige une agence avec une adresse e-mail valide, une date de prestation et un cachet convenu. Aucun e-mail ni contrat n’est envoyé automatiquement.",en:"Confirmation requires an agency with a valid email, a performance date and an agreed fee. No email or contract is sent automatically.",de:"Zur Bestätigung sind eine Agentur mit gültiger E-Mail-Adresse, ein Auftrittstermin und eine vereinbarte Gage erforderlich. E-Mails oder Verträge werden nicht automatisch versendet."} as const)[locale]}</p>}
   <label className="text-sm font-semibold">{labels.status}<select name="status" defaultValue={booking.status} className="mt-1 w-full rounded-lg border bg-background p-3">{(allowed[booking.status]??[booking.status as "enquiry"]).filter(status=>operator?.realIsAdmin||operator?.isOwner||status===booking.status||["enquiry","negotiating"].includes(status)).map(status=><option key={status} value={status}>{labels[status]}</option>)}</select></label>
   {editableDetails&&(availableAgencies?.error?<div role="status" className="text-sm"><p>{detailLabels.unavailable}</p><a href="" className="text-violet-400 underline">{detailLabels.retry}</a></div>:<>
    <input type="hidden" name="booking_revision" value={booking.updated_at}/>
    <label className="text-sm font-semibold">{detailLabels.agency}<select name="agency_contact_id" defaultValue={booking.agency_contact_id??""} className="mt-1 w-full rounded-lg border bg-background p-3"><option value="">{detailLabels.none}</option>{[...agencyOptions].map(([value,name])=><option key={value} value={value}>{name}</option>)}</select></label>
    <DateInput name="performance_at" initial={booking.performance_at??undefined} label={detailLabels.time} required={false} timeZoneLabel={detailLabels.zone}/>
    <label className="text-sm font-semibold">{detailLabels.fee}<input type="number" name="fee_amount" defaultValue={booking.fee_amount??""} min="0" max="999999999" step="0.01" aria-describedby="artist-booking-fee-hint" className="mt-1 w-full rounded-lg border bg-background p-3"/><span id="artist-booking-fee-hint" className="mt-1 block text-xs text-muted-foreground">{detailLabels.hint}</span></label>
   </>)}
   <label className="text-sm font-semibold">{labels.rider}<textarea name="rider_notes" maxLength={5000} rows={5} defaultValue={booking.rider_notes??""} className="mt-1 w-full rounded-lg border bg-background p-3"/></label>
   <label className="text-sm font-semibold">{labels.followUp}<input key={booking.follow_up_at??"no-follow-up"} type="datetime-local" name="follow_up_at" defaultValue={booking.follow_up_at?new Date(booking.follow_up_at).toISOString().slice(0,16):""} aria-describedby="artist-booking-follow-up-hint" className="mt-1 w-full rounded-lg border bg-background p-3"/><span id="artist-booking-follow-up-hint" className="mt-1 block text-xs text-muted-foreground">{({nl:"Laat de datum staan om de bestaande opvolging te behouden. Maak het veld leeg om die te verwijderen. Kies voor een nieuwe opvolging een toekomstig tijdstip in UTC.",fr:"Gardez la date pour conserver le suivi ou effacez-la pour le supprimer. Pour un nouveau suivi, choisissez une date future en UTC.",en:"Leave the date unchanged to keep the reminder, or clear the field to remove it. Choose a future UTC time for a new reminder.",de:"Lasse das Datum stehen, um die Erinnerung zu behalten, oder lösche es, um sie zu entfernen. Wähle für eine neue Erinnerung einen künftigen UTC-Zeitpunkt."} as const)[locale]}</span></label>
   <label className="text-sm font-semibold">{labels.notes}<textarea name="internal_notes" maxLength={5000} rows={5} defaultValue={editableNotes} className="mt-1 w-full rounded-lg border bg-background p-3"/></label>
   <button className="rounded-xl bg-violet-600 px-4 py-3 font-semibold text-white">{labels.save}</button>
  </form>
 </main>
}
