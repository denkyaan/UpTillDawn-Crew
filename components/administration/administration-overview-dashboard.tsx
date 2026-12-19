"use client"

import {confirmOverviewEvents,confirmOverviewAutomations,confirmOverviewLabels} from "@/lib/administration/overview-list-observation"
import {browserTimeoutSignal} from '@/lib/browser-timeout-signal'
import {withRequestDeadline} from '@/lib/request-deadline'
import Link from "next/link"
import {Suspense,useEffect,useMemo,useState} from "react"
import {readOverviewProgressively} from "@/lib/administration/overview-reads"
import {AdministrationSubtabStatus} from "@/components/administration/administration-subtab-status"
import {ChevronRight} from "lucide-react"
import type {SupabaseClient} from "@supabase/supabase-js"
import { createClient } from "@/lib/supabase/crew-client"
import type { SupportedUiLocale } from "@/lib/locale-preferences"

const copy={
 nl:{title:"Administratief werkcentrum",intro:"Actuele dossiers, aankomende evenementen en openstaande acties. Iedere functie heeft één vaste beheerpagina.",hours:"Werkstaten voor controle",stock:"Inventarisafwijkingen",contracts:"Lopende DJ-contracten",finance:"Financiële opvolging",rosters:"Roosters ter goedkeuring",notices:"Ongelezen meldingen",events:"Aankomende evenementen",recentHours:"Werkstaten die behandeling vragen",stockIssues:"Ontbrekend of beschadigd materiaal",contractCases:"Contracten en DJ-opvolging",financialCases:"Financiële dossiers",nextEvents:"Evenementenplanning",noHours:"Geen ingediende werkstaten.",noStock:"Geen afwijkingen geregistreerd.",noContracts:"Geen openstaande contractdossiers.",noFinance:"Geen financiële dossiers in opvolging.",noEvents:"Geen aankomende evenementen.",error:"De gegevens zijn tijdelijk niet beschikbaar.",submitted:"Ingediend",missing:"Ontbrekend",damaged:"Beschadigd",event:"Evenement",staff:"Medewerker",open:"Openen",manageHours:"Werkstaten beheren",manageStock:"Inventaris beheren",manageFinance:"Facturen beheren",manageEvents:"Evenementen beheren",manageContracts:"Contracten beheren",createContract:"Nieuw contract",createEvent:"Nieuw evenement"},
 fr:{title:"Centre de travail administratif",intro:"Dossiers en cours, événements à venir et actions prioritaires. Chaque fonction possède une page de gestion dédiée.",hours:"Heures à vérifier",stock:"Écarts de stock",contracts:"Contrats DJ en cours",finance:"Suivi financier",rosters:"Plannings à valider",notices:"Notifications non lues",events:"Événements à venir",recentHours:"Feuilles à traiter",stockIssues:"Matériel manquant ou endommagé",contractCases:"Contrats et suivi DJ",financialCases:"Dossiers financiers",nextEvents:"Calendrier des événements",noHours:"Aucune feuille soumise.",noStock:"Aucun écart signalé.",noContracts:"Aucun contrat en cours.",noFinance:"Aucun dossier financier à suivre.",noEvents:"Aucun événement à venir.",error:"Données temporairement indisponibles.",submitted:"Soumis",missing:"Manquant",damaged:"Endommagé",event:"Événement",staff:"Membre",open:"Ouvrir",manageHours:"Gérer les heures",manageStock:"Gérer l'inventaire",manageFinance:"Gérer les factures",manageEvents:"Gérer les événements",manageContracts:"Gérer les contrats",createContract:"Nouveau contrat",createEvent:"Nouvel événement"},
 en:{title:"Administration work center",intro:"Active cases, upcoming events and priority actions. Each function has one dedicated management page.",hours:"Timesheets for review",stock:"Inventory discrepancies",contracts:"Open DJ contracts",finance:"Financial follow-up",rosters:"Rosters awaiting approval",notices:"Unread notifications",events:"Upcoming events",recentHours:"Submitted timesheets",stockIssues:"Missing or damaged inventory",contractCases:"Contracts and DJ follow-ups",financialCases:"Financial cases",nextEvents:"Event schedule",noHours:"No timesheets pending review.",noStock:"No inventory issues recorded.",noContracts:"No open contract cases.",noFinance:"No financial cases pending.",noEvents:"No upcoming events.",error:"Data is temporarily unavailable.",submitted:"Submitted",missing:"Missing",damaged:"Damaged",event:"Event",staff:"Staff member",open:"Open",manageHours:"Manage timesheets",manageStock:"Manage inventory",manageFinance:"Manage invoices",manageEvents:"Manage events",manageContracts:"Manage contracts",createContract:"New contract",createEvent:"New event"},
 de:{title:"Verwaltungsarbeitsplatz",intro:"Aktive Vorgänge, kommende Veranstaltungen und vorrangige Aufgaben. Jede Funktion hat eine feste Verwaltungsseite.",hours:"Stunden zur Prüfung",stock:"Inventarabweichungen",contracts:"Offene DJ-Verträge",finance:"Finanzielle Nachverfolgung",rosters:"Dienstpläne zur Freigabe",notices:"Ungelesene Meldungen",events:"Kommende Veranstaltungen",recentHours:"Eingereichte Stundenzettel",stockIssues:"Fehlende oder beschädigte Artikel",contractCases:"Verträge und DJ-Nachverfolgung",financialCases:"Finanzvorgänge",nextEvents:"Veranstaltungsplanung",noHours:"Keine eingereichten Stundenzettel.",noStock:"Keine Bestandsabweichungen.",noContracts:"Keine offenen Vertragsakten.",noFinance:"Keine offenen Finanzvorgänge.",noEvents:"Keine kommenden Veranstaltungen.",error:"Daten derzeit nicht verfügbar.",submitted:"Eingereicht",missing:"Fehlend",damaged:"Beschädigt",event:"Veranstaltung",staff:"Mitarbeiter",open:"Öffnen",manageHours:"Stunden verwalten",manageStock:"Inventar verwalten",manageFinance:"Rechnungen verwalten",manageEvents:"Veranstaltungen verwalten",manageContracts:"Verträge verwalten",createContract:"Neuer Vertrag",createEvent:"Neue Veranstaltung"},
} as const

