import {administrationAssignmentNames,readAdministrationAssignmentSample} from "@/lib/administration/role-assignment-summary"
import {confirmedRelationshipPage} from "@/lib/administration/relationship-register-observation"
import {confirmedBankPayments,confirmedBankReminders} from "@/lib/administration/bank-payment-observation"
import {confirmedMovementCount,movementSampleSize} from "@/lib/administration/movement-sample"
import {confirmedReportTimesheetCount,reportTimesheetSampleSize} from "@/lib/administration/report-timesheet-sample"
import {VerifiedXlsxDownload} from '@/components/administration/verified-xlsx-download'
import {openAutomationTaskStatuses,readAutomationRuns,readAutomationTasks,readOpenAutomationTasks} from "@/lib/administration/automation-observations"
import {confirmedArtistRegister} from '@/lib/administration/artist-register-observation'
import {confirmedPayrollEventPage} from '@/lib/administration/payroll-event-page'
import {PayrollDownload} from '@/components/administration/payroll-download'
import {operationalClock} from '@/lib/events/operational-clock'
import {financeWorkspacePath,invoiceWorkspacePath} from "@/lib/administration/finance-workspace"
import {adminArtistRegisterPath,adminContractRegisterPath,eventArtistId,eventArtistWorkspacePath} from "@/lib/events/event-artist-workspace"
import {ArtistContractRoster} from "@/components/administration/artist-contract-roster"
import {eventTasksHref} from '@/lib/event-tasks-workspace'
import {eventCommandPath,eventManagementPath} from '@/lib/events/event-command-navigation'
import { GeoapifyPlaceFields } from "@/components/events/geoapify-place-fields"
import { administrationDraftLocation } from "@/lib/administration/event-draft-location"
import { administrationDraftFields } from "@/lib/administration/event-draft-input"
import {AdministrationUnavailable} from '@/components/administration/administration-unavailable'
import {EventChoiceReadFailure} from '@/components/administration/event-choice-read-failure'
import {NotificationDismissButton} from "@/components/notification-dismiss-button"
import {NotificationWriteForm} from "@/components/notification-write-form"
import {withRequestDeadline} from "@/lib/request-deadline"
import {confirmInventoryEventLabels,confirmInventoryMaterialWindow} from "@/lib/administration/inventory-material-page"
import {readAdministrationInventorySummary} from "@/lib/administration/inventory-discrepancy-summary"
import {listPage} from "@/lib/list-query"
import {readCompleteRowPages} from "@/lib/complete-row-pages"
import {DateInput} from "@/components/crew/date-input"
import {markAllNotificationsRead} from "@/lib/actions/uptilldawn"
import { administrationNotificationHref } from "@/lib/administration/navigation"
import {externalServicesReadiness} from "@/lib/administration/external-services-readiness"
import {integrationServicesForWorkspace} from "@/lib/administration/integration-placement"
import {ExternalServicesReadiness} from "@/components/admin/external-services-readiness"
import { revalidatePath } from 'next/cache'
import {invoiceDateRange} from "@/lib/administration/invoice-filter-validation"
import {confirmFinancialDocumentSample,confirmInvoiceRegisterPage} from "@/lib/administration/invoice-register-observation"
import FinanceReconciliationSummary from "@/components/administration/finance-reconciliation-summary"
import OperationalWorkQueue from "@/components/administration/operational-work-queue"
import InventoryReceipts from "@/components/administration/inventory-receipts"
import InventoryBulkReceipts from "@/components/administration/inventory-bulk-receipts"
import TicketSalesOverview from "@/components/administration/ticket-sales-overview"
import ProviderMappingManager from "@/components/administration/provider-mapping-manager"
import type {SupabaseClient} from "@supabase/supabase-js"
import Link from "next/link"
import TicketImportPreview from "@/components/administration/ticket-import-preview"
import MappedTicketImportPreview from "@/components/administration/mapped-ticket-import-preview"
import SepaExport from "@/components/administration/sepa-export"
import ProviderTransactionWorkspace from "@/components/administration/provider-transaction-workspace"
import BankStatementWorkspace from "@/components/administration/bank-statement-workspace"
import PontoBankImport from "@/components/administration/ponto-bank-import"
import {integrationManagementAccess} from "@/lib/administration/integration-management-access"
import {EventDocumentsPanel} from "@/components/crew/event-documents-panel"
import ProviderBankSettlementWorkspace from "@/components/administration/provider-bank-settlement-workspace"
import { notFound, redirect } from "next/navigation"
import { requestUiLocale } from "@/lib/server-locale"
import { administrationModules } from "@/lib/administration/modules"
import { getCurrentUser } from "@/lib/actions/auth"
import { createClient } from "@/lib/supabase/crew-server"
import { canOpenPortal, type PortalAssignment } from "@/lib/portal-access"
import { currentPortalAssignments } from "@/lib/portal-access-server"
import {administrationWorkspaceIntro} from "@/lib/administration/workspace-copy"
import {canPrefillAdministrationDraft} from '@/lib/administration/event-draft-observation'
import {selectedAdministrationDraft} from '@/lib/administration/event-draft-return'
import {confirmedDraftReturn} from '@/lib/administration/event-draft-receipt'
import {unavailableDocumentEvent} from '@/lib/administration/document-event-scope-copy'
import {invoiceStatuses,invoiceStatusLabels,isOverdueInvoice} from "@/lib/administration/invoice-status"

/** A dedicated Administration draft action. Publication still requires Admin. */
async function saveAdministrationEventDraft(formData:FormData){
 'use server'
 const current=await getCurrentUser()
 if(!current)redirect('/login')
 if((!current.approved||current.account_blocked)&&!current.isOwner)redirect('/portals')
 const db=await createClient()
 if(!current.realIsAdmin&&!current.isOwner){
  const {data,error}=await db.rpc('upt_my_portal_assignments')
  if(error)throw Error('Administration access temporarily unavailable')
  if(!canOpenPortal('administration',(data??[]) as PortalAssignment[],{approved:current.approved,blocked:Boolean(current.account_blocked)}))redirect('/portals')
 }
 const fields=administrationDraftFields(formData)
 const location=administrationDraftLocation(formData)
 const returnTo=await confirmedDraftReturn(()=>(db as unknown as SupabaseClient).rpc(
  location?'upt_administration_save_located_event_draft':'upt_administration_save_event_draft',{...fields,...location}
 ),fields.p_event_id??'')
 revalidatePath('/portals/administration/modules/events')
 revalidatePath('/events')
 redirect(returnTo)
}

async function markAdministrationNotificationRead(formData:FormData){
 'use server'
 const current=await getCurrentUser()
 if(!current)redirect('/login')
 if((!current.approved||current.account_blocked)&&!current.isOwner)redirect('/portals')
 const db=await createClient()
 if(!current.isOwner&&!current.realIsAdmin){
  const {data,error}=await db.rpc('upt_my_portal_assignments')
  if(error)throw Error('Administration access temporarily unavailable')
  if(!canOpenPortal('administration',(data??[]) as PortalAssignment[],{approved:current.approved,blocked:current.account_blocked===true}))redirect('/portals')
 }
 const id=String(formData.get('notification_id')??'')
 if(!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(id))return
 const {error}=await db.rpc('upt_mark_notification_read',{p_notification:id})
 if(error)throw new Error('Unable to update notification')
 revalidatePath('/portals/administration/modules/notifications')
 revalidatePath('/notifications')
}

async function markAllAdministrationNotificationsRead(formData?:FormData){
 'use server'
 const current=await getCurrentUser()
 if(!current)redirect('/login')
 if((!current.approved||current.account_blocked)&&!current.isOwner)redirect('/portals')
 const db=await createClient()
 if(!current.isOwner&&!current.realIsAdmin){
  const {data,error}=await db.rpc('upt_my_portal_assignments')
  if(error)throw Error('Administration access temporarily unavailable')
  if(!canOpenPortal('administration',(data??[]) as PortalAssignment[],{approved:current.approved,blocked:current.account_blocked===true}))redirect('/portals')
 }
 await markAllNotificationsRead(formData)
 revalidatePath('/portals/administration/modules/notifications')
 revalidatePath('/notifications')
}

const ui={
 nl:{section:"Werkoverzicht",notAvailable:"Gegevens konden niet worden geladen. Probeer het opnieuw.",related:"Gerelateerde administratie",finance:"Financiële documenten openen",back:"Terug naar overzicht"},
 fr:{section:"Espace de travail",notAvailable:"Impossible de charger les données. Réessayez.",related:"Administration associée",finance:"Ouvrir les documents financiers",back:"Retour à l'accueil"},
 en:{section:"Workspace overview",notAvailable:"Data could not be loaded. Please retry.",related:"Related administration",finance:"Open financial documents",back:"Back to overview"},
 de:{section:"Arbeitsübersicht",notAvailable:"Daten konnten nicht geladen werden. Bitte erneut versuchen.",related:"Zugehörige Verwaltung",finance:"Finanzdokumente öffnen",back:"Zur Übersicht"},
} as const
const financeRelated=new Set(["documents"])


export const dynamic = "force-dynamic"

// Preserve the same output on both the staff fast path and shared modules.
function adminArtistDetail(eventId:string|null,bookingId:string,view:"booking"|"agreement"){
 const event=eventArtistId(eventId),booking=eventArtistId(bookingId)
 return event&&booking?eventArtistWorkspacePath(event,{view,bookingId:booking}):null
}

function moduleHeading(title:string,intro:string,locale:keyof typeof ui,adminTool=false){
 const u=ui[locale]
 return <>
  <div className="flex flex-wrap items-center justify-between gap-3">
   <Link prefetch={false} href={adminTool?"/admin":"/portals/administration"} className="text-sm font-semibold text-violet-400 hover:underline">← {u.back}</Link>
  </div>
  <header className="rounded-2xl border bg-card p-5 sm:p-7">
   <p className="text-xs font-semibold uppercase tracking-wider text-violet-400">{u.section}</p>
   <h1 className="mt-2 text-2xl font-bold tracking-tight sm:text-3xl">{title}</h1>
   <p className="mt-3 max-w-3xl text-sm leading-6 text-muted-foreground">{intro}</p>
  </header>
 </>
}

const eventSummarySampleSize=50
type EventSummaryRow={id:string;name:string;status:string}
function eventSummaryIdentity(row:EventSummaryRow|null|undefined){
 return typeof row?.name==="string"&&row.name.trim()&&typeof row.status==="string"&&row.status.trim()
  ?eventArtistId(row.id):null
}
function confirmedEventSummary<T extends EventSummaryRow>(result:{data:T[]|null;error:unknown}|null){
 if(result?.error!==null||!Array.isArray(result.data)||result.data.length>eventSummarySampleSize)return null
 const identities=new Set<string>()
 for(const row of result.data){
  const id=eventSummaryIdentity(row)
  if(!id||identities.has(id))return null
  identities.add(id)
 }
 return result.data
}

const payrollPageSize=100
const payrollMaxPage=10000
const payrollPageCopy={
 nl:{nav:'Pagina’s met loonexport',previous:'Vorige',next:'Volgende',empty:'Geen evenementen op deze pagina.'},
 fr:{nav:'Pages d’export de paie',previous:'Précédent',next:'Suivant',empty:'Aucun événement sur cette page.'},
 en:{nav:'Payroll export pages',previous:'Previous',next:'Next',empty:'No events on this page.'},
 de:{nav:'Seiten für den Lohnexport',previous:'Zurück',next:'Weiter',empty:'Keine Veranstaltungen auf dieser Seite.'},
} as const

function payrollSection(locale:keyof typeof ui,events:readonly {id:string;name:string}[]|null,page:number,route:string,previousPage:number){
 return <section className="space-y-3 rounded-2xl border bg-card p-5"><h2 className="text-lg font-semibold">{({nl:"Payroll-export van goedgekeurde uren",fr:"Export des heures approuvées pour la paie",en:"Approved hours for payroll export",de:"Genehmigte Stunden für Lohnexport"} as const)[locale]}</h2><p className="text-sm text-muted-foreground">{({nl:"Alleen afgesloten sessies van goedgekeurde of vergrendelde werkstaten. De export bevat geregistreerde tijd en pauzes; loon en wettelijke overuren worden niet berekend.",fr:"Uniquement les sessions closes des feuilles approuvées ou verrouillées. Temps et pauses enregistrés, sans calcul salarial ni heures supplémentaires légales.",en:"Closed sessions from approved or locked timesheets only. Exports recorded time and breaks; wages and statutory overtime are not calculated.",de:"Nur abgeschlossene Sitzungen genehmigter oder gesperrter Zeitnachweise. Erfasste Zeit und Pausen; keine Lohn- oder gesetzliche Überstundenberechnung."} as const)[locale]}</p>{events===null?<EventChoiceReadFailure locale={locale}/>:events.length?<div className="flex flex-wrap gap-2">{events.slice(0,payrollPageSize).map(event=><PayrollDownload key={event.id} event={event.id} locale={locale} className="rounded-lg border px-3 py-2 text-sm">{event.name} · CSV</PayrollDownload>)}</div>:<p data-no-translate className="text-sm">{page>1?payrollPageCopy[locale].empty:({nl:'Geen evenementen beschikbaar voor loonexport.',fr:'Aucun événement disponible pour l’export de paie.',en:'No events are available for payroll export.',de:'Keine Veranstaltungen für den Lohnexport verfügbar.'} as const)[locale]}</p>}{events!==null&&(page>1||events.length>payrollPageSize)&&<nav data-no-translate aria-label={payrollPageCopy[locale].nav} className="flex flex-wrap gap-2">
  {page>1&&<Link prefetch={false} href={route+'?page='+previousPage} className="rounded-lg border px-3 py-2 text-sm">{payrollPageCopy[locale].previous}</Link>}
  {page<payrollMaxPage&&events.length>payrollPageSize&&<Link prefetch={false} href={route+'?page='+(page+1)} className="rounded-lg border px-3 py-2 text-sm">{payrollPageCopy[locale].next}</Link>}
 </nav>}</section>
}

const relationshipPageSize=100
const relationshipMaxPage=10000
const relationshipCopy={
 nl:{heading:'Relatieregister',failed:'Relaties konden niet worden geladen.',retry:'Opnieuw proberen',empty:'Geen relaties op deze pagina.',manage:'Relaties beheren',previous:'Vorige',next:'Volgende',customer:'Klant',supplier:'Leverancier',both:'Klant en leverancier',unknown:'Onbekend type'},
 fr:{heading:'Registre des relations',failed:'Impossible de charger les contacts.',retry:'Réessayer',empty:'Aucun contact sur cette page.',manage:'Gérer les contacts',previous:'Précédent',next:'Suivant',customer:'Client',supplier:'Fournisseur',both:'Client et fournisseur',unknown:'Type inconnu'},
 en:{heading:'Relationship register',failed:'Unable to load relationships.',retry:'Try again',empty:'No relationships on this page.',manage:'Manage relationships',previous:'Previous',next:'Next',customer:'Customer',supplier:'Supplier',both:'Customer and supplier',unknown:'Unknown type'},
 de:{heading:'Kontaktregister',failed:'Kontakte konnten nicht geladen werden.',retry:'Erneut versuchen',empty:'Keine Kontakte auf dieser Seite.',manage:'Kontakte verwalten',previous:'Zurück',next:'Weiter',customer:'Kunde',supplier:'Lieferant',both:'Kunde und Lieferant',unknown:'Unbekannter Typ'},
} as const

