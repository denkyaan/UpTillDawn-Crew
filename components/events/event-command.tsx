import Link from 'next/link'
import {redirect} from 'next/navigation'
import {getCurrentUser} from '@/lib/actions/auth'
import {createClient} from '@/lib/supabase/crew-server'
import {CloseEventForm} from '@/components/events/close-event-form'
import {ArchiveEventButton} from '@/components/events/archive-event-button'
import {PlatformAiAssistant} from '@/components/admin/platform-ai-assistant'
import {EventLifecyclePanel} from '@/components/events/event-lifecycle-panel'
import {automaticEventSteps,closingChecklistEvidence,type EventStep,type ManualConfirmation} from '@/lib/events/event-lifecycle-checklist'
import {requestUiLocale} from '@/lib/server-locale'
import {AdministrationUnavailable} from '@/components/administration/administration-unavailable'
import {completeEventReportRows,endReportCopy,eventAlertCopy,exactOperationalAlerts,mayRetryEventDossier,recordedGrossMinutes} from '@/lib/events/event-dossier-readiness'
import {parseOwnRegisterAdminReport,type OwnRegisterAdminReport} from '@/lib/sales/own-register-admin-report'
import {EventRegisterTotal} from '@/components/events/event-register-total'
import {legacyEventRevenueLabel} from '@/lib/events/event-register-copy'
import {eventCommandDestination,eventCommandPath,type EventCommandWorkspace} from '@/lib/events/event-command-navigation'

type ReadinessDetails={
 missingResponsibles:Array<{workplaceId:string;name:string}>
 missingBriefings:Array<{workplaceId:string;name:string}>
 missingOpeningChecklists:Array<{workplaceId:string;name:string}>
}

type Snapshot={
 event:{id:string;name:string;status:string;startAt:string;endAt:string;ended:boolean;registrationDeadline:string|null;maxJoiners:number|null}
 staffing:{workplaces:number;responsibles:number;targetStaff:number;scheduledCrew:number;confirmedMembers:number;waitlist:number}
 briefing:{required:number;acknowledged:number}
 checklists:{openingTotal:number;openingCompleted:number;closingTotal:number;closingCompleted:number}
 inventory:{items:number;lowStock:number;missing:number;damaged:number;assets:number;consumables:number}
 operations:{openIncidents:number;activeSessions:number;guestlistEntries:number;guestSpots:number;guestCheckedIn:number}
 sales:{netCents:number;merchCents:number;tokenCents:number}
 readiness:{responsiblesReady:boolean;staffingReady:boolean;briefingReady:boolean;openingReady:boolean;inventoryReady:boolean;noOpenIncidents:boolean}
}