const overviewUnavailable={data:null,count:null,error:true} as const
function boundedOverviewRead<T>(request:PromiseLike<T>,signal:AbortSignal,deadline:Promise<typeof overviewUnavailable>):PromiseLike<T|typeof overviewUnavailable>{
 return {then(resolve,reject){
  const read=signal.aborted?Promise.resolve(overviewUnavailable):Promise.race([
   Promise.resolve(request).catch(()=>overviewUnavailable),deadline,
  ])
  return read.then(resolve,reject)
 }}
}

function overviewQueries(db:ReturnType<typeof createClient>,currentUserId:string,signal:AbortSignal,deadline:Promise<typeof overviewUnavailable>){
 const now=new Date().toISOString()
 const read=<T,>(query:PromiseLike<T>)=>boundedOverviewRead(query,signal,deadline)
 return {
  hours:read(db.from("timesheets").select("id,event_id,user_id,submitted_at",{count:"exact"}).eq("status","submitted").order("submitted_at",{ascending:false}).limit(5).retry(false).abortSignal(signal)),
  inventory:read(db.from("inventory_items").select("id,name,missing_quantity,damaged_quantity",{count:"exact"}).or("missing_quantity.gt.0,damaged_quantity.gt.0").order("name").limit(5).retry(false).abortSignal(signal)),
  contracts:read(db.from("admin_artist_bookings").select("id,artist_name,status,follow_up_at",{count:"exact"}).in("status",["enquiry","negotiating"]).order("created_at",{ascending:false}).limit(5).retry(false).abortSignal(signal)),
  financial:read(db.from("admin_financial_documents").select("id,kind,status,document_number,gross_amount,currency",{count:"exact"}).in("status",["review","issued","approved"]).order("created_at",{ascending:false}).limit(5).retry(false).abortSignal(signal)),
  rosters:read(db.from("admin_roster_proposals").select("id,status",{count:"exact"}).eq("status","submitted").limit(1).retry(false).abortSignal(signal)),
  notifications:read(db.from("crew_notifications").select("id",{count:"exact",head:true}).eq("user_id",currentUserId??"00000000-0000-0000-0000-000000000000").is("read_at",null).retry(false).abortSignal(signal)),
  events:read(db.from("events").select("id,name,start_at,status").neq("status","archived").gte("end_at",now).order("start_at").limit(5).retry(false).abortSignal(signal)),
  draftDocuments:read(db.from("admin_financial_documents").select("id",{count:"exact",head:true}).eq("status","draft").retry(false).abortSignal(signal)),
  automationRuns:read((db as unknown as SupabaseClient).from("admin_automation_runs").select("completed_at,error_code,delivered").order("completed_at",{ascending:false}).limit(1).retry(false).abortSignal(signal))
 }
}
type OverviewSnapshot={[K in keyof ReturnType<typeof overviewQueries>]:Awaited<ReturnType<typeof overviewQueries>[K]>}
type OverviewKey=keyof OverviewSnapshot
type OverviewProgress={snapshot:OverviewSnapshot;pending:ReadonlySet<OverviewKey>}
const priorityReads={timesheets:"hours",finance:"financial",automations:"automationRuns",rosters:"rosters",
 contracts:"contracts",inventory:"inventory",notifications:"notifications"} as const satisfies Record<string,OverviewKey>