function RelationshipRegister({locale,rows,page,adminTool}:{locale:keyof typeof ui;rows:readonly {id:string;name:string;kind:string}[]|null;page:number;adminTool:boolean}){
 const copy=relationshipCopy[locale]
 const route=adminTool?'/admin/management/sponsors':'/portals/administration/modules/sponsors'
 const pageHref=(target:number)=>route+(target>1?'?page='+target:'')
 return <section data-sponsor-register data-no-translate className="rounded-2xl border bg-card p-5">
  <h2 className="text-lg font-semibold">{copy.heading}</h2>
  {rows===null?<div className="mt-3 space-y-2">
   <p role="status" className="text-sm text-muted-foreground">{copy.failed}</p>
   <a href={pageHref(page)} className="inline-flex rounded-lg border px-3 py-2 text-sm">{copy.retry}</a>
  </div>:rows.length?<ul className="mt-3 divide-y">{rows.slice(0,relationshipPageSize).map(item=><li key={item.id} className="flex flex-wrap justify-between gap-2 py-3 text-sm">
   <span className="font-medium">{item.name}</span><span className="text-muted-foreground">{item.kind==='customer'||item.kind==='supplier'||item.kind==='both'?copy[item.kind]:copy.unknown}</span>
  </li>)}</ul>:<p className="mt-3 text-sm text-muted-foreground">{copy.empty}</p>}
  {rows!==null&&(page>1||rows.length>relationshipPageSize)&&<nav aria-label={copy.heading} className="mt-3 flex flex-wrap gap-2">
   {page>1&&<Link prefetch={false} href={pageHref(page-1)} className="rounded-lg border px-3 py-2 text-sm">{copy.previous}</Link>}
   {page<relationshipMaxPage&&rows.length>relationshipPageSize&&<Link prefetch={false} href={pageHref(page+1)} className="rounded-lg border px-3 py-2 text-sm">{copy.next}</Link>}
  </nav>}
  <Link prefetch={false} href={adminTool?'/admin/management/counterparties':'/portals/administration/counterparties'} className="mt-4 inline-flex rounded-lg border px-4 py-2 text-sm font-semibold">{copy.manage}</Link>
 </section>
}

const artistPageSize={bookingPage:30,followUpPage:100} as const
const artistMaxPage=10000
const artistPageCopy={
 nl:{heading:'DJ-registerpagina’s',previous:'Vorige',next:'Volgende',retry:'Opnieuw proberen',bookings:'Boekingen konden niet worden geladen.',followups:'Opvolgingen konden niet worden geladen.'},
 fr:{heading:'Pages du registre DJ',previous:'Précédent',next:'Suivant',retry:'Réessayer',bookings:'Impossible de charger les réservations.',followups:'Impossible de charger les suivis.'},
 en:{heading:'DJ register pages',previous:'Previous',next:'Next',retry:'Try again',bookings:'Bookings could not be loaded.',followups:'Follow-ups could not be loaded.'},
 de:{heading:'Seiten des DJ-Registers',previous:'Zurück',next:'Weiter',retry:'Erneut versuchen',bookings:'Buchungen konnten nicht geladen werden.',followups:'Nachverfolgungen konnten nicht geladen werden.'},
} as const
type ArtistListPage=keyof typeof artistPageSize
function ArtistRegisterNavigation({kind,locale,page,received,href}:{kind:ArtistListPage;locale:keyof typeof ui;page:number;received:number|null;href:(value:number)=>string}){
 const copy=artistPageCopy[locale]
 if(received===null)return <div data-no-translate className="mt-2 space-y-2">
  <p role="status" className="text-sm text-muted-foreground">{kind==='bookingPage'?copy.bookings:copy.followups}</p>
  <a href={href(page)} className="inline-flex rounded-lg border px-3 py-2 text-sm">{copy.retry}</a>
 </div>
 if(page<=1&&received<=artistPageSize[kind])return null
 return <nav data-no-translate aria-label={copy.heading} className="mt-3 flex flex-wrap gap-2">
  {page>1&&<Link prefetch={false} href={href(page-1)} className="rounded-lg border px-3 py-2 text-sm">{copy.previous}</Link>}
  {page<artistMaxPage&&received>artistPageSize[kind]&&<Link prefetch={false} href={href(page+1)} className="rounded-lg border px-3 py-2 text-sm">{copy.next}</Link>}
 </nav>
}