const money=(cents:number)=>new Intl.NumberFormat('nl-BE',{style:'currency',currency:'EUR'}).format(Number(cents||0)/100)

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
 const getLifecycle=s.rpc as unknown as (name:'upt_admin_event_lifecycle_get',args:{p_event:string})=>PromiseLike<{
  data:Partial<Record<EventStep,ManualConfirmation>>|null;error:unknown
 }>
 const [{data,error},{data:detailData,error:detailError},alertRead,{data:workplaceRows},manual,locale]=await Promise.all([
  s.rpc('upt_event_command_snapshot',{p_event:id}),
  s.rpc('upt_event_readiness_details',{p_event:id}),
  readsAlerts?s.rpc('upt_operational_alerts',undefined,{get:true,count:'exact'}).eq('event_id',id):null,
  s.from('workplaces').select('id,name').eq('event_id',id),
  isAdmin?getLifecycle.call(s,'upt_admin_event_lifecycle_get',{p_event:id}):null,
  readsAlerts||workspace==='administration'?requestUiLocale():'nl' as const,
 ])
 if(error&&workspace==='administration'&&mayRetryEventDossier(error))return <AdministrationUnavailable locale={locale}/>
 if(error||!data)redirect(events)
 const reportCopy=endReportCopy[locale]
 const snapshot=data as unknown as Snapshot
 const details=(detailData||{missingResponsibles:[],missingBriefings:[],missingOpeningChecklists:[]}) as unknown as ReadinessDetails
 const alerts=alertRead?exactOperationalAlerts(alertRead,id):null
 const alertCopy=eventAlertCopy[locale]
 const workplaceNames=new Map((workplaceRows||[]).map(row=>[row.id,row.name]))
 const r=snapshot.readiness
 const readiness=[r.responsiblesReady,r.staffingReady,r.briefingReady,r.openingReady,r.inventoryReady,r.noOpenIncidents]
 const readyCount=readiness.filter(Boolean).length
 const percent=Math.round(readyCount/readiness.length*100)
 const archived=snapshot.event.status==='archived'
 const closing=isAdmin&&snapshot.event.ended===true?await Promise.all([
  s.from('workplaces').select('id',{count:'exact'}).eq('event_id',id).eq('is_active',true),
  s.from('operational_checklists').select('id,workplace_id,status',{count:'exact'}).eq('event_id',id).eq('kind','closing'),
 ]).then(([posts,lists])=>closingChecklistEvidence(posts,lists,snapshot)):undefined
 const closed=snapshot.event.status==='closed'||archived
 let register:OwnRegisterAdminReport|'inactive'|'archived'|null=null
 let postEvent:{plannedCrew:number|null;attendedCrew:number|null;grossMinutes:number|null;hasOpenSession:boolean;incidentCount:number|null}|null=null
 if(isAdmin&&closed){
  const [plannedRead,sessionsRead,incidentsRead,registerResult]=await Promise.all([
   s.from('shifts').select('user_id',{count:'exact'}).eq('event_id',id).neq('status','cancelled').neq('response_status','declined'),
   s.from('work_sessions').select('user_id,started_at,ended_at',{count:'exact'}).eq('event_id',id),
   s.from('incidents').select('id',{count:'exact',head:true}).eq('event_id',id),
   archived||snapshot.event.id!==id?null:(async()=>{
    try{return await s.rpc('upt_own_register_admin_report',{p_event:id})}catch{return null}
   })(),
  ])
  register=archived?'archived':registerResult&&!registerResult.error?parseOwnRegisterAdminReport(registerResult.data,id,null):null
  const planned=completeEventReportRows(plannedRead)
  const sessions=completeEventReportRows(sessionsRead)
  const incidentCount=incidentsRead.error||!Number.isSafeInteger(incidentsRead.count)||incidentsRead.count===null||incidentsRead.count<0?null:incidentsRead.count
  postEvent={plannedCrew:planned?new Set(planned.map(row=>row.user_id)).size:null,
   attendedCrew:sessions?new Set(sessions.map(row=>row.user_id)).size:null,
   grossMinutes:sessions?recordedGrossMinutes(sessions):null,
   hasOpenSession:sessions?.some(row=>row.ended_at===null)??false,incidentCount}
 }

 return <main className="mx-auto max-w-7xl space-y-6 p-4 pb-28 md:p-8">
  <header className="flex flex-wrap items-end justify-between gap-3">
   <div>
    <p className="text-xs font-black uppercase tracking-[.2em] text-violet-400">EVENT COMMAND CENTER</p>
    <h1 className="text-3xl font-black">{snapshot.event.name}</h1>
    <p className="text-sm text-muted-foreground">{new Date(snapshot.event.startAt).toLocaleString('nl-BE')} → {new Date(snapshot.event.endAt).toLocaleString('nl-BE')}</p>
    {archived&&<span className="mt-2 inline-flex rounded-full border px-3 py-1 text-xs font-black">Gearchiveerd · alleen-lezen</span>}
   </div>
   <div className="flex flex-wrap gap-2">
    <Link href={events} className="rounded-xl border px-4 py-3 font-bold">TERUG NAAR EVENTS</Link>
    <Link href={destination('briefings')} className="rounded-xl border px-4 py-3 font-bold">BRIEFING</Link>
    <Link href={destination('timesheets')} className="rounded-xl border px-4 py-3 font-bold">Werkstaten</Link>
    <Link href={destination('inventory')} className="rounded-xl border px-4 py-3 font-bold">INVENTORY</Link>
    <Link href={destination('guestlist')} className="rounded-xl border px-4 py-3 font-bold">GUESTLIST</Link>
    <Link href={destination('sales')} className="rounded-xl border px-4 py-3 font-bold">SALES</Link>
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
      <span className="text-xs text-muted-foreground">{new Date(alert.detected_at).toLocaleString('nl-BE')}</span>
     </div>
     {alert.workplace_id&&<p className="text-sm text-muted-foreground">{workplaceNames.get(alert.workplace_id)||'Werkplek'}</p>}
     {alert.active_staff!==null&&<p className="mt-1 text-sm">Bezetting: {alert.active_staff}/{alert.minimum_staff??<span data-no-translate>{alertCopy.unknown}</span>}</p>}
     {alert.observed_minutes!==null&&<p className="mt-1 text-sm">{alert.observed_minutes} min gemeten · grens {alert.threshold_minutes===null?<span data-no-translate>{alertCopy.unknown}</span>:`${alert.threshold_minutes} min`}</p>}
    </article>)}
   </div>
  </section>}

  {isAdmin?<EventLifecyclePanel key={id} event={snapshot.event} locale={locale} workspace={workspace}
   automatic={automaticEventSteps(snapshot,detailData&&!detailError?details:undefined,closing)} initial={manual?.data??{}} unavailable={Boolean(manual?.error||!manual?.data||typeof manual.data!=='object'||Array.isArray(manual.data))}/>:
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

  {(details.missingResponsibles.length>0||details.missingBriefings.length>0||details.missingOpeningChecklists.length>0)&&<section className="rounded-2xl border p-5">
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
   {([postEvent.plannedCrew,postEvent.attendedCrew,postEvent.incidentCount].includes(null)||(postEvent.grossMinutes===null&&!postEvent.hasOpenSession))&&<p role="status" className="mt-3 text-sm text-muted-foreground">{reportCopy.incomplete}</p>}
   <div className="mt-4 grid gap-3 sm:grid-cols-2 xl:grid-cols-5">
    <div className="rounded-xl border p-3"><b>{postEvent.plannedCrew??reportCopy.unknown}</b><p className="text-xs text-muted-foreground">{reportCopy.planned}</p></div>
    <div className="rounded-xl border p-3"><b>{postEvent.attendedCrew??reportCopy.unknown}</b><p className="text-xs text-muted-foreground">{reportCopy.attended}</p></div>
    <div className="rounded-xl border p-3" data-event-report-time><b>{postEvent.grossMinutes===null?reportCopy.unknown:`${Math.floor(postEvent.grossMinutes/60)} ${reportCopy.hours} ${postEvent.grossMinutes%60} ${reportCopy.minutes}`}</b><p className="text-xs text-muted-foreground">{reportCopy.time}</p><p className="mt-1 text-xs text-muted-foreground">{reportCopy.timeHelp}</p>{postEvent.hasOpenSession&&<p role="status" className="mt-1 text-xs text-muted-foreground">{reportCopy.timeOpen}</p>}</div>
    <div className="rounded-xl border p-3"><b>{postEvent.incidentCount??reportCopy.unknown}</b><p className="text-xs text-muted-foreground">{reportCopy.incidents}</p></div>
    <div className="rounded-xl border p-3"><b>{money(snapshot.sales.netCents)}</b><p className="text-xs text-muted-foreground">{legacyEventRevenueLabel[locale]}</p></div>
   </div>
   <EventRegisterTotal register={register} locale={locale} reportPath={eventCommandPath(workspace,id)}/>
  </section>}

  {isAdmin&&!closed&&<CloseEventForm key={id} eventId={id} locale={locale}/>}
  {isAdmin&&snapshot.event.status==='closed'&&<ArchiveEventButton eventId={id} eventName={snapshot.event.name} eventStatus={snapshot.event.status}/>}
 </main>
}