/** Each read remains scoped to the signed-in user's existing Administration rights. */
async function loadOverviewData(db:ReturnType<typeof createClient>,currentUserId:string,publish:(progress:OverviewProgress)=>void,parent:AbortSignal){
 const scope=new AbortController(),signal=scope.signal
 const cancel=()=>scope.abort(parent.reason)
 const timer=setTimeout(()=>scope.abort(new DOMException('Overview deadline expired','TimeoutError')),12_000)
 if(parent.aborted)cancel()
 else parent.addEventListener("abort",cancel,{once:true})
 let expire:()=>void=()=>{}
 const deadline=new Promise<typeof overviewUnavailable>(resolve=>{
  expire=()=>resolve(overviewUnavailable)
  if(signal.aborted)expire()
  else signal.addEventListener("abort",expire,{once:true})
 })
 try{
  const snapshot=await readOverviewProgressively(overviewQueries(db,currentUserId,signal,deadline),3,(settled,pending)=>{
   // A slow count must not hide the cards that already have a result. Failed
   // and still-pending reads never contribute zero to a combined count.
   if(signal.aborted||!Object.values(settled).some(result=>!result.error))return
   publish({snapshot:{
    hours:settled.hours??overviewUnavailable,inventory:settled.inventory??overviewUnavailable,
    contracts:settled.contracts??overviewUnavailable,financial:settled.financial??overviewUnavailable,
    rosters:settled.rosters??overviewUnavailable,notifications:settled.notifications??overviewUnavailable,
    events:settled.events??overviewUnavailable,draftDocuments:settled.draftDocuments??overviewUnavailable,
    automationRuns:settled.automationRuns??overviewUnavailable,
   },pending})
  })
  return Object.values(snapshot).some(result=>!result.error)?snapshot:null
 }finally{
  clearTimeout(timer)
  parent.removeEventListener("abort",cancel)
  signal.removeEventListener("abort",expire)
 }
}

function readOverviewLabels(db:ReturnType<typeof createClient>,ids:string[],signal:AbortSignal){
 return db.rpc("upt_administration_timesheet_labels",{p_timesheet_ids:ids}).retry(false).abortSignal(signal)
}
type OverviewLabels=Awaited<ReturnType<typeof readOverviewLabels>>|typeof overviewUnavailable|null