export default async function AdministrationModulePage({params,searchParams,adminTool=false}:{params:Promise<{slug:string}>;searchParams?:Promise<{event?:string;page?:string;bookingPage?:string;followUpPage?:string;status?:string;case?:string;invoiceKind?:string;invoiceStatus?:string;invoicePage?:string;invoiceNumber?:string;invoiceFrom?:string;invoiceTo?:string;invoiceOverdue?:string;invoiceSort?:string;notificationPage?:string;create?:string;draft?:string}>;adminTool?:boolean}){
 const {slug}=await params
 if(adminTool&&!(["staff","reports","automations","marketing","logistics","permits","inventory","ticketing","documents","sponsors","artists","contracts","invoices","banking"] as readonly string[]).includes(slug))notFound()
 const {event:requestedEvent,page:requestedPage,bookingPage,followUpPage,status:requestedCaseStatus,case:requestedCase,invoiceKind,invoiceStatus,invoicePage,invoiceNumber,invoiceFrom,invoiceTo,invoiceOverdue,invoiceSort,notificationPage,create:requestedCreate,draft:requestedDraft}=await (searchParams??Promise.resolve({event:undefined,page:undefined,bookingPage:undefined,followUpPage:undefined,status:undefined,case:undefined,invoiceKind:undefined,invoiceStatus:undefined,invoicePage:undefined,invoiceNumber:undefined,invoiceFrom:undefined,invoiceTo:undefined,invoiceOverdue:undefined,invoiceSort:undefined,notificationPage:undefined,create:undefined,draft:undefined}))
 const adminModule=administrationModules.find(item=>item.slug===slug&&slug!=="dashboard"&&slug!=="finance")
 if(!adminModule)notFound()
 if(slug==="contacts")redirect("/portals/administration/counterparties")
 const current=await getCurrentUser()
 if(!current)redirect("/login")
 if(adminTool&&(current.role!=="admin"||current.account_blocked||(!current.isOwner&&(!current.realIsAdmin||!current.approved))))redirect("/unauthorized")
 if((!current.approved||Boolean(current.account_blocked))&&!current.isOwner)redirect("/portals")
 const supabase=await createClient()
 // The signed session already establishes real Admin/Maker authority. Only
 // other roles need the additional portal assignment query; retain fail-closed access.
 if(!current.realIsAdmin&&!current.isOwner){
  const {data,error}=await currentPortalAssignments()
  if(error)return <AdministrationUnavailable locale={await requestUiLocale()}/>
  if(!canOpenPortal("administration",(data??[]) as PortalAssignment[],{approved:current.approved,blocked:current.account_blocked===true}))redirect("/portals")
 }
 const canUseAdminTools=current.role==='admin'&&!current.account_blocked&&(current.realIsAdmin&&current.approved||current.isOwner)
 // Staff only renders the payroll event links. Do not initialize finance dates,
 // invoice filters, notification pagination or inventory aggregations for it.
 if(slug==="staff"){
  const intro=administrationWorkspaceIntro.staff
  if(!intro)notFound()
  const page=listPage(requestedPage,payrollMaxPage)
  const offset=(page-1)*payrollPageSize
  const route=adminTool?'/admin/management/payroll':'/portals/administration/modules/staff'
  const [locale,payrollEvents]=await Promise.all([
   requestUiLocale(),
   withRequestDeadline(6500,async signal=>{
    const window=await supabase.from("events").select("id,name",{count:"exact"})
     .order("start_at",{ascending:false,nullsFirst:false}).order("id",{ascending:true})
     .range(offset,offset+payrollPageSize).retry(false).abortSignal(signal)
    if(offset===0||window.status!==416||window.error?.code!=="PGRST103")return window
    // PostgREST rejects a vanished offset; the SDK only reads counts
    // from successful responses. Confirm via HEAD without replaying the GET.
    signal.throwIfAborted()
    const total=await supabase.from("events").select("id",{count:"exact",head:true}).retry(false).abortSignal(signal)
    signal.throwIfAborted()
    const count=total.count
    return total.error===null&&count!==null&&Number.isSafeInteger(count)&&count>=0&&count<=offset
     ?{data:[],count,error:null}:window
   }).catch(()=>null),
  ])
  return <main className="mx-auto w-full max-w-6xl space-y-6 p-4 sm:p-6">
   {moduleHeading(adminModule.title[locale],intro[locale],locale,adminTool)}
   {payrollSection(locale,confirmedPayrollEventPage(payrollEvents,payrollPageSize+1,offset),page,route,
    Math.min(page-1,Math.max(1,Math.ceil((payrollEvents?.count??0)/payrollPageSize))))}
   {canUseAdminTools&&<VerifiedXlsxDownload href="/api/uptilldawn/export" filename="uptilldawn-uren.xlsx" locale={locale} className="rounded-lg border px-4 py-2 text-sm font-semibold">{({nl:'Uren exporteren (Excel)',fr:'Exporter les heures (Excel)',en:'Export work hours (Excel)',de:'Arbeitsstunden exportieren (Excel)'} as const)[locale]}</VerifiedXlsxDownload>}
  </main>
 }
 const parsedPage=Number(requestedPage)
 const inventoryPage=typeof requestedPage==="string"&&/^[1-9][0-9]{0,3}$/.test(requestedPage)&&Number.isSafeInteger(parsedPage)?parsedPage:1
 const inventoryPageSize=100
 const inventoryStart=(inventoryPage-1)*inventoryPageSize
 const inventoryFilterEvents=slug==="inventory"?await withRequestDeadline(4_000,signal=>readCompleteRowPages(async(from,to)=>{
  const page=await supabase.from("events").select("id,name",{count:"exact"}).order("start_at",{ascending:false,nullsFirst:false}).order("id").range(from,to).retry(false).abortSignal(signal)
  if(page.error!==null)throw Error("inventory_events_unavailable")
  return page
 },event=>typeof event?.name==="string"&&event.name.trim()?eventArtistId(event.id):null,"inventory_events_unavailable",signal)).catch(()=>null):null
 const candidateEvent=slug==="inventory"&&typeof requestedEvent==="string"&&/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(requestedEvent)?requestedEvent.toLowerCase():null
 const listedEvent=candidateEvent?inventoryFilterEvents?.find(event=>event.id===candidateEvent):null
 const olderEvent=candidateEvent&&!listedEvent?await withRequestDeadline(2_500,signal=>
  supabase.from("events").select("id,name").eq("id",candidateEvent).retry(false).abortSignal(signal).maybeSingle()).catch(()=>null):null
 const olderEventUnavailable=Boolean(candidateEvent&&!listedEvent&&(
  !olderEvent||olderEvent.error!==null||olderEvent.data!==null&&
  (olderEvent.data?.id!==candidateEvent||typeof olderEvent.data.name!=="string"||!olderEvent.data.name.trim())
 ))
 const confirmedInventoryEvent=listedEvent??(!olderEventUnavailable&&olderEvent?.data?.id===candidateEvent?olderEvent.data:null)
 const selectedEvent=confirmedInventoryEvent?.id??null
 const inventoryPath=adminTool?"/admin/management/inventory":"/portals/administration/modules/inventory"
 const inventoryScopeUnavailable=slug==="inventory"&&Boolean(requestedEvent)&&!selectedEvent
 const useInventoryPicker=(inventoryFilterEvents?.length??0)>100
 const inventoryPickerEvents=inventoryFilterEvents&&confirmedInventoryEvent&&!listedEvent
  ?[...inventoryFilterEvents,confirmedInventoryEvent]:inventoryFilterEvents
 const inventoryShortcuts=inventoryFilterEvents?.slice(0,useInventoryPicker?20:100)??[]
 const inventoryEventChoices=[...inventoryShortcuts,...(confirmedInventoryEvent&&!inventoryShortcuts.some(event=>event.id===confirmedInventoryEvent.id)?[confirmedInventoryEvent]:[])]
 // The discrepancy totals are supplemental; start the bounded request
 // before the items read so a failed summary cannot prevent that read.
 const inventorySummaryRequest=slug==="inventory"&&!inventoryScopeUnavailable
  ? withRequestDeadline(7000,signal=>supabase.rpc("upt_administration_inventory_discrepancy_summary",selectedEvent?{p_event:selectedEvent}:{},{get:true}).retry(false).abortSignal(signal)).catch(()=>null)
  : null
 // Both registers are scoped to this signed request, but financial data
 // does not decide which event paperwork the operator can open.
 const financialRequest=financeRelated.has(slug)?withRequestDeadline(5000,signal=>
  supabase.from("admin_financial_documents").select("id,kind,status,gross_amount,due_date").order("due_date",{ascending:false,nullsFirst:false}).order("id").limit(50).retry(false).abortSignal(signal))
  .catch(()=>({data:null,error:true})):null
 const documentEvents=slug==="documents"?await withRequestDeadline(6500,signal=>readCompleteRowPages(async(from,to)=>{
  const page=await supabase.from("events").select("id,name",{count:"exact"}).order("start_at",{ascending:false,nullsFirst:false}).order("id").range(from,to).retry(false).abortSignal(signal)
  if(page.error!==null)throw Error("document_events_unavailable")
  return page
 },event=>typeof event?.name==='string'&&event.name.trim()?eventArtistId(event.id):null,"document_events_unavailable",signal)).catch(()=>null):null
 const requestedDocumentId=slug==="documents"&&typeof requestedEvent==="string"&&/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(requestedEvent)
  ?requestedEvent.toLowerCase():null
 const listedDocumentEvent=requestedDocumentId?documentEvents?.find(event=>event.id===requestedDocumentId):null
 // Even with a stalled catalogue, resolve only the requested ID through the
 // same signed event scope. A timed-out lookup never proves it is unavailable.
 const needsExactDocumentEvent=Boolean(requestedDocumentId&&!listedDocumentEvent)
 const olderDocumentEvent=requestedDocumentId&&needsExactDocumentEvent
  ?await withRequestDeadline(4000,signal=>supabase.from("events").select("id,name").eq("id",requestedDocumentId).retry(false).abortSignal(signal).maybeSingle()).catch(()=>null):null
 const exactDocumentEvent=olderDocumentEvent?.error===null&&olderDocumentEvent.data&&olderDocumentEvent.data.id===requestedDocumentId&&
  typeof olderDocumentEvent.data.name==='string'&&olderDocumentEvent.data.name.trim()?olderDocumentEvent.data:null
 const documentScopeReadFailed=needsExactDocumentEvent&&(
  !olderDocumentEvent||olderDocumentEvent.error!==null||(olderDocumentEvent.data!==null&&!exactDocumentEvent)
 )
 const confirmedDocumentEvent=listedDocumentEvent??exactDocumentEvent
 const documentEventId=confirmedDocumentEvent?.id??null
 const documentEventChoices=[...(documentEvents??[]),...(!listedDocumentEvent&&confirmedDocumentEvent?[confirmedDocumentEvent]:[])]
 const documentScopeUnavailable=slug==="documents"&&Boolean(requestedEvent)&&!documentScopeReadFailed&&!confirmedDocumentEvent
 const documentWorkplaceRows=documentEventId?await withRequestDeadline(4000,signal=>readCompleteRowPages(async(from,to)=>{
  const page=await supabase.from("workplaces").select("id,name,event_id",{count:"exact"}).eq("event_id",documentEventId)
   .order("name").order("id").range(from,to).retry(false).abortSignal(signal)
  if(page.error!==null)throw Error("document_workplaces_unavailable")
  return page
 },row=>row?.event_id===documentEventId&&typeof row.name==="string"&&row.name.trim()?eventArtistId(row.id):null,
 "document_workplaces_unavailable",signal)).catch(()=>null):null
 const financialRows=financialRequest?confirmFinancialDocumentSample(await financialRequest):null
 const relationshipPage=listPage(requestedPage,relationshipMaxPage)
 const relationshipOffset=(relationshipPage-1)*relationshipPageSize
 const counterpartyRows=slug==="sponsors"?await withRequestDeadline(3500,signal=>supabase.from("admin_counterparties").select("id,name,kind")
  .order("name").order("id").range(relationshipOffset,relationshipOffset+relationshipPageSize).retry(false).abortSignal(signal)).catch(()=>null):null
 const movementRequest=slug==="logistics"?withRequestDeadline(3500,signal=>supabase.from("inventory_movements").select("id").order("created_at",{ascending:false}).order("id",{ascending:false}).limit(movementSampleSize).retry(false).abortSignal(signal)).catch(()=>null):null
 const summaryEventRequest=slug==="permits"||slug==="marketing"?withRequestDeadline(3500,signal=>supabase.from("events")
  .select("id,name,status,start_at").order("start_at",{ascending:false,nullsFirst:false}).order("id").limit(eventSummarySampleSize).retry(false).abortSignal(signal)).catch(()=>null):null
 const taskRequest=slug==="tasks"?withRequestDeadline(3500,signal=>supabase.from("tasks").select("id,title,status").order("id",{ascending:false}).limit(50).retry(false).abortSignal(signal)).catch(()=>null):null
 const ticketEvents=slug==="ticketing"
  ?await withRequestDeadline(4_500,signal=>readCompleteRowPages(async(from,to)=>{
   const page=await supabase.from("events").select("id,name,status,start_at",{count:"exact"})
    .order("start_at",{ascending:false,nullsFirst:false}).order("id").range(from,to).retry(false).abortSignal(signal)
   if(page.error!==null)throw Error("ticket_event_catalogue_unavailable")
   return page
  },eventSummaryIdentity,"ticket_event_catalogue_unavailable",signal)).catch(()=>null)
  :null
 const settingsAssignments=slug==="settings"?readAdministrationAssignmentSample(await withRequestDeadline(3500,signal=>
  supabase.from("portal_role_assignments").select("id,user_id,approved,revoked_at").eq("portal","administration")
   .order("created_at",{ascending:false}).order("id").limit(50).retry(false).abortSignal(signal)).catch(()=>null)):null
 const settingsUserIds=[...new Set((settingsAssignments??[]).map(row=>row.user_id))]
 const settingsNames=settingsUserIds.length?await withRequestDeadline(2700,signal=>
  supabase.rpc("upt_visible_operational_profiles",undefined,{get:true}).select("id,full_name")
   .in("id",settingsUserIds).retry(false).abortSignal(signal)).catch(()=>null):null
 const settingsUserNames=settingsUserIds.length?administrationAssignmentNames(settingsNames,settingsUserIds):new Map<string,string>()
 const workQueueEvents=["logistics","permits","tasks"].includes(slug)
  ?await withRequestDeadline(3700,signal=>readCompleteRowPages((from,to)=>supabase.from("events").select("id,name",{count:"exact"})
   .order("start_at",{ascending:false,nullsFirst:false}).order("id").range(from,to).retry(false).abortSignal(signal),
   event=>event?.id,undefined,signal)).catch(()=>null)
  :null
 // The manually followed task list and automatic-run history can recover independently.
 const [automationRuns,automationTaskRows]=slug==="automations"?await Promise.all([
  withRequestDeadline(4200,signal=>(supabase as unknown as SupabaseClient).from("admin_automation_runs").select("id,completed_at,delivered,error_code").order("completed_at",{ascending:false}).limit(20).retry(false).abortSignal(signal)).catch(()=>({data:null,error:true})),
  withRequestDeadline(4200,signal=>supabase.from("tasks").select("id,title,status").in("status",openAutomationTaskStatuses).order("id",{ascending:false}).limit(50).retry(false).abortSignal(signal)).catch(()=>({data:null,error:true})),
 ]):[null,null]
 const confirmedAutomationRuns=readAutomationRuns(automationRuns)
 const confirmedAutomationTasks=readOpenAutomationTasks(automationTaskRows)
 const reportTimesheetRows=slug==="reports"?await withRequestDeadline(6500,signal=>
  supabase.from("timesheets").select("id,status").order("id").limit(reportTimesheetSampleSize).retry(false).abortSignal(signal)).catch(()=>null):null
 const reportTimesheetCount=confirmedReportTimesheetCount(reportTimesheetRows)
 const [paymentRows,reminderRows]=slug==="banking"?await Promise.all([
  withRequestDeadline(3250,signal=>supabase.from("admin_financial_payments").select("id,amount,paid_on").order("paid_on",{ascending:false}).order("id").limit(50).retry(false).abortSignal(signal)).catch(()=>null),
  withRequestDeadline(3250,signal=>supabase.from("admin_payment_reminders").select("id,status,subject,recipient_email").order("created_at",{ascending:false}).order("id").limit(50).retry(false).abortSignal(signal)).catch(()=>null),
 ]):[null,null]
 const confirmedPayments=slug==="banking"?confirmedBankPayments(paymentRows):null
 const confirmedReminders=slug==="banking"?confirmedBankReminders(reminderRows):null
 const invoiceKindFilter=invoiceKind==="sales_invoice"||invoiceKind==="purchase_invoice"?invoiceKind:null
 const invoiceStatusFilter=invoiceStatus&&invoiceStatuses.some(status=>status===invoiceStatus)?invoiceStatus:null
 const invoiceNumberFilter=typeof invoiceNumber==="string"?invoiceNumber.trim().slice(0,80):""
 const {from:invoiceFromFilter,to:invoiceToFilter}=invoiceDateRange(invoiceFrom,invoiceTo)
 const invoiceOverdueFilter=invoiceOverdue==="1"
 const invoiceSortFilter=invoiceSort==="due_desc"||invoiceSort==="issued_desc"||invoiceSort==="amount_desc"||invoiceSort==="amount_asc"?invoiceSort:"due_asc"
 const invoiceToday=slug==="invoices"?new Intl.DateTimeFormat("en-CA",{timeZone:"Europe/Brussels",year:"numeric",month:"2-digit",day:"2-digit"}).format(new Date()):""
 const invoicePageNumber=Number(invoicePage)
 const currentInvoicePage=typeof invoicePage==="string"&&/^[1-9][0-9]{0,3}$/.test(invoicePage)&&Number.isSafeInteger(invoicePageNumber)?invoicePageNumber:1
 const invoicePageSize=50
 const invoiceOffset=(currentInvoicePage-1)*invoicePageSize
 const invoiceSummaryRead=slug==="invoices"?await withRequestDeadline(3600,signal=>{let query=supabase.from("admin_financial_documents").select("id,kind,status,gross_amount,due_date,document_number,currency,issue_date",{count:"exact"}).in("kind",["sales_invoice","purchase_invoice"])
  if(invoiceKindFilter)query=query.eq("kind",invoiceKindFilter)
  if(invoiceStatusFilter)query=query.eq("status",invoiceStatusFilter)
  if(invoiceNumberFilter)query=query.ilike("document_number",`%${invoiceNumberFilter.replace(/[\\%_]/g,"\\$&")}%`)
  if(invoiceFromFilter)query=query.gte("issue_date",invoiceFromFilter)
  if(invoiceToFilter)query=query.lte("issue_date",invoiceToFilter)
  if(invoiceOverdueFilter)query=query.lt("due_date",invoiceToday).in("status",["approved","issued"])
  return query.order(invoiceSortFilter.startsWith("amount")?"gross_amount":invoiceSortFilter==="issued_desc"?"issue_date":"due_date",{ascending:invoiceSortFilter==="due_asc"||invoiceSortFilter==="amount_asc",nullsFirst:false}).order("id",{ascending:true}).range(invoiceOffset,invoiceOffset+invoicePageSize-1).retry(false).abortSignal(signal)
 }).catch(()=>null):null
 const invoiceSummaryRows=confirmInvoiceRegisterPage(invoiceSummaryRead,invoiceOffset,invoicePageSize)
 const invoiceRegisterHref=(page:number)=>`${invoiceWorkspacePath(adminTool)}?${new URLSearchParams({
  ...(invoiceKindFilter?{invoiceKind:invoiceKindFilter}:{}),...(invoiceStatusFilter?{invoiceStatus:invoiceStatusFilter}:{}),
  ...(invoiceNumberFilter?{invoiceNumber:invoiceNumberFilter}:{}),...(invoiceFromFilter?{invoiceFrom:invoiceFromFilter}:{}),
  ...(invoiceToFilter?{invoiceTo:invoiceToFilter}:{}),...(invoiceOverdueFilter?{invoiceOverdue:"1"}:{}),
  ...(invoiceSortFilter!=="due_asc"?{invoiceSort:invoiceSortFilter}:{}),invoicePage:String(page),
 })}`
 const [movementRows,summaryEventRead,taskRows]=await Promise.all([movementRequest,summaryEventRequest,taskRequest])
 const confirmedTaskRows=readAutomationTasks(taskRows)
 const movementCount=confirmedMovementCount(movementRows)
 const summaryEventRows=confirmedEventSummary(summaryEventRead)
 const summaryReadAlert=(message:string)=><div className="mt-3 space-y-2" data-no-translate data-qa-control="work-queue-summary-retry"><p role="alert" className="text-sm text-muted-foreground">{message}</p><a href="" className="font-semibold">{readRetryLabel}</a></div>
 const eventColumns='id,name,status,start_at,end_at,venue,address,latitude,longitude,created_by'
 const eventReadFailure={data:null,error:true} as const
 const eventRows=slug==="events"?await withRequestDeadline(3400,signal=>supabase.from("events").select(eventColumns)
  .order("start_at",{ascending:false,nullsFirst:false}).order("id").limit(50).retry(false).abortSignal(signal)).catch(()=>eventReadFailure):null
 const confirmedEventRows=confirmedEventSummary(eventRows)
 const draftId=slug==='events'?selectedAdministrationDraft(requestedDraft):null
 const mayEditDraft=(event:{status:string;created_by:string|null})=>event.status==='draft'
  &&(event.created_by===current.id||current.isOwner||current.realIsAdmin)
 const listedDraft=confirmedEventRows?.find(event=>eventArtistId(event.id)===draftId&&mayEditDraft(event)&&canPrefillAdministrationDraft(event))
 const olderDraft=draftId&&!listedDraft?await withRequestDeadline(3400,signal=>{
  const request=supabase.from('events').select(eventColumns).eq('id',draftId).eq('status','draft')
  return (current.isOwner||current.realIsAdmin?request:request.eq('created_by',current.id))
   .retry(false).abortSignal(signal).maybeSingle()
 }).catch(()=>eventReadFailure):null
 const exactDraft=olderDraft?.error===null&&olderDraft.data&&eventArtistId(olderDraft.data.id)===draftId&&
  mayEditDraft(olderDraft.data)&&canPrefillAdministrationDraft(olderDraft.data)?olderDraft.data:null
 const draftReadUnavailable=Boolean(olderDraft&&(olderDraft.error!==null||(olderDraft.data!==null&&!exactDraft)))
 const draftReadUnavailableLabel=({nl:"Het gekozen concept kon niet worden geladen.",fr:"Impossible de charger le brouillon sélectionné.",en:"Unable to load the selected draft.",de:"Der gewählte Entwurf konnte nicht geladen werden."} as const)
 const selectedDraft=listedDraft??exactDraft
 const registerEvents=[...(selectedDraft?[selectedDraft]:[]),...(confirmedEventRows??[]).filter(event=>event.id!==selectedDraft?.id)]
 const notificationPageNumber=listPage(notificationPage,99999)
 const notificationPageSize=50
 const notificationOffset=(notificationPageNumber-1)*notificationPageSize
 const notificationRows=slug==="notifications"?await supabase.from("crew_notifications").select("id,kind,link,read_at").eq("user_id",current.id).neq("kind","error_report").order("created_at",{ascending:false}).order("id",{ascending:false}).range(notificationOffset,notificationOffset+notificationPageSize):null
 const unreadNotificationCount=slug==="notifications"?await supabase.from("crew_notifications").select("id",{count:"exact",head:true}).eq("user_id",current.id).neq("kind","error_report").is("read_at",null):null
 const notificationHasNext=!notificationRows?.error&&(notificationRows?.data?.length??0)>notificationPageSize
 const visibleNotifications=notificationRows?.error?[]:(notificationRows?.data?.slice(0,notificationPageSize)??[])
 const artistPages={bookingPage:listPage(bookingPage,artistMaxPage),followUpPage:listPage(followUpPage,artistMaxPage)}
 const artistBookingOffset=(artistPages.bookingPage-1)*artistPageSize.bookingPage
 const followUpOffset=(artistPages.followUpPage-1)*artistPageSize.followUpPage
 const [artistBookingResult,artistFollowUpResult]=slug==="artists"?await Promise.all([
  withRequestDeadline(6500,signal=>supabase.from("admin_artist_bookings").select("id,artist_name,status,event_id,performance_at")
   .order("created_at",{ascending:false}).order("id",{ascending:false}).range(artistBookingOffset,artistBookingOffset+artistPageSize.bookingPage).retry(false).abortSignal(signal)).catch(()=>null),
  withRequestDeadline(6500,signal=>supabase.from("admin_artist_bookings").select("id,artist_name,status,follow_up_at,event_id").not("follow_up_at","is",null)
   .in("status",["enquiry","negotiating"]).order("follow_up_at").order("id").range(followUpOffset,followUpOffset+artistPageSize.followUpPage).retry(false).abortSignal(signal)).catch(()=>null),
 ]):[null,null]
 const artistBookings=confirmedArtistRegister(artistBookingResult,artistPageSize.bookingPage+1,false)
 const artistFollowUps=confirmedArtistRegister(artistFollowUpResult,artistPageSize.followUpPage+1,true)
 const artistRegisterHref=(kind:ArtistListPage,page:number)=>{
  const pages={...artistPages,[kind]:page}
  const query=new URLSearchParams()
  const event=eventArtistId(requestedEvent)
  if(event)query.set('event',event)
  if(pages.bookingPage>1)query.set('bookingPage',String(pages.bookingPage))
  if(pages.followUpPage>1)query.set('followUpPage',String(pages.followUpPage))
  const search=query.toString()
  return (adminTool?adminArtistRegisterPath:'/portals/administration/modules/artists')+(search?'?'+search:'')
 }
 const artistNow=new Date().getTime()
 const liveRecords = slug==="inventory"&&!inventoryScopeUnavailable
    ? await withRequestDeadline(6_000,signal=>(selectedEvent?supabase.from("inventory_items").select("id,name,missing_quantity,damaged_quantity,event_id",{count:"exact"}).eq("event_id",selectedEvent):supabase.from("inventory_items").select("id,name,missing_quantity,damaged_quantity,event_id",{count:"exact"}))
     .order("id").range(inventoryStart,inventoryStart+inventoryPageSize).retry(false).abortSignal(signal)).catch(()=>({data:null,error:true,count:null}))
    : null
 const inventoryWindow=liveRecords?confirmInventoryMaterialWindow(liveRecords,selectedEvent,inventoryStart,inventoryPageSize):null
 const confirmedInventoryRows=inventoryWindow?.rows??null
 const previousInventoryPage=Math.min(inventoryPage-1,Math.max(1,Math.ceil((inventoryWindow?.count??0)/inventoryPageSize)))
 const visibleInventoryRows=confirmedInventoryRows?.slice(0,inventoryPageSize)??[]
 const inventoryEventNames=new Map([...inventoryEventChoices,...(inventoryFilterEvents??[])].map(event=>[event.id,event.name]))
 const inventoryEventIds=[...new Set(visibleInventoryRows.flatMap(record=>record.event_id&&!inventoryEventNames.has(record.event_id)?[record.event_id]:[]))]
 const inventoryEvents=inventoryEventIds.length
  ? await withRequestDeadline(2_500,signal=>supabase.from("events").select("id,name").in("id",inventoryEventIds).retry(false).abortSignal(signal))
   .catch(()=>({data:null,error:true}))
  : null
 const inventoryLabels=inventoryEvents?.error===null?confirmInventoryEventLabels(inventoryEvents.data,inventoryEventIds):null
 for(const event of inventoryLabels??[])inventoryEventNames.set(event.id,event.name)
 const inventoryEventLabelsUnavailable=inventoryEventIds.length>0&&inventoryLabels===null
 const inventorySummaryResponse=await inventorySummaryRequest
 const observedInventorySummary=inventorySummaryResponse?.error===null?readAdministrationInventorySummary(inventorySummaryResponse.data):null
 // Independent reads can momentarily disagree. A stale total must never
 // override a verified page boundary or claim another event's totals.
 const inventorySummary=observedInventorySummary&&
  (!selectedEvent||observedInventorySummary.groups.every(group=>group.eventId===selectedEvent))&&
  (!inventoryWindow||String(inventoryWindow.count)===observedInventorySummary.totalItems)
  ?observedInventorySummary:null
 const locale=await requestUiLocale()
 const inventoryPickerCopy={
  nl:['Kies uit alle evenementen','Filter toepassen'],fr:['Choisir parmi tous les événements','Appliquer le filtre'],
  en:['Choose from all events','Apply filter'],de:['Aus allen Veranstaltungen wählen','Filter anwenden'],
 }[locale]
 const pontoSetupAccess=slug==="banking"?await integrationManagementAccess():null
 const u=ui[locale]
 const readRetryLabel=({nl:"Opnieuw proberen",fr:"Réessayer",en:"Try again",de:"Erneut versuchen"} as const)[locale]
 const intro=administrationWorkspaceIntro[slug]
 if(!intro)notFound()
 return <main className={`mx-auto w-full max-w-6xl space-y-6 p-4 sm:p-6 ${slug==="inventory"?"max-lg:pb-40":""}`}>
  {adminTool?moduleHeading(adminModule.title[locale],intro[locale],locale,true):moduleHeading(adminModule.title[locale],intro[locale],locale)}
  {["contracts","invoices","banking","ticketing","documents"].includes(slug)&&<ExternalServicesReadiness locale={locale} services={integrationServicesForWorkspace(slug,externalServicesReadiness(process.env))} adminTool={adminTool}/>}
  {slug==="banking"&&pontoSetupAccess?.ok&&<PontoBankImport initialLocale={locale}/>}
  {slug==="invoices"&&<section className="rounded-2xl border bg-card p-5">
   <h2 className="text-lg font-semibold">{({nl:"Facturenregister",fr:"Registre des factures",en:"Invoice register",de:"Rechnungsregister"} as const)[locale]}</h2>
   <form method="get" className="mt-3 flex flex-wrap items-end gap-3">
    <label className="flex flex-col gap-1 text-sm"><span>{({nl:"Factuurtype",fr:"Type de facture",en:"Invoice type",de:"Rechnungstyp"} as const)[locale]}</span><select name="invoiceKind" defaultValue={invoiceKindFilter??""} className="rounded-lg border bg-background px-3 py-2"><option value="">{({nl:"Alle types",fr:"Tous les types",en:"All types",de:"Alle Typen"} as const)[locale]}</option><option value="sales_invoice">{({nl:"Verkoop",fr:"Vente",en:"Sales",de:"Verkauf"} as const)[locale]}</option><option value="purchase_invoice">{({nl:"Aankoop",fr:"Achat",en:"Purchase",de:"Einkauf"} as const)[locale]}</option></select></label>
    <label className="flex flex-col gap-1 text-sm"><span>Status</span><select name="invoiceStatus" defaultValue={invoiceStatusFilter??""} className="rounded-lg border bg-background px-3 py-2"><option value="">{({nl:"Alle statussen",fr:"Tous les statuts",en:"All statuses",de:"Alle Status"} as const)[locale]}</option>{invoiceStatuses.map(status=><option key={status} value={status}>{invoiceStatusLabels[locale][status]}</option>)}</select></label>
    <label className="flex flex-col gap-1 text-sm"><span>{({nl:"Factuurnummer",fr:"Numéro de facture",en:"Invoice number",de:"Rechnungsnummer"} as const)[locale]}</span><input type="search" name="invoiceNumber" maxLength={80} defaultValue={invoiceNumberFilter} className="rounded-lg border bg-background px-3 py-2" /></label>
    <label className="flex flex-col gap-1 text-sm"><span>{({nl:"Factuurdatum vanaf",fr:"Date de facture à partir du",en:"Invoice date from",de:"Rechnungsdatum ab"} as const)[locale]}</span><input type="date" name="invoiceFrom" defaultValue={invoiceFromFilter} className="rounded-lg border bg-background px-3 py-2" /></label>
    <label className="flex flex-col gap-1 text-sm"><span>{({nl:"Factuurdatum tot",fr:"Date de facture jusqu’au",en:"Invoice date to",de:"Rechnungsdatum bis"} as const)[locale]}</span><input type="date" name="invoiceTo" defaultValue={invoiceToFilter} className="rounded-lg border bg-background px-3 py-2" /></label>
    <label className="flex items-center gap-2 text-sm"><input type="checkbox" name="invoiceOverdue" value="1" defaultChecked={invoiceOverdueFilter} />{({nl:"Enkel vervallen en onbetaald",fr:"Uniquement échues et impayées",en:"Overdue and unpaid only",de:"Nur überfällige und unbezahlte"} as const)[locale]}</label>
    <label className="flex flex-col gap-1 text-sm"><span>{({nl:"Sorteren op",fr:"Trier par",en:"Sort by",de:"Sortieren nach"} as const)[locale]}</span><select name="invoiceSort" defaultValue={invoiceSortFilter} className="rounded-lg border bg-background px-3 py-2"><option value="due_asc">{({nl:"Vervaldatum (oudste eerst)",fr:"Échéance (croissante)",en:"Due date (earliest first)",de:"Fälligkeit (aufsteigend)"} as const)[locale]}</option><option value="due_desc">{({nl:"Vervaldatum (nieuwste eerst)",fr:"Échéance (décroissante)",en:"Due date (latest first)",de:"Fälligkeit (absteigend)"} as const)[locale]}</option><option value="issued_desc">{({nl:"Factuurdatum (nieuwste eerst)",fr:"Date de facture (décroissante)",en:"Invoice date (latest first)",de:"Rechnungsdatum (absteigend)"} as const)[locale]}</option><option value="amount_desc">{({nl:"Bedrag (hoog naar laag)",fr:"Montant (décroissant)",en:"Amount (high to low)",de:"Betrag (absteigend)"} as const)[locale]}</option><option value="amount_asc">{({nl:"Bedrag (laag naar hoog)",fr:"Montant (croissant)",en:"Amount (low to high)",de:"Betrag (aufsteigend)"} as const)[locale]}</option></select></label>
    <button type="submit" className="rounded-lg bg-violet-600 px-4 py-2 text-sm font-semibold text-white">{({nl:"Filter toepassen",fr:"Appliquer les filtres",en:"Apply filters",de:"Filter anwenden"} as const)[locale]}</button>
    <Link prefetch={false} href={invoiceWorkspacePath(adminTool)} className="rounded-lg border px-4 py-2 text-sm">{({nl:"Wissen",fr:"Effacer",en:"Clear",de:"Zurücksetzen"} as const)[locale]}</Link>
   </form>
   {!invoiceSummaryRows?<div data-invoice-register-unavailable data-no-translate className="mt-3 space-y-1">
    <p role="alert" className="text-sm text-muted-foreground">{({nl:"Facturen konden niet worden geladen.",fr:"Impossible de charger les factures.",en:"Unable to load invoices.",de:"Rechnungen konnten nicht geladen werden."} as const)[locale]}</p>
    <Link prefetch={false} href={invoiceRegisterHref(currentInvoicePage)} className="underline">{({nl:"Opnieuw proberen",fr:"Réessayer",en:"Try again",de:"Erneut versuchen"} as const)[locale]}</Link>
   </div>:invoiceSummaryRows.data.length?<div className="mt-3 overflow-x-auto"><table className="w-full text-left text-sm"><thead><tr className="border-b"><th className="py-2 pr-3">{({nl:"Type",fr:"Type",en:"Type",de:"Typ"} as const)[locale]}</th><th className="py-2 pr-3">{({nl:"Nummer",fr:"Numéro",en:"Number",de:"Nummer"} as const)[locale]}</th><th className="py-2 pr-3">Status</th><th className="py-2 pr-3">{({nl:"Bedrag",fr:"Montant",en:"Amount",de:"Betrag"} as const)[locale]}</th><th className="py-2 pr-3">{({nl:"Factuurdatum",fr:"Date de facture",en:"Invoice date",de:"Rechnungsdatum"} as const)[locale]}</th><th className="py-2">{({nl:"Vervaldatum",fr:"Échéance",en:"Due date",de:"Fälligkeit"} as const)[locale]}</th></tr></thead><tbody>{invoiceSummaryRows.data.slice(0,invoicePageSize).map(doc=><tr key={doc.id} className="border-b"><td className="py-2 pr-3">{doc.kind==="sales_invoice"?({nl:"Verkoop",fr:"Vente",en:"Sales",de:"Verkauf"} as const)[locale]:({nl:"Aankoop",fr:"Achat",en:"Purchase",de:"Einkauf"} as const)[locale]}</td><td className="py-2 pr-3"><Link prefetch={false} className="font-medium text-violet-700 underline underline-offset-2 dark:text-violet-300" href={`${invoiceWorkspacePath(adminTool)}/${doc.id}`}>{doc.document_number??doc.id.slice(0,8)}</Link></td><td className="py-2 pr-3">{invoiceStatusLabels[locale][doc.status as keyof typeof invoiceStatusLabels.nl]??doc.status}</td><td className="py-2 pr-3">{Number(doc.gross_amount).toLocaleString(locale==="nl"?"nl-BE":locale==="fr"?"fr-BE":locale==="de"?"de-DE":"en-GB",{minimumFractionDigits:2,maximumFractionDigits:2})} {doc.currency??"EUR"}</td><td className="py-2 pr-3">{doc.issue_date??"—"}</td><td className="py-2">{doc.due_date??"—"}</td></tr>)}</tbody></table></div>:<p className="mt-3 text-sm text-muted-foreground">{({nl:"Geen facturen gevonden.",fr:"Aucune facture.",en:"No invoices found.",de:"Keine Rechnungen gefunden."} as const)[locale]}</p>}
   {Boolean(invoiceSummaryRows?.data.length)&&<div className="mt-4 flex flex-wrap gap-3 text-sm">
    {[...new Set(invoiceSummaryRows?.data?.slice(0,invoicePageSize).map(doc=>doc.currency??"EUR")??[])].map(currency=><span key={currency} className="rounded-lg border px-3 py-2">{({nl:"Zichtbaar totaal",fr:"Total affiché",en:"Visible total",de:"Sichtbare Summe"} as const)[locale]} ({currency}): {invoiceSummaryRows?.data?.slice(0,invoicePageSize).filter(doc=>(doc.currency??"EUR")===currency).reduce((sum,doc)=>sum+Number(doc.gross_amount??0),0).toLocaleString(locale==="nl"?"nl-BE":locale==="fr"?"fr-BE":locale==="de"?"de-DE":"en-GB",{minimumFractionDigits:2,maximumFractionDigits:2})}</span>)}
    <span className="rounded-lg border px-3 py-2">{({nl:"Vervallen openstaande facturen op deze pagina",fr:"Factures impayées échues sur cette page",en:"Overdue unpaid invoices on this page",de:"Überfällige unbezahlte Rechnungen auf dieser Seite"} as const)[locale]}: {invoiceSummaryRows?.data?.slice(0,invoicePageSize).filter(doc=>isOverdueInvoice(doc.status,doc.due_date,invoiceToday)).length}</span>
    <span className="rounded-lg border px-3 py-2">{({nl:"Facturen zonder vervaldatum op deze pagina",fr:"Factures sans échéance sur cette page",en:"Invoices without a due date on this page",de:"Rechnungen ohne Fälligkeitsdatum auf dieser Seite"} as const)[locale]}: {invoiceSummaryRows?.data?.slice(0,invoicePageSize).filter(doc=>!doc.due_date).length}</span>
   </div>}
   {Boolean(invoiceSummaryRows?.data.length)&&<div className="mt-3 flex flex-wrap gap-3 text-sm">
    <span className="rounded-lg border px-3 py-2">{({nl:"Zichtbare verkoopfacturen",fr:"Factures de vente affichées",en:"Visible sales invoices",de:"Angezeigte Verkaufsrechnungen"} as const)[locale]}: {invoiceSummaryRows?.data?.slice(0,invoicePageSize).filter(doc=>doc.kind==="sales_invoice").length}</span>
    <span className="rounded-lg border px-3 py-2">{({nl:"Zichtbare aankoopfacturen",fr:"Factures d’achat affichées",en:"Visible purchase invoices",de:"Angezeigte Einkaufsrechnungen"} as const)[locale]}: {invoiceSummaryRows?.data?.slice(0,invoicePageSize).filter(doc=>doc.kind==="purchase_invoice").length}</span>
    <span className="rounded-lg border px-3 py-2">{({nl:"Zonder factuurnummer",fr:"Sans numéro de facture",en:"Without invoice number",de:"Ohne Rechnungsnummer"} as const)[locale]}: {invoiceSummaryRows?.data?.slice(0,invoicePageSize).filter(doc=>!doc.document_number).length}</span>
    <span className="rounded-lg border px-3 py-2">{({nl:"Zonder factuurdatum",fr:"Sans date de facture",en:"Without invoice date",de:"Ohne Rechnungsdatum"} as const)[locale]}: {invoiceSummaryRows?.data?.slice(0,invoicePageSize).filter(doc=>!doc.issue_date).length}</span>
   </div>}
   {Boolean(invoiceSummaryRows?.data.length)&&<div className="mt-3 flex flex-wrap gap-3 text-sm">
    <span className="rounded-lg border px-3 py-2">{({nl:"Conceptfacturen",fr:"Factures brouillon",en:"Draft invoices",de:"Rechnungsentwürfe"} as const)[locale]}: {invoiceSummaryRows?.data?.slice(0,invoicePageSize).filter(doc=>doc.status==="draft").length}</span>
    <span className="rounded-lg border px-3 py-2">{({nl:"Ter beoordeling",fr:"En cours de vérification",en:"Pending review",de:"In Prüfung"} as const)[locale]}: {invoiceSummaryRows?.data?.slice(0,invoicePageSize).filter(doc=>doc.status==="review").length}</span>
    <span className="rounded-lg border px-3 py-2">{({nl:"Betaalde facturen",fr:"Factures payées",en:"Paid invoices",de:"Bezahlte Rechnungen"} as const)[locale]}: {invoiceSummaryRows?.data?.slice(0,invoicePageSize).filter(doc=>doc.status==="paid").length}</span>
    <span className="rounded-lg border px-3 py-2">{({nl:"Geannuleerde facturen",fr:"Factures annulées",en:"Cancelled invoices",de:"Stornierte Rechnungen"} as const)[locale]}: {invoiceSummaryRows?.data?.slice(0,invoicePageSize).filter(doc=>doc.status==="void").length}</span>
   </div>}
   {invoiceSummaryRows&&<div className="mt-3 text-sm text-muted-foreground" role="status">{({nl:"Getoonde facturen",fr:"Factures affichées",en:"Displayed invoices",de:"Angezeigte Rechnungen"} as const)[locale]}: {invoiceSummaryRows.data.length}</div>}
   <nav aria-label={({nl:"Facturenpagina’s",fr:"Pagination des factures",en:"Invoice pagination",de:"Rechnungsseiten"} as const)[locale]} className="mt-4 flex flex-wrap items-center gap-3 text-sm">
    {currentInvoicePage>1&&<Link prefetch={false} className="rounded-lg border px-3 py-2" href={invoiceRegisterHref(currentInvoicePage-1)}>{({nl:"Vorige",fr:"Précédent",en:"Previous",de:"Zurück"} as const)[locale]}</Link>}
    <span>{({nl:"Pagina",fr:"Page",en:"Page",de:"Seite"} as const)[locale]} {currentInvoicePage}</span>
    {invoiceSummaryRows&&invoiceSummaryRows.count>currentInvoicePage*invoicePageSize&&<Link prefetch={false} className="rounded-lg border px-3 py-2" href={invoiceRegisterHref(currentInvoicePage+1)}>{({nl:"Volgende",fr:"Suivant",en:"Next",de:"Weiter"} as const)[locale]}</Link>}
   </nav>
   <p className="mt-3 text-xs text-muted-foreground">{({nl:"50 facturen per pagina; bedragen volgen de geregistreerde documentwaarden.",fr:"50 factures par page ; montants selon les documents enregistrés.",en:"50 invoices per page; amounts reflect recorded document values.",de:"50 Rechnungen pro Seite; Beträge entsprechen den gespeicherten Dokumentwerten."} as const)[locale]}</p>
  </section>}
  {slug==="banking"&&<SepaExport locale={locale}/>} 
  {slug==="banking"&&<BankStatementWorkspace locale={locale}/>} 
  {slug==="banking"&&<ProviderBankSettlementWorkspace locale={locale}/>} 
  {slug==="banking"&&<ProviderTransactionWorkspace locale={locale}/>}
  {slug==="banking"&&<section data-qa-control="office-payment-summary" className="rounded-2xl border bg-card p-5">
   <h2 className="text-lg font-semibold">{({nl:"Betalingen en herinneringen",fr:"Paiements et rappels",en:"Payments and reminders",de:"Zahlungen und Mahnungen"} as const)[locale]}</h2>
   {(confirmedPayments===null||confirmedReminders===null)&&summaryReadAlert(({nl:"Betalingsgegevens konden niet volledig worden geladen.",fr:"Impossible de charger toutes les données de paiement.",en:"Unable to load all payment records.",de:"Zahlungsdaten konnten nicht vollständig geladen werden."} as const)[locale])}
   <div className="mt-3 grid gap-3 sm:grid-cols-2"><div className="rounded-xl border p-4"><p data-payment-summary-count="payments" className="text-2xl font-bold">{confirmedPayments?.length??"—"}</p><p className="text-sm text-muted-foreground">{({nl:"Betalingsrecords (max. 50)",fr:"Paiements (max. 50)",en:"Payment records (max 50)",de:"Zahlungsdatensätze (max. 50)"} as const)[locale]}</p></div><div className="rounded-xl border p-4"><p data-payment-summary-count="reminders" className="text-2xl font-bold">{confirmedReminders?.length??"—"}</p><p className="text-sm text-muted-foreground">{({nl:"Herinneringen (max. 50)",fr:"Rappels (max. 50)",en:"Reminders (max 50)",de:"Mahnungen (max. 50)"} as const)[locale]}</p></div></div>
   {Boolean(confirmedPayments?.length)&&<div className="mt-5"><h3 className="font-semibold">{({nl:"Recente betalingen",fr:"Paiements récents",en:"Recent payments",de:"Letzte Zahlungen"} as const)[locale]}</h3><ul className="mt-2 divide-y">{confirmedPayments?.slice(0,10).map(payment=><li key={payment.id} className="flex flex-wrap items-center justify-between gap-2 py-2 text-sm"><span className="font-medium">{Number(payment.amount).toLocaleString(locale==="nl"?"nl-BE":locale==="fr"?"fr-BE":locale==="de"?"de-DE":"en-GB",{minimumFractionDigits:2,maximumFractionDigits:2})}</span><span className="text-muted-foreground">{new Date(payment.paid_on).toLocaleDateString(locale==="nl"?"nl-BE":locale==="fr"?"fr-BE":locale==="de"?"de-DE":"en-GB",{timeZone:"UTC"})}</span></li>)}</ul></div>}
   {Boolean(confirmedReminders?.length)&&<div className="mt-5"><h3 className="font-semibold">{({nl:"Recente betalingsherinneringen",fr:"Rappels récents",en:"Recent payment reminders",de:"Letzte Zahlungserinnerungen"} as const)[locale]}</h3><ul className="mt-2 divide-y">{confirmedReminders?.slice(0,10).map(reminder=><li key={reminder.id} className="flex flex-wrap items-start justify-between gap-2 py-2 text-sm"><span><span className="block font-medium">{reminder.subject}</span><span className="text-xs text-muted-foreground">{reminder.recipient_email}</span></span><span className="rounded border px-2 py-1 text-xs">{reminder.status}</span></li>)}</ul></div>}
   <FinanceReconciliationSummary locale={locale}/>
   <Link prefetch={false} href={financeWorkspacePath(adminTool)} className="mt-4 inline-flex rounded-lg border px-4 py-2 text-sm font-semibold">{({nl:"Betalingen beheren",fr:"Gérer les paiements",en:"Manage payments",de:"Zahlungen verwalten"} as const)[locale]}</Link>
  </section>}
  {slug==="automations"&&<section className="rounded-2xl border bg-card p-5">
   <h2 className="text-lg font-semibold">{({nl:"Op te volgen taken",fr:"Tâches à suivre",en:"Tasks to follow up",de:"Nachzuverfolgende Aufgaben"} as const)[locale]}</h2>
   {confirmedAutomationTasks===null?<div data-no-translate className="space-y-1"><p role="alert" className="mt-3 text-sm text-muted-foreground">{({nl:"Taken konden niet worden geladen.",fr:"Impossible de charger les tâches.",en:"Unable to load tasks.",de:"Aufgaben konnten nicht geladen werden."} as const)[locale]}</p><a className="underline" href="">{readRetryLabel}</a></div>:confirmedAutomationTasks.length?<ul className="mt-3 divide-y">{confirmedAutomationTasks.map(item=><li key={item.id} className="flex flex-wrap justify-between gap-2 py-3 text-sm"><span className="font-medium">{item.title}</span><span className="text-muted-foreground">{item.status==="not_started"
    ?({nl:"Niet gestart",fr:"Non commencé",en:"Not started",de:"Nicht begonnen"} as const)[locale]
    :({nl:"In uitvoering",fr:"En cours",en:"In progress",de:"In Bearbeitung"} as const)[locale]}</span></li>)}</ul>:<p className="mt-3 text-sm text-muted-foreground">{({nl:"Geen taken gevonden.",fr:"Aucune tâche.",en:"No tasks found.",de:"Keine Aufgaben gefunden."} as const)[locale]}</p>}
   <p className="mt-3 text-xs text-muted-foreground">{({nl:"Gebruik dit takenoverzicht voor menselijke opvolging. De automatische deadlinecontrole en uitvoeringen staan hieronder.",fr:"Utilisez cette liste pour le suivi humain. Le contrôle automatique des échéances et les exécutions sont présentés ci-dessous.",en:"Use this task overview for human follow-up. Automatic deadline checks and execution history are shown below.",de:"Diese Aufgabenübersicht dient der menschlichen Nachverfolgung. Automatische Fristprüfungen und Ausführungen stehen unten."} as const)[locale]}</p>
  </section>}
  {slug==="automations"&&<section className="space-y-3 rounded-2xl border bg-card p-5"><h2 className="text-lg font-semibold">{({nl:"Automatische deadlineopvolging",fr:"Suivi automatique des échéances",en:"Automatic deadline tracking",de:"Automatische Fristüberwachung"} as const)[locale]}</h2><p className="text-sm text-muted-foreground">{({nl:"Openstaande dossiers worden elke minuut gecontroleerd. Administratie en Admin ontvangen per deadline één melding. Mislukte uitvoeringen blijven zichtbaar en worden bij de volgende controle opnieuw geprobeerd.",fr:"Les dossiers ouverts sont vérifiés chaque minute. L’Administration et l’Admin reçoivent une notification par échéance. Les échecs sont visibles et réessayés au contrôle suivant.",en:"Open cases are checked every minute. Administration and Admin receive one notification per deadline. Failed runs remain visible and retry on the next check.",de:"Offene Vorgänge werden jede Minute geprüft. Verwaltung und Admin erhalten eine Meldung pro Frist. Fehler bleiben sichtbar und werden bei der nächsten Prüfung erneut versucht."} as const)[locale]}</p>{confirmedAutomationRuns===null?<div data-no-translate className="space-y-1"><p role="alert">{ui[locale].notAvailable}</p><a className="underline" href="">{readRetryLabel}</a></div>:confirmedAutomationRuns.length?<ul className="divide-y">{confirmedAutomationRuns.map(run=><li key={run.id} className="flex justify-between gap-2 py-2 text-sm"><span>{new Date(run.completed_at).toLocaleString(locale)}</span><span>{run.error_code?({nl:"Mislukt",fr:"Échec",en:"Failed",de:"Fehlgeschlagen"} as const)[locale]:`${run.delivered} ${({nl:"meldingen",fr:"notifications",en:"notifications",de:"Meldungen"} as const)[locale]}`}</span></li>)}</ul>:<p className="text-sm text-muted-foreground" data-no-translate>{({nl:"Nog geen uitvoeringen geregistreerd.",fr:"Aucune exécution enregistrée.",en:"No runs recorded yet.",de:"Noch keine Ausführungen erfasst."} as const)[locale]}</p>}</section>}
  {slug==="reports"&&<section className="rounded-2xl border bg-card p-5">
   <h2 className="text-lg font-semibold">{({nl:"Werkstaten voor rapportage",fr:"Feuilles de temps pour rapports",en:"Timesheets for reporting",de:"Arbeitszeitnachweise für Berichte"} as const)[locale]}</h2>
   {reportTimesheetCount===null?<div className="mt-3 space-y-2" data-no-translate><p role="alert" className="text-sm text-muted-foreground">{({nl:"Werkstaten konden niet worden geladen.",fr:"Impossible de charger les feuilles de temps.",en:"Unable to load timesheets.",de:"Arbeitszeitnachweise konnten nicht geladen werden."} as const)[locale]}</p><a className="underline" href="">{readRetryLabel}</a></div>:<p className="mt-3 text-sm">{reportTimesheetCount} {({nl:"werkstaten in deze steekproef (maximaal 100)",fr:"feuilles dans cet échantillon (100 maximum)",en:"timesheets in this sample (up to 100)",de:"Arbeitszeitnachweise in dieser Stichprobe (maximal 100)"} as const)[locale]}</p>}
  </section>}
  {(slug==="permits"||slug==="marketing")&&<section className="rounded-2xl border bg-card p-5">
   <h2 className="text-lg font-semibold">{slug==="permits"?({nl:"Evenementen voor vergunningen",fr:"Événements pour les permis",en:"Events for permits",de:"Veranstaltungen für Genehmigungen"} as const)[locale]:({nl:"Evenementen voor promotie",fr:"Événements pour la promotion",en:"Events for promotion",de:"Veranstaltungen für Werbung"} as const)[locale]}</h2>
   {summaryEventRows===null?summaryReadAlert(({nl:"Evenementen konden niet worden geladen.",fr:"Impossible de charger les événements.",en:"Unable to load events.",de:"Veranstaltungen konnten nicht geladen werden."} as const)[locale]):summaryEventRows?.length?<ul className="mt-3 divide-y">{summaryEventRows.map(item=><li key={item.id} className="flex flex-wrap justify-between gap-2 py-3 text-sm"><span className="font-medium">{item.name}</span><span className="text-muted-foreground">{item.status}</span></li>)}</ul>:<p className="mt-3 text-sm text-muted-foreground">{({nl:"Geen evenementen gevonden.",fr:"Aucun événement.",en:"No events found.",de:"Keine Veranstaltungen gefunden."} as const)[locale]}</p>}
  </section>}
  {slug==="settings"&&<section className="rounded-2xl border bg-card p-5">
   {canUseAdminTools&&<Link prefetch={false} href="/portals/administration/modules/settings?platform=1" data-qa-control="office-platform-open" className="mb-3 inline-flex rounded-lg border px-3 py-2 text-sm font-semibold">{({nl:'Platformbeheer',fr:'Gestion de la plateforme',en:'Platform management',de:'Plattformverwaltung'} as const)[locale]}</Link>}
   {canUseAdminTools&&<Link prefetch={false} href="/portals/administration/modules/settings?audit=1" className="mb-3 inline-flex rounded-lg border px-3 py-2 text-sm font-semibold">{({nl:'Wijzigingslog',fr:'Journal des modifications',en:'Change log',de:'Änderungsprotokoll'} as const)[locale]}</Link>}

   <h2 className="text-lg font-semibold">{({nl:"Administratieve roltoewijzingen",fr:"Attributions des rôles administratifs",en:"Administration role assignments",de:"Verwaltungsrollenzuweisungen"} as const)[locale]}</h2>
   {settingsAssignments===null?<div className="mt-3 space-y-2" data-no-translate><p role="alert" className="text-sm text-muted-foreground">{({nl:"Roltoewijzingen konden niet worden geladen.",fr:"Impossible de charger les rôles.",en:"Unable to load role assignments.",de:"Rollenzuweisungen konnten nicht geladen werden."} as const)[locale]}</p><a className="font-semibold underline" href="">{readRetryLabel}</a></div>:settingsAssignments.length?<ul className="mt-3 divide-y">{settingsAssignments.map(item=><li key={item.id} className="flex flex-wrap justify-between gap-2 py-3 text-sm"><span className="font-medium">{settingsUserNames.get(item.user_id)||item.user_id}</span><span className="text-muted-foreground">{item.revoked_at?({nl:"Ingetrokken",fr:"Révoqué",en:"Revoked",de:"Widerrufen"} as const)[locale]:item.approved?({nl:"Goedgekeurd",fr:"Approuvé",en:"Approved",de:"Genehmigt"} as const)[locale]:({nl:"In afwachting",fr:"En attente",en:"Pending",de:"Ausstehend"} as const)[locale]}</span></li>)}</ul>:<p className="mt-3 text-sm text-muted-foreground">{({nl:"Geen roltoewijzingen gevonden.",fr:"Aucune attribution.",en:"No role assignments found.",de:"Keine Rollenzuweisungen gefunden."} as const)[locale]}</p>}
  </section>}

  {slug==="contracts"&&<ArtistContractRoster db={supabase} locale={locale} requestedEvent={requestedEvent}
   clearHref={adminTool?adminContractRegisterPath:"/portals/administration/modules/contracts"}
   createHref={eventId=>(adminTool?adminArtistRegisterPath:"/portals/administration/modules/artists")+"/new?contract=1"+(eventId?"&event="+encodeURIComponent(eventId):"")}
   agreementHref={(bookingId,eventId)=>adminTool?adminArtistDetail(eventId,bookingId,"agreement"):`/portals/administration/modules/artists/${bookingId}/agreement`}/>}
  {["logistics","permits","tasks"].includes(slug)&&<OperationalWorkQueue kind={slug as "logistics"|"permits"|"tasks"} locale={locale} events={workQueueEvents} page={listPage(requestedPage,10000)} statusFilter={requestedCaseStatus} caseId={requestedCase} adminTool={adminTool}/>}
  {slug==="inventory"&&<InventoryBulkReceipts locale={locale}/>}
  {slug==="inventory"&&<InventoryReceipts locale={locale}/>}

  {slug==="ticketing"&&ticketEvents!==null&&<ProviderMappingManager locale={locale} events={ticketEvents}/>}
  {slug==="ticketing"&&<TicketSalesOverview locale={locale} events={ticketEvents??[]}/>}
  {slug==="ticketing"&&ticketEvents!==null&&<TicketImportPreview events={ticketEvents} locale={locale}/>}
  {slug==="ticketing"&&ticketEvents!==null&&<MappedTicketImportPreview events={ticketEvents} locale={locale}/>}
  {slug==="ticketing"&&<section className="rounded-2xl border bg-card p-5">
   <h2 className="text-lg font-semibold">{({nl:"Recente evenementen voor ticketopvolging",fr:"Événements récents pour le suivi des billets",en:"Recent events for ticket tracking",de:"Aktuelle Veranstaltungen zur Ticketverfolgung"} as const)[locale]}</h2>
   {ticketEvents===null?<EventChoiceReadFailure locale={locale}/>:ticketEvents.length?<ul className="mt-3 divide-y">{ticketEvents.slice(0,50).map(item=><li key={item.id} className="flex flex-wrap justify-between gap-2 py-3 text-sm"><span className="font-medium">{item.name}</span><span className="text-muted-foreground">{item.status}</span></li>)}</ul>:<p className="mt-3 text-sm text-muted-foreground">{({nl:"Geen evenementen gevonden.",fr:"Aucun événement.",en:"No events found.",de:"Keine Veranstaltungen gefunden."} as const)[locale]}</p>}
  </section>}
  {slug==="logistics"&&<section className="rounded-2xl border bg-card p-5">
   {canUseAdminTools&&<nav className="mb-3 flex flex-wrap gap-2">
    {([
      ['operations',{nl:'Live werkuren en goedkeuringen',fr:'Heures en direct et validations',en:'Live work hours and approvals',de:'Live-Arbeitszeiten und Freigaben'}],
      ['workplaces',{nl:'Werkplekken en shifts',fr:'Postes et services',en:'Workplaces and shifts',de:'Arbeitsplätze und Schichten'}],
      ['briefings',{nl:'Briefings',fr:'Briefings',en:'Briefings',de:'Briefings'}],
      ['guestlist',{nl:'Inkom en gastenlijst',fr:'Entrée et liste d’invités',en:'Entrance and guest list',de:'Einlass und Gästeliste'}],
      ['incidents',{nl:'Incidenten',fr:'Incidents',en:'Incidents',de:'Vorfälle'}],
    ] as const).map(([key,title])=><Link prefetch={false} key={key} data-qa-control="office-logistics-workspace" href={adminTool?'/'+key:'/portals/administration/modules/'+key} className="rounded-lg border px-3 py-2 text-sm font-semibold">{title[locale]}</Link>)}
   </nav>}
   <h2 className="text-lg font-semibold">{({nl:"Inventarisbewegingen",fr:"Mouvements de stock",en:"Inventory movements",de:"Lagerbewegungen"} as const)[locale]}</h2>
   {movementCount===null?summaryReadAlert(({nl:"Bewegingen konden niet worden geladen.",fr:"Impossible de charger les mouvements.",en:"Unable to load movements.",de:"Bewegungen konnten nicht geladen werden."} as const)[locale]):movementCount>0?<p className="mt-3 text-sm">{movementCount} {({nl:"recente bewegingen beschikbaar",fr:"mouvements récents disponibles",en:"recent movements available",de:"aktuelle Bewegungen verfügbar"} as const)[locale]}</p>:<p className="mt-3 text-sm text-muted-foreground">{({nl:"Geen inventarisbewegingen gevonden.",fr:"Aucun mouvement de stock.",en:"No inventory movements found.",de:"Keine Lagerbewegungen gefunden."} as const)[locale]}</p>}
   <Link prefetch={false} href={adminTool?"/admin/management/inventory":"/portals/administration/modules/inventory"} className="mt-4 inline-flex rounded-lg border px-4 py-2 text-sm font-semibold">{({nl:"Inventaris openen",fr:"Ouvrir le stock",en:"Open inventory",de:"Inventar öffnen"} as const)[locale]}</Link>
  </section>}
  {slug==="sponsors"&&<RelationshipRegister locale={locale} rows={confirmedRelationshipPage(counterpartyRows,relationshipPageSize+1)} page={relationshipPage} adminTool={adminTool}/>}
  {slug==="documents"&&<section className="space-y-4 rounded-2xl border bg-card p-5">
   <h2 className="text-lg font-semibold">{({nl:"Eventdocumenten en bijlagen",fr:"Documents d’événement et pièces jointes",en:"Event documents and attachments",de:"Veranstaltungsdokumente und Anhänge"} as const)[locale]}</h2>
   <p className="text-sm text-muted-foreground">{({nl:"Gebruik de bestaande beveiligde documentbibliotheek. Een bijlage wordt pas toegankelijk na de veiligheidscontrole en volgens de rol- en eventrechten.",fr:"Utilisez la bibliothèque sécurisée existante. Une pièce jointe n’est disponible qu’après contrôle de sécurité et selon les droits du rôle et de l’événement.",en:"Use the existing protected document library. Attachments are released only after security checks and within event/role permissions.",de:"Die bestehende geschützte Dokumentbibliothek verwenden. Anhänge werden erst nach der Sicherheitsprüfung und gemäß Rollen- und Veranstaltungsrechten freigegeben."} as const)[locale]}</p>
   {documentScopeUnavailable&&<p role="alert" className="text-sm text-red-500" data-no-translate>{unavailableDocumentEvent[locale]}</p>}
   {(documentEvents===null||documentScopeReadFailed||documentEventId&&documentWorkplaceRows===null)&&<div className="space-y-2" data-no-translate>
    <p role="alert" className="text-sm text-red-500">{u.notAvailable}</p>
    <a href="" className="inline-flex rounded-lg border px-3 py-2 text-sm font-semibold">{readRetryLabel}</a>
   </div>}
   {documentEvents!==null&&!documentEventChoices.length&&!documentScopeReadFailed&&<p role="status" data-no-translate className="text-sm text-muted-foreground">{({nl:"Geen evenementen beschikbaar voor documenten.",fr:"Aucun événement disponible pour les documents.",en:"No events are available for documents.",de:"Keine Veranstaltungen für Dokumente verfügbar."} as const)[locale]}</p>}
   {documentEventChoices.length>0&&<form method="get" className="flex flex-wrap items-end gap-3">
    <label className="grid flex-1 gap-1 text-sm">{({nl:"Kies een evenement",fr:"Choisissez un événement",en:"Choose an event",de:"Veranstaltung wählen"} as const)[locale]}
     <select name="event" defaultValue={documentEventId??""} className="rounded-lg border bg-background p-3" required><option value="">{({nl:"Evenement kiezen…",fr:"Choisir un événement…",en:"Select an event…",de:"Veranstaltung auswählen…"} as const)[locale]}</option>{documentEventChoices.map(event=><option key={event.id} value={event.id}>{event.name}</option>)}</select>
    </label>
    <button className="rounded-lg border px-4 py-3 font-semibold">{({nl:"Open documenten",fr:"Ouvrir les documents",en:"Open documents",de:"Dokumente öffnen"} as const)[locale]}</button>
   </form>}
   {documentEventId&&documentWorkplaceRows!==null&&<EventDocumentsPanel eventId={documentEventId} canManage={Boolean(current.realIsAdmin||current.isOwner)} allowEventWide={Boolean(current.realIsAdmin||current.isOwner)} workplaceOptions={documentWorkplaceRows.map(w=>({id:w.id,label:w.name}))}/>}
  </section>}
  {financeRelated.has(slug)&&<section className="rounded-2xl border bg-card p-5">
   <h2 className="text-lg font-semibold">{({nl:"Financieel documentenregister",fr:"Registre des documents financiers",en:"Financial document register",de:"Finanzdokumentenregister"} as const)[locale]}</h2>
   {financialRows===null?<div className="mt-3 space-y-2" data-no-translate><p role="alert" className="text-sm text-muted-foreground">{({nl:"Financiële gegevens konden niet worden geladen.",fr:"Impossible de charger les données financières.",en:"Unable to load financial records.",de:"Finanzdaten konnten nicht geladen werden."} as const)[locale]}</p><a href="" className="inline-flex rounded-lg border px-3 py-2 text-sm font-semibold">{readRetryLabel}</a></div>:financialRows.length?<ul className="mt-3 divide-y">{financialRows.map(item=><li key={item.id} className="flex flex-wrap items-center justify-between gap-3 py-3 text-sm"><span className="font-medium">{item.kind} · {item.status}</span><span className="text-muted-foreground">{item.gross_amount??"—"} · {item.due_date??"—"}</span></li>)}</ul>:<p className="mt-3 text-sm text-muted-foreground">{({nl:"Geen financiële documenten gevonden.",fr:"Aucun document financier.",en:"No financial documents found.",de:"Keine Finanzdokumente gefunden."} as const)[locale]}</p>}
   <Link prefetch={false} href={financeWorkspacePath(adminTool)} className="mt-4 inline-flex rounded-lg border px-4 py-2 text-sm font-semibold">{({nl:"Documenten en betalingen beheren",fr:"Gérer documents et paiements",en:"Manage documents and payments",de:"Dokumente und Zahlungen verwalten"} as const)[locale]}</Link>
  </section>}
  {slug==="tasks"&&<section className="rounded-2xl border bg-card p-5">
   {canUseAdminTools&&<Link prefetch={false} href={eventTasksHref(true)} data-qa-control="office-event-tasks-open" className="mb-3 inline-flex rounded-lg border px-3 py-2 text-sm font-semibold">{({nl:'Evenementtaken beheren',fr:'Gérer les tâches événementielles',en:'Manage event tasks',de:'Veranstaltungsaufgaben verwalten'} as const)[locale]}</Link>}
   <h2 className="text-lg font-semibold">{({nl:"Actuele taken",fr:"Tâches actuelles",en:"Current tasks",de:"Aktuelle Aufgaben"} as const)[locale]}</h2>
   {confirmedTaskRows===null?summaryReadAlert(({nl:"Taken konden niet worden geladen.",fr:"Impossible de charger les tâches.",en:"Unable to load tasks.",de:"Aufgaben konnten nicht geladen werden."} as const)[locale]):confirmedTaskRows?.length?<ul className="mt-3 divide-y">{confirmedTaskRows.map(item=><li key={item.id} className="flex flex-wrap justify-between gap-2 py-3 text-sm"><span className="font-medium">{item.title}</span><span className="text-muted-foreground">{item.status}</span></li>)}</ul>:<p className="mt-3 text-sm text-muted-foreground">{({nl:"Geen taken gevonden.",fr:"Aucune tâche.",en:"No tasks found.",de:"Keine Aufgaben gefunden."} as const)[locale]}</p>}
   <Link prefetch={false} href="#administration-work-queue" className="mt-4 inline-flex rounded-lg border px-4 py-2 text-sm font-semibold">{({nl:"Taken beheren",fr:"Gérer les tâches",en:"Manage tasks",de:"Aufgaben verwalten"} as const)[locale]}</Link>
  </section>}
  {slug==="events"&&<section className="rounded-2xl border bg-card p-5">
   {canUseAdminTools&&<Link prefetch={false} href="/portals/administration/modules/events?view=management" data-qa-control="office-events-open" className="mb-3 inline-flex rounded-lg border px-3 py-2 text-sm font-semibold">{({nl:'Volledig evenementbeheer',fr:'Gestion complète des événements',en:'Full event management',de:'Vollständige Veranstaltungsverwaltung'} as const)[locale]}</Link>}
   <details className="mb-5 rounded-xl border border-violet-500/50 p-4" id="administration-event-draft" open={requestedCreate==="1"}>
    <summary data-qa-control="office-draft-disclosure" className="cursor-pointer text-base font-bold text-violet-400">{({nl:"Nieuw evenement aanmaken",fr:"Créer un événement",en:"Create event",de:"Veranstaltung erstellen"} as const)[locale]}</summary>
    <p className="mt-3 text-sm text-muted-foreground">{({nl:"Administratie kan een concept aanmaken en aanpassen. Admin keurt het evenement definitief goed en publiceert het.",fr:"L'administration crée et modifie un brouillon. L'Admin valide et publie.",en:"Administration can draft and edit. Admin handles final approval and publication.",de:"Die Verwaltung kann Entwürfe erstellen und ändern. Admin gibt sie frei und veröffentlicht."} as const)[locale]}</p>
    <form action={saveAdministrationEventDraft} className="mt-4 grid gap-3 sm:grid-cols-2">
     <label className="grid gap-1 text-sm font-semibold">{({nl:"Evenementnaam",fr:"Nom",en:"Event name",de:"Veranstaltungsname"} as const)[locale]}<input data-qa-control="office-draft-name" name="name" required minLength={3} maxLength={200} className="rounded-lg border bg-background p-3"/></label>
     <div className="sm:col-span-2"><GeoapifyPlaceFields/></div>
     <DateInput name="start_at" label={({nl:"Evenement begint",fr:"Début de l’événement",en:"Event starts",de:"Veranstaltungsbeginn"} as const)[locale]} required/>
     <DateInput name="end_at" label={({nl:"Evenement eindigt",fr:"Fin de l’événement",en:"Event ends",de:"Veranstaltungsende"} as const)[locale]} required/>
     <button data-qa-control="office-draft-save" type="submit" className="rounded-xl bg-violet-600 px-4 py-3 font-bold text-white sm:col-span-2">{({nl:"Concept opslaan",fr:"Enregistrer le brouillon",en:"Save draft",de:"Entwurf speichern"} as const)[locale]}</button>
    </form>
   </details>
   <h2 className="text-lg font-semibold">{({nl:"Evenementenregister",fr:"Registre des événements",en:"Event register",de:"Veranstaltungsregister"} as const)[locale]}</h2>
   {confirmedEventRows===null&&<div className="mt-3 space-y-2" data-no-translate><p role="alert" className="text-sm text-muted-foreground">{({nl:"Evenementen konden niet worden geladen.",fr:"Impossible de charger les événements.",en:"Unable to load events.",de:"Veranstaltungen konnten nicht geladen werden."} as const)[locale]}</p><a href="" className="font-semibold">{readRetryLabel}</a></div>}
   {draftReadUnavailable&&confirmedEventRows!==null&&<div className="mt-3 space-y-2" data-no-translate><p role="alert" data-draft-read-unavailable className="text-sm text-muted-foreground">{draftReadUnavailableLabel[locale]}</p><a href="" className="font-semibold">{readRetryLabel}</a></div>}
   {requestedDraft&&!selectedDraft&&!draftReadUnavailable&&<p role="status" className="mt-3 text-sm text-muted-foreground">{({nl:"Dit concept is niet beschikbaar. Probeer opnieuw of open een concept uit het register.",fr:"Ce brouillon est indisponible. Réessayez ou ouvrez un brouillon du registre.",en:"This draft is unavailable. Try again or open a draft in the register.",de:"Dieser Entwurf ist nicht verfügbar. Versuche es erneut oder öffne einen Entwurf im Register."} as const)[locale]}</p>}
   {registerEvents.length?<ul className="mt-3 divide-y">{registerEvents.map(item=><li key={item.id} className="space-y-2 py-3 text-sm">
     <div className="flex flex-wrap justify-between gap-2"><span className="font-medium">{item.name}</span><span className="text-muted-foreground">{item.status}</span></div>
     <p className="text-xs text-muted-foreground">{item.venue||"—"} · {operationalClock(item.start_at,locale)}</p>
     {canUseAdminTools&&<Link prefetch={false} href={eventCommandPath('administration',item.id)} className="inline-flex rounded-lg border px-3 py-2 text-sm font-semibold">{({nl:'Dossier en checklist',fr:'Dossier et liste de contrôle',en:'Event dossier and checklist',de:'Veranstaltungsakte und Checkliste'} as const)[locale]}</Link>}
     {mayEditDraft(item)&&canPrefillAdministrationDraft(item)&&<details className="rounded-lg border p-3" open={item.id===selectedDraft?.id?true:undefined}>
      <summary className="cursor-pointer font-semibold text-violet-400">{({nl:"Concept aanpassen",fr:"Modifier le brouillon",en:"Edit draft",de:"Entwurf bearbeiten"} as const)[locale]}</summary>
      <form action={saveAdministrationEventDraft} className="mt-3 grid gap-3 sm:grid-cols-2">
       <input type="hidden" name="event_id" value={item.id}/>
       <label className="grid gap-1 font-semibold">{({nl:"Evenementnaam",fr:"Nom",en:"Event name",de:"Veranstaltungsname"} as const)[locale]}<input name="name" required minLength={3} maxLength={200} defaultValue={item.name} className="rounded-lg border bg-background p-3"/></label>
       <div className="sm:col-span-2"><GeoapifyPlaceFields defaultVenue={item.venue} defaultAddress={item.address} defaultLatitude={item.latitude} defaultLongitude={item.longitude}/></div>
       <DateInput name="start_at" label={({nl:"Evenement begint",fr:"Début de l’événement",en:"Event starts",de:"Veranstaltungsbeginn"} as const)[locale]} initial={item.start_at} required/>
       <DateInput name="end_at" label={({nl:"Evenement eindigt",fr:"Fin de l’événement",en:"Event ends",de:"Veranstaltungsende"} as const)[locale]} initial={item.end_at} required/>
       <button type="submit" className="rounded-lg bg-violet-600 px-4 py-2 font-bold text-white sm:col-span-2">{({nl:"Wijzigingen opslaan",fr:"Enregistrer",en:"Save changes",de:"Änderungen speichern"} as const)[locale]}</button>
      </form>
     </details>}
     {mayEditDraft(item)&&!canPrefillAdministrationDraft(item)&&item.id!==draftId&&<div data-no-translate className="space-y-1">
      <p role="alert">{draftReadUnavailableLabel[locale]}</p>
      <Link prefetch={false} href={'?draft='+item.id} className="font-semibold underline">{readRetryLabel}</Link>
     </div>}
     {canUseAdminTools&&<Link prefetch={false} href={eventManagementPath('administration',item.id)} data-qa-control="office-event-row" data-office-event-state={item.status==='archived'?'archived':'active'} className="inline-block text-xs font-semibold text-violet-400">{({nl:"Evenement beheren",fr:"Gérer l’événement",en:"Manage event",de:"Veranstaltung verwalten"} as const)[locale]}</Link>}
    </li>)}</ul>:confirmedEventRows!==null&&!draftReadUnavailable?<p className="mt-3 text-sm text-muted-foreground">{({nl:"Geen evenementen gevonden.",fr:"Aucun événement.",en:"No events found.",de:"Keine Veranstaltungen gefunden."} as const)[locale]}</p>:null}
  </section>}
  {slug==="notifications"&&<section id="administration-notifications" className="scroll-mt-24 rounded-2xl border bg-card p-5">
   <div className="flex flex-wrap items-center justify-between gap-3"><h2 className="text-lg font-semibold">{({nl:"Mijn meldingen",fr:"Mes notifications",en:"My notifications",de:"Meine Benachrichtigungen"} as const)[locale]}</h2>{!notificationRows?.error&&!unreadNotificationCount?.error&&(unreadNotificationCount?.count??0)>0&&<NotificationWriteForm action={markAllAdministrationNotificationsRead} locale={locale}><button type="submit" className="rounded-lg border px-3 py-2 text-sm font-medium">{({nl:"Alle meldingen als gelezen markeren (ook andere pagina’s)",fr:"Marquer toutes les notifications comme lues (toutes les pages)",en:"Mark all notifications as read (all pages)",de:"Alle Benachrichtigungen als gelesen markieren (alle Seiten)"} as const)[locale]}</button></NotificationWriteForm>}{!notificationRows?.error&&visibleNotifications.length>0&&<NotificationDismissButton action={markAllAdministrationNotificationsRead} locale={locale}/>}</div>
   {notificationRows?.error?<p role="alert" className="mt-3 text-sm text-muted-foreground">{({nl:"Meldingen konden niet worden geladen.",fr:"Impossible de charger les notifications.",en:"Unable to load notifications.",de:"Benachrichtigungen konnten nicht geladen werden."} as const)[locale]}</p>:visibleNotifications.length?<ul className="mt-3 divide-y">{visibleNotifications.map(item=><li key={item.id} className="flex flex-wrap items-center justify-between gap-3 py-3 text-sm"><div className="min-w-0"><span className="font-medium">{item.kind}</span>{administrationNotificationHref(item.link)&&<Link prefetch={false} href={administrationNotificationHref(item.link)!} className="ml-3 inline-flex rounded-lg border px-3 py-2 text-xs text-violet-400">{({nl:"Openen",fr:"Ouvrir",en:"Open",de:"Öffnen"} as const)[locale]}</Link>}</div><div className="flex items-center gap-3"><span className="text-xs text-muted-foreground">{item.read_at?({nl:"Gelezen",fr:"Lu",en:"Read",de:"Gelesen"} as const)[locale]:({nl:"Ongelezen",fr:"Non lu",en:"Unread",de:"Ungelesen"} as const)[locale]}</span>{!item.read_at&&<form action={markAdministrationNotificationRead}><input type="hidden" name="notification_id" value={item.id}/><button type="submit" className="rounded-lg border px-3 py-2 text-xs font-medium">{({nl:"Markeer gelezen",fr:"Marquer comme lu",en:"Mark read",de:"Als gelesen markieren"} as const)[locale]}</button></form>}</div></li>)}</ul>:<p className="mt-3 text-sm text-muted-foreground">{({nl:"Geen meldingen gevonden.",fr:"Aucune notification.",en:"No notifications found.",de:"Keine Benachrichtigungen gefunden."} as const)[locale]}</p>}
   {!notificationRows?.error&&(notificationPageNumber>1||notificationHasNext)&&<nav aria-label={({nl:"Meldingspagina’s",fr:"Pages des notifications",en:"Notification pages",de:"Benachrichtigungsseiten"} as const)[locale]} className="mt-4 flex items-center justify-between gap-3"><span className="text-sm">{({nl:"Pagina",fr:"Page",en:"Page",de:"Seite"} as const)[locale]} {notificationPageNumber}</span><div className="flex gap-2">{notificationPageNumber>1&&<Link prefetch={false} href={`/portals/administration/modules/notifications?notificationPage=${notificationPageNumber-1}`} className="rounded-lg border px-3 py-2 text-sm">{({nl:"Vorige",fr:"Précédent",en:"Previous",de:"Zurück"} as const)[locale]}</Link>}{notificationHasNext&&<Link prefetch={false} href={`/portals/administration/modules/notifications?notificationPage=${notificationPageNumber+1}`} className="rounded-lg border px-3 py-2 text-sm">{({nl:"Volgende",fr:"Suivant",en:"Next",de:"Weiter"} as const)[locale]}</Link>}</div></nav>}
   <p className="mt-4 text-xs text-muted-foreground">{({nl:"Meldingen zijn hierboven zichtbaar. Open een melding via de bijbehorende veilige doelpagina.",fr:"Les notifications sont affichées ci-dessus. Ouvrez leur destination autorisée.",en:"Notifications are listed above. Open their authorized destination when available.",de:"Benachrichtigungen stehen oben. Öffnen Sie bei Bedarf das zulässige Ziel."} as const)[locale]}</p>
  </section>}
  {slug==="artists"&&<section className="rounded-2xl border bg-card p-5">
   <Link prefetch={false} href={(adminTool?adminArtistRegisterPath:"/portals/administration/modules/artists")+"/new"} className="mb-3 inline-flex rounded-xl bg-violet-600 px-4 py-2 text-sm font-semibold text-white">{({nl:"DJ-boeking toevoegen",fr:"Ajouter une réservation DJ",en:"Add DJ booking",de:"DJ-Buchung hinzufügen"} as const)[locale]}</Link>
   <div data-artist-follow-up-register className="mb-5 rounded-xl border p-4">
    <h3 className="font-semibold">{({nl:"Openstaande DJ-opvolgingen",fr:"Suivis DJ en attente",en:"Pending DJ follow-ups",de:"Offene DJ-Nachverfolgungen"} as const)[locale]}</h3>
    {artistFollowUps===null?null
    :artistFollowUps?.length?<ul className="mt-3 divide-y">{artistFollowUps.slice(0,artistPageSize.followUpPage).map(item=>{
     const overdue=!!item.follow_up_at&&new Date(item.follow_up_at).getTime()<artistNow
     const detailHref=adminTool?adminArtistDetail(item.event_id,item.id,"booking"):`/portals/administration/modules/artists/${item.id}`
     return <li key={item.id} className="flex flex-wrap items-center justify-between gap-3 py-2 text-sm">
      {detailHref?<Link prefetch={false} href={detailHref} className="font-medium text-violet-400 hover:underline">{item.artist_name}</Link>:<span className="font-medium">{item.artist_name}</span>}
      <span className={overdue?"font-semibold text-red-500":"text-muted-foreground"}>{overdue?({nl:"Achterstallig",fr:"En retard",en:"Overdue",de:"Überfällig"} as const)[locale]:({nl:"Gepland",fr:"Planifié",en:"Scheduled",de:"Geplant"} as const)[locale]} · {item.follow_up_at?new Intl.DateTimeFormat(({nl:"nl-BE",fr:"fr-BE",en:"en-GB",de:"de-DE"} as const)[locale],{dateStyle:"medium",timeStyle:"short",timeZone:"Europe/Brussels"}).format(new Date(item.follow_up_at)):"—"}</span>
     </li>
    })}</ul>:<p className="mt-2 text-sm text-muted-foreground">{({nl:"Geen openstaande opvolgingen.",fr:"Aucun suivi en attente.",en:"No pending follow-ups.",de:"Keine offenen Nachverfolgungen."} as const)[locale]}</p>}
    <ArtistRegisterNavigation kind="followUpPage" locale={locale} page={artistPages.followUpPage} received={artistFollowUps?.length??null} href={page=>artistRegisterHref('followUpPage',page)}/>
   </div>
   <div data-artist-booking-register>
   <h2 className="text-lg font-semibold">{({nl:"DJ-boekingsregister",fr:"Registre des réservations DJ",en:"DJ booking register",de:"DJ-Buchungsregister"} as const)[locale]}</h2>
   {artistBookings===null?null
   :artistBookings?.length?<ul className="mt-3 divide-y">{artistBookings.slice(0,artistPageSize.bookingPage).map(booking=>{const href=adminTool?adminArtistDetail(booking.event_id,booking.id,"booking"):`/portals/administration/modules/artists/${booking.id}`;return <li key={booking.id} className="flex flex-wrap items-center justify-between gap-3 py-3 text-sm"><div>{href?<Link prefetch={false} href={href} className="font-semibold text-violet-400 hover:underline">{booking.artist_name}</Link>:<span className="font-semibold">{booking.artist_name}</span>}<p className="text-muted-foreground">{booking.performance_at?new Intl.DateTimeFormat(({nl:"nl-BE",fr:"fr-BE",en:"en-GB",de:"de-DE"} as const)[locale],{dateStyle:"medium",timeStyle:"short",timeZone:"Europe/Brussels"}).format(new Date(booking.performance_at)):"—"}</p></div><span className="rounded-full border px-3 py-1 text-xs">{({enquiry:({nl:"Aanvraag",fr:"Demande",en:"Enquiry",de:"Anfrage"} as const)[locale],negotiating:({nl:"Onderhandeling",fr:"Négociation",en:"Negotiating",de:"Verhandlung"} as const)[locale],confirmed:({nl:"Bevestigd",fr:"Confirmé",en:"Confirmed",de:"Bestätigt"} as const)[locale],cancelled:({nl:"Geannuleerd",fr:"Annulé",en:"Cancelled",de:"Storniert"} as const)[locale]} as Record<string,string>)[booking.status]??booking.status}</span></li>})}</ul>
   :<p className="mt-3 text-sm text-muted-foreground">{({nl:"Nog geen DJ-boekingen geregistreerd.",fr:"Aucune réservation DJ enregistrée.",en:"No DJ bookings registered yet.",de:"Noch keine DJ-Buchungen erfasst."} as const)[locale]}</p>}
   <ArtistRegisterNavigation kind="bookingPage" locale={locale} page={artistPages.bookingPage} received={artistBookings?.length??null} href={page=>artistRegisterHref('bookingPage',page)}/>
   </div>
  </section>}
  {slug==="artists"&&<section className="rounded-2xl border bg-card p-5">
   <h2 className="text-lg font-semibold">{({nl:"DJ-bookings voorbereiden",fr:"Préparer les réservations DJ",en:"Prepare DJ bookings",de:"DJ-Buchungen vorbereiten"} as const)[locale]}</h2>
   <p className="mt-2 text-sm text-muted-foreground">{({nl:"Leg eerst de artiest of het agentschap vast als contact. Gebruik de evenementenplanning om de datum te controleren. Boekingen en bevestigingsmails worden hier nog niet automatisch aangemaakt.",fr:"Enregistrez d'abord l'artiste ou l'agence comme contact. Vérifiez la date dans les événements. Les réservations et confirmations automatiques ne sont pas encore disponibles.",en:"Register the artist or agency as a contact first, then check the event date. Booking records and confirmation emails are not yet created automatically.",de:"Erfassen Sie zuerst Künstler oder Agentur als Kontakt und prüfen Sie das Veranstaltungsdatum. Buchungen und Bestätigungen werden noch nicht automatisch erstellt."} as const)[locale]}</p>
   <div className="mt-4 flex flex-wrap gap-3">
    <Link prefetch={false} href={adminTool?"/admin/management/counterparties":"/portals/administration/counterparties"} className="rounded-lg border px-4 py-2 text-sm font-semibold hover:border-violet-400">{({nl:"Contacten openen",fr:"Ouvrir les contacts",en:"Open contacts",de:"Kontakte öffnen"} as const)[locale]}</Link>
    <Link prefetch={false} href={adminTool?"/events":"/portals/administration/modules/events"} className="rounded-lg border px-4 py-2 text-sm font-semibold hover:border-violet-400">{({nl:"Evenementen openen",fr:"Ouvrir les événements",en:"Open events",de:"Veranstaltungen öffnen"} as const)[locale]}</Link>
   </div>
  </section>}
  {slug==="marketing"&&<section className="rounded-2xl border bg-card p-5">
   <h2 className="text-lg font-semibold">{({nl:"Promotiebeheer",fr:"Gestion de la promotion",en:"Promotion management",de:"Promotion verwalten"} as const)[locale]}</h2>
   <p className="mt-2 text-sm text-muted-foreground">{({nl:"Beheer promotietaken hier. Strikes en blokkeringen worden afzonderlijk beheerd.",fr:"Gérez les tâches promotionnelles ici. Les avertissements et blocages sont gérés séparément.",en:"Manage promotion tasks here. Strikes and restrictions are managed separately.",de:"Promotionsaufgaben werden hier verwaltet. Verwarnungen und Sperren werden separat verwaltet."} as const)[locale]}</p>
   <div className="mt-4 flex flex-wrap gap-3">
    <Link prefetch={false} href={adminTool?"/admin/management/promotion-tasks":"/portals/administration/promotion-tasks"} className="rounded-lg border px-4 py-2 text-sm font-semibold hover:border-violet-400">{({nl:"Promotietaken",fr:"Tâches promotionnelles",en:"Promotion tasks",de:"Promotionsaufgaben"} as const)[locale]}</Link>
    {(current.realIsAdmin||current.isOwner)&&<Link prefetch={false} href={adminTool?"/admin/management/promotion-discipline":"/portals/administration/promotion-discipline"} className="rounded-lg border px-4 py-2 text-sm font-semibold hover:border-violet-400">{({nl:"Strikes en blokkeringen",fr:"Avertissements et blocages",en:"Strikes and restrictions",de:"Verwarnungen und Sperren"} as const)[locale]}</Link>}
   </div>
  </section>}
  {inventoryScopeUnavailable&&!olderEventUnavailable&&<p role="status" data-inventory-scope-unavailable="true" className="rounded-xl border p-4 text-sm">
   {({nl:"Dit evenement is niet beschikbaar. Kies een ander evenement of open alle materialen.",fr:"Cet événement n’est pas disponible. Choisissez un autre événement ou ouvrez tous les articles.",en:"This event is unavailable. Choose another event or open all items.",de:"Diese Veranstaltung ist nicht verfügbar. Wähle eine andere Veranstaltung oder öffne alle Artikel."} as const)[locale]}
  </p>}
  {slug==="inventory"&&<section className="rounded-2xl border bg-card p-5" data-no-translate>
   <h2 className="text-lg font-semibold">{({nl:"Filter op evenement",fr:"Filtrer par événement",en:"Filter by event",de:"Nach Veranstaltung filtern"} as const)[locale]}</h2>
   {(inventoryFilterEvents===null||olderEventUnavailable)&&<EventChoiceReadFailure locale={locale}/>}
   {useInventoryPicker&&inventoryPickerEvents&&<form method="get" action={inventoryPath} data-inventory-event-picker className="mt-3 flex flex-wrap items-end gap-3">
    <label className="grid flex-1 gap-1 text-sm">{inventoryPickerCopy[0]}
     <select name="event" defaultValue={selectedEvent??""} required className="rounded-lg border bg-background p-2">
      <option value="" disabled>{inventoryPickerCopy[0]}</option>
      {inventoryPickerEvents.map(event=><option key={event.id} value={event.id}>{event.name}</option>)}
     </select>
    </label>
    <button className="rounded-lg border px-3 py-2 text-sm font-semibold">{inventoryPickerCopy[1]}</button>
   </form>}
   <div className="mt-3 flex flex-wrap gap-2">
    <Link prefetch={false} href={inventoryPath} aria-current={!selectedEvent&&!inventoryScopeUnavailable?"page":undefined} className={`rounded-lg border px-3 py-2 text-sm ${!selectedEvent&&!inventoryScopeUnavailable?"border-violet-500 font-semibold":"hover:border-violet-400"}`}>{({nl:"Alle evenementen",fr:"Tous les événements",en:"All events",de:"Alle Veranstaltungen"} as const)[locale]}</Link>
    {inventoryEventChoices.map(event=><Link prefetch={false} key={event.id} href={`${inventoryPath}?event=${encodeURIComponent(event.id)}`} aria-current={selectedEvent===event.id?"page":undefined} className={`rounded-lg border px-3 py-2 text-sm ${selectedEvent===event.id?"border-violet-500 font-semibold":"hover:border-violet-400"}`}>{event.name}</Link>)}
   </div>
  </section>}
  {slug==="inventory"&&!inventoryScopeUnavailable&&!inventorySummary&&confirmedInventoryRows!==null&&<div data-inventory-summary-unavailable data-no-translate className="space-y-2 rounded-xl border p-3 text-sm text-muted-foreground"><p role="status">{({nl:"Afwijkingstotalen zijn tijdelijk niet beschikbaar. De materialenlijst blijft bruikbaar.",fr:"Les totaux des écarts sont temporairement indisponibles. La liste reste accessible.",en:"Discrepancy totals are temporarily unavailable. The item list remains available.",de:"Abweichungssummen sind vorübergehend nicht verfügbar. Die Artikelliste bleibt verfügbar."} as const)[locale]}</p><a href="" className="font-semibold underline">{({nl:"Opnieuw proberen",fr:"Réessayer",en:"Try again",de:"Erneut versuchen"} as const)[locale]}</a></div>}
  {slug==="inventory"&&!!inventorySummary?.groups.length&&<section className="rounded-2xl border bg-card p-5">
   <h2 className="text-lg font-semibold">{({nl:"Afwijkingen per evenement",fr:"Écarts par événement",en:"Discrepancies by event",de:"Abweichungen pro Veranstaltung"} as const)[locale]}</h2>
   <div className="mt-3 space-y-2">{inventorySummary.groups.map(group=><div key={group.eventId??"__unassigned__"} className="flex flex-wrap items-center justify-between gap-2 rounded-lg border p-3 text-sm">
    <span className="font-medium">{group.eventId===null?({nl:"Niet aan evenement gekoppeld",fr:"Sans événement associé",en:"Not linked to an event",de:"Keiner Veranstaltung zugeordnet"} as const)[locale]:group.eventName??({nl:"Onbekend evenement",fr:"Événement inconnu",en:"Unknown event",de:"Unbekannte Veranstaltung"} as const)[locale]}</span>
    <span className="text-xs text-muted-foreground">{({nl:"Materialen",fr:"Articles",en:"Items",de:"Artikel"} as const)[locale]}: {group.items} · {({nl:"Ontbreekt",fr:"Manquant",en:"Missing",de:"Fehlt"} as const)[locale]}: {group.missing} · {({nl:"Beschadigd",fr:"Endommagé",en:"Damaged",de:"Beschädigt"} as const)[locale]}: {group.damaged}</span>
   </div>)}</div>
  </section>}
  {liveRecords&&<section id="administration-live-records" className="scroll-mt-24 rounded-2xl border bg-card p-5">
   <h2 className="text-lg font-semibold">{({nl:"Actuele gegevens",fr:"Données actuelles",en:"Live records",de:"Aktuelle Daten"} as const)[locale]}</h2>
   {inventoryEventLabelsUnavailable&&<a data-inventory-event-labels-retry data-no-translate className="inline-block text-sm font-semibold underline" href="">{readRetryLabel}</a>}
   {confirmedInventoryRows===null?<div className="mt-3 space-y-2 text-sm text-muted-foreground" data-no-translate data-inventory-records-unavailable>
    <p role="alert">{ui[locale].notAvailable}</p><a href="" className="font-semibold underline">{({nl:"Opnieuw proberen",fr:"Réessayer",en:"Try again",de:"Erneut versuchen"} as const)[locale]}</a>
   </div>
    :!confirmedInventoryRows.length?<p className="mt-3 text-sm text-muted-foreground">{({nl:"Geen records gevonden.",fr:"Aucun enregistrement trouvé.",en:"No records found.",de:"Keine Einträge gefunden."} as const)[locale]}</p>
    :<div className="mt-3 space-y-2">{visibleInventoryRows.map((record,index)=><div key={String(record.id??index)} className="flex items-center justify-between gap-3 rounded-lg border p-3 text-sm"><span className="min-w-0 truncate font-medium">{String(record.name ?? record.id)}{slug==="inventory"&&"event_id" in record&&record.event_id&&<span className="block text-xs font-normal text-muted-foreground">{({nl:"Evenement",fr:"Événement",en:"Event",de:"Veranstaltung"} as const)[locale]}: {inventoryEventNames.get(record.event_id)??(inventoryLabels===null?({nl:"Evenementgegevens niet beschikbaar",fr:"Données événement indisponibles",en:"Event details unavailable",de:"Veranstaltungsdaten nicht verfügbar"} as const)[locale]:({nl:"Onbekend evenement",fr:"Événement inconnu",en:"Unknown event",de:"Unbekannte Veranstaltung"} as const)[locale])}</span>}</span><span className="shrink-0 text-xs text-muted-foreground">{slug==="inventory" ? `${({nl:"Ontbreekt",fr:"Manquant",en:"Missing",de:"Fehlt"} as const)[locale]}: ${"missing_quantity" in record ? record.missing_quantity ?? 0 : 0} · ${({nl:"Beschadigd",fr:"Endommagé",en:"Damaged",de:"Beschädigt"} as const)[locale]}: ${"damaged_quantity" in record ? record.damaged_quantity ?? 0 : 0}` : String("status" in record ? record.status ?? "—" : "—")}</span></div>)}</div>}
  </section>}
  {slug==="inventory"&&confirmedInventoryRows!==null&&<nav data-no-translate aria-label={({nl:"Inventarispagina's",fr:"Pages d’inventaire",en:"Inventory pages",de:"Inventarseiten"} as const)[locale]} className="flex flex-wrap items-center justify-between gap-3 rounded-xl border p-3 text-sm">
   <span>{({nl:"Pagina",fr:"Page",en:"Page",de:"Seite"} as const)[locale]} {inventoryPage}{inventorySummary?` · ${inventorySummary.totalItems} ${({nl:"materialen",fr:"articles",en:"items",de:"Artikel"} as const)[locale]}`:""}</span>
   <div className="flex gap-2">
    {inventoryPage>1&&<Link prefetch={false} className="rounded-lg border px-3 py-2" href={`${inventoryPath}?page=${previousInventoryPage}${selectedEvent?`&event=${encodeURIComponent(selectedEvent)}`:""}`}>{({nl:"Vorige",fr:"Précédente",en:"Previous",de:"Zurück"} as const)[locale]}</Link>}
    {confirmedInventoryRows.length>inventoryPageSize&&<Link prefetch={false} className="rounded-lg border px-3 py-2" href={`${inventoryPath}?page=${inventoryPage+1}${selectedEvent?`&event=${encodeURIComponent(selectedEvent)}`:""}`}>{({nl:"Volgende",fr:"Suivante",en:"Next",de:"Weiter"} as const)[locale]}</Link>}
   </div>
  </nav>}
 </main>
}
