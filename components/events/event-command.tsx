import {operationalClock} from '@/lib/events/operational-clock'
import Link from 'next/link'
import {redirect} from 'next/navigation'
import {getCurrentUser} from '@/lib/actions/auth'
import {createClient} from '@/lib/supabase/crew-server'
import {CloseEventForm} from '@/components/events/close-event-form'
import {ArchiveEventButton} from '@/components/events/archive-event-button'
import {PlatformAiAssistant} from '@/components/admin/platform-ai-assistant'
import {EventLifecyclePanel} from '@/components/events/event-lifecycle-panel'
import {automaticEventSteps,closingChecklistEvidence,parseEventConfirmations,type EventStep,type ManualConfirmation} from '@/lib/events/event-lifecycle-checklist'
import {withRequestDeadline} from '@/lib/request-deadline'
import {requestUiLocale} from '@/lib/server-locale'
import {AdministrationUnavailable} from '@/components/administration/administration-unavailable'
import {dossierRetryCopy,endReportCopy,eventAlertCopy,exactOperationalAlerts,exactPlannedCrewCount,exactWorkedCrewSummary,mayRetryEventDossier,parseEventCommandSnapshot,parseEventReadinessDetails,readEventCrewReportPages} from '@/lib/events/event-dossier-readiness'
import {parseOwnRegisterAdminReport,type OwnRegisterAdminReport} from '@/lib/sales/own-register-admin-report'
import {EventRegisterTotal} from '@/components/events/event-register-total'
import {legacyEventRevenueLabel} from '@/lib/events/event-register-copy'
import {eventCommandDestination,eventCommandPath,type EventCommandWorkspace} from '@/lib/events/event-command-navigation'

const unconfirmedRead={data:null,count:null,error:{code:'event_dossier_read_unconfirmed'}}
function boundedDossierRead<T>(build:(signal:AbortSignal)=>PromiseLike<T>){
 return withRequestDeadline(3400,build).catch(()=>unconfirmedRead)
}

const money=(cents:number)=>new Intl.NumberFormat('nl-BE',{style:'currency',currency:'EUR'}).format(Number(cents||0)/100)

function canPresentEventAlert(alert:{kind:unknown;detected_at:unknown;workplace_id:unknown;
 active_staff:unknown;minimum_staff:unknown;observed_minutes:unknown;threshold_minutes:unknown}){
 const optionalCount=(value:unknown)=>value===null||typeof value==='number'&&Number.isSafeInteger(value)&&value>=0
 return typeof alert.kind==='string'&&Boolean(alert.kind.trim())&&
  typeof alert.detected_at==='string'&&Number.isFinite(Date.parse(alert.detected_at))&&
  (alert.workplace_id===null||typeof alert.workplace_id==='string'&&Boolean(alert.workplace_id.trim()))&&
  [alert.active_staff,alert.minimum_staff,alert.observed_minutes,alert.threshold_minutes].every(optionalCount)
}

function Requirement({label,ok,detail,href}:{label:string;ok:boolean;detail:string;href:string|null}){
 const className="flex items-center justify-between gap-3 rounded-xl border p-3"
 const content=<>
  <div><p className="font-bold">{label}</p><p className="text-xs text-muted-foreground">{detail}</p></div>
  <span className={`rounded-full border px-3 py-1 text-xs font-black ${ok?'border-emerald-500/50 text-emerald-500':'border-amber-500/50 text-amber-500'}`}>{ok?'KLAAR':'ACTIE NODIG'}</span>
 </>
 return href?<Link href={href} className={className}>{content}</Link>:<div className={className}>{content}</div>
}