const retryCopy={
 nl:["Opnieuw laden","Statussen opnieuw laden…"],
 fr:["Recharger","Rechargement des statuts…"],
 en:["Reload","Reloading statuses…"],
 de:["Neu laden","Status wird neu geladen…"],
} as const
const countUnavailable=({count,error}:{count:number|null;error:unknown})=>
 Boolean(error)||count===null||!Number.isSafeInteger(count)||count<0

export function AdministrationOverviewDashboard({locale,currentUserId,admin}:{locale:SupportedUiLocale;currentUserId:string;admin:boolean}){
 const db=useMemo(()=>createClient(),[])
 const [snapshot,setSnapshot]=useState<Awaited<ReturnType<typeof loadOverviewData>>|null>(null)
 const [partial,setPartial]=useState<OverviewProgress|null>(null)
 const [loadFailed,setLoadFailed]=useState(false)
 const [labels,setLabels]=useState<OverviewLabels>(null)
 const [attempt,setAttempt]=useState(0)
 const [refreshing,setRefreshing]=useState(false)
 const [retryLabel,refreshLabel]=retryCopy[locale]
 const statusLoading=({nl:"Actuele statussen laden…",fr:"Chargement des statuts…",en:"Loading live statuses…",de:"Live-Status werden geladen…"} as const)[locale]
 const reload=()=>{setRefreshing(true);setLoadFailed(false);setAttempt(value=>value+1)}
 const retryButton=<button type="button" className="rounded-lg border px-3 py-2 text-sm" disabled={refreshing} onClick={reload}>{retryLabel}</button>
 useEffect(()=>{
  let active=true,settled=false
  const viewRequest=new AbortController()
  // The PostgREST abort signal alone is not a guaranteed UI deadline when
  // Supabase Auth or the network stalls. Settle into a truthful unavailable
  // state rather than displaying the skeleton forever.
  const stop=browserTimeoutSignal(16_000)
  const hardStop=new Promise<null>(resolve=>{
   stop.addEventListener("abort",()=>resolve(null),{once:true})
  })
  void Promise.race([loadOverviewData(db,currentUserId,progress=>{if(active&&!settled)setPartial(progress)},viewRequest.signal).catch(()=>null),hardStop]).then(result=>{
   if(!active)return
   settled=true
   setPartial(null)
   setLabels(null)
   if(result){
    setSnapshot(result);setLoadFailed(false)
    // Current counts and links do not depend on these secondary display names.
    const ids=result.hours.error?[]:(result.hours.data??[]).map(row=>row.id)
    if(ids.length)void withRequestDeadline(6000,signal=>readOverviewLabels(db,ids,signal),viewRequest.signal)
     .then(labels=>{if(active)setLabels(labels)},()=>{if(active)setLabels(overviewUnavailable)})
   }else {setSnapshot(null);setLoadFailed(true)}
   setRefreshing(false)
  })
  return()=>{active=false;viewRequest.abort()}
 },[db,currentUserId,attempt])
 // Even during a slow RLS read, give users their existing seven real workflow
 // destinations. Never invent zero counts or claim fresh data while loading.
 const visibleSnapshot=partial?.snapshot??snapshot
 const pending=partial?.pending
 if(!visibleSnapshot){
  const t=copy[locale]
  const fallback=[
   {id:"timesheets",href:"/portals/administration/timesheets",label:t.hours},
   {id:"rosters",href:"/portals/administration/rosters",label:t.rosters},
   {id:"contracts",href:"/portals/administration/modules/contracts",label:t.contracts},
   {id:"finance",href:"/portals/administration/finance",label:t.finance},
   {id:"inventory",href:"/portals/administration/modules/inventory",label:t.stock},
   {id:"notifications",href:"/portals/administration/modules/notifications",label:t.notices},
   {id:"automations",href:"/portals/administration/modules/automations",
    label:({nl:"Automatische controles",fr:"Contrôles automatiques",en:"Automated checks",de:"Automatische Prüfungen"} as const)[locale]},
  ]
  return <main data-administration-overview-loading="true" className="mx-auto w-full max-w-6xl space-y-5 p-4 pb-28 sm:p-6">
   <header className="space-y-1"><h1 className="text-2xl font-bold">{t.title}</h1><p className="text-sm text-muted-foreground">{t.intro}</p></header>
   <p role="status" className="text-sm text-muted-foreground">{loadFailed?t.error:
    statusLoading}</p>
   {loadFailed&&retryButton}
   <section aria-label={t.intro} className="grid gap-2 md:grid-cols-2">
    {fallback.map(item=><Link prefetch={false} key={item.id} href={item.href} data-administration-priority={item.id}
      className="flex items-center justify-between gap-3 rounded-xl border p-4">
      <span className="font-semibold">{item.label}</span><span className="text-muted-foreground">—</span>
    </Link>)}
   </section>
  </main>
 }
 const {hours,inventory,contracts,financial,rosters,notifications,events,draftDocuments,automationRuns}=visibleSnapshot
 const currentLabels=pending?null:labels
 const labelRows=currentLabels?confirmOverviewLabels(currentLabels.data,currentLabels.error):[]
 const staffNames=new Map((labelRows??[]).map(row=>[row.user_id,row.crew_name]))
 const eventNames=new Map((labelRows??[]).map(row=>[row.event_id,row.event_name]))
 const t=copy[locale]
 const dateLocale=({nl:"nl-BE",fr:"fr-BE",en:"en-GB",de:"de-DE"} as const)[locale]
 const formatDate=(date:string)=>new Intl.DateTimeFormat(dateLocale,{dateStyle:"medium",timeStyle:"short",timeZone:"Europe/Brussels"}).format(new Date(date))

 const w={
  nl:{
   title:"Administratief werkcentrum",intro:"Evenementen, personeel, financiën en opvolging in één helder overzicht.",
   events:"Evenementenplanning",eventsLink:"Planning bekijken",noEvents:"Er zijn nog geen toekomstige evenementen ingepland.",
   overview:"Operationele status",allClear:"Er zijn momenteel geen openstaande dossiers die opvolging vragen.",needsReview:"Dossiers vragen opvolging in de onderstaande werkstromen.",
   noData:"Sommige statussen konden niet worden bevestigd. Laad het overzicht opnieuw of open het onderdeel.",
   people:"Personeel & planning",money:"Financiën & contracten",operations:"Operaties & automatisering",
   timesheets:"Ingediende werkstaten",rosters:"Roosters ter goedkeuring",financial:"Financiële documenten",contracts:"DJ-contracten & boekingen",
   inventory:"Inventarisafwijkingen",notifications:"Ongelezen meldingen",automation:"Automatische controles",
   okay:"Geen openstaande dossiers",noRun:"Nog geen uitvoering geregistreerd",runOkay:"Laatste uitvoering geslaagd",
   runFailed:"Laatste uitvoering mislukt",noticesOkay:"Geen ongelezen meldingen",planningOkay:"Geen roosters ter goedkeuring",
   contractsOkay:"Geen DJ-opvolging open",hoursOkay:"Geen werkstaten ter beoordeling",stockOkay:"Geen ontbrekend of beschadigd materiaal",
   financeOkay:"Geen openstaande financiële documenten",draft:"concept(en)",inProgress:"in behandeling",
   loadError:"Status niet beschikbaar",open:"Onderdeel openen",
  },
  fr:{
   title:"Centre de travail administratif",intro:"Événements, personnel, finances et suivi en un seul aperçu clair.",
   events:"Calendrier des événements",eventsLink:"Voir la planification",noEvents:"Aucun événement futur n'est encore planifié.",
   overview:"État opérationnel",allClear:"Aucun dossier en attente de traitement pour le moment.",needsReview:"Des dossiers doivent être traités dans les sections ci-dessous.",
   noData:"Certains statuts n’ont pas pu être confirmés. Rechargez l’aperçu ou ouvrez la section concernée.",
   people:"Personnel et planification",money:"Finances et contrats",operations:"Opérations et automatisations",
   timesheets:"Feuilles de temps soumises",rosters:"Plannings à approuver",financial:"Documents financiers",contracts:"Contrats et réservations DJ",
   inventory:"Écarts d'inventaire",notifications:"Notifications non lues",automation:"Contrôles automatiques",
   okay:"Aucun dossier en attente",noRun:"Aucune exécution enregistrée",runOkay:"Dernière exécution réussie",
   runFailed:"Dernière exécution en échec",noticesOkay:"Aucune notification non lue",planningOkay:"Aucun planning à approuver",
   contractsOkay:"Aucun suivi DJ en cours",hoursOkay:"Aucune feuille de temps à vérifier",stockOkay:"Aucun matériel manquant ou endommagé",
   financeOkay:"Aucun document financier en attente",draft:"brouillon(s)",inProgress:"en cours",
   loadError:"Statut indisponible",open:"Ouvrir la section",
  },
  en:{
   title:"Administration work center",intro:"Events, crew, finances and follow-ups in one clear overview.",
   events:"Event schedule",eventsLink:"View planning",noEvents:"No upcoming events are scheduled yet.",
   overview:"Operational status",allClear:"There are currently no cases awaiting attention.",needsReview:"Items require attention in the workstreams below.",
   noData:"Some statuses could not be verified. Reload the overview or open the relevant section.",
   people:"Crew & planning",money:"Finance & contracts",operations:"Operations & automation",
   timesheets:"Submitted timesheets",rosters:"Rosters awaiting approval",financial:"Financial documents",contracts:"DJ contracts & bookings",
   inventory:"Inventory discrepancies",notifications:"Unread notifications",automation:"Automated checks",
   okay:"No outstanding items",noRun:"No run recorded yet",runOkay:"Last run succeeded",
   runFailed:"Last run failed",noticesOkay:"No unread notifications",planningOkay:"No rosters awaiting approval",
   contractsOkay:"No open DJ follow-ups",hoursOkay:"No timesheets to review",stockOkay:"No missing or damaged stock",
   financeOkay:"No outstanding financial documents",draft:"draft(s)",inProgress:"in progress",
   loadError:"Status unavailable",open:"Open section",
  },
  de:{
   title:"Verwaltungsübersicht",intro:"Veranstaltungen, Personal, Finanzen und Nachverfolgung auf einen Blick.",
   events:"Veranstaltungsplanung",eventsLink:"Planung öffnen",noEvents:"Es sind noch keine kommenden Veranstaltungen geplant.",
   overview:"Betriebsstatus",allClear:"Zurzeit sind keine Vorgänge zur Bearbeitung offen.",needsReview:"In den folgenden Bereichen müssen Vorgänge bearbeitet werden.",
   noData:"Einige Status konnten nicht bestätigt werden. Laden Sie die Übersicht neu oder öffnen Sie den betreffenden Bereich.",
   people:"Personal & Planung",money:"Finanzen & Verträge",operations:"Betrieb & Automatisierung",
   timesheets:"Eingereichte Stundenzettel",rosters:"Dienstpläne zur Genehmigung",financial:"Finanzdokumente",contracts:"DJ-Verträge & Buchungen",
   inventory:"Bestandsabweichungen",notifications:"Ungelesene Meldungen",automation:"Automatische Prüfungen",
   okay:"Keine offenen Vorgänge",noRun:"Noch keine Ausführung aufgezeichnet",runOkay:"Letzte Ausführung erfolgreich",
   runFailed:"Letzte Ausführung fehlgeschlagen",noticesOkay:"Keine ungelesenen Meldungen",planningOkay:"Keine Pläne zur Genehmigung",
   contractsOkay:"Keine offenen DJ-Nachverfolgungen",hoursOkay:"Keine Stundenzettel zur Prüfung",stockOkay:"Kein fehlender oder beschädigter Bestand",
   financeOkay:"Keine offenen Finanzdokumente",draft:"Entwurf/Entwürfe",inProgress:"in Bearbeitung",
   loadError:"Status nicht verfügbar",open:"Bereich öffnen",
  }
 }[locale]
 const confirmedEvents=confirmOverviewEvents(events.data,events.error)
 const confirmedAutomation=confirmOverviewAutomations(automationRuns.data,automationRuns.error)
 const automationRun=confirmedAutomation?.[0]??null
 const automationError=Boolean(automationRuns.error||automationRun?.error_code)
 const financialUnverified=countUnavailable(financial)||countUnavailable(draftDocuments)
 const counts=[hours,rosters,contracts,inventory,notifications]
 const financialPending=financialUnverified||financial.count===null||draftDocuments.count===null
  ?null:financial.count+draftDocuments.count
 const pendingItems=[...counts.map(entry=>countUnavailable(entry)?null:entry.count),financialPending]
 const hasDataError=Boolean(hours.error||inventory.error||contracts.error||financial.error||draftDocuments.error||rosters.error||notifications.error||confirmedEvents===null||labelRows===null||confirmedAutomation===null||counts.some(countUnavailable)||financialUnverified)
 const needsAttention=pendingItems.some(value=>(value??0)>0)||Boolean(automationRun?.error_code)
 const upcomingEvents=confirmedEvents?.slice(0,3)??[]
 const priorityItems=[
  {id:"timesheets",group:"people",label:w.timesheets,href:"/portals/administration/timesheets",count:hours.count,error:countUnavailable(hours),
   detail:hours.data?.length?(hours.data.slice(0,2).map(row=>(staffNames.get(row.user_id)||t.staff)+" · "+(eventNames.get(row.event_id)||t.event)).join("; ")):w.hoursOkay},
  {id:"rosters",group:"people",label:w.rosters,href:"/portals/administration/rosters",count:rosters.count,error:countUnavailable(rosters),detail:w.planningOkay},
  {id:"contracts",group:"money",label:w.contracts,href:"/portals/administration/modules/contracts",count:contracts.count,error:countUnavailable(contracts),
   detail:contracts.data?.length?contracts.data.slice(0,2).map(row=>row.artist_name).join("; "):w.contractsOkay},
  {id:"finance",group:"money",label:w.financial,href:"/portals/administration/finance",count:financialPending,error:financialUnverified,
   detail:financialPending===0?w.financeOkay:
    (draftDocuments.count??0)+" "+w.draft+" · "+(financial.count??0)+" "+w.inProgress},
  {id:"inventory",group:"operations",label:w.inventory,href:"/portals/administration/modules/inventory",count:inventory.count,error:countUnavailable(inventory),
   detail:inventory.data?.length?inventory.data.slice(0,2).map(item=>item.name+" ("+t.missing+": "+(item.missing_quantity??0)+", "+t.damaged+": "+(item.damaged_quantity??0)+")").join("; "):w.stockOkay},
  {id:"notifications",group:"operations",label:w.notifications,href:"/portals/administration/modules/notifications",count:notifications.count,error:countUnavailable(notifications),detail:w.noticesOkay},
  {id:"automations",group:"operations",label:w.automation,href:"/portals/administration/modules/automations",
   count:automationRun?.error_code?1:0,error:confirmedAutomation===null,
   detail:!automationRun?w.noRun:(automationError?w.runFailed:w.runOkay)+" · "+formatDate(automationRun.completed_at)},
 ] as const
 const groups=[{key:"people",title:w.people},{key:"money",title:w.money},{key:"operations",title:w.operations}]
 return <main data-administration-overview-ready={pending?undefined:"true"} data-administration-overview-partial={pending?"true":undefined} className="mx-auto w-full max-w-6xl space-y-5 p-4 pb-28 sm:p-6">
  <header className="space-y-1">
   <h1 className="text-2xl font-bold tracking-tight sm:text-3xl">{w.title}</h1>
   <p className="text-sm leading-6 text-muted-foreground">{w.intro}</p>
  </header>
  {pending&&<p role="status" className="text-sm text-muted-foreground">{statusLoading}</p>}
  {!pending&&hasDataError&&<><p role="alert" className="rounded-xl border border-amber-600/50 px-4 py-3 text-sm">{w.noData}</p>
   <div className="flex items-center gap-2">{retryButton}{refreshing&&<span role="status">{refreshLabel}</span>}</div></>}
  <section aria-label={w.events} className="rounded-2xl border bg-card p-4 sm:p-5">
   <div className="flex items-center justify-between gap-3">
    <h2 className="text-lg font-bold">{w.events}</h2>
    <Link prefetch={false} className="shrink-0 text-sm font-semibold text-violet-400 hover:underline" href="/portals/administration/modules/events">{w.eventsLink}</Link>
   </div>
   {upcomingEvents.length?<ul className="mt-3 divide-y">
    {upcomingEvents.map(event=><li key={event.id} className="flex flex-wrap items-center justify-between gap-2 py-3 text-sm">
     <span className="font-semibold">{event.name}</span>
     <span className="text-xs text-muted-foreground">{formatDate(event.start_at)} · {event.status}</span>
    </li>)}
   </ul>:<p className="mt-3 text-sm text-muted-foreground">{pending?.has("events")?statusLoading:confirmedEvents===null?w.loadError:w.noEvents}</p>}
  </section>
  <section aria-label={w.overview} className="space-y-3">
   <header className="space-y-1">
    <h2 className="text-lg font-bold">{w.overview}</h2>
    <p className="text-sm text-muted-foreground">{needsAttention?w.needsReview:pending?statusLoading:hasDataError?w.noData:w.allClear}</p>
   </header>
   <div className="grid gap-3 lg:grid-cols-3">
    {groups.map(group=><section key={group.key} className="min-w-0 overflow-hidden rounded-2xl border bg-card">
     <h3 className="border-b px-4 py-3 text-sm font-bold">{group.title}</h3>
     <ul className="divide-y">
      {priorityItems.filter(item=>item.group===group.key).map(item=>{
       const waiting=pending?.has(priorityReads[item.id])||(item.id==="finance"&&pending?.has("draftDocuments"))
       return <li key={item.id}>
       <Link prefetch={false} href={item.href} data-administration-priority={item.id} className="flex min-h-20 items-center gap-3 px-4 py-3 hover:bg-accent/50 focus-visible:outline focus-visible:outline-2 focus-visible:outline-violet-500">
        <span className="min-w-0 flex-1">
         <span className="block text-sm font-semibold">{item.label}</span>
         <span className="mt-1 block break-words text-xs leading-5 text-muted-foreground">{waiting?statusLoading:item.error?w.loadError:item.detail}</span>
        </span>
        <span className="rounded-lg border px-2.5 py-1 text-sm font-semibold tabular-nums">{waiting||item.error?"—":item.count??"—"}</span>
        <ChevronRight aria-hidden="true" className="h-4 w-4 shrink-0 text-violet-400"/>
        <span className="sr-only">{w.open}</span>
       </Link>
      </li>})}
     </ul>
    </section>)}
   </div>
  </section>
  {/* The extended subtab catalog runs 20 independent live queries. Isolate it
      from the primary work pulse so a slow secondary RPC cannot hold the
      page-level loading boundary, header, or primary actions hostage. */}
  {(!pending||snapshot)&&<Suspense fallback={<section aria-label={w.operations} data-administration-status-loading="true" role="status" className="rounded-2xl border bg-card p-4 text-sm text-muted-foreground">
   {({nl:"Aanvullende onderdeelstatussen laden…",fr:"Chargement des statuts complémentaires…",en:"Loading additional section statuses…",de:"Weitere Bereichsstatus werden geladen…"} as const)[locale]}
  </section>}>
   <AdministrationSubtabStatus locale={locale} admin={admin}/>
  </Suspense>}
 </main>
}