export async function EventCommand({params,workspace='crew'}:{params:Promise<{id:string}>;workspace?:EventCommandWorkspace}){
 const {id}=await params
 const current=await getCurrentUser()
 if(!current)redirect(workspace==='administration'?'/login/administration':'/login')
 const destination=(page:Exclude<Parameters<typeof eventCommandDestination>[1],'workplaces'>)=>eventCommandDestination(workspace,page,id)
 const events=eventCommandDestination(workspace,'events')
 const workplaces=eventCommandDestination(workspace,'workplaces',id)
 const s=await createClient()
 const isAdmin=current.isAdmin===true
 const readsAlerts=isAdmin||current.role==='responsible_lead'
 const getLifecycle=s.rpc as unknown as (name:'upt_admin_event_lifecycle_get',args:{p_event:string})=>{
  abortSignal(signal:AbortSignal):PromiseLike<{
   data:Partial<Record<EventStep,ManualConfirmation>>|null;error:unknown
  }>
 }
 const [{data,error},{data:detailData,error:detailError},alertRead,workplaceRead,manual,locale]=await Promise.all([
  boundedDossierRead(signal=>s.rpc('upt_event_command_snapshot',{p_event:id}).abortSignal(signal)),
  boundedDossierRead(signal=>s.rpc('upt_event_readiness_details',{p_event:id}).abortSignal(signal)),
  readsAlerts?boundedDossierRead(signal=>s.rpc('upt_operational_alerts',undefined,{get:true,count:'exact'}).eq('event_id',id).abortSignal(signal)):null,
  boundedDossierRead(signal=>s.from('workplaces').select('id,name').eq('event_id',id).abortSignal(signal)),
  isAdmin?boundedDossierRead(signal=>getLifecycle.call(s,'upt_admin_event_lifecycle_get',{p_event:id}).abortSignal(signal)):null,
  requestUiLocale(),
 ])
 if(error&&!mayRetryEventDossier(error))redirect(events)
 const snapshot=error===null?parseEventCommandSnapshot(data,id):null
 const [unavailable,unavailableDetail,retry,detailsUnavailable]=dossierRetryCopy[locale]
 const dossierPath=eventCommandPath(workspace,id)
 if(!snapshot)return workspace==='administration'?<AdministrationUnavailable locale={locale}/>:
  <main data-no-translate className="mx-auto max-w-3xl p-4">
   <div role="alert" className="space-y-2 rounded-xl border p-4">
    <h1 className="font-bold">{unavailable}</h1><p>{unavailableDetail}</p>
    <a className="inline-flex rounded-lg border px-3 py-2 font-semibold" href={dossierPath}>{retry}</a>
   </div>
  </main>
 const reportCopy=endReportCopy[locale]
 const details=detailError===null?parseEventReadinessDetails(detailData):null
 const alertRows=alertRead?exactOperationalAlerts(alertRead,id):null
 const alerts=alertRows?.every(canPresentEventAlert)?alertRows:null
 const alertCopy=eventAlertCopy[locale]
 const workplaceRows=workplaceRead.error===null&&Array.isArray(workplaceRead.data)?workplaceRead.data:[]
 const workplaceNames=new Map(workplaceRows.filter(row=>row&&typeof row.id==='string'&&typeof row.name==='string'&&row.name.trim()).map(row=>[row.id,row.name]))
 const r=snapshot.readiness
 const readiness=[r.responsiblesReady,r.staffingReady,r.briefingReady,r.openingReady,r.inventoryReady,r.noOpenIncidents]
 const readyCount=readiness.filter(Boolean).length
 const percent=Math.round(readyCount/readiness.length*100)
 const archived=snapshot.event.status==='archived'
 const confirmations=manual?.error===null?parseEventConfirmations(manual.data):null
 const closing=isAdmin&&snapshot.event.ended===true?await Promise.all([
  boundedDossierRead(signal=>s.from('workplaces').select('id',{count:'exact'}).eq('event_id',id).eq('is_active',true).abortSignal(signal)),
  boundedDossierRead(signal=>s.from('operational_checklists').select('id,workplace_id,status',{count:'exact'}).eq('event_id',id).eq('kind','closing').abortSignal(signal)),
 ]).then(([posts,lists])=>closingChecklistEvidence(posts,lists,snapshot)):undefined
 const closed=snapshot.event.status==='closed'||archived
 let register:OwnRegisterAdminReport|'inactive'|'archived'|null=null
 let postEvent:{plannedCrew:number|null;attendedCrew:number|null;grossMinutes:number|null;hasOpenSession:boolean;incidentCount:number|null}|null=null
 if(isAdmin&&closed){
  const [plannedRead,sessionsRead,incidentsRead,registerResult]=await Promise.all([
   boundedDossierRead(signal=>readEventCrewReportPages((from,to,pageSignal)=>
    s.from('shifts').select('id,event_id,user_id',{count:'exact'}).eq('event_id',id).neq('status','cancelled').neq('response_status','declined')
     .order('id').range(from,to).retry(false).abortSignal(pageSignal),signal)),
   boundedDossierRead(signal=>readEventCrewReportPages((from,to,pageSignal)=>
    s.from('work_sessions').select('id,event_id,user_id,started_at,ended_at',{count:'exact'}).eq('event_id',id)
     .order('id').range(from,to).retry(false).abortSignal(pageSignal),signal)),
   boundedDossierRead(signal=>s.from('incidents').select('id',{count:'exact',head:true}).eq('event_id',id).abortSignal(signal)),
   archived||snapshot.event.id!==id?null:boundedDossierRead(signal=>s.rpc('upt_own_register_admin_report',{p_event:id}).abortSignal(signal)),
  ])
  register=archived?'archived':registerResult?.error===null?parseOwnRegisterAdminReport(registerResult.data,id,null):null
  const worked=exactWorkedCrewSummary(sessionsRead,id)
  const incidentCount=incidentsRead.error!==null||!Number.isSafeInteger(incidentsRead.count)||incidentsRead.count===null||incidentsRead.count<0?null:incidentsRead.count
  postEvent={plannedCrew:exactPlannedCrewCount(plannedRead,id),attendedCrew:worked?.attendedCrew??null,
   grossMinutes:worked?.grossMinutes??null,hasOpenSession:worked?.hasOpenSession??false,incidentCount}
 }

 return <main className="mx-auto max-w-7xl space-y-6 p-4 pb-28 md:p-8">
  <header className="flex flex-wrap items-end justify-between gap-3">
   <div>
    <p className="text-xs font-black uppercase tracking-[.2em] text-violet-400">EVENT COMMAND CENTER</p>
    <h1 className="text-3xl font-black">{snapshot.event.name}</h1>
    <p className="text-sm text-muted-foreground">{operationalClock(snapshot.event.startAt,locale)} → {operationalClock(snapshot.event.endAt,locale)}</p>
    {archived&&<span className="mt-2 inline-flex rounded-full border px-3 py-1 text-xs font-black">Gearchiveerd · alleen-lezen</span>}
   </div>
   <div className="flex flex-wrap gap-2">
    <Link href={events} className="rounded-xl border px-4 py-3 font-bold">TERUG NAAR EVENTS</Link>
    <Link href={destination('briefings')} className="rounded-xl border px-4 py-3 font-bold">BRIEFING</Link>
    <Link href={destination('timesheets')} className="rounded-xl border px-4 py-3 font-bold">Werkstaten</Link>
    <Link href={destination('inventory')} className="rounded-xl border px-4 py-3 font-bold">INVENTORY</Link>
    <Link href={destination('guestlist')} className="rounded-xl border px-4 py-3 font-bold">GUESTLIST</Link>
    {(isAdmin||workspace==='administration')&&<Link href={destination('sales')} className="rounded-xl border px-4 py-3 font-bold">SALES</Link>}
   </div>
  </header>

  {readsAlerts&&alerts===null&&<section data-event-alerts="unverified" data-no-translate className="rounded-2xl border border-amber-500/40 p-5">
   <h2 className="text-xl font-black">{alertCopy.title}</h2>
   <p role="status" className="text-sm text-muted-foreground">{alertCopy.unavailable}</p>
   <a className="mt-2 inline-flex rounded-lg border px-3 py-2 font-semibold" href={eventCommandPath(workspace,id)}>{alertCopy.retry}</a>
  </section>}
  {alerts&&alerts.length>0&&<section data-event-alerts="verified" className="rounded-2xl border border-amber-500/40 p-5">
   <div className="flex flex-wrap items-center justify-between gap-3">
    <div><h2 className="text-xl font-black">Operationele anomalieën</h2><p className="text-sm text-muted-foreground">Actieve signalen die momenteel aandacht vragen.</p></div>
    <span className="rounded-full border border-amber-500/50 px-3 py-1 text-xs font-black text-amber-500">{alerts.length} ACTIEF</span>
   </div>
   <div className="mt-3 grid gap-2 lg:grid-cols-2">
    {alerts.map(alert=><article key={alert.id} className="rounded-xl border p-3">
     <div className="flex items-start justify-between gap-2">
      <b>{alert.kind.replaceAll('-',' ')}</b>
      <span className="text-xs text-muted-foreground">{operationalClock(alert.detected_at,locale)}</span>
     </div>
     {alert.workplace_id&&<p className="text-sm text-muted-foreground">{workplaceNames.get(alert.workplace_id)||'Werkplek'}</p>}
     {alert.active_staff!==null&&<p className="mt-1 text-sm">Bezetting: {alert.active_staff}/{alert.minimum_staff??<span data-no-translate>{alertCopy.unknown}</span>}</p>}
     {alert.observed_minutes!==null&&<p className="mt-1 text-sm">{alert.observed_minutes} min gemeten · grens {alert.threshold_minutes===null?<span data-no-translate>{alertCopy.unknown}</span>:`${alert.threshold_minutes} min`}</p>}
    </article>)}
   </div>
  </section>}

  {isAdmin?<EventLifecyclePanel key={id} event={snapshot.event} locale={locale} workspace={workspace}
   automatic={automaticEventSteps(snapshot,details??undefined,closing)} initial={confirmations??{}} unavailable={confirmations===null}/>:
  <>
  <section className="grid gap-3 lg:grid-cols-[1.4fr_1fr]">
   <article className="rounded-2xl border p-5">
    <div className="flex items-end justify-between gap-3">
     <div><h2 className="text-xl font-black">Event readiness</h2><p className="text-sm text-muted-foreground">Concrete vereisten, geen subjectieve score.</p></div>
     <p className="text-4xl font-black">{readyCount}/{readiness.length}</p>
    </div>
    <div className="mt-4 h-3 overflow-hidden rounded-full bg-muted"><div className="h-full bg-violet-600" style={{width:percent+'%'}}/></div>
    <p className="mt-2 text-xs text-muted-foreground">{percent}% van de operationele vereisten klaar.</p>
   </article>
   <article className="rounded-2xl border p-5">
    <h2 className="text-xl font-black">Bezetting</h2>
    <div className="mt-3 grid grid-cols-2 gap-2 text-sm">
     <div className="rounded-xl border p-3"><b>{snapshot.staffing.scheduledCrew}</b><p className="text-xs text-muted-foreground">ingepland</p></div>
     <div className="rounded-xl border p-3"><b>{snapshot.staffing.targetStaff}</b><p className="text-xs text-muted-foreground">doel</p></div>
     <div className="rounded-xl border p-3"><b>{snapshot.staffing.confirmedMembers}</b><p className="text-xs text-muted-foreground">bevestigd</p></div>
     <div className="rounded-xl border p-3"><b>{snapshot.staffing.waitlist}</b><p className="text-xs text-muted-foreground">wachtlijst</p></div>
    </div>
   </article>
  </section>

  <section className="grid gap-3 lg:grid-cols-2">
   <Requirement label="Verantwoordelijken" ok={r.responsiblesReady} detail={snapshot.staffing.responsibles+' van '+snapshot.staffing.workplaces+' werkplekken hebben een verantwoordelijke'} href={workplaces}/>
   <Requirement label="Bezetting" ok={r.staffingReady} detail={snapshot.staffing.scheduledCrew+' personeelsleden ingepland'} href={workplaces}/>
   <Requirement label="Briefing" ok={r.briefingReady} detail={snapshot.briefing.required+' verplichte briefing(s)'} href={destination('briefings')}/>
   <Requirement label="Openingschecklists" ok={r.openingReady} detail={snapshot.checklists.openingCompleted+'/'+snapshot.checklists.openingTotal+' afgerond'} href={destination('briefings')}/>
   <Requirement label="Inventory" ok={r.inventoryReady} detail={snapshot.inventory.lowStock+' lage voorraad · '+snapshot.inventory.missing+' ontbreekt · '+snapshot.inventory.damaged+' kapot'} href={destination('inventory')}/>
   <Requirement label="Incidenten" ok={r.noOpenIncidents} detail={snapshot.operations.openIncidents+' open incident(en)'} href={destination('incidents')}/>
  </section>

  </>}

  {!details&&<section data-event-workplace-details="unavailable" data-no-translate className="rounded-2xl border p-5">
   <p role="status">{detailsUnavailable}</p>
   <a className="mt-2 inline-flex rounded-lg border px-3 py-2 font-semibold" href={dossierPath}>{retry}</a>
  </section>}
  {details&&(details.missingResponsibles.length>0||details.missingBriefings.length>0||details.missingOpeningChecklists.length>0)&&<section className="rounded-2xl border p-5">
   <h2 className="text-xl font-black">Nog te regelen per werkplek</h2>
   <div className="mt-3 grid gap-3 lg:grid-cols-3">
    <div className="rounded-xl border p-3"><b>Verantwoordelijke ontbreekt</b><p className="mt-1 text-sm text-muted-foreground">{details.missingResponsibles.map(item=>item.name).join(', ')||'Geen'}</p></div>
    <div className="rounded-xl border p-3"><b>Briefing ontbreekt</b><p className="mt-1 text-sm text-muted-foreground">{details.missingBriefings.map(item=>item.name).join(', ')||'Geen'}</p></div>
    <div className="rounded-xl border p-3"><b>Openingschecklist ontbreekt</b><p className="mt-1 text-sm text-muted-foreground">{details.missingOpeningChecklists.map(item=>item.name).join(', ')||'Geen'}</p></div>
   </div>
  </section>}

  <section className="grid gap-3 md:grid-cols-2 xl:grid-cols-4">
   <article className="rounded-2xl border p-4"><p className="text-xs font-black uppercase text-muted-foreground">Guestlist</p><p className="mt-2 text-2xl font-black">{snapshot.operations.guestCheckedIn}/{snapshot.operations.guestSpots}</p><p className="text-xs text-muted-foreground">{snapshot.operations.guestlistEntries} entries</p></article>
   {isAdmin&&<article className="rounded-2xl border p-4"><p className="text-xs font-black uppercase text-muted-foreground">{legacyEventRevenueLabel[locale]}</p><p className="mt-2 text-2xl font-black">{money(snapshot.sales.netCents)}</p><p className="text-xs text-muted-foreground">Merch {money(snapshot.sales.merchCents)} · Tokens {money(snapshot.sales.tokenCents)}</p></article>}
   <article className="rounded-2xl border p-4"><p className="text-xs font-black uppercase text-muted-foreground">Inventory</p><p className="mt-2 text-2xl font-black">{snapshot.inventory.items}</p><p className="text-xs text-muted-foreground">{snapshot.inventory.assets} assets · {snapshot.inventory.consumables} verbruik</p></article>
   <article className="rounded-2xl border p-4"><p className="text-xs font-black uppercase text-muted-foreground">Actief</p><p className="mt-2 text-2xl font-black">{snapshot.operations.activeSessions}</p><p className="text-xs text-muted-foreground">lopende werksessies</p></article>
  </section>

  {isAdmin&&!archived&&<PlatformAiAssistant eventId={id} contextLabel={snapshot.event.name}/>}

  {isAdmin&&postEvent&&<section className="rounded-2xl border p-5" data-event-end-report data-no-translate>
   <div><h2 className="text-xl font-black">{reportCopy.title}</h2><p className="text-sm text-muted-foreground">{reportCopy.summary}</p></div>
   {([postEvent.plannedCrew,postEvent.attendedCrew,postEvent.incidentCount].includes(null)||(postEvent.grossMinutes===null&&!postEvent.hasOpenSession))&&<div className="mt-3 space-y-2"><p role="status" className="text-sm text-muted-foreground">{reportCopy.incomplete}</p><a className="inline-flex rounded-lg border px-3 py-2 font-semibold" href={dossierPath}>{retry}</a></div>}
   <div className="mt-4 grid gap-3 sm:grid-cols-2 xl:grid-cols-5">
    <div className="rounded-xl border p-3"><b>{postEvent.plannedCrew??reportCopy.unknown}</b><p className="text-xs text-muted-foreground">{reportCopy.planned}</p></div>
    <div className="rounded-xl border p-3"><b>{postEvent.attendedCrew??reportCopy.unknown}</b><p className="text-xs text-muted-foreground">{reportCopy.attended}</p></div>
    <div className="rounded-xl border p-3" data-event-report-time><b>{postEvent.grossMinutes===null?reportCopy.unknown:`${Math.floor(postEvent.grossMinutes/60)} ${reportCopy.hours} ${postEvent.grossMinutes%60} ${reportCopy.minutes}`}</b><p className="text-xs text-muted-foreground">{reportCopy.time}</p><p className="mt-1 text-xs text-muted-foreground">{reportCopy.timeHelp}</p>{postEvent.hasOpenSession&&<p role="status" className="mt-1 text-xs text-muted-foreground">{reportCopy.timeOpen}</p>}</div>
    <div className="rounded-xl border p-3"><b>{postEvent.incidentCount??reportCopy.unknown}</b><p className="text-xs text-muted-foreground">{reportCopy.incidents}</p></div>
    <div className="rounded-xl border p-3"><b>{money(snapshot.sales.netCents)}</b><p className="text-xs text-muted-foreground">{legacyEventRevenueLabel[locale]}</p></div>
   </div>
   <EventRegisterTotal register={register} locale={locale} reportPath={dossierPath} salesPath={destination('sales')+'&registerReport=1#own-register-report'}/>
  </section>}

  {isAdmin&&!closed&&<CloseEventForm key={id} eventId={id} locale={locale}/>}
  {isAdmin&&snapshot.event.status==='closed'&&<ArchiveEventButton eventId={id} eventName={snapshot.event.name} eventStatus={snapshot.event.status} locale={locale}/>}
 </main>
}
